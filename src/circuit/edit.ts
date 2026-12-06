// The circuit editor's rules (docs/SPEC.md, "Circuit"; round 1's mockup,
// mockups/src/circuit/model.ts): the gate list, where a gate dropped or typed
// goes, moving and changing gates, the number of qubits, and how each gate
// shows in the grid and its settings. Plain functions, no React. Gates the
// list doesn't have (an mcx, a gate the file defines, the rest of
// qelib1.inc) show and can be moved and removed the same way.

import { layout, newOpId, span } from './model.ts';
import type { Circuit, Op } from './model.ts';
import { boxLabel, controlledBase } from './quantikz.ts';

export type Group = 'one' | 'angle' | 'multi' | 'other';

// A gate in the list.
export interface ListGate {
  gate: string; // OpenQASM's name
  title: string; // what the list and the settings call it
  short: string; // its face in the list when it has no box label
  box?: string; // the label in its box, as KaTeX
  key?: string; // the key that puts it at the grid's cursor
  params: string[]; // names of its angles
  defaults: string[]; // starting angles
  controls: number; // control qubits, written first in OpenQASM
  targets: number; // qubits it acts on after the controls
  group: Group;
}

const one = (gate: string, title: string, short: string, box: string, key?: string): ListGate => ({
  gate,
  title,
  short,
  box,
  key,
  params: [],
  defaults: [],
  controls: 0,
  targets: 1,
  group: 'one',
});
const angle = (gate: string, title: string, box: string, params = ['Angle'], defaults = ['pi/2']): ListGate => ({
  gate,
  title,
  short: box.replace(/[_\\]/g, ''),
  box,
  params,
  defaults,
  controls: 0,
  targets: 1,
  group: 'angle',
});

export const GATES: ListGate[] = [
  one('h', 'Hadamard', 'H', 'H', 'h'),
  one('x', 'Pauli X (NOT)', 'X', 'X', 'x'),
  one('y', 'Pauli Y', 'Y', 'Y', 'y'),
  one('z', 'Pauli Z', 'Z', 'Z', 'z'),
  one('s', 'S', 'S', 'S', 's'),
  one('sdg', 'S dagger', 'S†', 'S^\\dagger'),
  one('t', 'T', 'T', 'T', 't'),
  one('tdg', 'T dagger', 'T†', 'T^\\dagger'),
  one('sx', 'Square root of X', '√X', '\\sqrt{X}'),
  angle('rx', 'Rotation about x', 'R_x'),
  angle('ry', 'Rotation about y', 'R_y'),
  angle('rz', 'Rotation about z', 'R_z'),
  angle('p', 'Phase', 'P'),
  angle('u', 'General one-qubit gate', 'U', ['θ', 'φ', 'λ'], ['pi/2', '0', 'pi']),
  { gate: 'cx', title: 'CNOT (controlled X)', short: 'CNOT', key: 'c', params: [], defaults: [], controls: 1, targets: 1, group: 'multi' },
  { gate: 'cz', title: 'Controlled Z', short: 'CZ', params: [], defaults: [], controls: 1, targets: 1, group: 'multi' },
  { gate: 'swap', title: 'Swap', short: 'Swap', params: [], defaults: [], controls: 0, targets: 2, group: 'multi' },
  { gate: 'ccx', title: 'Toffoli (two controls, X)', short: 'Toffoli', params: [], defaults: [], controls: 2, targets: 1, group: 'multi' },
  { gate: 'cswap', title: 'Controlled swap', short: 'CSwap', params: [], defaults: [], controls: 1, targets: 2, group: 'multi' },
  { gate: 'measure', title: 'Measure', short: 'M', box: 'M', key: 'm', params: [], defaults: [], controls: 0, targets: 1, group: 'other' },
  { gate: 'barrier', title: 'Barrier', short: 'Barrier', params: [], defaults: [], controls: 0, targets: 0, group: 'other' },
];

export const GROUPS: { id: Group; title: string }[] = [
  { id: 'one', title: 'One qubit' },
  { id: 'angle', title: 'With an angle' },
  { id: 'multi', title: 'Two or more qubits' },
  { id: 'other', title: 'Measure and barrier' },
];

export const listGate = new Map(GATES.map((g) => [g.gate, g]));
export const gateByKey = new Map(GATES.filter((g) => g.key).map((g) => [g.key!, g]));

// The names of gates the list doesn't have.
const TITLES: Record<string, string> = {
  U: 'General one-qubit gate',
  CX: 'CNOT (controlled X)',
  mcx: 'X with several controls',
  cy: 'Controlled Y',
  ch: 'Controlled Hadamard',
  csx: 'Controlled square root of X',
  crx: 'Controlled rotation about x',
  cry: 'Controlled rotation about y',
  crz: 'Controlled rotation about z',
  cp: 'Controlled phase',
  c3x: 'X with three controls',
  c4x: 'X with four controls',
  c3sqrtx: 'Square root of X with three controls',
  sxdg: 'Square root of X, dagger',
  id: 'Identity',
  reset: 'Reset to |0⟩',
};

export const gateTitle = (gate: string): string => listGate.get(gate)?.title ?? TITLES[gate] ?? gate;

