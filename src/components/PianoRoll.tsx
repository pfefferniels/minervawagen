import { useRef, useEffect } from 'react';
import type { Note } from '../types';

export const ROW_HEIGHT = 22;
export const TOUCH_ROW_HEIGHT = 40;
export const PX_PER_SEC = 100;
export const KEY_WIDTH = 90;
export const TOUCH_KEY_WIDTH = 70;
export const TIMELINE_HEIGHT = 26;
export const TOTAL_DURATION = 30;

export type Pipe = {
  midi: number;
  label: string;
};

// The 12 note tracks of the Minerva wagon organ (Kowar 2014, p. 112)
// Each track controls a pair of pipes: one Holzpfeife + one Zinnpfeife
// (octave doubling), switched together via register stops.
// The samples already capture both registers sounding together.
// Tuning raised from f'' to fis'' (a' ~ 432 Hz).
// Ordered from lowest to highest pitch.
export const PIPES: Pipe[] = [
  { midi: 78, label: "fis''" },
  { midi: 83, label: "h''" },
  { midi: 85, label: "cis'''" },
  { midi: 87, label: "dis'''" },
  { midi: 88, label: "e'''" },
  { midi: 89, label: "f'''" },
  { midi: 90, label: "fis'''" },
  { midi: 92, label: "gis'''" },
  { midi: 93, label: "a'''" },
  { midi: 94, label: "b'''" },
  { midi: 95, label: "h'''" },
  { midi: 97, label: "cis''''" },
];

export const NUM_ROWS = PIPES.length;

const isTouch = () => 'ontouchstart' in window;

const getRowHeight = () => isTouch() ? TOUCH_ROW_HEIGHT : ROW_HEIGHT;
const getKeyWidth = () => isTouch() ? TOUCH_KEY_WIDTH : KEY_WIDTH;
const getGridHeight = () => NUM_ROWS * getRowHeight();
const getGridWidth = () => TOTAL_DURATION * PX_PER_SEC;

const DEFAULT_NOTE_DURATION = 0.25;
const RESIZE_HANDLE_WIDTH = 6;
const TOUCH_RESIZE_HANDLE_WIDTH = 20;

let nextId = 1;
const newId = () => `n${nextId++}`;

type Drag =
  | { kind: 'create'; noteId: string; anchorTime: number }
  | { kind: 'move'; noteId: string; grabTimeOffset: number; grabPitch: number }
  | { kind: 'resize'; noteId: string; anchorTime: number }
  | null;

interface Props {
  notes: Note[];
  setNotes: (updater: (prev: Note[]) => Note[]) => void;
  selectedId: string | null;
  setSelectedId: (id: string | null) => void;
  currentTime: number;
  isPlaying: boolean;
  onPreviewNote: (pipeIndex: number) => void;
  onSeek: (time: number) => void;
}

