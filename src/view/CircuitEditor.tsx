// The circuit editor (docs/SPEC.md, "Circuit"): round 1's look C, docked
// along the window's foot across its whole width (his pick of 2026-12-05;
// the approved mockup's code is in mockups/src/circuit/). Its bar, the gate
// list, the editing grid and the selected gate's settings. Each change is
// written into the circuit block's OpenQASM at once, as one undo step of the
// document, so the block's picture, Three panes' fields and the file follow
// it; the editor's undo and redo are the document's.
//
// The grid is interface, not a figure: wires are lines and gates labeled
// boxes. The figure itself is TeX's, in the block above.

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { redoDepth, undoDepth } from '@tiptap/pm/history';
import { Atom, Check, Minus, Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import katex from 'katex';
import { layout, span } from '../circuit/model.ts';
import type { Circuit, Op } from '../circuit/model.ts';
import { readQasm } from '../circuit/qasm.ts';
import { toQasm } from '../circuit/write.ts';
import {
  GATES,
  GROUPS,
  angleNames,
  angleProblem,
  angleText,
  boxWidth,
  defaultQubits,
  gateByKey,
  gateTitle,
  insertAt,
  isDefined,
  lastWireUsed,
  listGate,
  newOp,
  opAt,
  parts,
  removeOp,
  replaceOp,
  roles,
  setQubit,
  setQubitCount,
  shiftQubits,
  withQubits,
} from '../circuit/edit.ts';
import type { Cell, ListGate } from '../circuit/edit.ts';
import { standaloneTex } from '../latex/circuit.ts';
import type { Picture } from '../circuit/picture.ts';
import { changeCircuit, circuitAt } from '../editor/circuits.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { OutcomesColumn } from './OutcomesColumn.tsx';
import { useNarrow } from './useNarrow.ts';

const REDRAW_AFTER_MS = 350; // as the block's picture: once a changed circuit has been still this long
const NOTE_MS = 4000; // a note on why a gate couldn't go somewhere
const KEPT_UNDER_S = 0.15; // a picture back sooner than this came from the cache, not from TeX
// Below this window width the selected gate and the Outcomes share one column
// with two tabs (his pick of 2026-12-06): four columns left the wires no room.
const NARROW_DOCK = 1100;

function Tex({ src, className }: { src: string; className?: string }) {
  const html = useMemo(() => katex.renderToString(src, { throwOnError: false }), [src]);
  return <span className={className} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ---- The editor's state ----------------------------------------------------------

type DragKind = { kind: 'new'; gate: ListGate; ghost: Op } | { kind: 'move'; op: Op; grabbed: number } | { kind: 'control'; op: Op; index: number };
type Drag = DragKind & { x: number; y: number; x0: number; y0: number; moved: boolean; cell: Cell | null };

// The circuit as the editor holds it: read from the block's OpenQASM, or as
// the editor last wrote it (the same gates, so a selected gate stays
// selected). `id`: the block it belongs to.
type Held = { id: string; qasm: string; circuit: Circuit | null; error: string | null };

function hold(id: string, qasm: string): Held {
  const r = readQasm(qasm);
  return 'error' in r ? { id, qasm, circuit: null, error: r.error } : { id, qasm, circuit: r.circuit, error: null };
}

// What the circuit would be if the drag ended at `cell`, and the gate moved,
// or why it can't go there.
function dropResult(c: Circuit, d: DragKind, cell: Cell): { view: Circuit; id: number } | string {
  if (d.kind === 'new') {
    const qubits = defaultQubits(d.gate, cell.q, c.qubits);
    if (typeof qubits === 'string') return qubits;
    return { view: insertAt(c, { ...d.ghost, qubits }, cell.col), id: d.ghost.id };
  }
  if (d.kind === 'move') {
    const qubits = shiftQubits(d.op, d.grabbed, cell.q, c.qubits);
    if (!qubits) return `${gateTitle(d.op.gate)} doesn’t fit there.`;
    return { view: insertAt(removeOp(c, d.op.id), withQubits(d.op, qubits), cell.col), id: d.op.id };
  }
  return { view: replaceOp(c, setQubit(d.op, d.index, cell.q)), id: d.op.id };
}

// The circuit's picture, as the block shows it: TeX's time for it, or why it
// failed. The same picture the block asks for, so nothing is compiled twice.
function usePictureNote(qasm: string): string {
  const ctx = useContext(CircuitContext);
  const tex = useMemo(() => {
    try {
      return standaloneTex(qasm);
    } catch {
      return null;
    }
  }, [qasm]);
  const [shown, setShown] = useState<{ tex: string; picture: Picture } | null>(null);
  useEffect(() => {
    if (!ctx || tex === null) return;
    let live = true;
    const t = setTimeout(() => void ctx.pictures.get(tex).then((picture) => live && setShown({ tex, picture })), REDRAW_AFTER_MS);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [tex, ctx]);
  if (!shown || shown.tex !== tex) return 'Compiling the picture…';
  if ('error' in shown.picture) return `TeX couldn’t draw this circuit: ${shown.picture.error}`;
  // A picture kept on disk from an earlier compile comes back in
  // milliseconds; TeX itself takes 0.4 s or more on this Mac.
  if (shown.picture.seconds < KEPT_UNDER_S) return 'Picture kept from an earlier compile by TeX';
  return `Picture compiled by TeX in ${shown.picture.seconds.toFixed(2)} s`;
}

// ---- The gate list -------------------------------------------------------------------

// A gate's face: its box label as TeX would set it, or its short name.
function Face({ g }: { g: ListGate }) {
  const boxed = g.group === 'one' || g.group === 'angle' || g.gate === 'measure';
  return boxed ? <Tex src={g.box ?? g.short} className="ce-chip-tex" /> : <span className="ce-chip-txt">{g.short}</span>;
}

// One Tab stop; the arrow keys move through the gates, ↩ or Space puts the
// one focused at the grid's cursor.
function GateList({ onPress, onPlace }: { onPress: (g: ListGate, e: React.PointerEvent) => void; onPlace: (g: ListGate) => void }) {
  const [active, setActive] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const go = (i: number) => {
    const k = Math.max(0, Math.min(GATES.length - 1, i));
    setActive(k);
    buttons.current[k]?.focus();
  };
  const keys = (e: React.KeyboardEvent) => {
    const next: Record<string, number> = { ArrowRight: active + 1, ArrowDown: active + 1, ArrowLeft: active - 1, ArrowUp: active - 1, Home: 0, End: GATES.length - 1 };
    if (e.key in next && !e.metaKey && !e.altKey && !e.ctrlKey) {
      e.preventDefault();
      go(next[e.key]);
    }
  };
  return (
    <div className="ce-gates" role="toolbar" aria-label="Gates" aria-orientation="vertical" onKeyDown={keys}>
      {GROUPS.map((group) => (
        <div key={group.id} className="ce-group" role="group" aria-label={group.title}>
          <div className="ce-group-h" aria-hidden>
            {group.title}
          </div>
          <div className="ce-group-chips">
            {GATES.map((g, i) =>
              g.group !== group.id ? null : (
                <button
                  key={g.gate}
                  ref={(el) => void (buttons.current[i] = el)}
                  type="button"
                  tabIndex={i === active ? 0 : -1}
                  className="ce-chip"
                  data-gate={g.gate}
                  title={`${g.title}${g.key ? ` (key ${g.key.toUpperCase()})` : ''}. Drag onto a wire, or click to put it at the cursor.`}
                  aria-label={g.title}
                  onFocus={() => setActive(i)}
                  onPointerDown={(e) => onPress(g, e)}
                  onClick={(e) => {
                    // A click with the pointer is a press that didn't drag (onPress); this is ↩ or Space.
                    if (e.detail === 0) onPlace(g);
                  }}
                >
                  <Face g={g} />
                </button>
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- The grid -----------------------------------------------------------------------

const LSTICK = 68; // the wire names
const COL = 54;
const ROW = 50;
const PAD = 10;
const BAR = 18; // room for a barrier between two columns
const SPARE = 2; // empty columns after the last gate, to drop onto
const BOX_H = 30;

const cy = (q: number) => PAD + q * ROW + ROW / 2;

type Geom = { xs: number[]; ws: number[]; ncols: number; width: number; height: number; barX: Map<number, number> };

function geometry(c: Circuit): Geom {
  const lay = layout(c);
  const total = lay.ncols + SPARE;
  const ws = new Array<number>(total).fill(COL);
  const barCols = new Set<number>();
  for (const o of c.ops) {
    const k = lay.col.get(o.id)!;
    if (o.gate === 'barrier') barCols.add(k);
    else {
      const box = parts(o).box;
      if (box) ws[k] = Math.max(ws[k], boxWidth(box.label) + 22);
    }
  }
  const xs: number[] = [];
  const barX = new Map<number, number>();
  let x = LSTICK;
  for (let k = 0; k < total; k++) {
    if (barCols.has(k)) {
      barX.set(k, x + BAR / 2);
      x += BAR;
    }
    xs.push(x);
    x += ws[k];
  }
  return { xs, ws, ncols: lay.ncols, width: x, height: PAD * 2 + c.qubits * ROW, barX };
}

function GateMark(props: {
  o: Op;
  x: number;
  sel: boolean;
  ghost: boolean;
  onGrab: (e: React.PointerEvent, q: number) => void;
  onGrabControl: (e: React.PointerEvent, index: number) => void;
}) {
  const { o, x } = props;
  const p = parts(o);
  const wires = [...p.controls, ...(p.swap ?? []), ...(p.box ? [p.box.lo, p.box.hi] : [])];
  const lo = Math.min(...wires);
  const hi = Math.max(...wires);
  const marks: ReactNode[] = [];
  if (hi > lo && !(p.box && p.box.lo === lo && p.box.hi === hi))
    marks.push(<div key="line" className="ce-vline" style={{ left: x, top: cy(lo), height: cy(hi) - cy(lo) }} />);
  p.controls.forEach((q, i) =>
    marks.push(
      <div
        key={`c${i}`}
        className="ce-dot"
        style={{ left: x, top: cy(q) }}
        title="Control. Drag it to another wire."
        onPointerDown={(e) => {
          e.stopPropagation();
          props.onGrabControl(e, i);
        }}
      />,
    ),
  );
  for (const [i, q] of (p.swap ?? []).entries())
    marks.push(
      <div key={`s${i}`} className="ce-swap" style={{ left: x, top: cy(q) }} onPointerDown={(e) => props.onGrab(e, q)}>
        <Tex src="\times" />
      </div>,
    );
  if (p.box) {
    const { lo: top, hi: bottom, label } = p.box;
    const tall = bottom > top;
    marks.push(
      <div
        key="box"
        className={tall ? 'ce-box tall' : 'ce-box'}
        style={
          tall
            ? { left: x, top: cy(top) - BOX_H / 2, height: cy(bottom) - cy(top) + BOX_H, minWidth: boxWidth(label) }
            : { left: x, top: cy(top), minWidth: boxWidth(label) }
        }
        onPointerDown={(e) => {
          // A box across wires is grabbed by the wire under the pointer.
          const box = e.currentTarget.getBoundingClientRect();
          const q = tall ? Math.max(top, Math.min(bottom, top + Math.floor((e.clientY - box.top) / ROW))) : top;
          props.onGrab(e, q);
        }}
      >
        <Tex src={label} />
      </div>,
    );
  }
  return (
    <div className={`ce-op${props.sel ? ' sel' : ''}${props.ghost ? ' ghost' : ''}`} data-op={o.gate} aria-hidden>
      {marks}
    </div>
  );
}

const cellName = (cell: Cell, o: Op | undefined) => `Qubit ${cell.q}, column ${cell.col + 1}: ${o ? gateTitle(o.gate) : 'empty'}`;

// ---- Selected gate's settings ----------------------------------------------------

function AngleField({ o, index, label, onChange, onDone }: { o: Op; index: number; label: string; onChange: (o: Op) => void; onDone: () => void }) {
  const value = o.params[index];
  const [text, setText] = useState(value);
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    // The gate changed elsewhere (undo, another gate selected).
    setShown(value);
    setText(value);
  }
  const problem = angleProblem(text);
  const commit = () => {
    const next = angleText(text);
    if (problem || next === value) return;
    const params = [...o.params];
    params[index] = next;
    onChange({ ...o, params });
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        type="text"
        name={`angle-${index}`}
        value={text}
        spellCheck={false}
        aria-invalid={problem ? true : undefined}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            setText(value);
            onDone();
          }
        }}
      />
      {problem && <span className="field-problem">{problem}</span>}
    </label>
  );
}

function GateSettings(props: { circuit: Circuit; selected: number | null; onChange: (o: Op) => void; onRemove: (id: number) => void; onDone: () => void }) {
  const o = props.circuit.ops.find((x) => x.id === props.selected);
  if (!o)
    return (
      <div className="ce-settings ce-gate-set" aria-label="Selected gate">
        <div className="ce-set-h">No gate selected</div>
        <p className="ce-hint">
          Drag a gate from the list onto a wire. It slides left as far as its wires are free, as the figure draws it. Click a gate to change it; drag a
          control dot to another wire.
        </p>
        <p className="ce-hint">
          Keys: arrows move, <kbd>H</kbd> <kbd>X</kbd> <kbd>Y</kbd> <kbd>Z</kbd> <kbd>S</kbd> <kbd>T</kbd> <kbd>M</kbd> place a gate, <kbd>C</kbd> a CNOT,{' '}
          <kbd>⌫</kbd> removes, <kbd>⌘Z</kbd> undoes, <kbd>Esc</kbd> closes.
        </p>
      </div>
    );
  const g = listGate.get(o.gate);
  const names = roles(o);
  const angles = angleNames(o);
  return (
    <div className="ce-settings ce-gate-set" aria-label="Selected gate">
      <div className="ce-set-h">
        <span className="ce-chip static">{g ? <Face g={g} /> : <span className="ce-chip-txt mono">{o.gate}</span>}</span>
        {gateTitle(o.gate)}
      </div>
      {o.gate !== 'barrier' && (
        <div className="ce-set-fields">
          {o.qubits.map((q, i) => (
            <label className="field" key={i}>
              <span>{names[i]}</span>
              <select name={`qubit-${i}`} value={q} onChange={(e) => props.onChange(setQubit(o, i, Number(e.target.value)))}>
                {Array.from({ length: props.circuit.qubits }, (_, k) => (
                  <option key={k} value={k}>
                    q{k}
                  </option>
                ))}
              </select>
            </label>
          ))}
          {o.params.map((_, i) => (
            <AngleField key={`${o.id}-${i}`} o={o} index={i} label={angles[i]} onChange={props.onChange} onDone={props.onDone} />
          ))}
        </div>
      )}
      {o.params.length > 0 && <p className="ce-hint">Write pi for π, as in pi/2 or 3*pi/4. Plain numbers are radians.</p>}
      {o.gate === 'barrier' && <p className="ce-hint">Gates after a barrier start in a new column. The figure doesn’t draw it.</p>}
      {!g && isDefined(props.circuit, o.gate) && <p className="ce-hint">Defined in the circuit’s OpenQASM. The figure draws it as a box with its name.</p>}
      <div>
        <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => props.onRemove(o.id)}>
          <Trash2 size={14} aria-hidden /> Remove gate
        </button>
      </div>
    </div>
  );
}

// ---- The editor ---------------------------------------------------------------------

export function CircuitEditor(props: {
  editor: Editor;
  id: string; // the circuit block being edited
  figure: string; // its number, "1"
  focus: number; // a new number puts the keyboard in the grid
  onClose: () => void;
}) {
  const { editor, id, onClose } = props;
  const qasm = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = e && circuitAt(e.state, id);
      return at?.node.type.name === 'circuit' ? String(at.node.attrs.qasm) : null;
    },
  });
  const history = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? `${undoDepth(e.state) > 0 ? 'u' : ''}${redoDepth(e.state) > 0 ? 'r' : ''}` : ''),
  });

  // The circuit, read again when the block's OpenQASM changes from elsewhere
  // (undo, the OpenQASM field, another circuit selected); then no gate is
  // selected. What the editor wrote itself it keeps as it holds it.
  const [held, setHeld] = useState<Held>(() => hold(id, qasm ?? ''));
  const [written, setWritten] = useState<Held | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  // In a narrow window, which tab the right-hand column shows; selecting a
  // gate shows Gate.
  const narrow = useNarrow(NARROW_DOCK);
  const [side, setSide] = useState<'gate' | 'outcomes'>('gate');
  const [sideFor, setSideFor] = useState(selected);
  if (sideFor !== selected) {
    setSideFor(selected);
    if (selected !== null) setSide('gate');
  }
  const [cursor, setCursorState] = useState<Cell>({ q: 0, col: 0 });
  if (qasm !== null && (held.id !== id || held.qasm !== qasm)) {
    const mine = written && written.id === id && written.qasm === qasm ? written : null;
    setHeld(mine ?? hold(id, qasm));
    if (!mine) {
      setSelected(null);
      if (held.id !== id) setCursorState({ q: 0, col: 0 });
    }
  }
  const circuit = held.circuit;

  const [drag, setDrag] = useState<Drag | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), NOTE_MS);
    return () => clearTimeout(t);
  }, [note]);

  // The block is gone (deleted, or undone away): the editor closes.
  useEffect(() => {
    if (qasm === null) onClose();
  }, [qasm, onClose]);

  const grid = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLElement>(null);
  const hitTest = useRef<((x: number, y: number) => Cell | null) | null>(null);
  const now = useRef(circuit);
  const cursorNow = useRef(cursor);
  useLayoutEffect(() => {
    now.current = circuit;
    cursorNow.current = cursor;
  });

  // Asked to (opened from a button, a new circuit): the keyboard goes to the grid.
  useEffect(() => {
    if (props.focus) grid.current?.focus({ preventScroll: true });
  }, [props.focus]);

  // Selects a gate and puts the cursor on it, in the circuit given.
  const focusOp = useCallback((c: Circuit, opId: number) => {
    setSelected(opId);
    const o = c.ops.find((x) => x.id === opId);
    if (o && o.gate !== 'barrier') setCursorState({ q: o.qubits[o.qubits.length - 1], col: layout(c).col.get(opId)! });
  }, []);

  // A change: into the block at once, as one undo step.
  const apply = useCallback(
    (c: Circuit, sel?: number | null) => {
      const text = toQasm(c);
      const next: Held = { id, qasm: text, circuit: c, error: null };
      now.current = c;
      setWritten(next);
      setHeld(next);
      if (sel === null) setSelected(null);
      else if (sel !== undefined) focusOp(c, sel);
      changeCircuit(editor.view, id, { qasm: text }, true);
    },
    [editor, id, focusOp],
  );
  const undo = useCallback(() => void editor.commands.undo(), [editor]);
  const redo = useCallback(() => void editor.commands.redo(), [editor]);

  const select = useCallback((opId: number | null) => (opId === null ? setSelected(null) : now.current && focusOp(now.current, opId)), [focusOp]);
  const setCursor = useCallback((cell: Cell) => {
    setCursorState(cell);
    setSelected(now.current ? (opAt(now.current, cell)?.id ?? null) : null);
  }, []);

  // A gate put at the cursor (its key, a click on it in the list, or ↩ on it
  // there). The cursor then steps past it, as a text cursor does, so typing
  // H H X puts three gates in a row.
  const placeAtCursor = useCallback(
    (g: ListGate) => {
      const c = now.current;
      if (!c) return;
      const at = cursorNow.current;
      const r = dropResult(c, { kind: 'new', gate: g, ghost: newOp(g, []) }, at);
      if (typeof r === 'string') return setNote(r);
      apply(r.view, null);
      setCursorState({ q: at.q, col: layout(r.view).col.get(r.id)! + 1 });
    },
    [apply],
  );

  // Dragging: the pointer is followed on the whole page, so a gate can be
  // dragged from the list across to the grid. Esc drops nothing.
  const startDrag = useCallback(
    (d: DragKind, e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const start: Drag = { ...d, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, moved: false, cell: null };
      setDrag(start);
      let cur = start;
      const move = (ev: PointerEvent) => {
        const moved = cur.moved || Math.hypot(ev.clientX - cur.x0, ev.clientY - cur.y0) > 4;
        cur = { ...cur, x: ev.clientX, y: ev.clientY, moved, cell: hitTest.current?.(ev.clientX, ev.clientY) ?? null };
        setDrag(cur);
      };
      const end = (ev: PointerEvent | null) => {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        document.removeEventListener('keydown', key, true);
        setDrag(null);
        if (!ev) return;
        if (!cur.moved) {
          // A press without a drag: a gate in the list goes to the cursor; a
          // gate in the grid is selected.
          if (cur.kind === 'new') placeAtCursor(cur.gate);
          else select(cur.op.id);
          return;
        }
        const cell = hitTest.current?.(ev.clientX, ev.clientY);
        const c = now.current;
        if (!cell || !c) return;
        const r = dropResult(c, cur, cell);
        if (typeof r === 'string') return setNote(r);
        apply(r.view, r.id);
      };
      const up = (ev: PointerEvent) => end(ev);
      const key = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        ev.preventDefault();
        ev.stopPropagation();
        end(null);
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.addEventListener('keydown', key, true);
    },
    [apply, placeAtCursor, select],
  );

  const pictureNote = usePictureNote(qasm ?? held.qasm);
  if (qasm === null) return null;

  // While a gate is dragged, the grid draws what the drop would give, so
  // gates move aside as it goes.
  let view = circuit;
  let ghost: number | null = null;
  let problem = note;
  if (circuit && drag?.moved && drag.cell) {
    const r = dropResult(circuit, drag, drag.cell);
    if (typeof r === 'string') problem = r;
    else {
      view = r.view;
      ghost = r.id;
    }
  }

  const n = circuit?.qubits ?? 0;
  const toGrid = () => grid.current?.focus();
  // The keyboard came into the editor from the document. The page's text
  // selection stays where the document had it, and once the figure changes
  // under it, WebKit draws it as a blue band over the caption, which the
  // document doesn't redraw while it isn't focused. It goes; the document
  // puts its selection back when it is focused again.
  const letGoOfPage = () => {
    const sel = document.getSelection();
    if (sel?.anchorNode && editor.view.dom.contains(sel.anchorNode)) sel.removeAllRanges();
  };
  // Keys anywhere in the editor: undo and redo (a text field keeps its own),
  // and Esc, which leaves a field for the grid, deselects, then closes.
  const keys = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const field = t.tagName === 'INPUT' || t.tagName === 'SELECT';
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && t.tagName !== 'INPUT') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    e.preventDefault();
    if (field) toGrid();
    else if (selected !== null) setSelected(null);
    else onClose();
  };

  // The selected gate's settings: beside the Outcomes, or in a tab with them.
  const gateColumn = circuit && (
    <GateSettings
      circuit={circuit}
      selected={selected}
      onChange={(o) => apply(replaceOp(circuit, o), o.id)}
      onRemove={(opId) => {
        apply(removeOp(circuit, opId), null);
        toGrid();
      }}
      onDone={toGrid}
    />
  );
  return (
    <section className="ce ce-dock" aria-label="Circuit editor" ref={dock} onKeyDown={keys} onFocus={letGoOfPage}>
      <div className="ce-bar">
        <Atom size={16} aria-hidden />
        <span className="pane-title">Circuit</span>
        {props.figure && <span className="muted">Figure {props.figure}</span>}
        <span className="ce-sep" />
        <span className="muted" id="ce-qubits">
          Qubits
        </span>
        <button
          type="button"
          tabIndex={0}
          className="icon-btn"
          aria-label="One qubit fewer"
          title={circuit && lastWireUsed(circuit) ? `Remove the gates on q${n - 1} first` : 'One qubit fewer'}
          disabled={!circuit || n <= 1 || lastWireUsed(circuit)}
          onClick={() => circuit && apply(setQubitCount(circuit, n - 1))}
        >
          <Minus size={14} />
        </button>
        <span className="ce-count" aria-labelledby="ce-qubits">
          {n}
        </span>
        <button type="button" tabIndex={0} className="icon-btn" aria-label="One qubit more" title="One qubit more" disabled={!circuit} onClick={() => circuit && apply(setQubitCount(circuit, n + 1))}>
          <Plus size={14} />
        </button>
        <span className="ce-sep" />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Undo" title="Undo (⌘Z)" disabled={!history.includes('u')} onClick={undo}>
          <Undo2 size={15} />
        </button>
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Redo" title="Redo (⇧⌘Z)" disabled={!history.includes('r')} onClick={redo}>
          <Redo2 size={15} />
        </button>
        <div className="spacer" />
        <span className={problem ? 'ce-note bad' : 'ce-note'} role="status">
          {problem ?? pictureNote}
        </span>
        <button type="button" tabIndex={0} className="text-btn primary" onClick={onClose}>
          <Check size={14} aria-hidden /> Done
        </button>
      </div>
      {circuit && view ? (
        <div className="ce-body">
          <GateList onPress={(g, e) => startDrag({ kind: 'new', gate: g, ghost: newOp(g, []) }, e)} onPlace={placeAtCursor} />
          <Grid
            circuit={circuit}
            view={view}
            ghost={ghost}
            selected={selected}
            cursor={cursor}
            dragging={!!drag?.moved}
            gridRef={grid}
            hitTestRef={hitTest}
            setCursor={setCursor}
            onKey={(e) => {
              const ncols = layout(circuit).ncols;
              const move = (q: number, col: number) => {
                e.preventDefault();
                setCursor({ q: Math.max(0, Math.min(n - 1, q)), col: Math.max(0, Math.min(ncols, col)) });
              };
              if (e.metaKey || e.ctrlKey || e.altKey) return;
              if (e.key === 'ArrowLeft') return move(cursor.q, cursor.col - 1);
              if (e.key === 'ArrowRight') return move(cursor.q, cursor.col + 1);
              if (e.key === 'ArrowUp') return move(cursor.q - 1, cursor.col);
              if (e.key === 'ArrowDown') return move(cursor.q + 1, cursor.col);
              if ((e.key === 'Backspace' || e.key === 'Delete') && selected !== null) {
                e.preventDefault();
                return apply(removeOp(circuit, selected), null);
              }
              // With no gate selected, as in text: ⌫ removes the gate before
              // the cursor on its wire (one just typed), Delete the one at it.
              if (e.key === 'Backspace' || e.key === 'Delete') {
                e.preventDefault();
                const { col } = layout(circuit);
                const onWire = circuit.ops.filter((o) => {
                  if (o.gate === 'barrier') return false;
                  const [lo, hi] = span(o);
                  return lo <= cursor.q && cursor.q <= hi;
                });
                const target =
                  e.key === 'Delete'
                    ? onWire.find((o) => col.get(o.id) === cursor.col)
                    : onWire.filter((o) => col.get(o.id)! < cursor.col).sort((a, b) => col.get(b.id)! - col.get(a.id)!)[0];
                if (!target) return;
                apply(removeOp(circuit, target.id), null);
                setCursorState({ q: cursor.q, col: col.get(target.id)! });
                return;
              }
              if (e.key === 'Enter' && selected !== null) {
                e.preventDefault();
                dock.current?.querySelector<HTMLElement>('.ce-gate-set select, .ce-gate-set input, .ce-gate-set button')?.focus();
                return;
              }
              const g = gateByKey.get(e.key.toLowerCase());
              if (g) {
                e.preventDefault();
                placeAtCursor(g);
              }
            }}
            onGrab={(o, e, q) => {
              e.stopPropagation();
              grid.current?.focus({ preventScroll: true });
              startDrag({ kind: 'move', op: o, grabbed: q }, e);
            }}
            onGrabControl={(o, e, index) => {
              grid.current?.focus({ preventScroll: true });
              startDrag({ kind: 'control', op: o, index }, e);
            }}
          />
          {narrow ? (
            <div className="ce-side">
              <div className="ce-tabs" role="tablist" aria-label="Gate or outcomes">
                <button type="button" role="tab" tabIndex={0} aria-selected={side === 'gate'} onClick={() => setSide('gate')}>
                  Gate
                </button>
                <button type="button" role="tab" tabIndex={0} aria-selected={side === 'outcomes'} onClick={() => setSide('outcomes')}>
                  Outcomes
                </button>
              </div>
              {side === 'gate' ? gateColumn : <OutcomesColumn editor={editor} id={id} figure={props.figure} />}
            </div>
          ) : (
            <>
              {gateColumn}
              <OutcomesColumn editor={editor} id={id} figure={props.figure} />
            </>
          )}
        </div>
      ) : (
        <div className="ce-body ce-unread">The circuit’s OpenQASM doesn’t read: {held.error}</div>
      )}
      {drag?.moved && drag.kind === 'new' && !drag.cell && (
        <div className="ce-float" style={{ left: drag.x, top: drag.y }} aria-hidden>
          <Face g={drag.gate} />
        </div>
      )}
    </section>
  );
}

