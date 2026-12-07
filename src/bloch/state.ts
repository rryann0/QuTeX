// A qubit's state typed as a ket (docs/SPEC.md, "Bloch sphere"), as a person
// would write it in a message:
//
//   (|0> + e^(i pi/4)|1>)/sqrt(2)
//   cos(pi/8)|0> + sin(pi/8)|1>
//   |+i>        (1+i)|0> - |1>
//
// The kets |0>, |1>, |+>, |->, |+i> and |-i> (with > or ⟩, or \ket{…}),
// numbers, i, pi (π), e, + - * / ^ (or **), brackets, sqrt (√), exp, cos,
// sin, tan and ln. Writing two things side by side multiplies them, so
// "e^(i pi/4)|1>" and "2|0>" read as they look. A state whose length isn't 1
// is divided by its length, and the panel says so.
//
// Read, it gives the two amplitudes, the Bloch vector and the state as LaTeX
// for the panel to show.

import type { Vec3 } from '../latex/model.ts';

type C = [number, number]; // a complex number: real and imaginary parts

const add = (a: C, b: C): C => [a[0] + b[0], a[1] + b[1]];
const sub = (a: C, b: C): C => [a[0] - b[0], a[1] - b[1]];
const mul = (a: C, b: C): C => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
const abs2 = (a: C) => a[0] * a[0] + a[1] * a[1];
function div(a: C, b: C): C {
  const d = abs2(b);
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
}
const exp = (a: C): C => [Math.exp(a[0]) * Math.cos(a[1]), Math.exp(a[0]) * Math.sin(a[1])];
const ln = (a: C): C => [Math.log(Math.hypot(a[0], a[1])), Math.atan2(a[1], a[0])];
function pow(a: C, b: C): C {
  if (a[0] === 0 && a[1] === 0) return b[0] > 0 ? [0, 0] : [NaN, NaN];
  // A whole power of a number stays exact: (√2)^2 is 2, not 2.0000000000000004.
  if (b[1] === 0 && Number.isInteger(b[0]) && Math.abs(b[0]) <= 64) {
    let r: C = [1, 0];
    for (let k = 0; k < Math.abs(b[0]); k++) r = mul(r, a);
    return b[0] < 0 ? div([1, 0], r) : r;
  }
  return exp(mul(b, ln(a)));
}
function sqrt(a: C): C {
  if (a[1] === 0 && a[0] >= 0) return [Math.sqrt(a[0]), 0];
  return pow(a, [0.5, 0]);
}
const cos = (a: C): C => [Math.cos(a[0]) * Math.cosh(a[1]), -Math.sin(a[0]) * Math.sinh(a[1])];
const sin = (a: C): C => [Math.sin(a[0]) * Math.cosh(a[1]), Math.cos(a[0]) * Math.sinh(a[1])];
const tan = (a: C): C => div(sin(a), cos(a));
const FUNCTIONS: Record<string, { f: (a: C) => C; latex: string }> = {
  sqrt: { f: sqrt, latex: '\\sqrt' },
  exp: { f: exp, latex: '\\exp' },
  cos: { f: cos, latex: '\\cos' },
  sin: { f: sin, latex: '\\sin' },
  tan: { f: tan, latex: '\\tan' },
  ln: { f: ln, latex: '\\ln' },
};

const R2 = Math.SQRT1_2;
export const KETS: Record<string, [C, C]> = {
  '0': [
    [1, 0],
    [0, 0],
  ],
  '1': [
    [0, 0],
    [1, 0],
  ],
  '+': [
    [R2, 0],
    [R2, 0],
  ],
  '-': [
    [R2, 0],
    [-R2, 0],
  ],
  '+i': [
    [R2, 0],
    [0, R2],
  ],
  '-i': [
    [R2, 0],
    [0, -R2],
  ],
};

// The six states the panel has buttons for, as they are typed.
export const COMMON_STATES: { typed: string; latex: string }[] = ['0', '1', '+', '-', '+i', '-i'].map((k) => ({ typed: `|${k}>`, latex: `\\ket{${k}}` }));

// ---- Reading ---------------------------------------------------------------------

type Token =
  | { t: 'num'; v: number; text: string }
  | { t: 'name'; v: string }
  | { t: 'ket'; v: string }
  | { t: 'op'; v: '+' | '-' | '*' | '/' | '^' | '(' | ')' | '√' };

class Problem extends Error {}

const KNOWN = 'numbers, i, pi, e, sqrt, exp, cos, sin, tan and ln';

