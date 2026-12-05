// The circuit editor's state: the circuit with its undo history, the selected
// gate and the keyboard cursor, a drag in progress (its result is drawn
// before it is dropped), and the picture compiled by TeX.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  defaultQubits,
  gateInfo,
  insertAt,
  layout,
  op,
  removeOp,
  replaceOp,
  setQubit,
  shiftQubits,
  span,
  standalone,
  toQasm,
  toQuantikz,
  type Circuit,
  type GateName,
  type Op,
} from './model.ts';

export type Cell = { q: number; col: number };

type DragKind =
  | { kind: 'new'; gate: GateName; ghost: Op }
  | { kind: 'move'; op: Op; grabbed: number }
  | { kind: 'control'; op: Op; index: number };
export type Drag = DragKind & { x: number; y: number; x0: number; y0: number; moved: boolean; cell: Cell | null };

export type Figure = { pdf: Uint8Array | null; ms: number | null; busy: boolean; error: string | null };

export type Editor = {
  open: boolean;
  setOpen(open: boolean): void;
  circuit: Circuit;
  view: Circuit; // what the grid draws: the circuit, or a drag's result
  ghost: number | null; // the gate being dragged, in `view`
  problem: string | null; // why the gate can't go where it is held
  drag: Drag | null;
  selected: number | null;
  cursor: Cell;
  setCursor(c: Cell): void;
  select(id: number | null): void;
  apply(c: Circuit, select?: number | null): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  startDrag(d: DragKind, e: React.PointerEvent): void;
  hitTest: React.RefObject<((x: number, y: number) => Cell | null) | null>;
  placeAtCursor(gate: GateName): void;
  opAt(c: Circuit, cell: Cell): Op | undefined;
  qasm: string;
  quantikz: string;
  figure: Figure;
};

const Ctx = createContext<Editor | null>(null);
export const useEditor = () => useContext(Ctx);
export function useEditorStrict() {
  const e = useContext(Ctx);
  if (!e) throw new Error('no circuit editor');
  return e;
}

function opAt(c: Circuit, cell: Cell): Op | undefined {
  const { col } = layout(c);
  return c.ops.find((o) => {
    if (o.gate === 'barrier' || col.get(o.id) !== cell.col) return false;
    const [lo, hi] = span(o, c.qubits);
    return cell.q >= lo && cell.q <= hi;
  });
}

// What the circuit would be if the drag ended at `cell`.
function dropResult(c: Circuit, d: DragKind, cell: Cell): { view: Circuit; id: number } | string {
  if (d.kind === 'new') {
    const qubits = defaultQubits(d.gate, cell.q, c.qubits);
    if (typeof qubits === 'string') return qubits;
    return { view: insertAt(c, { ...d.ghost, qubits }, cell.col), id: d.ghost.id };
  }
  if (d.kind === 'move') {
    const qubits = shiftQubits(d.op, d.grabbed, cell.q, c.qubits);
    if (!qubits) return `${gateInfo[d.op.gate].title} doesn't fit there.`;
    return { view: insertAt(removeOp(c, d.op.id), { ...d.op, qubits }, cell.col), id: d.op.id };
  }
  return { view: replaceOp(c, setQubit(d.op, d.index, cell.q)), id: d.op.id };
}

