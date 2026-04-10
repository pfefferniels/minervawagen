import { processLoopMaster, ProcessedSample } from './loopBaker';
import type { Note } from '../types';

// Loop master samples — the longest, cleanest snippets at each available
// pitch. We pitch-shift these to cover the full 2-octave range.
const MASTER_FILES: { midi: number; url: string }[] = [
  { midi: 78, url: 'snippets/078_Fs5/01_idx12_t54.173.wav' },
  { midi: 90, url: 'snippets/090_Fs6/03_idx13_t55.367.wav' },
];

const RELEASE_TIME = 0.08; // seconds — fade-out on note off
const VOICE_GAIN = 0.6;

export class AudioEngine {
  ctx: AudioContext;
  masters: ProcessedSample[] = [];
  active: Set<{ src: AudioBufferSourceNode; gain: GainNode }> = new Set();
  loaded = false;

  constructor() {
    this.ctx = new (window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext)();
  }

  async init() {
    const loaded = await Promise.all(
      MASTER_FILES.map(async ({ midi, url }) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr);
        return processLoopMaster(this.ctx, buf, midi);
      })
    );
    this.masters = loaded;
    this.loaded = true;
  }

  ensureRunning() {
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  pickMaster(midi: number): ProcessedSample {
    let best = this.masters[0];
    let bestDist = Math.abs(best.rootMidi - midi);
    for (const m of this.masters) {
      const d = Math.abs(m.rootMidi - midi);
      if (d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    return best;
  }

  /** Schedule a note to play `when` seconds from now (audio-clock relative). */
  scheduleNote(pitch: number, duration: number, when: number) {
    const master = this.pickMaster(pitch);
    const playbackRate = Math.pow(2, (pitch - master.rootMidi) / 12);

    const src = this.ctx.createBufferSource();
    src.buffer = master.buffer;
    src.playbackRate.value = playbackRate;
    src.loop = true;
    src.loopStart = master.loopStart;
    src.loopEnd = master.loopEnd;

    const gain = this.ctx.createGain();
    gain.gain.value = VOICE_GAIN;

    src.connect(gain);
    gain.connect(this.ctx.destination);

    const startTime = this.ctx.currentTime + when;
    const endTime = startTime + duration;
    src.start(startTime);
    gain.gain.setValueAtTime(VOICE_GAIN, endTime);
    gain.gain.linearRampToValueAtTime(0.0001, endTime + RELEASE_TIME);
    src.stop(endTime + RELEASE_TIME + 0.01);

    const handle = { src, gain };
    this.active.add(handle);
    src.onended = () => {
      this.active.delete(handle);
      try {
        src.disconnect();
        gain.disconnect();
      } catch {
        // ignore
      }
    };
  }

  playSequence(notes: Note[], fromTime = 0) {
    this.stopAll();
    this.ensureRunning();
    const sorted = [...notes].sort((a, b) => a.start - b.start);
    for (const n of sorted) {
      const noteEnd = n.start + n.duration;
      if (noteEnd <= fromTime) continue; // already finished
      const offset = Math.max(0, n.start - fromTime);
      const dur = noteEnd - fromTime - offset;
      this.scheduleNote(n.pitch, dur, offset);
    }
  }

  previewNote(pitch: number, duration = 0.5) {
    this.ensureRunning();
    this.scheduleNote(pitch, duration, 0);
  }

  stopAll() {
    const now = this.ctx.currentTime;
    for (const { src, gain } of this.active) {
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0.0001, now + 0.05);
        src.stop(now + 0.06);
      } catch {
        // ignore
      }
    }
  }
}
