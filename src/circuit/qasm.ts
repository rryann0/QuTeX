// Reading OpenQASM 2 (docs/SPEC.md, "Circuit"), the format QSound and Qiskit's
// qasm2.dumps write. Gates come from qelib1.inc or from the file's own `gate`
// definitions, which are read for their name and size; their bodies are
// skipped, as the figure draws a defined gate as one box (or, for mcx, as
// controls over a target). `if` and `opaque` are refused, naming the line.

import { newOpId } from './model.ts';
import type { Circuit, Op, Register } from './model.ts';

export type QasmResult = { circuit: Circuit } | { error: string; line: number };

// qelib1.inc's gates (as Qiskit 2.2.1 ships it) and OpenQASM's own U and CX:
// how many angles and qubits each takes.
const QELIB1: Record<string, [params: number, qubits: number]> = {
  U: [3, 1],
  CX: [0, 2],
  u3: [3, 1],
  u2: [2, 1],
  u1: [1, 1],
  cx: [0, 2],
  id: [0, 1],
  u0: [1, 1],
  u: [3, 1],
  p: [1, 1],
  x: [0, 1],
  y: [0, 1],
  z: [0, 1],
  h: [0, 1],
  s: [0, 1],
  sdg: [0, 1],
  t: [0, 1],
  tdg: [0, 1],
  rx: [1, 1],
  ry: [1, 1],
  rz: [1, 1],
  sx: [0, 1],
  sxdg: [0, 1],
  cz: [0, 2],
  cy: [0, 2],
  swap: [0, 2],
  ch: [0, 2],
  ccx: [0, 3],
  cswap: [0, 3],
  crx: [1, 2],
  cry: [1, 2],
  crz: [1, 2],
  cu1: [1, 2],
  cp: [1, 2],
  cu3: [3, 2],
  csx: [0, 2],
  cu: [4, 2],
  rxx: [1, 2],
  rzz: [1, 2],
  rccx: [0, 3],
  rc3x: [0, 4],
  c3x: [0, 4],
  c3sqrtx: [0, 4],
  c4x: [0, 5],
};

type Token = { t: 'name' | 'num' | 'str' | 'sym'; s: string; at: number; line: number };

class Refused extends Error {
  line: number;
  constructor(line: number, message: string) {
    super(message);
    this.line = line;
  }
}

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  const re = /(\/\/[^\n]*)|(\n)|([ \t\r\f\v]+)|([A-Za-z_][A-Za-z0-9_]*)|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|("[^"\n]*")|(->|==|[;,()[\]{}+\-*/^])/y;
  let line = 1;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) throw new Refused(line, `Line ${line}: OpenQASM 2 has no “${src[at]}”.`);
    if (m[2]) line++;
    else if (m[4]) out.push({ t: 'name', s: m[4], at, line });
    else if (m[5]) out.push({ t: 'num', s: m[5], at, line });
    else if (m[6]) out.push({ t: 'str', s: m[6].slice(1, -1), at, line });
    else if (m[7]) out.push({ t: 'sym', s: m[7], at, line });
    at = re.lastIndex;
  }
  return out;
}

type Declared = Register & { first: number };

class Reader {
  private i = 0;
  private qregs = new Map<string, Declared>();
  private cregs = new Map<string, Declared>();
  private defined = new Map<string, [number, number]>();
  private defs: string[] = [];
  private qubits = 0;
  private clbits = 0;
  private ops: Op[] = [];
  private src: string;
  private ts: Token[];

  constructor(src: string) {
    this.src = src;
    this.ts = tokenize(src);
  }