function tokens(src: string): Token[] {
  const out: Token[] = [];
  const s = src.replace(/[−–]/g, '-').replace(/[·×]/g, '*').replace(/π/g, 'pi').replace(/〉/g, '⟩');
  let i = 0;
  while (i < s.length) {
    const rest = s.slice(i);
    const space = /^\s+/.exec(rest);
    if (space) {
      i += space[0].length;
      continue;
    }
    const ket = /^(?:\|\s*([^|<>⟩{}\s]*)\s*(?:>|⟩)|\\ket\s*\{\s*([^{}]*?)\s*\})/.exec(rest);
    if (ket) {
      const name = ket[1] ?? ket[2];
      if (!(name in KETS)) throw new Problem(`QuTeX knows the kets |0>, |1>, |+>, |->, |+i> and |-i>, not |${name}>.`);
      out.push({ t: 'ket', v: name });
      i += ket[0].length;
      continue;
    }
    const num = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest);
    if (num) {
      out.push({ t: 'num', v: Number(num[0]), text: num[0] });
      i += num[0].length;
      continue;
    }
    const name = /^\\?[A-Za-z]+/.exec(rest);
    if (name) {
      const word = name[0].replace(/^\\/, '');
      // "ipi" and "epi" are read as i·pi and e·pi; any other run of letters is one name.
      const parts = /^(i|e)(pi)$/.exec(word) ? [word[0], 'pi'] : [word];
      for (const p of parts) {
        if (p !== 'i' && p !== 'e' && p !== 'pi' && !(p in FUNCTIONS)) throw new Problem(`QuTeX doesn’t know “${p}”. Use ${KNOWN}.`);
        out.push({ t: 'name', v: p });
      }
      i += name[0].length;
      continue;
    }
    if (rest.startsWith('**')) {
      out.push({ t: 'op', v: '^' });
      i += 2;
      continue;
    }
    const op = rest[0];
    if ('+-*/^()√'.includes(op)) {
      out.push({ t: 'op', v: op as '+' });
      i += 1;
      continue;
    }
    if (op === '|') throw new Problem('A ket is written |0>, with > (or ⟩) at its end.');
    throw new Problem(`QuTeX can’t read “${op}” in a state. Use kets such as |0>, and ${KNOWN}.`);
  }
  return out;
}

// What a part of the state is worth: a number, or a ket's two amplitudes.
type Value = { s: C } | { v: [C, C] };

// The parts as read, for writing them as LaTeX.
type Tree =
  | { k: 'num'; text: string }
  | { k: 'name'; v: string }
  | { k: 'ket'; v: string }
  | { k: 'neg'; a: Tree }
  | { k: 'paren'; a: Tree }
  | { k: 'fn'; f: string; a: Tree }
  | { k: 'bin'; op: '+' | '-' | '*' | '/' | '^' | ''; a: Tree; b: Tree };

class Reader {
  private at = 0;
  constructor(private ts: Token[]) {}
  private peek = () => this.ts[this.at];
  private isOp = (v: string) => {
    const t = this.peek();
    return t?.t === 'op' && t.v === v;
  };
  // Whether the next token starts a factor, so writing two side by side multiplies.
  private startsFactor(): boolean {
    const t = this.peek();
    return !!t && (t.t !== 'op' || t.v === '(' || t.v === '√');
  }