// A gate the circuit's OpenQASM defines itself (`gate name … { … }`).
export const isDefined = (c: Circuit, gate: string): boolean => (c.frame?.defs ?? []).some((d) => new RegExp(`^gate\\s+${gate}\\b`).test(d));

// How many of an op's qubits are controls (they come first).
export function controlsOf(o: Op): number {
  if (o.gate === 'cswap') return 1;
  return controlledBase(o) ? o.qubits.length - 1 : 0;
}

// What the settings call each of an op's qubits.
export function roles(o: Op): string[] {
  const n = controlsOf(o);
  const controls: string[] = Array(n).fill('Control');
  if (o.gate === 'swap' || o.gate === 'cswap') return [...controls, 'Swaps', 'With'];
  const rest = o.qubits.length - n;
  if (rest === 1) return [...controls, n ? 'Target' : 'Qubit'];
  return [...controls, ...Array.from({ length: rest }, (_, i) => `Qubit ${i + 1}`)];
}

// What the settings call each of an op's angles.
const ANGLE_NAMES: Record<string, string[]> = {
  u: ['θ', 'φ', 'λ'],
  U: ['θ', 'φ', 'λ'],
  u3: ['θ', 'φ', 'λ'],
  cu3: ['θ', 'φ', 'λ'],
  u2: ['φ', 'λ'],
  cu: ['θ', 'φ', 'λ', 'γ'],
};
export function angleNames(o: Op): string[] {
  const named = ANGLE_NAMES[o.gate];
  if (named?.length === o.params.length) return named;
  return o.params.length === 1 ? ['Angle'] : o.params.map((_, i) => `Angle ${i + 1}`);
}

// ---- Angles typed in the settings ------------------------------------------------
// OpenQASM 2's: numbers, pi, + - * / ^, brackets, and sin cos tan exp ln sqrt.
// π is taken for pi.

type Tok = { t: 'num' | 'pi' | 'fn' | 'op' | 'open' | 'close'; s: string };

function tokens(src: string): Tok[] | null {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|(pi|π)(?![A-Za-z0-9_])|(sin|cos|tan|exp|ln|sqrt)(?=\s*\()|([+\-*/^])|(\()|(\)))/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) break;
    if (m[1]) out.push({ t: 'num', s: m[1] });
    else if (m[2]) out.push({ t: 'pi', s: 'pi' });
    else if (m[3]) out.push({ t: 'fn', s: m[3] });
    else if (m[4]) out.push({ t: 'op', s: m[4] });
    else if (m[5]) out.push({ t: 'open', s: '(' });
    else if (m[6]) out.push({ t: 'close', s: ')' });
    at = re.lastIndex;
  }
  return src.slice(at).trim() === '' ? out : null;
}

function wellFormed(ts: Tok[]): boolean {
  let i = 0;
  const atom = (): boolean => {
    const t = ts[i];
    if (!t) return false;
    if (t.t === 'op' && (t.s === '-' || t.s === '+')) {
      i++;
      return atom();
    }
    if (t.t === 'num' || t.t === 'pi') {
      i++;
      return true;
    }
    if (t.t === 'fn') i++;
    if (ts[i]?.t !== 'open') return false;
    i++;
    if (!expr() || ts[i]?.t !== 'close') return false;
    i++;
    return true;
  };
  const expr = (): boolean => {
    if (!atom()) return false;
    while (ts[i]?.t === 'op') {
      i++;
      if (!atom()) return false;
    }
    return true;
  };
  return expr() && i === ts.length;
}

export function angleProblem(src: string): string | null {
  const ts = tokens(src);
  return ts && ts.length && wellFormed(ts) ? null : 'Use numbers, pi, + - * / and brackets, as in pi/2 or 3*pi/4.';
}

// An angle as OpenQASM takes it: π written pi.
export const angleText = (src: string): string => src.trim().replace(/π/g, 'pi');

// ---- Where gates go ----------------------------------------------------------------

export type Cell = { q: number; col: number };

// The gate (not a barrier) covering a cell of the grid.
export function opAt(c: Circuit, cell: Cell): Op | undefined {
  const { col } = layout(c);
  return c.ops.find((o) => {
    if (o.gate === 'barrier' || col.get(o.id) !== cell.col) return false;
    const [lo, hi] = span(o);
    return cell.q >= lo && cell.q <= hi;
  });
}

// Puts an op into the circuit so it lands at column `at`, or as far left of it
// as its wires allow. Every op before that column stays before it; every op at
// or after it comes after, and moves right if it shares a wire.
export function insertAt(c: Circuit, o: Op, at: number): Circuit {
  const { col } = layout(c);
  const isBefore = (x: Op) => {
    const k = col.get(x.id)!;
    return x.gate === 'barrier' ? k <= at : k < at;
  };
  return { ...c, ops: [...c.ops.filter(isBefore), o, ...c.ops.filter((x) => !isBefore(x))] };
}

export const removeOp = (c: Circuit, id: number): Circuit => ({ ...c, ops: c.ops.filter((o) => o.id !== id) });
export const replaceOp = (c: Circuit, o: Op): Circuit => ({ ...c, ops: c.ops.map((x) => (x.id === o.id ? o : x)) });