  private get line() {
    return (this.ts[this.i] ?? this.ts[this.ts.length - 1])?.line ?? 1;
  }
  private refuse(message: string, line = this.line): never {
    throw new Refused(line, `Line ${line}: ${message}`);
  }
  private peek(s?: string) {
    const t = this.ts[this.i];
    return t && (s === undefined || t.s === s) ? t : undefined;
  }
  private take(s: string): Token {
    const t = this.ts[this.i];
    if (!t || t.s !== s) {
      // A ";" left off the end of a line is that line's fault, not the next's.
      const prev = this.ts[this.i - 1];
      if (s === ';' && prev && (!t || t.line > prev.line)) this.refuse('the line should end with “;”.', prev.line);
      this.refuse(t ? `“${s}” was expected before “${t.s}”.` : `“${s}” was expected at the end.`);
    }
    this.i++;
    return t;
  }
  private name(): Token {
    const t = this.ts[this.i];
    if (!t || t.t !== 'name') this.refuse(t ? `a name was expected before “${t.s}”.` : 'a name was expected at the end.');
    this.i++;
    return t;
  }
  private int(): number {
    const t = this.ts[this.i];
    if (!t || t.t !== 'num' || !/^\d+$/.test(t.s)) this.refuse('a whole number was expected.');
    this.i++;
    return Number(t.s);
  }

  read(): Circuit {
    if (this.peek('OPENQASM')) {
      this.i++;
      const v = this.ts[this.i++];
      if (!v || !/^2(\.\d+)?$/.test(v.s)) this.refuse('only OpenQASM 2 can be read.', v?.line);
      this.take(';');
    }
    while (this.i < this.ts.length) this.statement();
    if (this.qubits === 0) this.refuse('the circuit has no qubits (no qreg line).');
    const regs = (m: Map<string, Declared>) => [...m.values()].map(({ name, size }) => ({ name, size }));
    return { qubits: this.qubits, ops: this.ops, frame: { qregs: regs(this.qregs), cregs: regs(this.cregs), defs: this.defs } };
  }

  private statement() {
    const t = this.name();
    switch (t.s) {
      case 'include': {
        const file = this.ts[this.i++];
        if (!file || file.t !== 'str') this.refuse('include needs a file name in quotes.', t.line);
        if (file.s !== 'qelib1.inc') this.refuse(`only qelib1.inc can be included, not ${file.s}.`, t.line);
        this.take(';');
        return;
      }
      case 'qreg':
      case 'creg': {
        const name = this.name().s;
        this.take('[');
        const size = this.int();
        this.take(']');
        this.take(';');
        const regs = t.s === 'qreg' ? this.qregs : this.cregs;
        if (this.qregs.has(name) || this.cregs.has(name)) this.refuse(`${name} is declared twice.`, t.line);
        if (t.s === 'qreg') {
          regs.set(name, { name, size, first: this.qubits });
          this.qubits += size;
        } else {
          regs.set(name, { name, size, first: this.clbits });
          this.clbits += size;
        }
        return;
      }
      case 'gate':
        return this.definition(t);
      case 'opaque':
        return this.refuse('opaque gates have no definition, so they can’t be drawn.', t.line);
      case 'if':
        return this.refuse('a gate that runs only after a measurement (if) can’t be drawn.', t.line);
      case 'measure': {
        const q = this.argument(this.qregs);
        this.take('->');
        const c = this.argument(this.cregs);
        this.take(';');
        if (q.length !== c.length && q.length > 1 && c.length > 1) this.refuse('measure needs registers of the same size.', t.line);
        for (const [k, qs] of q.entries()) this.ops.push({ id: newOpId(), gate: 'measure', qubits: [qs], params: [], clbit: c.length === 1 ? c[0] : c[k] });
        return;
      }
      case 'reset': {
        for (const q of this.argument(this.qregs)) this.ops.push({ id: newOpId(), gate: 'reset', qubits: [q], params: [] });
        this.take(';');
        return;
      }
      case 'barrier': {
        const qubits = this.arguments().flat();
        this.take(';');
        this.ops.push({ id: newOpId(), gate: 'barrier', qubits: [...new Set(qubits)].sort((a, b) => a - b), params: [] });
        return;
      }
      default:
        return this.call(t);
    }
  }