  read(): Tree {
    if (!this.ts.length) throw new Problem('Type a state, such as |0> or (|0> + |1>)/sqrt(2).');
    const tree = this.sum();
    if (this.at < this.ts.length) throw new Problem(this.isOp(')') ? 'There is a “)” with no “(” before it.' : 'Something is missing between two parts of the state.');
    return tree;
  }
  private sum(): Tree {
    let a = this.product();
    while (this.isOp('+') || this.isOp('-')) {
      const op = (this.ts[this.at++] as { v: '+' | '-' }).v;
      a = { k: 'bin', op, a, b: this.product() };
    }
    return a;
  }
  private product(): Tree {
    let a = this.unary();
    for (;;) {
      if (this.isOp('*') || this.isOp('/')) {
        const op = (this.ts[this.at++] as { v: '*' | '/' }).v;
        a = { k: 'bin', op, a, b: this.unary() };
      } else if (this.startsFactor()) a = { k: 'bin', op: '', a, b: this.power() };
      else return a;
    }
  }
  private unary(): Tree {
    if (this.isOp('-')) {
      this.at++;
      return { k: 'neg', a: this.unary() };
    }
    if (this.isOp('+')) {
      this.at++;
      return this.unary();
    }
    return this.power();
  }
  private power(): Tree {
    const base = this.atom();
    if (!this.isOp('^')) return base;
    this.at++;
    return { k: 'bin', op: '^', a: base, b: this.unary() };
  }
  private atom(): Tree {
    const t = this.ts[this.at++];
    if (!t) throw new Problem('The state ends too soon: something is missing at its end.');
    if (t.t === 'num') return { k: 'num', text: t.text };
    if (t.t === 'ket') return { k: 'ket', v: t.v };
    if (t.t === 'name') {
      if (t.v in FUNCTIONS) {
        if (t.v === 'sqrt' && !this.isOp('(')) return { k: 'fn', f: 'sqrt', a: this.power() };
        if (!this.isOp('(')) throw new Problem(`${t.v} needs brackets: ${t.v}(…).`);
        return { k: 'fn', f: t.v, a: this.atom() };
      }
      return { k: 'name', v: t.v };
    }
    if (t.v === '√') return { k: 'fn', f: 'sqrt', a: this.power() };
    if (t.v === '(') {
      const inner = this.sum();
      if (!this.isOp(')')) throw new Problem('A “(” has no “)” to close it.');
      this.at++;
      return { k: 'paren', a: inner };
    }
    throw new Problem(t.v === ')' ? 'There is a “)” with no “(” before it.' : `Something is missing before “${t.v}”.`);
  }
}

const scalar = (v: Value): C => {
  if ('s' in v) return v.s;
  throw new Problem('A ket can be added to a ket, or multiplied or divided by a number, but not used inside a number.');
};

function value(t: Tree): Value {
  switch (t.k) {
    case 'num':
      return { s: [Number(t.text), 0] };
    case 'name':
      return { s: t.v === 'i' ? [0, 1] : t.v === 'e' ? [Math.E, 0] : [Math.PI, 0] };
    case 'ket':
      return { v: KETS[t.v] };
    case 'paren':
      return value(t.a);
    case 'neg': {
      const a = value(t.a);
      return 's' in a ? { s: [-a.s[0], -a.s[1]] } : { v: [mul([-1, 0], a.v[0]), mul([-1, 0], a.v[1])] };
    }
    case 'fn':
      return { s: FUNCTIONS[t.f].f(scalar(value(t.a))) };
    case 'bin': {
      const a = value(t.a);
      const b = value(t.b);
      if (t.op === '+' || t.op === '-') {
        const f = t.op === '+' ? add : sub;
        if ('s' in a && 's' in b) return { s: f(a.s, b.s) };
        if ('v' in a && 'v' in b) return { v: [f(a.v[0], b.v[0]), f(a.v[1], b.v[1])] };
        throw new Problem('A number can’t be added to a ket. Did a ket lose its number, or a number its ket?');
      }
      if (t.op === '^') return { s: pow(scalar(a), scalar(b)) };
      if (t.op === '/') {
        const d = scalar(b);
        if (abs2(d) === 0) throw new Problem('The state is divided by 0.');
        return 's' in a ? { s: div(a.s, d) } : { v: [div(a.v[0], d), div(a.v[1], d)] };
      }
      // * or side by side
      if ('v' in a && 'v' in b) throw new Problem('Two kets can’t be multiplied: one qubit’s state is a sum of |0> and |1>.');
      if ('s' in a && 's' in b) return { s: mul(a.s, b.s) };
      const [s, v] = 's' in a ? [a.s, (b as { v: [C, C] }).v] : [(b as { s: C }).s, a.v];
      return { v: [mul(s, v[0]), mul(s, v[1])] };
    }
  }
}

// ---- As LaTeX -----------------------------------------------------------------------

const isVector = (t: Tree): boolean => {
  try {
    return 'v' in value(t);
  } catch {
    return false;
  }
};
const strip = (t: Tree): Tree => (t.k === 'paren' ? strip(t.a) : t);

