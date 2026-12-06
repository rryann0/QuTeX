// Writing a circuit as OpenQASM 2, for a circuit changed in the circuit editor
// (docs/SPEC.md, "Circuit"). An edited circuit is written fresh, as an edited
// block is: one line per gate, in the circuit's order. What the OpenQASM
// declared stays: its registers and their names, the classical bit each
// measure writes, and the file's own gate definitions as written.

import type { Circuit, Op, Register } from './model.ts';

// The registers resized to hold `total` bits: the last one grows, or
// registers shrink from the end (an emptied one goes).
function fit(regs: Register[], total: number, fresh: string): Register[] {
  const out = regs.map((r) => ({ ...r }));
  let sum = out.reduce((n, r) => n + r.size, 0);
  if (sum < total) {
    if (out.length) out[out.length - 1].size += total - sum;
    else out.push({ name: fresh, size: total });
    sum = total;
  }
  while (sum > total && out.length) {
    const last = out[out.length - 1];
    const cut = Math.min(last.size, sum - total);
    last.size -= cut;
    sum -= cut;
    if (last.size === 0) out.pop();
  }
  return out;
}

// A name no register has yet: c, then c1, c2, …
function freeName(taken: Set<string>, base: string): string {
  if (!taken.has(base)) return base;
  for (let n = 1; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

// "q[2]" for bit 2 counted across the registers.
function bitName(regs: Register[], k: number): string {
  let first = 0;
  for (const r of regs) {
    if (k < first + r.size) return `${r.name}[${k - first}]`;
    first += r.size;
  }
  throw new Error(`No register holds bit ${k}.`);
}

// The bit a measure writes.
export const clbitOf = (o: Op): number => o.clbit ?? o.qubits[0];

export function toQasm(c: Circuit): string {
  const frame = c.frame ?? { qregs: [], cregs: [], defs: [] };
  const qregs = fit(frame.qregs, c.qubits, freeName(new Set(frame.cregs.map((r) => r.name)), 'q'));
  // Classical bits for every measure: the declared ones, grown when a measure
  // writes past them. A circuit that had none gets one per qubit.
  const measures = c.ops.filter((o) => o.gate === 'measure');
  const needed = measures.length ? Math.max(...measures.map(clbitOf)) + 1 : 0;
  const declared = frame.cregs.reduce((n, r) => n + r.size, 0);
  const cname = freeName(new Set(qregs.map((r) => r.name)), 'c');
  const cregs = needed > declared ? fit(frame.cregs, frame.cregs.length ? needed : Math.max(needed, c.qubits), cname) : frame.cregs;

  // A barrier's qubits, whole registers by their name.
  const barrierArgs = (qubits: number[]): string => {
    const set = new Set(qubits);
    const args: string[] = [];
    let first = 0;
    for (const r of qregs) {
      const mine = Array.from({ length: r.size }, (_, i) => first + i);
      if (mine.every((k) => set.has(k))) args.push(r.name);
      else for (const k of mine) if (set.has(k)) args.push(`${r.name}[${k - first}]`);
      first += r.size;
    }
    return args.join(',');
  };

  const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', ...frame.defs];
  for (const r of qregs) lines.push(`qreg ${r.name}[${r.size}];`);
  for (const r of cregs) lines.push(`creg ${r.name}[${r.size}];`);
  for (const o of c.ops) {
    if (o.gate === 'barrier') lines.push(`barrier ${barrierArgs(o.qubits)};`);
    else if (o.gate === 'measure') lines.push(`measure ${bitName(qregs, o.qubits[0])} -> ${bitName(cregs, clbitOf(o))};`);
    else {
      const angles = o.params.length ? `(${o.params.join(',')})` : '';
      lines.push(`${o.gate}${angles} ${o.qubits.map((k) => bitName(qregs, k)).join(',')};`);
    }
  }
  return lines.join('\n');
}
