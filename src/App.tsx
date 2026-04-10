import { useEffect, useRef, useState, useCallback } from 'react';
import { AudioEngine } from './audio/AudioEngine';
import { PianoRoll, PIPES } from './components/PianoRoll';
import type { Note } from './types';

type FileFormat = {
  notes: { pitch: number; start: number; duration: number }[];
};

export default function App() {
  const engineRef = useRef<AudioEngine | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [notes, setNotes] = useState<Note[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const currentTimeRef = useRef(0);
  const playStartRef = useRef<number>(0); // audio-clock time when play began

  // Lazy-init the audio engine on first user gesture so that the
  // AudioContext is allowed to start.
  const ensureEngine = async () => {
    if (engineRef.current) return engineRef.current;
    const eng = new AudioEngine();
    engineRef.current = eng;
    try {
      await eng.init();
      setReady(true);
    } catch (e) {
      setError(String(e));
    }
    return eng;
  };

  // Animate playhead while playing
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const eng = engineRef.current;
      if (!eng) return;
      const t = eng.ctx.currentTime - playStartRef.current;
      currentTimeRef.current = t;
      setCurrentTime(t);
      // Auto-stop once we're past the last note + tail
      const lastEnd = notes.reduce(
        (m, n) => Math.max(m, n.start + n.duration),
        0
      );
      if (t > lastEnd + 0.5) {
        setIsPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, notes]);

  const playFrom = async (fromTime: number) => {
    const eng = await ensureEngine();
    if (!eng.loaded) return;
    const midiNotes = notes.map(n => ({ ...n, pitch: PIPES[n.pitch].midi }));
    eng.playSequence(midiNotes, fromTime);
    playStartRef.current = eng.ctx.currentTime - fromTime;
    currentTimeRef.current = fromTime;
    setCurrentTime(fromTime);
    setIsPlaying(true);
  };

  const handlePlay = () => void playFrom(currentTimeRef.current);

  const handleStop = () => {
    engineRef.current?.stopAll();
    setIsPlaying(false);
  };

  const handleSeek = (time: number) => {
    if (isPlaying) {
      void playFrom(time);
    } else {
      currentTimeRef.current = time;
      setCurrentTime(time);
    }
  };

  const handlePreview = async (pipeIndex: number) => {
    const eng = await ensureEngine();
    if (!eng.loaded) return;
    eng.previewNote(PIPES[pipeIndex].midi, 0.4);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleExport = useCallback(() => {
    const data: FileFormat = {
      notes: notes.map(n => ({ pitch: n.pitch, start: n.start, duration: n.duration })),
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'interpretation.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [notes]);

  const handleImport = useCallback((file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(reader.result as string) as FileFormat;
        if (!Array.isArray(data.notes)) throw new Error('Invalid file: no notes array');
        let id = Date.now();
        const loaded: Note[] = data.notes.map(n => ({
          id: `i${id++}`,
          pitch: n.pitch,
          start: n.start,
          duration: n.duration,
        }));
        handleStop();
        setNotes(loaded);
        setSelectedId(null);
        currentTimeRef.current = 0;
        setCurrentTime(0);
      } catch (e) {
        setError(`Import failed: ${e instanceof Error ? e.message : e}`);
      }
    };
    reader.readAsText(file);
  }, []);

  // Spacebar toggles play / stop
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        if (isPlaying) handleStop();
        else handlePlay();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, notes]);

  return (
    <div className="app">
      <div className="toolbar">
        <h1>Triumphwagen Organ</h1>
        <button onClick={handlePlay} disabled={notes.length === 0}>
          ▶ Play
        </button>
        <button onClick={handleStop} disabled={!isPlaying}>
          ■ Stop
        </button>
        <button onClick={handleExport} disabled={notes.length === 0}>
          Export
        </button>
        <button onClick={() => fileInputRef.current?.click()}>
          Import
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json"
          style={{ display: 'none' }}
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) handleImport(file);
            e.target.value = '';
          }}
        />
        <div className="status">
          {error
            ? `Error: ${error}`
            : ready
            ? `${notes.length} note${notes.length === 1 ? '' : 's'} · click empty grid to add, drag to move, drag right edge to resize, Backspace to delete, Space to play`
            : 'Click anywhere to load samples'}
        </div>
      </div>
      <div className="piano-roll-wrap">
        <PianoRoll
          notes={notes}
          setNotes={setNotes}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          currentTime={currentTime}
          isPlaying={isPlaying}
          onPreviewNote={handlePreview}
          onSeek={handleSeek}
        />
      </div>
    </div>
  );
}