// Extract clientX/clientY from either mouse or touch event
type PointerXY = { clientX: number; clientY: number };
const getPointer = (e: MouseEvent | TouchEvent): PointerXY | null => {
  if ('touches' in e) {
    if (e.touches.length === 0) return null;
    return { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
  }
  return { clientX: e.clientX, clientY: e.clientY };
};

export function PianoRoll({
  notes, setNotes, selectedId, setSelectedId,
  currentTime, isPlaying, onPreviewNote, onSeek,
}: Props) {
  const gridRef = useRef<HTMLDivElement>(null);
  const rulerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag>(null);

  const rowHeight = getRowHeight();
  const keyWidth = getKeyWidth();
  const gridHeight = getGridHeight();
  const gridWidth = getGridWidth();
  const resizeHandleWidth = isTouch() ? TOUCH_RESIZE_HANDLE_WIDTH : RESIZE_HANDLE_WIDTH;

  // Coordinate helpers using current sizing
  const pipeToY = (pipeIdx: number) => (NUM_ROWS - 1 - pipeIdx) * rowHeight;
  const yToPipe = (y: number) => {
    const row = Math.floor(y / rowHeight);
    return Math.max(0, Math.min(NUM_ROWS - 1, NUM_ROWS - 1 - row));
  };
  const xToTime = (x: number) => Math.max(0, x / PX_PER_SEC);
  const timeToX = (t: number) => t * PX_PER_SEC;

  const getGridXY = (p: PointerXY) => {
    const rect = gridRef.current!.getBoundingClientRect();
    return { x: p.clientX - rect.left, y: p.clientY - rect.top };
  };

  // Shared drag-move logic
  const handleDragMove = (p: PointerXY) => {
    const drag = dragRef.current;
    if (!drag) return;
    const { x, y } = getGridXY(p);
    const t = xToTime(x);
    const pitch = yToPipe(y);

    if (drag.kind === 'create') {
      setNotes(prev =>
        prev.map(n => {
          if (n.id !== drag.noteId) return n;
          const start = Math.min(drag.anchorTime, t);
          const end = Math.max(drag.anchorTime, t);
          return { ...n, start, duration: Math.max(0.02, end - start), pitch };
        })
      );
    } else if (drag.kind === 'move') {
      setNotes(prev =>
        prev.map(n => {
          if (n.id !== drag.noteId) return n;
          return { ...n, start: Math.max(0, t - drag.grabTimeOffset), pitch };
        })
      );
    } else if (drag.kind === 'resize') {
      setNotes(prev =>
        prev.map(n => {
          if (n.id !== drag.noteId) return n;
          return { ...n, duration: Math.max(0.02, t - drag.anchorTime) };
        })
      );
    }
  };

  // Mouse + touch move/end listeners
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      handleDragMove(e);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!dragRef.current) return;
      e.preventDefault(); // prevent scroll while dragging
      const p = getPointer(e);
      if (p) handleDragMove(p);
    };
    const onEnd = () => { dragRef.current = null; };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onEnd);
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onEnd);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, [setNotes, rowHeight]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        if (selectedId) {
          const tag = (e.target as HTMLElement)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          e.preventDefault();
          setNotes(prev => prev.filter(n => n.id !== selectedId));
          setSelectedId(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, setNotes, setSelectedId]);

  // --- Start-drag handlers (shared logic, separate entry points) ---

  const startCreate = (p: PointerXY) => {
    const { x, y } = getGridXY(p);
    const t = xToTime(x);
    const pitch = yToPipe(y);
    const id = newId();
    const note: Note = { id, pitch, start: t, duration: DEFAULT_NOTE_DURATION };
    setNotes(prev => [...prev, note]);
    setSelectedId(id);
    onPreviewNote(pitch);
    dragRef.current = { kind: 'create', noteId: id, anchorTime: t };
  };

  const startNoteInteraction = (p: PointerXY, note: Note, kind: 'move' | 'resize') => {
    setSelectedId(note.id);
    const { x } = getGridXY(p);
    const t = xToTime(x);
    if (kind === 'move') {
      onPreviewNote(note.pitch);
      dragRef.current = {
        kind: 'move', noteId: note.id,
        grabTimeOffset: t - note.start, grabPitch: note.pitch,
      };
    } else {
      dragRef.current = { kind: 'resize', noteId: note.id, anchorTime: note.start };
    }
  };

  // Mouse handlers
  const handleGridMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (e.target !== gridRef.current) return;
    startCreate(e);
  };

  const handleNoteMouseDown = (
    e: React.MouseEvent, note: Note, kind: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    startNoteInteraction(e, note, kind);
  };

  // Touch handlers
  const handleGridTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    // Only create if touching the grid background directly
    if (e.target !== gridRef.current) return;
    e.preventDefault();
    const p = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
    startCreate(p);
  };

  const handleNoteTouchStart = (
    e: React.TouchEvent, note: Note, kind: 'move' | 'resize'
  ) => {
    if (e.touches.length !== 1) return;
    e.stopPropagation();
    e.preventDefault();
    const p = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
    startNoteInteraction(p, note, kind);
  };

  // --- Ruler seek ---
  const handleRulerClick = (clientX: number) => {
    const rect = rulerRef.current!.getBoundingClientRect();
    const x = clientX - rect.left;
    onSeek(xToTime(x));
  };

  // --- Ticks ---
  const ticks: { x: number; level: 'mid' | 'major'; label?: string }[] = [];
  for (let i = 0; i <= TOTAL_DURATION * 2; i++) {
    const t = i / 2;
    const x = timeToX(t);
    const level: 'mid' | 'major' = i % 2 === 0 ? 'major' : 'mid';
    ticks.push({ x, level, label: level === 'major' ? `${t}s` : undefined });
  }

  return (
    <div className="piano-roll">
      <div className="ruler-corner" style={{ width: keyWidth, height: TIMELINE_HEIGHT }} />
      <div
        ref={rulerRef}
        className="time-ruler"
        style={{ width: gridWidth, height: TIMELINE_HEIGHT, position: 'relative', cursor: 'pointer' }}
        onMouseDown={e => handleRulerClick(e.clientX)}
        onTouchStart={e => { e.preventDefault(); handleRulerClick(e.touches[0].clientX); }}
      >
        {ticks.map((tk, i) => (
          <div key={i} style={{
            position: 'absolute', left: tk.x, bottom: 0, width: 1,
            height: tk.level === 'major' ? '100%' : '60%',
            background: tk.level === 'major' ? '#bbb' : '#ddd',
          }} />
        ))}
        {ticks.filter(tk => tk.label).map((tk, i) => (
          <div key={`l${i}`} style={{
            position: 'absolute', left: tk.x + 3, top: 4,
            fontSize: 10, color: '#888',
          }}>
            {tk.label}
          </div>
        ))}
      </div>

      <div className="keyboard" style={{ width: keyWidth, height: gridHeight, position: 'relative' }}>
        {PIPES.slice().reverse().map((pipe, displayRow) => {
          const pipeIdx = NUM_ROWS - 1 - displayRow;
          return (
            <div
              key={pipeIdx}
              className="key"
              style={{
                position: 'absolute',
                top: displayRow * rowHeight,
                left: 0,
                width: keyWidth,
                height: rowHeight,
                background: '#fff',
                color: '#444',
                borderBottom: '1px solid #d8d8d8',
                paddingLeft: 6,
                fontSize: 11,
                lineHeight: `${rowHeight}px`,
              }}
              onMouseDown={e => { e.preventDefault(); onPreviewNote(pipeIdx); }}
              onTouchStart={e => { e.preventDefault(); onPreviewNote(pipeIdx); }}
            >
              {pipe.label}
            </div>
          );
        })}
      </div>

      <div
        ref={gridRef}
        className="grid"
        style={{ width: gridWidth, height: gridHeight, position: 'relative' }}
        onMouseDown={handleGridMouseDown}
        onTouchStart={handleGridTouchStart}
      >
        {/* Row backgrounds */}
        {PIPES.slice().reverse().map((_pipe, displayRow) => {
          const pipeIdx = NUM_ROWS - 1 - displayRow;
          const bg = '#fff';
          return (
            <div key={pipeIdx} style={{
              position: 'absolute', top: displayRow * rowHeight,
              left: 0, width: '100%', height: rowHeight,
              background: bg,
              borderBottom: '1px solid #e8e8e8',
              pointerEvents: 'none',
            }} />
          );
        })}
        {/* Vertical time grid */}
        {ticks.map((tk, i) => (
          <div key={i} style={{
            position: 'absolute', left: tk.x, top: 0, width: 1, height: '100%',
            background: tk.level === 'major' ? '#d0d0d0' : '#e8e8e8',
            pointerEvents: 'none',
          }} />
        ))}
        {/* Alignment guides (dotted vertical lines at note edges) */}
        {notes.map(note => {
          const x = timeToX(note.start);
          const w = Math.max(4, timeToX(note.duration));
          const guideStyle: React.CSSProperties = {
            position: 'absolute', top: 0, width: 0, height: '100%',
            borderLeft: '1px dotted rgba(0,0,0,0.2)',
            pointerEvents: 'none',
          };
          return (
            <div key={`g${note.id}`}>
              <div style={{ ...guideStyle, left: x }} />
              <div style={{ ...guideStyle, left: x + w }} />
            </div>
          );
        })}
        {/* Notes */}
        {notes.map(note => {
          const x = timeToX(note.start);
          const y = pipeToY(note.pitch);
          const w = Math.max(4, timeToX(note.duration));
          const selected = selectedId === note.id;
          return (
            <div
              key={note.id}
              className={`note-block ${selected ? 'selected' : ''}`}
              style={{ left: x, top: y + 1, width: w, height: rowHeight - 2 }}
              onMouseDown={e => handleNoteMouseDown(e, note, 'move')}
              onTouchStart={e => handleNoteTouchStart(e, note, 'move')}
            >
              <div
                className="resize-handle"
                style={{ width: resizeHandleWidth }}
                onMouseDown={e => handleNoteMouseDown(e, note, 'resize')}
                onTouchStart={e => handleNoteTouchStart(e, note, 'resize')}
              />
            </div>
          );
        })}
        {/* Playhead */}
        <div style={{
          position: 'absolute', left: timeToX(currentTime), top: 0,
          width: 2, height: '100%',
          background: isPlaying ? '#e04040' : '#999',
          pointerEvents: 'none',
          boxShadow: isPlaying ? '0 0 4px rgba(224, 64, 64, 0.4)' : 'none',
        }} />
      </div>
    </div>
  );
}