  // gate name(params) a, b { body }: its size is kept, its body skipped.
  private definition(t: Token) {
    const name = this.name().s;
    let params = 0;
    if (this.peek('(')) {
      this.i++;
      while (!this.peek(')')) {
        this.name();
        params++;
        if (!this.peek(')')) this.take(',');
      }
      this.take(')');
    }
    let qubits = 1;
    this.name();
    while (this.peek(',')) {
      this.i++;
      this.name();
      qubits++;
    }
    this.take('{');
    for (let depth = 1; depth > 0; this.i++) {
      const b = this.ts[this.i];
      if (!b) this.refuse(`the definition of ${name} never closes.`, t.line);
      if (b.s === '{') depth++;
      else if (b.s === '}') depth--;
    }
    this.defined.set(name, [params, qubits]);
    this.defs.push(this.src.slice(t.at, this.ts[this.i - 1].at + 1));
  }

  // A gate applied to qubits: h q[0]; cx q[0],q[1]; ry(pi/4) q; …
  private call(t: Token) {
    const size = this.defined.get(t.s) ?? QELIB1[t.s];
    if (!size) this.refuse(`there is no gate called ${t.s} (qelib1.inc doesn’t have it and the file doesn’t define it).`, t.line);
    const params: string[] = [];
    if (this.peek('(')) {
      this.i++;
      let depth = 0;
      let start = this.ts[this.i]?.at;
      for (;;) {
        const p = this.ts[this.i];
        if (!p) this.refuse(`the angles of ${t.s} never close.`, t.line);
        if (depth === 0 && (p.s === ',' || p.s === ')')) {
          const text = this.src.slice(start, p.at).trim();
          if (!text) this.refuse(`${t.s} has an empty angle.`, p.line);
          params.push(text);
          this.i++;
          if (p.s === ')') break;
          start = this.ts[this.i]?.at;
          continue;
        }
        if (p.s === '(') depth++;
        else if (p.s === ')') depth--;
        this.i++;
      }
    }
    const args = this.arguments();
    this.take(';');
    if (params.length !== size[0]) this.refuse(`${t.s} takes ${count(size[0], 'angle')}, not ${params.length}.`, t.line);
    if (args.length !== size[1]) this.refuse(`${t.s} acts on ${count(size[1], 'qubit')}, not ${args.length}.`, t.line);
    // A whole register stands for each of its qubits in turn.
    const n = Math.max(...args.map((a) => a.length));
    if (args.some((a) => a.length !== 1 && a.length !== n)) this.refuse(`the registers given to ${t.s} differ in size.`, t.line);
    for (let k = 0; k < n; k++) {
      const qubits = args.map((a) => (a.length === 1 ? a[0] : a[k]));
      if (new Set(qubits).size !== qubits.length) this.refuse(`${t.s} uses a qubit twice.`, t.line);
      this.ops.push({ id: newOpId(), gate: t.s, qubits, params: [...params] });
    }
  }

  private arguments(): number[][] {
    const args = [this.argument(this.qregs)];
    while (this.peek(',')) {
      this.i++;
      args.push(this.argument(this.qregs));
    }
    return args;
  }

  // q[2] (one qubit) or q (all of the register), as qubit numbers.
  private argument(regs: Map<string, Declared>): number[] {
    const t = this.name();
    const reg = regs.get(t.s);
    if (!reg) this.refuse(`there is no ${regs === this.qregs ? 'qreg' : 'creg'} called ${t.s}.`, t.line);
    if (!this.peek('[')) return Array.from({ length: reg.size }, (_, k) => reg.first + k);
    this.i++;
    const k = this.int();
    this.take(']');
    if (k >= reg.size) this.refuse(`${t.s}[${k}] is past the end of ${t.s}, which has ${reg.size}.`, t.line);
    return [reg.first + k];
  }
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

export function readQasm(src: string): QasmResult {
  try {
    return { circuit: new Reader(src).read() };
  } catch (e) {
    if (e instanceof Refused) return { error: e.message, line: e.line };
    throw e;
  }
}