export function EditorProvider({
  initial,
  startOpen,
  children,
}: {
  initial: Circuit;
  startOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  const [hist, setHist] = useState({ past: [] as Circuit[], now: initial, future: [] as Circuit[] });
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursorState] = useState<Cell>({ q: 0, col: 0 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const hitTest = useRef<((x: number, y: number) => Cell | null) | null>(null);
  const circuit = hist.now;
  const now = useRef(circuit);
  const cursorRef = useRef(cursor);
  useLayoutEffect(() => {
    now.current = circuit;
    cursorRef.current = cursor;
  });
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  // Selects a gate and puts the cursor on it, in the circuit given (which may
  // be newer than the one in state).
  const focusOp = useCallback((c: Circuit, id: number) => {
    setSelected(id);
    const o = c.ops.find((x) => x.id === id);
    if (o && o.gate !== 'barrier') setCursorState({ q: o.qubits[o.qubits.length - 1], col: layout(c).col.get(id)! });
  }, []);

  const apply = useCallback(
    (c: Circuit, sel?: number | null) => {
      setHist((h) => ({ past: [...h.past, h.now], now: c, future: [] }));
      if (sel === null) setSelected(null);
      else if (sel !== undefined) focusOp(c, sel);
    },
    [focusOp],
  );
  const undo = useCallback(() => {
    setHist((h) => (h.past.length ? { past: h.past.slice(0, -1), now: h.past[h.past.length - 1], future: [h.now, ...h.future] } : h));
    setSelected(null);
  }, []);
  const redo = useCallback(() => {
    setHist((h) => (h.future.length ? { past: [...h.past, h.now], now: h.future[0], future: h.future.slice(1) } : h));
    setSelected(null);
  }, []);

  const select = useCallback(
    (id: number | null) => {
      if (id === null) setSelected(null);
      else focusOp(now.current, id);
    },
    [focusOp],
  );
  const setCursor = useCallback((cell: Cell) => {
    setCursorState(cell);
    setSelected(opAt(now.current, cell)?.id ?? null);
  }, []);

  // A gate placed at the cursor (its key, a click on it in the list, or ↩ on
  // it there). The cursor then steps past it, as a text cursor does, so
  // typing H H X puts three gates in a row.
  const placeAtCursor = useCallback(
    (gate: GateName) => {
      const ghost = op(gate, []);
      const at = cursorRef.current;
      const r = dropResult(now.current, { kind: 'new', gate, ghost }, at);
      if (typeof r === 'string') {
        setNote(r);
        return;
      }
      apply(r.view, null);
      setCursorState({ q: at.q, col: layout(r.view).col.get(r.id)! + 1 });
    },
    [apply],
  );

  // Dragging: pointer moves and the drop are followed on the whole document,
  // so a gate can be dragged from the gate list across to the grid.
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
        if (!cell) return;
        const r = dropResult(now.current, cur, cell);
        if (typeof r === 'string') {
          setNote(r);
          return;
        }
        apply(r.view, r.id);
      };
      const up = (ev: PointerEvent) => end(ev);
      const key = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape') {
          ev.stopPropagation();
          end(null);
        }
      };
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
      document.addEventListener('keydown', key, true);
    },
    [apply, placeAtCursor, select],
  );

  // The grid draws what the drop would give, so gates move aside as you drag.
  let view = circuit;
  let ghost: number | null = null;
  let problem: string | null = note;
  if (drag?.moved) {
    if (drag.cell) {
      const r = dropResult(circuit, drag, drag.cell);
      if (typeof r === 'string') problem = r;
      else {
        view = r.view;
        ghost = r.id;
      }
    }
  }

  const qasm = useMemo(() => toQasm(circuit), [circuit]);
  const quantikz = useMemo(() => toQuantikz(circuit), [circuit]);
  const figure = useFigure(circuit);

  const value: Editor = {
    open,
    setOpen,
    circuit,
    view,
    ghost,
    problem,
    drag,
    selected,
    cursor,
    setCursor,
    select,
    apply,
    undo,
    redo,
    canUndo: hist.past.length > 0,
    canRedo: hist.future.length > 0,
    startDrag,
    hitTest,
    placeAtCursor,
    opAt,
    qasm,
    quantikz,
    figure,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

// The circuit's picture: its quantikz compiled by pdfLaTeX on the dev server,
// a moment after the circuit stops changing. The last picture stays until the
// new one arrives.
function useFigure(c: Circuit): Figure {
  const tex = useMemo(() => standalone(c), [c]);
  const [fig, setFig] = useState<Figure>({ pdf: null, ms: null, busy: true, error: null });
  const latest = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    setFig((f) => ({ ...f, busy: true }));
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/__circuit', { method: 'POST', body: tex });
        if (n !== latest.current) return;
        if (!res.ok) {
          const why = await res.text();
          setFig((f) => ({ ...f, busy: false, error: 'TeX: ' + why }));
          return;
        }
        const pdf = new Uint8Array(await res.arrayBuffer());
        const ms = Number(res.headers.get('x-compile-ms'));
        if (n === latest.current) setFig({ pdf, ms, busy: false, error: null });
      } catch {
        if (n === latest.current) setFig((f) => ({ ...f, busy: false, error: 'The dev server didn’t answer.' }));
      }
    }, 350);
    return () => clearTimeout(t);
  }, [tex]);
  return fig;
}