export const newOp = (g: ListGate, qubits: number[]): Op => ({ id: newOpId(), gate: g.gate, qubits, params: [...g.defaults] });

// An op on other qubits. A measure moved writes the classical bit of its new
// qubit's number.
export function withQubits(o: Op, qubits: number[]): Op {
  const next: Op = { ...o, qubits };
  if (o.gate === 'measure' && qubits[0] !== o.qubits[0]) delete next.clbit;
  return next;
}

// The qubits a gate from the list starts with, put at wire `q` (the cursor,
// or where it is dropped): its first wire is `q`, the rest follow on the wires
// below in order, then above when there's no room below. Controls come first,
// so a CNOT has its control at the cursor and its target on the next wire
// down (his pick of 2026-12-06). A barrier crosses every wire. A reason when
// the circuit is too small.
export function defaultQubits(g: ListGate, q: number, n: number): number[] | string {
  if (g.gate === 'barrier') return Array.from({ length: n }, (_, k) => k);
  const need = g.controls + g.targets;
  if (need > n) return `${g.title} needs ${need} qubits. Add one with Qubits +.`;
  const below = Array.from({ length: n - q }, (_, k) => q + k);
  const above = Array.from({ length: q }, (_, k) => q - 1 - k);
  const wires = [...below, ...above].slice(0, need);
  const sorted = (xs: number[]) => xs.sort((x, y) => x - y);
  return [...sorted(wires.slice(0, g.controls)), ...sorted(wires.slice(g.controls))];
}

// A placed op moved so the wire it was grabbed by lands on wire `q`; null when
// it would leave the circuit. A barrier keeps its wires.
export function shiftQubits(o: Op, grabbed: number, q: number, n: number): number[] | null {
  if (o.gate === 'barrier') return o.qubits;
  const moved = o.qubits.map((x) => x + q - grabbed);
  return moved.every((x) => x >= 0 && x < n) ? moved : null;
}

// Sets one of an op's qubits. If another of its qubits already has that wire,
// the two trade places, so a gate never uses a wire twice.
export function setQubit(o: Op, index: number, q: number): Op {
  const qubits = [...o.qubits];
  const j = qubits.indexOf(q);
  if (j >= 0 && j !== index) qubits[j] = qubits[index];
  qubits[index] = q;
  return withQubits(o, qubits);
}

// Whether a gate (not a barrier) is on the last wire, which then can't go.
export const lastWireUsed = (c: Circuit): boolean => c.ops.some((o) => o.gate !== 'barrier' && o.qubits.includes(c.qubits - 1));

// One qubit more or fewer, at the bottom. A barrier across every wire stays
// across every wire.
export function setQubitCount(c: Circuit, n: number): Circuit {
  const all = (o: Op) => o.qubits.length === c.qubits;
  const ops = c.ops.flatMap((o): Op[] => {
    if (o.gate !== 'barrier') return [o];
    if (n > c.qubits) return [all(o) ? { ...o, qubits: Array.from({ length: n }, (_, k) => k) } : o];
    const kept = o.qubits.filter((k) => k < n);
    return kept.length ? [{ ...o, qubits: kept }] : [];
  });
  return { ...c, qubits: n, ops };
}

// ---- How a gate shows in the grid ----------------------------------------------

// Control dots, a swap's two ends, and a box (from wire `lo` to wire `hi`)
// with its label as KaTeX. As in the mockup, a CNOT's target is a box with X
// and a measure a box with M; the figure draws them as TeX does.
export type Parts = { controls: number[]; swap: [number, number] | null; box: { lo: number; hi: number; label: string } | null };

export function parts(o: Op): Parts {
  if (o.gate === 'swap') return { controls: [], swap: [o.qubits[0], o.qubits[1]], box: null };
  if (o.gate === 'cswap') return { controls: [o.qubits[0]], swap: [o.qubits[1], o.qubits[2]], box: null };
  const one = (q: number, label: string, controls: number[] = []): Parts => ({ controls, swap: null, box: { lo: q, hi: q, label } });
  if (o.gate === 'measure') return one(o.qubits[0], 'M');
  if (o.gate === 'reset') return one(o.qubits[0], '\\ket{0}');
  const base = controlledBase(o);
  if (base) return one(o.qubits[o.qubits.length - 1], boxLabel(base, o.params), o.qubits.slice(0, -1));
  const [lo, hi] = span(o);
  return { controls: [], swap: null, box: { lo, hi, label: boxLabel(o.gate, o.params) } };
}

// A box's width, from its label's length: R_y(\pi/4) needs more room than H.
export function boxWidth(label: string): number {
  const shown = label
    .replace(/\\mathrm\{([^{}]*)\}/g, '$1')
    .replace(/\\sqrt\{([^{}]*)\}/g, 'x$1')
    .replace(/\\(pi|dagger|theta|phi|lambda|cdot|ket|sin|cos|tan|exp|ln)/g, 'x')
    .replace(/[_{}^\\ ]/g, '');
  return Math.max(30, 8.6 * shown.length + 12);
}
