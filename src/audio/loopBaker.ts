// Tools for analysing a sample, finding a clean loop region in its
// steady state, and pre-baking a backward crossfade so that
// AudioBufferSourceNode.loop=true sounds seamless.

export type ProcessedSample = {
  buffer: AudioBuffer;
  rootMidi: number;
  loopStart: number; // seconds
  loopEnd: number; // seconds
};

const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

type LoopRegion = {
  loopStartSamples: number;
  loopEndSamples: number;
  xfadeSamples: number;
};

function findLoopRegion(buffer: AudioBuffer, midi: number): LoopRegion | null {
  const sr = buffer.sampleRate;
  const data = buffer.getChannelData(0);
  const freq = midiToHz(midi);
  const periodSamples = sr / freq;

  // RMS envelope in 5ms windows
  const winSize = Math.max(1, Math.floor(sr * 0.005));
  const rms: number[] = [];
  for (let i = 0; i + winSize <= data.length; i += winSize) {
    let sum = 0;
    for (let j = 0; j < winSize; j++) {
      const v = data[i + j];
      sum += v * v;
    }
    rms.push(Math.sqrt(sum / winSize));
  }
  if (rms.length === 0) return null;

  // Find peak (the brightest point of the steady state)
  let peak = 0;
  let peakIdx = 0;
  for (let i = 0; i < rms.length; i++) {
    if (rms[i] > peak) {
      peak = rms[i];
      peakIdx = i;
    }
  }

  // The "steady state" is the contiguous region around the peak
  // that stays above 0.6 of peak amplitude.
  const threshold = peak * 0.6;
  let lo = peakIdx;
  while (lo > 0 && rms[lo - 1] >= threshold) lo--;
  let hi = peakIdx;
  while (hi < rms.length - 1 && rms[hi + 1] >= threshold) hi++;

  const steadyStartSamples = lo * winSize;
  const steadyEndSamples = (hi + 1) * winSize;
  const steadyLength = steadyEndSamples - steadyStartSamples;

  // We need at least ~30ms of steady-state material for a usable loop.
  if (steadyLength < sr * 0.03) return null;

  // Loop length: use as much of the steady state as possible (aim for ~80%)
  // so that the natural micro-variations of the organ pipe are preserved.
  // A short loop (e.g. 60ms) creates audible periodicity artifacts.
  // Snap to an integer number of fundamental periods for phase alignment.
  const desiredLoopSamples = Math.floor(steadyLength * 0.8);
  const cycles = Math.max(2, Math.round(desiredLoopSamples / periodSamples));
  const loopLenSamples = Math.round(cycles * periodSamples);

  // Crossfade: use ~30ms for a smooth transition, capped at 8 periods.
  const xfadeSamples = Math.min(
    Math.floor(periodSamples * 8),
    Math.floor(sr * 0.03)
  );

  if (loopLenSamples + xfadeSamples > steadyLength) {
    // Steady state is too short for our preferred loop length.
    // Try fitting as much as possible (leave room for crossfade).
    const availableForLoop = steadyLength - xfadeSamples;
    if (availableForLoop < 2 * periodSamples) return null;
    const shortCycles = Math.floor(availableForLoop / periodSamples);
    const shortLoopLen = Math.round(shortCycles * periodSamples);
    if (shortLoopLen < 2 * periodSamples) return null;
    return tryPlaceLoop(
      data,
      steadyStartSamples,
      steadyEndSamples,
      shortLoopLen,
      xfadeSamples,
      periodSamples
    );
  }

  return tryPlaceLoop(
    data,
    steadyStartSamples,
    steadyEndSamples,
    loopLenSamples,
    xfadeSamples,
    periodSamples
  );
}

function tryPlaceLoop(
  data: Float32Array,
  steadyStart: number,
  steadyEnd: number,
  loopLen: number,
  xfadeLen: number,
  periodSamples: number
): LoopRegion | null {
  // Centre the loop in the steady region.
  const centre = Math.floor((steadyStart + steadyEnd) / 2);
  let loopStart = centre - Math.floor(loopLen / 2);
  // Make sure we have xfade headroom before loopStart
  if (loopStart - xfadeLen < 0) loopStart = xfadeLen;
  // Make sure loopEnd fits inside steady state
  if (loopStart + loopLen > steadyEnd) loopStart = steadyEnd - loopLen;
  if (loopStart < steadyStart) loopStart = steadyStart;
  if (loopStart - xfadeLen < 0) return null;

  // Snap loopStart to nearest positive-going zero crossing within ±period
  const search = Math.ceil(periodSamples);
  let snapped = loopStart;
  for (let off = 0; off < search; off++) {
    for (const dir of [1, -1]) {
      const idx = loopStart + dir * off;
      if (idx <= 0 || idx >= data.length - 1) continue;
      if (data[idx] <= 0 && data[idx + 1] > 0) {
        snapped = idx;
        off = search; // break outer
        break;
      }
    }
  }
  loopStart = snapped;

  const loopEnd = loopStart + loopLen;
  if (loopEnd > data.length - 1) return null;
  if (loopStart - xfadeLen < 0) return null;

  return {
    loopStartSamples: loopStart,
    loopEndSamples: loopEnd,
    xfadeSamples: xfadeLen,
  };
}

export function processLoopMaster(
  ctx: BaseAudioContext,
  source: AudioBuffer,
  midi: number
): ProcessedSample {
  const region = findLoopRegion(source, midi);
  if (!region) {
    return {
      buffer: source,
      rootMidi: midi,
      loopStart: 0,
      loopEnd: source.duration,
    };
  }

  // Clone buffer so we can mutate it (cross-fade bake).
  const newBuffer = ctx.createBuffer(
    source.numberOfChannels,
    source.length,
    source.sampleRate
  );

  const { loopStartSamples, loopEndSamples, xfadeSamples } = region;

  for (let ch = 0; ch < source.numberOfChannels; ch++) {
    const srcData = source.getChannelData(ch);
    const dstData = newBuffer.getChannelData(ch);
    dstData.set(srcData);

    // Backward crossfade bake: in the region [loopEnd - xfade, loopEnd),
    // mix the original audio with the audio from [loopStart - xfade, loopStart),
    // ramping from "all original" at the left to "all from start" at the right.
    // This means at the moment of wrap-around, the samples just before loopEnd
    // are exactly the samples just before loopStart, so the seam is silent.
    for (let i = 0; i < xfadeSamples; i++) {
      const t = i / xfadeSamples; // 0..1
      const a = 1 - t;
      const b = t;
      const orig = srcData[loopEndSamples - xfadeSamples + i];
      const fromStart = srcData[loopStartSamples - xfadeSamples + i];
      dstData[loopEndSamples - xfadeSamples + i] = orig * a + fromStart * b;
    }
  }

  return {
    buffer: newBuffer,
    rootMidi: midi,
    loopStart: loopStartSamples / source.sampleRate,
    loopEnd: loopEndSamples / source.sampleRate,
  };
}
