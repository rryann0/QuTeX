// The circuit editor's parts: the gate list, the editing grid, the selected
// gate's settings, the editor's bar, and the picture TeX made. looks.tsx
// puts them together, docked along the window's foot.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import katex from 'katex';
import * as pdfjs from 'pdfjs-dist';
import { Atom, Check, Minus, Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import {
  boxLabel,
  checkAngle,
  gateByKey,
  gateInfo,
  gates,
  layout,
  op,
  removeOp,
  replaceOp,
  setQubit,
  type Circuit,
  type GateInfo,
  type GateName,
  type Group,
  type Op,
} from './model.ts';
import { useEditorStrict, type Cell } from './state.tsx';

const tex = (s: string) => katex.renderToString(s, { throwOnError: false });
function Tex({ src, className }: { src: string; className?: string }) {
  const html = useMemo(() => tex(src), [src]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ---- Gate list ------------------------------------------------------------

const groups: { id: Group; title: string }[] = [
  { id: 'one', title: 'One qubit' },
  { id: 'angle', title: 'With an angle' },
  { id: 'multi', title: 'Two or more qubits' },
  { id: 'other', title: 'Measure and barrier' },
];

// A gate's face in the list: its box label, or its short name.
function Chip({ g }: { g: GateInfo }) {
  const boxed = g.group === 'one' || g.group === 'angle' || g.name === 'measure';
  return boxed ? <Tex src={g.box ?? g.short} className="ce-chip-tex" /> : <span className="ce-chip-txt">{g.short}</span>;
}

export function GateList() {
  const ed = useEditorStrict();
  const chip = (g: GateInfo) => (
    <button
      key={g.name}
      type="button"
      tabIndex={0}
      className="ce-chip"
      title={`${g.title}${g.key ? ` (key ${g.key.toUpperCase()})` : ''}. Drag onto a wire, or click to put it at the cursor.`}
      aria-label={g.title}
      onPointerDown={(e) => ed.startDrag({ kind: 'new', gate: g.name, ghost: op(g.name, []) }, e)}
      onClick={(e) => {
        // Pointer clicks are handled as a drag that didn't move; this is ↩ or Space.
        if (e.detail === 0) ed.placeAtCursor(g.name);
      }}
    >
      <Chip g={g} />
    </button>
  );
  return (
    <div className="ce-gates" role="toolbar" aria-label="Gates" aria-orientation="vertical">
      {groups.map((gr) => (
        <div key={gr.id} className="ce-group">
          <div className="ce-group-h">{gr.title}</div>
          <div className="ce-group-chips">{gates.filter((g) => g.group === gr.id).map(chip)}</div>
        </div>
      ))}
    </div>
  );
}

// ---- Grid -----------------------------------------------------------------

const LSTICK = 68; // the wire labels
const COL = 54;
const ROW = 50;
const PAD = 10;
const BAR = 18; // room for a barrier between two columns
const SPARE = 2; // empty columns after the last gate, to drop onto

// Box widths, from the label's length: R_y(\pi/4) needs more room than H.
function boxWidth(o: Op): number {
  const g = gateInfo[o.gate];
  if (!g.box) return 30;
  const shown = boxLabel(o)
    .replace(/\\(pi|dagger|theta|phi|lambda|cdot)/g, 'x')
    .replace(/\\sqrt\{X\}/, 'xx')
    .replace(/[_{}^\\ ]/g, '');
  return Math.max(30, 8.6 * shown.length + 12);
}

type Geom = { xs: number[]; ws: number[]; ncols: number; width: number; height: number; barX: Map<number, number> };

function geometry(c: Circuit): Geom {
  const lay = layout(c);
  const total = lay.ncols + SPARE;
  const ws = new Array<number>(total).fill(COL);
  for (const o of c.ops) {
    if (o.gate === 'barrier') continue;
    const k = lay.col.get(o.id)!;
    ws[k] = Math.max(ws[k], boxWidth(o) + 22);
  }
  const xs: number[] = [];
  const barX = new Map<number, number>();
  let x = LSTICK;
  for (let k = 0; k < total; k++) {
    if (lay.barriers.has(k)) {
      barX.set(k, x + BAR / 2);
      x += BAR;
    }
    xs.push(x);
    x += ws[k];
  }
  return { xs, ws, ncols: lay.ncols, width: x, height: PAD * 2 + c.qubits * ROW, barX };
}

const cy = (q: number) => PAD + q * ROW + ROW / 2;

function GateMark({ o, x, sel, ghost, onGrab, onGrabControl }: {
  o: Op;
  x: number;
  sel: boolean;
  ghost: boolean;
  onGrab(e: React.PointerEvent, q: number): void;
  onGrabControl(e: React.PointerEvent, index: number): void;
}) {
  const g = gateInfo[o.gate];
  const cls = `ce-op${sel ? ' sel' : ''}${ghost ? ' ghost' : ''}`;
  const parts: ReactNode[] = [];
  const lo = Math.min(...o.qubits);
  const hi = Math.max(...o.qubits);
  if (hi > lo) parts.push(<div key="line" className="ce-vline" style={{ left: x, top: cy(lo), height: cy(hi) - cy(lo) }} />);
  const targets = o.qubits.slice(g.controls);
  o.qubits.slice(0, g.controls).forEach((q, i) =>
    parts.push(
      <div
        key={`c${i}`}
        className="ce-dot"
        style={{ left: x, top: cy(q) }}
        title="Control. Drag it to another wire."
        onPointerDown={(e) => {
          e.stopPropagation();
          onGrabControl(e, i);
        }}
      />,
    ),
  );
  if (o.gate === 'swap' || o.gate === 'cswap') {
    targets.forEach((q, i) =>
      parts.push(
        <div key={`s${i}`} className="ce-swap" style={{ left: x, top: cy(q) }} onPointerDown={(e) => onGrab(e, q)}>
          <Tex src="\times" />
        </div>,
      ),
    );
  } else {
    const q = targets[0];
    parts.push(
      <div key="box" className="ce-box" style={{ left: x, top: cy(q), minWidth: boxWidth(o) }} onPointerDown={(e) => onGrab(e, q)}>
        <Tex src={boxLabel(o)} />
      </div>,
    );
  }
  return (
    <div className={cls} data-op={o.id} aria-hidden>
      {parts}
    </div>
  );
}

function cellName(cell: Cell, o: Op | undefined) {
  return `Qubit ${cell.q}, column ${cell.col + 1}: ${o ? gateInfo[o.gate].title : 'empty'}`;
}

export function Grid() {
  const ed = useEditorStrict();
  const { circuit, view, ghost, selected, cursor } = ed;
  const host = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const base = useMemo(() => geometry(circuit), [circuit]);
  const geo = useMemo(() => geometry(view), [view]);
  const lay = useMemo(() => layout(view), [view]);

  // Drops are found against the circuit as it was before the drag, so the
  // gates moving aside don't move the place being pointed at.
  useLayoutEffect(() => {
    ed.hitTest.current = (x, y) => {
      const el = host.current;
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const rx = x - r.left;
      const ry = y - r.top;
      if (rx < LSTICK - 24 || ry < -16 || ry > base.height + 16 || x > r.right + 60) return null;
      const q = Math.max(0, Math.min(circuit.qubits - 1, Math.floor((ry - PAD) / ROW)));
      let col = base.ncols;
      for (let k = 0; k < base.ncols; k++) {
        if (rx < base.xs[k] + base.ws[k]) {
          col = k;
          break;
        }
      }
      return { q, col };
    };
  });

  // Keep the cursor in view.
  useEffect(() => {
    const el = host.current?.parentElement;
    if (!el || !focused) return;
    const x = geo.xs[Math.min(cursor.col, geo.xs.length - 1)];
    if (x < el.scrollLeft + LSTICK) el.scrollLeft = x - LSTICK;
    else if (x + COL > el.scrollLeft + el.clientWidth) el.scrollLeft = x + COL * 2 - el.clientWidth;
  }, [cursor, geo, focused]);

  const key = (e: React.KeyboardEvent) => {
    const n = circuit.qubits;
    const ncols = layout(circuit).ncols;
    const move = (q: number, col: number) => {
      e.preventDefault();
      ed.setCursor({ q: Math.max(0, Math.min(n - 1, q)), col: Math.max(0, Math.min(ncols, col)) });
    };
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft') return move(cursor.q, cursor.col - 1);
    if (e.key === 'ArrowRight') return move(cursor.q, cursor.col + 1);
    if (e.key === 'ArrowUp') return move(cursor.q - 1, cursor.col);
    if (e.key === 'ArrowDown') return move(cursor.q + 1, cursor.col);
    if ((e.key === 'Backspace' || e.key === 'Delete') && selected !== null) {
      e.preventDefault();
      ed.apply(removeOp(circuit, selected), null);
      return;
    }
    if (e.key === 'Enter' && selected !== null) {
      e.preventDefault();
      document.querySelector<HTMLElement>('.ce-settings input, .ce-settings select')?.focus();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (selected !== null) ed.select(null);
      else ed.setOpen(false);
      return;
    }
    const g = gateByKey.get(e.key.toLowerCase());
    if (g) {
      e.preventDefault();
      ed.placeAtCursor(g.name);
    }
  };

  const grabOp = (o: Op) => (e: React.PointerEvent, q: number) => {
    e.stopPropagation();
    host.current?.focus();
    ed.startDrag({ kind: 'move', op: o, grabbed: q }, e);
  };
  const grabControl = (o: Op) => (e: React.PointerEvent, index: number) => {
    host.current?.focus();
    ed.startDrag({ kind: 'control', op: o, index }, e);
  };

  const curX = geo.xs[Math.min(cursor.col, geo.xs.length - 1)];
  const curW = geo.ws[Math.min(cursor.col, geo.ws.length - 1)];
  const atCursor = ed.opAt(circuit, cursor);
  return (
    <div className="ce-grid-scroll">
      <div
        ref={host}
        className={`ce-grid${ed.drag?.moved ? ' dragging' : ''}`}
        style={{ width: geo.width + 24, height: geo.height }}
        tabIndex={0}
        role="application"
        aria-roledescription="circuit grid"
        aria-label={`Circuit grid. ${cellName(cursor, atCursor)}. Arrow keys move, a gate's letter places it, Delete removes.`}
        onKeyDown={key}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPointerDown={(e) => {
          const cell = ed.hitTest.current?.(e.clientX, e.clientY);
          if (cell) ed.setCursor({ q: cell.q, col: Math.min(cell.col, layout(circuit).ncols) });
        }}
      >
        {Array.from({ length: view.qubits }, (_, q) => (
          <div key={q} className="ce-wire-row">
            <div className="ce-lstick" style={{ top: cy(q) }}>
              <span className="ce-qname">q{q}</span>
              <Tex src="\ket{0}" />
            </div>
            <div className="ce-wire" style={{ top: cy(q), left: LSTICK - 6, width: geo.width - LSTICK + 18 }} />
          </div>
        ))}
        {[...geo.barX].map(([k, x]) => {
          const b = view.ops.find((o) => o.gate === 'barrier' && lay.col.get(o.id) === k)!;
          return (
            <div
              key={`b${k}`}
              className={`ce-barrier${selected === b.id ? ' sel' : ''}${ghost === b.id ? ' ghost' : ''}`}
              style={{ left: x, top: PAD - 4, height: view.qubits * ROW + 8 }}
              title="Barrier: gates after it start in a new column."
              onPointerDown={(e) => grabOp(b)(e, 0)}
            />
          );
        })}
        {view.ops.map((o) => {
          if (o.gate === 'barrier') return null;
          const k = lay.col.get(o.id)!;
          return (
            <GateMark
              key={o.id}
              o={o}
              x={geo.xs[k] + geo.ws[k] / 2}
              sel={selected === o.id && ghost !== o.id}
              ghost={ghost === o.id}
              onGrab={grabOp(o)}
              onGrabControl={grabControl(o)}
            />
          );
        })}
        {focused && !ed.drag?.moved && !atCursor && (
          <div className="ce-cursor" style={{ left: curX + 3, top: PAD + cursor.q * ROW + 3, width: curW - 6, height: ROW - 6 }} />
        )}
      </div>
    </div>
  );
}

// The gate being dragged, under the pointer.
export function DragFloat() {
  const ed = useEditorStrict();
  const d = ed.drag;
  if (!d?.moved || d.kind !== 'new' || d.cell) return null;
  return (
    <div className="ce-float" style={{ left: d.x, top: d.y }} aria-hidden>
      <Chip g={gateInfo[d.gate]} />
    </div>
  );
}

// ---- Selected gate ---------------------------------------------------------

function roles(g: GateInfo): string[] {
  switch (g.name) {
    case 'cx':
    case 'cz':
      return ['Control', 'Target'];
    case 'ccx':
      return ['Control', 'Control', 'Target'];
    case 'swap':
      return ['Swaps', 'With'];
    case 'cswap':
      return ['Control', 'Swaps', 'With'];
    default:
      return ['Qubit'];
  }
}

function AngleField({ o, index, label }: { o: Op; index: number; label: string }) {
  const ed = useEditorStrict();
  const [text, setText] = useState(o.params[index]);
  const [shown, setShown] = useState(o.params[index]);
  if (shown !== o.params[index]) {
    // The gate changed from elsewhere (undo, another gate selected).
    setShown(o.params[index]);
    setText(o.params[index]);
  }
  const problem = checkAngle(text);
  const commit = () => {
    if (problem || text === o.params[index]) return;
    const params = [...o.params];
    params[index] = text.trim();
    ed.apply(replaceOp(ed.circuit, { ...o, params }));
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        value={text}
        spellCheck={false}
        aria-invalid={!!problem}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setText(o.params[index]);
            document.querySelector<HTMLElement>('.ce-grid')?.focus();
          }
        }}
      />
      {problem && <em className="ce-problem">{problem}</em>}
    </label>
  );
}