function Grid(props: {
  circuit: Circuit;
  view: Circuit;
  ghost: number | null;
  selected: number | null;
  cursor: Cell;
  dragging: boolean;
  gridRef: React.RefObject<HTMLDivElement | null>;
  hitTestRef: React.RefObject<((x: number, y: number) => Cell | null) | null>;
  setCursor: (c: Cell) => void;
  onKey: (e: React.KeyboardEvent) => void;
  onGrab: (o: Op, e: React.PointerEvent, q: number) => void;
  onGrabControl: (o: Op, e: React.PointerEvent, index: number) => void;
}) {
  const { circuit, view, ghost, selected, cursor, gridRef, hitTestRef } = props;
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const base = useMemo(() => geometry(circuit), [circuit]);
  const geo = useMemo(() => geometry(view), [view]);
  const lay = useMemo(() => layout(view), [view]);

  // Drops are found against the circuit as it was before the drag, so the
  // gates moving aside don't move the place pointed at.
  useLayoutEffect(() => {
    hitTestRef.current = (x, y) => {
      const el = gridRef.current;
      if (!el || !scrollerRef.current) return null;
      const r = el.getBoundingClientRect();
      const rx = x - r.left;
      const ry = y - r.top;
      const scroller = scrollerRef.current.getBoundingClientRect();
      if (x < scroller.left || x > scroller.right || y < scroller.top || y > scroller.bottom) return null;
      if (rx < LSTICK - 24 || ry < -16 || ry > base.height + 16) return null;
      const q = Math.max(0, Math.min(circuit.qubits - 1, Math.floor((ry - PAD) / ROW)));
      let col = base.ncols;
      for (let k = 0; k < base.ncols; k++)
        if (rx < base.xs[k] + base.ws[k]) {
          col = k;
          break;
        }
      return { q, col };
    };
  });

  // Keeps the cursor in view.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !focused) return;
    const k = Math.min(cursor.col, geo.xs.length - 1);
    const x = geo.xs[k] + 14;
    if (x - LSTICK < el.scrollLeft) el.scrollLeft = x - LSTICK;
    else if (x + geo.ws[k] > el.scrollLeft + el.clientWidth) el.scrollLeft = x + geo.ws[k] + COL - el.clientWidth;
    const y = PAD + cursor.q * ROW + 10;
    if (y < el.scrollTop) el.scrollTop = y - PAD;
    else if (y + ROW > el.scrollTop + el.clientHeight) el.scrollTop = y + ROW + PAD - el.clientHeight;
  }, [cursor, geo, focused]);

  const k = Math.min(cursor.col, geo.xs.length - 1);
  const atCursor = opAt(circuit, cursor);
  return (
    <div className="ce-grid-scroll" ref={scrollerRef}>
      <div
        ref={gridRef}
        className={`ce-grid${props.dragging ? ' dragging' : ''}`}
        style={{ width: geo.width + 24, height: geo.height }}
        tabIndex={0}
        role="application"
        aria-roledescription="circuit grid"
        aria-label={`Circuit grid. ${cellName(cursor, atCursor)}. Arrow keys move, a gate’s letter places it, Delete removes.`}
        onKeyDown={props.onKey}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPointerDown={(e) => {
          const cell = hitTestRef.current?.(e.clientX, e.clientY);
          if (cell) props.setCursor({ q: cell.q, col: Math.min(cell.col, layout(circuit).ncols) });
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
        {view.ops.map((o) => {
          const col = lay.col.get(o.id)!;
          if (o.gate === 'barrier') {
            const [lo, hi] = span(o);
            return (
              <div
                key={o.id}
                className={`ce-barrier${selected === o.id && ghost !== o.id ? ' sel' : ''}${ghost === o.id ? ' ghost' : ''}`}
                data-op="barrier"
                style={{ left: geo.barX.get(col), top: cy(lo) - ROW / 2 + 6, height: (hi - lo + 1) * ROW - 12 }}
                title="Barrier: gates after it start in a new column."
                onPointerDown={(e) => props.onGrab(o, e, lo)}
              />
            );
          }
          return (
            <GateMark
              key={o.id}
              o={o}
              x={geo.xs[col] + geo.ws[col] / 2}
              sel={selected === o.id && ghost !== o.id}
              ghost={ghost === o.id}
              onGrab={(e, q) => props.onGrab(o, e, q)}
              onGrabControl={(e, index) => props.onGrabControl(o, e, index)}
            />
          );
        })}
        {focused && !props.dragging && (!atCursor || atCursor.id !== selected) && (
          <div className="ce-cursor" style={{ left: geo.xs[k] + 3, top: PAD + cursor.q * ROW + 3, width: geo.ws[k] - 6, height: ROW - 6 }} />
        )}
      </div>
    </div>
  );
}
