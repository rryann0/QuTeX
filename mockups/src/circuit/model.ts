// The circuit the editing grid works on, and what it writes: OpenQASM 2 (what
// the block stores) and quantikz (what the figure shows), following
// docs/SPEC.md, "Circuit". Plain functions with no React, so they can be
// copied into the app's src/circuit/ as they are.

export type GateName =
  | 'h'
  | 'x'
  | 'y'
  | 'z'
  | 's'
  | 'sdg'
  | 't'
  | 'tdg'
  | 'sx'
  | 'rx'
  | 'ry'
  | 'rz'
  | 'p'
  | 'u'
  | 'cx'
  | 'cz'
  | 'swap'
  | 'ccx'
  | 'cswap'
  | 'measure'
  | 'barrier';

export type Group = 'one' | 'angle' | 'multi' | 'other';

export type GateInfo = {
  name: GateName;
  title: string; // what the gate list and the settings call it
  short: string; // its name on a chip, when it has no box label
  box?: string; // the label in its box, as KaTeX
  key?: string; // the key that places it at the grid's cursor
  params: string[]; // names of its angles, if any
  controls: number; // control qubits, written first in OpenQASM
  targets: number; // qubits it acts on after the controls
  group: Group;
  defaults?: string[]; // starting angles
};

export const gates: GateInfo[] = [
  { name: 'h', title: 'Hadamard', short: 'H', box: 'H', key: 'h', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'x', title: 'Pauli X (NOT)', short: 'X', box: 'X', key: 'x', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'y', title: 'Pauli Y', short: 'Y', box: 'Y', key: 'y', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'z', title: 'Pauli Z', short: 'Z', box: 'Z', key: 'z', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 's', title: 'S', short: 'S', box: 'S', key: 's', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'sdg', title: 'S dagger', short: 'S†', box: 'S^\\dagger', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 't', title: 'T', short: 'T', box: 'T', key: 't', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'tdg', title: 'T dagger', short: 'T†', box: 'T^\\dagger', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'sx', title: 'Square root of X', short: '√X', box: '\\sqrt{X}', params: [], controls: 0, targets: 1, group: 'one' },
  { name: 'rx', title: 'Rotation about x', short: 'Rx', box: 'R_x', params: ['Angle'], defaults: ['pi/2'], controls: 0, targets: 1, group: 'angle' },
  { name: 'ry', title: 'Rotation about y', short: 'Ry', box: 'R_y', params: ['Angle'], defaults: ['pi/2'], controls: 0, targets: 1, group: 'angle' },
  { name: 'rz', title: 'Rotation about z', short: 'Rz', box: 'R_z', params: ['Angle'], defaults: ['pi/2'], controls: 0, targets: 1, group: 'angle' },
  { name: 'p', title: 'Phase', short: 'P', box: 'P', params: ['Angle'], defaults: ['pi/2'], controls: 0, targets: 1, group: 'angle' },
  { name: 'u', title: 'General one-qubit gate', short: 'U', box: 'U', params: ['θ', 'φ', 'λ'], defaults: ['pi/2', '0', 'pi'], controls: 0, targets: 1, group: 'angle' },
  { name: 'cx', title: 'CNOT (controlled X)', short: 'CNOT', box: 'X', key: 'c', params: [], controls: 1, targets: 1, group: 'multi' },
  { name: 'cz', title: 'Controlled Z', short: 'CZ', box: 'Z', params: [], controls: 1, targets: 1, group: 'multi' },
  { name: 'swap', title: 'Swap', short: 'Swap', params: [], controls: 0, targets: 2, group: 'multi' },
  { name: 'ccx', title: 'Toffoli (two controls, X)', short: 'Toffoli', box: 'X', params: [], controls: 2, targets: 1, group: 'multi' },
  { name: 'cswap', title: 'Controlled swap', short: 'CSwap', params: [], controls: 1, targets: 2, group: 'multi' },
  { name: 'measure', title: 'Measure', short: 'M', box: 'M', key: 'm', params: [], controls: 0, targets: 1, group: 'other' },
  { name: 'barrier', title: 'Barrier', short: 'Barrier', params: [], controls: 0, targets: 0, group: 'other' },
];

export const gateInfo = Object.fromEntries(gates.map((g) => [g.name, g])) as Record<GateName, GateInfo>;
export const gateByKey = new Map(gates.filter((g) => g.key).map((g) => [g.key!, g]));

export type Op = { id: number; gate: GateName; qubits: number[]; params: string[] };
export type Circuit = { qubits: number; ops: Op[] };

let nextId = 1;
export function newId() {
  return nextId++;
}
export function op(gate: GateName, qubits: number[], params?: string[]): Op {
  return { id: newId(), gate, qubits, params: params ?? [...(gateInfo[gate].defaults ?? [])] };
}

// The wires an op covers: a gate on qubits 0 and 2 also crosses wire 1 with
// its line, so nothing else can sit on wire 1 in that column.
export function span(o: Op, n: number): [number, number] {
  if (o.gate === 'barrier') return [0, n - 1];
  return [Math.min(...o.qubits), Math.max(...o.qubits)];
}