export function GateSettings() {
  const ed = useEditorStrict();
  const o = ed.circuit.ops.find((x) => x.id === ed.selected);
  if (!o)
    return (
      <div className="ce-settings">
        <div className="ce-set-h">No gate selected</div>
        <p className="ce-hint">
          Drag a gate from the list onto a wire. It slides left as far as its wires are free, as the figure draws it.
          Click a gate to change it; drag a control dot to another wire.
        </p>
        <p className="ce-hint">
          Keys: arrows move, <kbd>H</kbd> <kbd>X</kbd> <kbd>Y</kbd> <kbd>Z</kbd> <kbd>S</kbd> <kbd>T</kbd> <kbd>M</kbd> place a gate,{' '}
          <kbd>C</kbd> a CNOT, <kbd>⌫</kbd> removes, <kbd>⌘Z</kbd> undoes.
        </p>
      </div>
    );
  const g = gateInfo[o.gate];
  const names = roles(g);
  return (
    <div className="ce-settings">
      <div className="ce-set-h">
        <span className="ce-chip static">
          <Chip g={g} />
        </span>
        {g.title}
      </div>
      {o.gate !== 'barrier' && (
        <div className="ce-set-fields">
          {o.qubits.map((q, i) => (
            <label className="field" key={i}>
              <span>{names[i]}</span>
              <select
                value={q}
                onChange={(e) => ed.apply(replaceOp(ed.circuit, setQubit(o, i, Number(e.target.value))), o.id)}
              >
                {Array.from({ length: ed.circuit.qubits }, (_, k) => (
                  <option key={k} value={k}>
                    q{k}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {g.params.map((p, i) => (
            <AngleField key={`${o.id}-${i}`} o={o} index={i} label={p} />
          ))}
        </div>
      )}
      {g.params.length > 0 && <p className="ce-hint">Write pi for π, as in pi/2 or 3*pi/4. Plain numbers are radians.</p>}
      {o.gate === 'barrier' && <p className="ce-hint">Gates after a barrier start in a new column. The figure doesn’t draw it.</p>}
      <div>
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => ed.apply(removeOp(ed.circuit, o.id), null)}>
          <Trash2 size={14} aria-hidden /> Remove gate
        </button>
      </div>
    </div>
  );
}

// ---- The editor's bar -----------------------------------------------------

export function EditorBar({ figureNumber }: { figureNumber: string }) {
  const ed = useEditorStrict();
  const n = ed.circuit.qubits;
  const lastUsed = ed.circuit.ops.some((o) => o.gate !== 'barrier' && o.qubits.includes(n - 1));
  const fig = ed.figure;
  const setQubits = (k: number) => ed.apply({ ...ed.circuit, qubits: k });
  return (
    <div className="ce-bar">
      <Atom size={16} aria-hidden />
      <span className="pane-title">Circuit</span>
      <span className="muted">Figure {figureNumber}</span>
      <span className="ce-sep" />
      <span className="muted">Qubits</span>
      <button
        type="button"
        tabIndex={0}
        className="icon-btn"
        aria-label="One qubit fewer"
        title={lastUsed ? `Remove the gates on q${n - 1} first` : 'One qubit fewer'}
        disabled={n <= 1 || lastUsed}
        onClick={() => setQubits(n - 1)}
      >
        <Minus size={14} />
      </button>
      <span className="ce-count">{n}</span>
      <button type="button" tabIndex={0} className="icon-btn" aria-label="One qubit more" title="One qubit more" onClick={() => setQubits(n + 1)}>
        <Plus size={14} />
      </button>
      <span className="ce-sep" />
      <button type="button" tabIndex={0} className="icon-btn" aria-label="Undo" title="Undo (⌘Z)" disabled={!ed.canUndo} onClick={ed.undo}>
        <Undo2 size={15} />
      </button>
      <button type="button" tabIndex={0} className="icon-btn" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!ed.canRedo} onClick={ed.redo}>
        <Redo2 size={15} />
      </button>
      <div className="spacer" />
      {ed.problem ? (
        <span className="ce-note bad">{ed.problem}</span>
      ) : (
        <span className="ce-note">
          {fig.error ?? (fig.busy ? 'Compiling the picture…' : fig.ms !== null ? `Picture compiled by TeX in ${(fig.ms / 1000).toFixed(2)} s` : '')}
        </span>
      )}
      <button type="button" tabIndex={0} className="text-btn primary" onClick={() => ed.setOpen(false)}>
        <Check size={14} aria-hidden /> Done
      </button>
    </div>
  );
}

// Undo and redo inside the editor, wherever the focus is in it (but not in a
// text field, which keeps its own).
export function useEditorKeys() {
  const ed = useEditorStrict();
  return (e: React.KeyboardEvent) => {
    if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    e.preventDefault();
    if (e.shiftKey) ed.redo();
    else ed.undo();
  };
}

// ---- The picture ----------------------------------------------------------

// pdf.js draws the PDF TeX made into a canvas off screen, then copies it in,
// so the old picture stays up until the new one is ready.
export function LiveFigure({ maxWidth, label }: { maxWidth: number; label: string }) {
  const { figure } = useEditorStrict();
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const bytes = figure.pdf;
    if (!bytes) return;
    let cancelled = false;
    if (ref.current) ref.current.dataset.rendered = 'pending';
    const task = pdfjs.getDocument({ data: bytes.slice() });
    (async () => {
      const doc = await task.promise;
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      // About the size it has on the page next to 17 px text (11 pt in the PDF).
      const w = Math.min(maxWidth, base.width * 1.5);
      const h = (base.height * w) / base.width;
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (w / base.width) * dpr });
      const off = document.createElement('canvas');
      off.width = Math.round(viewport.width);
      off.height = Math.round(viewport.height);
      await page.render({ canvas: off, viewport }).promise;
      const canvas = ref.current;
      if (cancelled || !canvas) return;
      canvas.width = off.width;
      canvas.height = off.height;
      canvas.getContext('2d')!.drawImage(off, 0, 0);
      setSize({ w, h });
      canvas.dataset.rendered = 'yes';
    })();
    return () => {
      cancelled = true;
      task.destroy();
    };
  }, [figure.pdf, maxWidth]);
  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={label}
      className="pdf-page ce-figure"
      data-busy={figure.busy ? 'yes' : 'no'}
      style={size ? { width: size.w, height: size.h } : { width: maxWidth, height: 60 }}
    />
  );
}

export type { GateName };
