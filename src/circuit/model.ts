// A circuit as its figure draws it (docs/SPEC.md, "Circuit"): read from
// OpenQASM 2 (qasm.ts) and written as quantikz (quantikz.ts). The block keeps
// the OpenQASM itself; this is what is read from it.

export type Op = {
  id: number;
  // OpenQASM's name for it: h, cx, mcx, measure, barrier, reset, or any gate
  // qelib1.inc or the file defines.
  gate: string;
  qubits: number[]; // as OpenQASM lists them, controls first; all of them for a barrier
  params: string[]; // its angles, as the file writes them
  // For a measure: the classical bit it writes, counted across the cregs in
  // the order they are declared. Left out, it is the bit with the qubit's
  // number (a measure placed or moved in the circuit editor).
  clbit?: number;
};

export type Register = { name: string; size: number };

// What the OpenQASM declares besides its gates, kept so the circuit editor
// writes it back (write.ts): the registers in the order they are declared,
// and the file's own gate definitions as written.
export type Frame = { qregs: Register[]; cregs: Register[]; defs: string[] };

export type Circuit = { qubits: number; ops: Op[]; frame?: Frame };

let lastId = 0;
export const newOpId = (): number => ++lastId;

// The wires an op covers: a gate on qubits 0 and 2 also crosses wire 1 with
// its line or box, so nothing else can sit on wire 1 in that column.
export function span(o: Op): [number, number] {
  return [Math.min(...o.qubits), Math.max(...o.qubits)];
}

export type Layout = {
  col: Map<number, number>; // op id to its column
  ncols: number; // columns with gates in them
};

// Each gate goes in the first column where all its wires are free. A barrier
// takes no column: the gates after it on its wires start at or after the
// furthest column used so far on those wires.
export function layout(c: Circuit): Layout {
  const free = new Array<number>(c.qubits).fill(0);
  const col = new Map<number, number>();
  for (const o of c.ops) {
    const [lo, hi] = span(o);
    let k = 0;
    for (let q = lo; q <= hi; q++) k = Math.max(k, free[q]);
    col.set(o.id, k);
    for (let q = lo; q <= hi; q++) free[q] = o.gate === 'barrier' ? k : k + 1;
  }
  return { col, ncols: Math.max(0, ...free) };
}

// ---- Angles -----------------------------------------------------------------
// OpenQASM 2 angles: numbers, pi, + - * / ^, brackets, and the functions sin,
// cos, tan, exp, ln and sqrt. The figure writes them as the file has them
// (docs/SPEC.md): pi as \pi, 3*pi/4 as 3\pi/4, sqrt(2) as \sqrt{2}.

type Tok = { t: 'num' | 'pi' | 'name' | 'op' | 'open' | 'close'; s: string };

function tokens(src: string): Tok[] | null {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|(pi|π)(?![A-Za-z0-9_])|([A-Za-z_][A-Za-z0-9_]*)|([+\-*/^])|(\()|(\)))/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) break;
    if (m[1]) out.push({ t: 'num', s: m[1] });
    else if (m[2]) out.push({ t: 'pi', s: 'pi' });
    else if (m[3]) out.push({ t: 'name', s: m[3] });
    else if (m[4]) out.push({ t: 'op', s: m[4] });
    else if (m[5]) out.push({ t: 'open', s: '(' });
    else if (m[6]) out.push({ t: 'close', s: ')' });
    at = re.lastIndex;
  }
  return src.slice(at).trim() === '' ? out : null;
}

const FUNCTIONS: Record<string, string> = { sin: '\\sin', cos: '\\cos', tan: '\\tan', exp: '\\exp', ln: '\\ln' };

const textLatex = (s: string) => `\\mathrm{${s.replace(/[_#%&$]/g, (c) => '\\' + c)}}`;

// An angle as the figure shows it.
export function angleLatex(src: string): string {
  const ts = tokens(src);
  if (!ts) return textLatex(src.trim());
  // The bracketed group starting at `i` (an "("), as LaTeX without its brackets.
  const group = (i: number): [string, number] => {
    let depth = 0;
    let j = i;
    for (; j < ts.length; j++) {
      if (ts[j].t === 'open') depth++;
      else if (ts[j].t === 'close' && --depth === 0) break;
    }
    return [run(i + 1, j), j + 1];
  };
  // One thing ^ can raise: a token, or a bracketed group with its brackets.
  const atom = (i: number): [string, number] => {
    if (ts[i]?.t === 'open') {
      const [inner, next] = group(i);
      return [`(${inner})`, next];
    }
    return [run(i, i + 1), i + 1];
  };
  function run(from: number, to: number): string {
    let out = '';
    for (let i = from; i < to; i++) {
      const t = ts![i];
      const prev = ts![i - 1];
      const next = ts![i + 1];
      if (t.t === 'pi') out += '\\pi';
      else if (t.t === 'name') {
        if (t.s === 'sqrt' && next?.t === 'open') {
          const [inner, after] = group(i + 1);
          out += `\\sqrt{${inner}}`;
          i = after - 1;
        } else out += FUNCTIONS[t.s] ?? textLatex(t.s);
      } else if (t.t === 'op' && t.s === '*') {
        // 3*pi is written 3\pi, as on paper; other products get a dot.
        out += i > from && prev?.t === 'num' && (next?.t === 'pi' || next?.t === 'name') ? '' : '\\cdot ';
      } else if (t.t === 'op' && t.s === '^') {
        const [raised, after] = atom(i + 1);
        out += `^{${raised}}`;
        i = after - 1;
      } else out += t.s;
    }
    return out;
  }
  return run(0, ts.length);
}