export type Layout = {
  col: Map<number, number>; // op id to its column
  ncols: number; // columns with gates in them
  barriers: Set<number>; // columns that have a barrier at their left edge
};

// Each gate goes in the first column where all its wires are free, as the
// quantikz writer places them. A barrier takes no column: it only makes every
// gate after it start at or after the furthest column used so far.
export function layout(c: Circuit): Layout {
  const free = new Array<number>(c.qubits).fill(0);
  const col = new Map<number, number>();
  const barriers = new Set<number>();
  for (const o of c.ops) {
    if (o.gate === 'barrier') {
      const k = Math.max(0, ...free);
      free.fill(k);
      col.set(o.id, k);
      barriers.add(k);
      continue;
    }
    const [lo, hi] = span(o, c.qubits);
    let k = 0;
    for (let q = lo; q <= hi; q++) k = Math.max(k, free[q]);
    col.set(o.id, k);
    for (let q = lo; q <= hi; q++) free[q] = k + 1;
  }
  return { col, ncols: Math.max(0, ...free), barriers };
}

// Puts an op into the circuit so it lands at column `at` or as far left of it
// as its wires allow. Every op before that column stays before it; every op at
// or after it comes after, and moves right if it shares a wire.
export function insertAt(c: Circuit, o: Op, at: number): Circuit {
  const { col } = layout(c);
  const isBefore = (x: Op) => {
    const k = col.get(x.id)!;
    return x.gate === 'barrier' ? k <= at : k < at;
  };
  const before = c.ops.filter(isBefore);
  const after = c.ops.filter((x) => !isBefore(x));
  return { ...c, ops: [...before, o, ...after] };
}

export function removeOp(c: Circuit, id: number): Circuit {
  return { ...c, ops: c.ops.filter((o) => o.id !== id) };
}

export function replaceOp(c: Circuit, o: Op): Circuit {
  return { ...c, ops: c.ops.map((x) => (x.id === o.id ? o : x)) };
}

// The qubits a gate dropped on wire `q` starts with: the dropped-on wire is
// its target, controls take the nearest other wires (above first), a swap
// takes the wire below. Null, with a reason, when the circuit is too small.
export function defaultQubits(gate: GateName, q: number, n: number): number[] | string {
  const g = gateInfo[gate];
  if (gate === 'barrier') return [];
  const need = g.controls + g.targets;
  if (need > n) return `${g.title} needs ${need} qubits. Add one with Qubits +.`;
  const taken = new Set<number>();
  const targets: number[] = [];
  if (g.targets === 2) {
    const other = q + 1 < n ? q + 1 : q - 1;
    targets.push(Math.min(q, other), Math.max(q, other));
  } else targets.push(q);
  targets.forEach((t) => taken.add(t));
  const near = [...Array(n).keys()]
    .filter((k) => !taken.has(k))
    .sort((a, b) => Math.abs(a - q) - Math.abs(b - q) || a - b);
  const controls = near.slice(0, g.controls).sort((a, b) => a - b);
  return [...controls, ...targets];
}

// Moves a placed op so the wire it was grabbed by lands on wire `q`.
export function shiftQubits(o: Op, grabbed: number, q: number, n: number): number[] | null {
  if (o.gate === 'barrier') return [];
  const d = q - grabbed;
  const moved = o.qubits.map((x) => x + d);
  return moved.every((x) => x >= 0 && x < n) ? moved : null;
}

// Sets one of an op's qubits. If another of its qubits already has that wire,
// the two trade places, so a gate never uses a wire twice.
export function setQubit(o: Op, index: number, q: number): Op {
  const qubits = [...o.qubits];
  const j = qubits.indexOf(q);
  if (j >= 0 && j !== index) qubits[j] = qubits[index];
  qubits[index] = q;
  return { ...o, qubits };
}

// ---- Angles ---------------------------------------------------------------
// Written as OpenQASM 2 writes them: numbers, pi, + - * / and brackets.

type Tok = { t: 'num' | 'pi' | 'op' | 'open' | 'close'; s: string };

function tokens(src: string): Tok[] | null {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)|(pi|π)|([+\-*/])|(\()|(\)))/gy;
  let m: RegExpExecArray | null;
  let at = 0;
  while (at < src.length && (m = re.exec(src))) {
    if (m[1]) out.push({ t: 'num', s: m[1] });
    else if (m[2]) out.push({ t: 'pi', s: 'pi' });
    else if (m[3]) out.push({ t: 'op', s: m[3] });
    else if (m[4]) out.push({ t: 'open', s: '(' });
    else if (m[5]) out.push({ t: 'close', s: ')' });
    at = re.lastIndex;
  }
  if (src.slice(at).trim() !== '') return null;
  return out;
}