// `inPower`: inside an exponent, where a fraction is written a/b.
function latex(t: Tree, inPower = false): string {
  switch (t.k) {
    case 'num':
      return t.text;
    case 'name':
      return t.v === 'pi' ? '\\pi' : t.v;
    case 'ket':
      return `\\ket{${t.v}}`;
    case 'paren':
      return `\\left(${latex(t.a, inPower)}\\right)`;
    case 'neg':
      return `-${latex(t.a, inPower)}`;
    case 'fn':
      return t.f === 'sqrt' ? `\\sqrt{${latex(strip(t.a), inPower)}}` : `${FUNCTIONS[t.f].latex}${latex(t.a.k === 'paren' ? t.a : { k: 'paren', a: t.a }, inPower)}`;
    case 'bin': {
      if (t.op === '+' || t.op === '-') return `${latex(t.a, inPower)} ${t.op} ${latex(t.b, inPower)}`;
      if (t.op === '^') return `${latex(t.a, inPower)}^{${latex(strip(t.b), true)}}`;
      if (t.op === '/') {
        if (inPower) return `${latex(t.a, true)}/${latex(t.b, true)}`;
        // A ket over a number: the number's 1/… in front of the ket, as
        // papers write it.
        if (isVector(t.a)) return `\\frac{1}{${latex(strip(t.b))}}${latex(t.a.k === 'bin' && (t.a.op === '+' || t.a.op === '-') ? { k: 'paren', a: t.a } : t.a)}`;
        return `\\frac{${latex(strip(t.a))}}{${latex(strip(t.b))}}`;
      }
      // * or side by side: two numbers written as digits get a dot between them.
      const left = latex(t.a, inPower);
      const right = latex(t.b, inPower);
      return /\d$/.test(left) && /^\d/.test(right) ? `${left} \\cdot ${right}` : /[A-Za-z]$/.test(left) && /^[A-Za-z]/.test(right) ? `${left} ${right}` : `${left}${right}`;
    }
  }
}

// ---- The state --------------------------------------------------------------------

export interface TypedState {
  amplitudes: [C, C]; // of |0> and |1>, divided by the length
  length: number; // as typed: 1 when it was already a state
  vector: Vec3;
  latex: string; // the state as typed, as LaTeX
}

// The Bloch vector of a state's two amplitudes (of length 1).
export function blochVector(a: C, b: C): Vec3 {
  const c = mul([a[0], -a[1]], b); // conj(a)·b
  return [2 * c[0], 2 * c[1], abs2(a) - abs2(b)];
}

export function readState(typed: string): TypedState | { error: string } {
  try {
    const tree = new Reader(tokens(typed)).read();
    const v = value(tree);
    if (!('v' in v)) throw new Problem('That is a number, not a state: put a ket in it, such as |0>.');
    if (v.v.some((c) => !Number.isFinite(c[0]) || !Number.isFinite(c[1]))) throw new Problem('The state works out to a number too large or undefined.');
    const length = Math.sqrt(abs2(v.v[0]) + abs2(v.v[1]));
    if (length < 1e-12) throw new Problem('The state works out to 0, which isn’t a state.');
    const amplitudes: [C, C] = [
      [v.v[0][0] / length, v.v[0][1] / length],
      [v.v[1][0] / length, v.v[1][1] / length],
    ];
    return { amplitudes, length, vector: blochVector(amplitudes[0], amplitudes[1]), latex: latex(tree) };
  } catch (e) {
    if (e instanceof Problem) return { error: e.message };
    throw e;
  }
}

// ---- Showing a vector ----------------------------------------------------------------

// A number to two places for the panel, with a real minus sign and no "−0.00".
export function shown(n: number): string {
  const s = n.toFixed(2);
  return /^-0\.00$/.test(s) ? '0.00' : s.replace('-', '−');
}

export const vectorShown = (v: Vec3) => `(${v.map(shown).join(', ')})`;
export const lengthOf = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

// An angle as a fraction of π when it is one with a small denominator
// (π/4, 3π/8), else in radians to two places.
export function angleLatex(a: number): string {
  if (Math.abs(a) < 1e-9) return '0';
  for (const q of [1, 2, 3, 4, 6, 8, 12, 16]) {
    const p = Math.round((a / Math.PI) * q);
    if (p !== 0 && Math.abs(a - (p * Math.PI) / q) < 1e-6) {
      const sign = p < 0 ? '-' : '';
      const n = Math.abs(p) === 1 ? '' : String(Math.abs(p));
      return q === 1 ? `${sign}${n}\\pi` : `${sign}${n}\\pi/${q}`;
    }
  }
  return a.toFixed(2);
}

// θ and φ of a pure state's vector, as LaTeX: φ only off the poles.
export function anglesLatex(v: Vec3): string {
  const theta = Math.acos(Math.max(-1, Math.min(1, v[2] / (lengthOf(v) || 1))));
  if (Math.hypot(v[0], v[1]) < 1e-9) return `\\theta = ${angleLatex(theta)}`;
  let phi = Math.atan2(v[1], v[0]);
  if (phi < 0) phi += 2 * Math.PI;
  return `\\theta = ${angleLatex(theta)},\\ \\varphi = ${angleLatex(phi)}`;
}
