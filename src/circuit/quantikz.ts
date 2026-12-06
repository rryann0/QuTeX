// The quantikz a circuit's figure is drawn with (docs/SPEC.md, "Circuit"):
// quantikz2, one row per qubit starting at |0⟩, each gate in the first column
// its wires leave free, no \qw padding, classical wires not drawn.

import { angleLatex, layout, span } from './model.ts';
import type { Circuit, Op } from './model.ts';

// One-qubit gates drawn as a box with their symbol.
export const SYMBOL: Record<string, string> = {
  h: 'H',
  x: 'X',
  y: 'Y',
  z: 'Z',
  s: 'S',
  sdg: 'S^\\dagger',
  t: 'T',
  tdg: 'T^\\dagger',
  sx: '\\sqrt{X}',
  sxdg: '\\sqrt{X}^\\dagger',
  id: 'I',
  rx: 'R_x',
  ry: 'R_y',
  rz: 'R_z',
  p: 'P',
  u: 'U',
  U: 'U',
};

// qelib1.inc's controlled gates, drawn as control dots on all but the last
// qubit, over the gate they control on the last one.
const CONTROLLED: Record<string, string> = {
  cx: 'x',
  CX: 'x',
  ccx: 'x',
  c3x: 'x',
  c4x: 'x',
  cz: 'z',
  cy: 'y',
  ch: 'h',
  csx: 'sx',
  c3sqrtx: 'sx',
  crx: 'rx',
  cry: 'ry',
  crz: 'rz',
  cp: 'p',
};

export const withAngles = (label: string, params: string[]) => (params.length ? `${label}(${params.map(angleLatex).join(',')})` : label);

const textName = (name: string) => `\\mathrm{${name.replace(/_/g, '\\_')}}`;

// What a gate's box says: its symbol, or its name for gates without one
// (u1, rzz, a gate the file defines), with its angles.
export const boxLabel = (gate: string, params: string[]) => withAngles(SYMBOL[gate] ?? textName(gate), params);

// The gate a controlled op controls, or null when it isn't one. Gates are
// drawn by their name, so mcx, which the file defines (Qiskit writes an X with
// three or more controls as a definition), is read as controls over an X.
export function controlledBase(o: Op): string | null {
  if (o.gate === 'mcx' && o.params.length === 0 && o.qubits.length >= 2) return 'x';
  return CONTROLLED[o.gate] ?? null;
}

export function toQuantikz(c: Circuit): string {
  const { col, ncols } = layout(c);
  const cells = Array.from({ length: c.qubits }, () => new Array<string>(Math.max(1, ncols)).fill(''));
  for (const o of c.ops) {
    const k = col.get(o.id)!;
    const q = o.qubits;
    const base = controlledBase(o);
    if (o.gate === 'barrier') continue;
    if (o.gate === 'measure') cells[q[0]][k] = '\\meter{}';
    else if (o.gate === 'reset') cells[q[0]][k] = '\\gate{\\ket{0}}';
    else if (base) {
      const t = q[q.length - 1];
      for (const cq of q.slice(0, -1)) cells[cq][k] = `\\ctrl{${t - cq}}`;
      cells[t][k] = base === 'x' ? '\\targ{}' : base === 'z' ? '\\control{}' : `\\gate{${boxLabel(base, o.params)}}`;
    } else if (o.gate === 'swap' || o.gate === 'cswap') {
      const [a, b] = o.gate === 'swap' ? [q[0], q[1]] : [q[1], q[2]];
      const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
      if (o.gate === 'cswap') cells[q[0]][k] = `\\ctrl{${(Math.abs(lo - q[0]) > Math.abs(hi - q[0]) ? lo : hi) - q[0]}}`;
      cells[lo][k] = `\\swap{${hi - lo}}`;
      cells[hi][k] = '\\targX{}';
    } else {
      // Any other gate: a box from its top wire to its bottom one.
      const [lo, hi] = span(o);
      const label = boxLabel(o.gate, o.params);
      cells[lo][k] = hi > lo ? `\\gate[wires=${hi - lo + 1}]{${label}}` : `\\gate{${label}}`;
    }
  }
  const rows = cells.map((r, i) => {
    const line = ['\\lstick{$\\ket{0}$}', ...r].join(' & ').replace(/ +$/, '');
    return `  ${line}${i < cells.length - 1 ? ' \\\\' : ''}`;
  });
  return ['\\begin{quantikz}', ...rows, '\\end{quantikz}'].join('\n');
}
