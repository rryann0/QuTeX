// Commands of packages that papers' math leans on and KaTeX doesn't know, as
// the LaTeX they stand for (v0.5 step 7, the commonest in the 50 arXiv papers):
// physics, and the double-struck 1 of dsfont and bbm. A paper's own
// \newcommand of the same name comes after and wins (macrosOf).

import { complexityCommands } from './complexity.ts';
import type { Args, Macro, Macros } from './printed.ts';

const run = (f: (a: Args) => string | null): Macro => ({ args: 0, body: '', run: f });
// A command with a star that takes `n` arguments; its star changes only the
// size of its brackets.
const takes = (n: number, f: (...x: string[]) => string) =>
  run((a) => {
    a.star();
    const x = Array.from({ length: n }, a.arg);
    return x.some((y) => y === null) ? null : f(...(x as string[]));
  });
const word = (name: string): Macro => ({ args: 0, body: `\\operatorname{${name}}` });

// mathtools' \DeclarePairedDelimiter: \abs{x}, sized to fit as \abs*{x}.
export const paired = (open: string, close: string): Macro =>
  run((a) => {
    const fit = a.star();
    const size = a.opt();
    const x = a.arg();
    if (x === null) return null;
    return fit ? `\\left${open} ${x} \\right${close} ` : size ? `${size}l${open} ${x} ${size}r${close} ` : `${open} ${x} ${close} `;
  });

// physics' \dv{x}, \dv{f}{x} and \dv[2]{f}{x}, with a `d` of either kind.
const derivative = (d: string) =>
  run((a) => {
    a.star();
    const n = a.opt();
    const one = a.arg();
    if (one === null) return null;
    const two = a.braced();
    const three = two !== null && d === '\\partial' ? a.braced() : null;
    const up = n ? `^{${n}}` : '';
    if (three !== null) return `\\frac{${d}^{2} ${one}}{${d} ${two} ${d} ${three}}`;
    return two === null ? `\\frac{${d}${up}}{${d} ${one}${up}}` : `\\frac{${d}${up} ${one}}{${d} ${two}${up}}`;
  });

const fit = (open: string, x: string, close: string) => `\\left${open} ${x} \\right${close} `;
const brace = (c: string) => (c === '{' || c === '}' ? `\\${c}` : c);

const PHYSICS: Record<string, Macro> = {
  // \qty(x) is brackets that fit. \qty{5}{\metre} is siunitx's, left to it.
  qty: run((a) => {
    const q = a.delimited();
    return !q || (q[0] === '{' && a.braced() !== null) ? null : fit(brace(q[0]), q[1], brace(q[2]));
  }),
  abs: takes(1, (x) => fit('|', x, '|')),
  norm: takes(1, (x) => fit('\\|', x, '\\|')),
  order: takes(1, (x) => `\\mathcal{O}${fit('(', x, ')')}`),
  comm: takes(2, (x, y) => fit('[', `${x}, ${y}`, ']')),
  acomm: takes(2, (x, y) => fit('\\{', `${x}, ${y}`, '\\}')),
  vb: takes(1, (x) => `\\boldsymbol{\\mathbf{${x}}}`),
  va: takes(1, (x) => `\\vec{\\mathbf{${x}}}`),
  vu: takes(1, (x) => `\\hat{\\mathbf{${x}}}`),
  dd: run((a) => {
    const n = a.opt();
    const x = a.braced();
    return `\\mathrm{d}${n ? `^{${n}}` : ''}${x === null ? ' ' : ` ${x}\\,`}`;
  }),
  dv: derivative('\\mathrm{d}'),
  pdv: derivative('\\partial'),
  ket: takes(1, (x) => fit('|', x, '\\rangle')),
  bra: takes(1, (x) => fit('\\langle', x, '|')),
  braket: run((a) => {
    a.star();
    const x = a.arg();
    if (x === null) return null;
    const y = a.braced();
    return fit('\\langle', y === null ? (x.includes('|') ? x : `${x} | ${x}`) : `${x} | ${y}`, '\\rangle');
  }),
  expval: run((a) => {
    a.star();
    const x = a.arg();
    if (x === null) return null;
    const y = a.braced();
    return y === null ? fit('\\langle', x, '\\rangle') : fit('\\langle', `${y} | ${x} | ${y}`, '\\rangle');
  }),
  mel: takes(3, (x, y, z) => fit('\\langle', `${x} | ${y} | ${z}`, '\\rangle')),
  dyad: run((a) => {
    a.star();
    const x = a.arg();
    if (x === null) return null;
    const y = a.braced() ?? x;
    return `|${x}\\rangle\\langle ${y}| `;
  }),
  Tr: word('Tr'),
  tr: word('tr'),
  rank: word('rank'),
  Res: word('Res'),
  erf: word('erf'),
  real: word('Re'),
  imaginary: word('Im'),
  grad: { args: 0, body: '\\boldsymbol{\\nabla}' },
  laplacian: { args: 0, body: '\\nabla^{2}' },
  cross: { args: 0, body: '\\times' },
};
PHYSICS.ev = PHYSICS.expval;
PHYSICS.matrixel = PHYSICS.mel;
PHYSICS.ketbra = PHYSICS.outerproduct = PHYSICS.op = PHYSICS.dyad;
PHYSICS.ip = PHYSICS.innerproduct = PHYSICS.braket;
PHYSICS.derivative = PHYSICS.dv;
PHYSICS.partialderivative = PHYSICS.pdv;
PHYSICS.vectorbold = PHYSICS.vb;
PHYSICS.commutator = PHYSICS.comm;
PHYSICS.anticommutator = PHYSICS.acomm;

// The commands of the packages a preamble (its comments taken out) loads.
export function packageCommands(preamble: string): Macros {
  const loaded = new Map([...preamble.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/g)].flatMap((m) => m[2].split(',').map((p) => [p.trim(), m[1] ?? ''])));
  const out: Macros = new Map();
  const options = loaded.get('complexity');
  if (options !== undefined) for (const [name, macro] of complexityCommands(preamble, options)) out.set(name, macro);
  if (loaded.has('physics')) for (const name in PHYSICS) out.set(name, PHYSICS[name]);
  return out;
}