// A small parser, to say whether an angle is well formed.
function valid(ts: Tok[]): boolean {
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
    if (t.t === 'open') {
      i++;
      if (!expr()) return false;
      if (ts[i]?.t !== 'close') return false;
      i++;
      return true;
    }
    return false;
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

export function checkAngle(src: string): string | null {
  const ts = tokens(src);
  if (!ts || ts.length === 0 || !valid(ts)) return 'Use numbers, pi, + - * / and brackets, as in pi/2 or 3*pi/4.';
  return null;
}

// As OpenQASM writes it: no spaces, π as pi.
export function angleQasm(src: string): string {
  return (tokens(src) ?? []).map((t) => t.s).join('');
}

// As the figure shows it: 3*pi/4 becomes 3\pi/4.
export function angleLatex(src: string): string {
  const ts = tokens(src) ?? [];
  return ts
    .map((t, i) => {
      if (t.t === 'pi') return '\\pi';
      if (t.t === 'op' && t.s === '*') return ts[i - 1]?.t === 'num' && ts[i + 1]?.t === 'pi' ? '' : '\\cdot ';
      return t.s;
    })
    .join('');
}

// The label in a gate's box, as KaTeX and as TeX: R_y(\pi/4).
export function boxLabel(o: Op): string {
  const g = gateInfo[o.gate];
  const base = g.box ?? g.short;
  if (g.params.length === 0) return base;
  return `${base}(${o.params.map(angleLatex).join(',')})`;
}

// ---- Writers ----------------------------------------------------------------

// Ops in the order the grid shows them: by column, then from the top wire.
export function inOrder(c: Circuit): Op[] {
  const { col } = layout(c);
  return [...c.ops].sort(
    (a, b) => col.get(a.id)! - col.get(b.id)! || (a.gate === 'barrier' ? -1 : 0) - (b.gate === 'barrier' ? -1 : 0) || span(a, c.qubits)[0] - span(b, c.qubits)[0],
  );
}

export function toQasm(c: Circuit): string {
  const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', `qreg q[${c.qubits}];`, `creg c[${c.qubits}];`];
  for (const o of inOrder(c)) {
    if (o.gate === 'barrier') lines.push('barrier q;');
    else if (o.gate === 'measure') lines.push(`measure q[${o.qubits[0]}] -> c[${o.qubits[0]}];`);
    else {
      const args = o.params.length ? `(${o.params.map(angleQasm).join(',')})` : '';
      lines.push(`${o.gate}${args} ${o.qubits.map((q) => `q[${q}]`).join(',')};`);
    }
  }
  return lines.join('\n');
}

// The quantikz environment for a circuit (docs/SPEC.md: quantikz2, one row per
// qubit, no \qw padding, classical wires not drawn).
export function toQuantikz(c: Circuit): string {
  const { col, ncols } = layout(c);
  const width = Math.max(1, ncols);
  const cells = Array.from({ length: c.qubits }, () => new Array<string>(width).fill(''));
  for (const o of c.ops) {
    const k = col.get(o.id)!;
    const q = o.qubits;
    switch (o.gate) {
      case 'barrier':
        break;
      case 'measure':
        cells[q[0]][k] = '\\meter{}';
        break;
      case 'cx':
      case 'ccx': {
        const t = q[q.length - 1];
        q.slice(0, -1).forEach((cq) => (cells[cq][k] = `\\ctrl{${t - cq}}`));
        cells[t][k] = '\\targ{}';
        break;
      }
      case 'cz':
        cells[q[0]][k] = `\\ctrl{${q[1] - q[0]}}`;
        cells[q[1]][k] = '\\control{}';
        break;
      case 'swap': {
        const [a, b] = [Math.min(q[0], q[1]), Math.max(q[0], q[1])];
        cells[a][k] = `\\swap{${b - a}}`;
        cells[b][k] = '\\targX{}';
        break;
      }
      case 'cswap': {
        const [a, b] = [Math.min(q[1], q[2]), Math.max(q[1], q[2])];
        const far = Math.abs(a - q[0]) > Math.abs(b - q[0]) ? a : b;
        cells[q[0]][k] = `\\ctrl{${far - q[0]}}`;
        cells[a][k] = `\\swap{${b - a}}`;
        cells[b][k] = '\\targX{}';
        break;
      }
      default:
        cells[q[0]][k] = `\\gate{${boxLabel(o)}}`;
    }
  }
  const rows = cells.map((r, i) => {
    const line = ['\\lstick{$\\ket{0}$}', ...r].join(' & ').replace(/ +$/, '');
    return `  ${line}${i < cells.length - 1 ? ' \\\\' : ''}`;
  });
  return ['\\begin{quantikz}', ...rows, '\\end{quantikz}'].join('\n');
}

// The circuit on its own page, for its picture in the block.
export function standalone(c: Circuit): string {
  return [
    '\\documentclass[border=4pt]{standalone}',
    '\\usepackage{braket}',
    '\\usepackage{tikz}',
    '\\usetikzlibrary{quantikz2}',
    '\\begin{document}',
    toQuantikz(c),
    '\\end{document}',
    '',
  ].join('\n');
}
