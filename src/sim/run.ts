// QuTeX's simulator (docs/SPEC.md, "Histogram"): the exact chance of each
// outcome of a circuit, and counts drawn from those chances for a number of
// shots with a seed. Checked against Qiskit and Qiskit Aer in
// tests/sim.test.ts, from results saved in tests/fixtures/sim/.
//
// An outcome is what the circuit's measurements write into its classical
// bits, written as Qiskit writes it, the highest bit first: measuring q₁ into
// c[1] and q₀ into c[0] gives outcomes 00, 01, 10, 11, read c₁c₀. Only bits
// some measurement writes are in it.
//
// How the chances are worked out: the state is followed gate by gate. A
// measurement that nothing comes after on its qubit is read at the end from
// the final state. A measurement in the middle of the circuit, or a reset,
// splits the run in two, one part for each result with its chance, and each
// part goes on from there.

import { readQasm } from '../circuit/qasm.ts';
import type { Circuit } from '../circuit/model.ts';
import { angleValue } from './angle.ts';
import { readDefinition } from './defs.ts';
import type { Definition } from './defs.ts';
import { GATES, QELIB1_DEFINITIONS, X } from './gates.ts';
import type { M2 } from './gates.ts';
import { random } from './random.ts';
import { State } from './state.ts';

// The most qubits a circuit may have (his pick of 2026-12-06): 2^24
// amplitudes, 256 MB.
export const MAX_QUBITS = 24;
// The most amplitudes held at once by the parts of a run split by
// measurements in the middle of the circuit: as many as one 24-qubit state.
const MAX_AMPLITUDES = 2 ** 24;
// The most classical bits an outcome can have.
export const MAX_OUTCOME_BITS = 24;
export const MAX_SHOTS = 1_000_000;
// A part of a run whose chance is below this is dropped.
const TINY = 1e-14;

export type SimError = {
  error: string;
  why: 'qasm' | 'no-measure' | 'too-many-qubits' | 'too-many-bits' | 'definition' | 'memory' | 'shots' | 'seed';
};

export type Chances = {
  // The classical bits an outcome is made of, highest first, as Qiskit
  // writes them (numbered across the cregs in the order they are declared).
  clbits: number[];
  // For each of those bits, the qubit measured into it, or null when
  // measurements of different qubits write it.
  from: (number | null)[];
  // Each outcome's chance; an outcome's index is the outcome read as a binary
  // number (011 is 3).
  chances: Float64Array;
};

type Prim =
  | { k: 'u'; t: number; controls: number[]; m: M2 }
  | { k: 'swap'; a: number; b: number; controls: number[] }
  | { k: 'm4'; a: number; b: number; m: Float64Array }
  // terminal: nothing comes after it on its qubit, so it is read from the
  // final state; overwritten: as terminal, but a later measurement writes its
  // bit, so it changes nothing.
  | { k: 'measure'; q: number; c: number; how: 'split' | 'terminal' | 'overwritten' }
  | { k: 'reset'; q: number };

class Refused extends Error {
  why: SimError['why'];
  constructor(why: SimError['why'], message: string) {
    super(message);
    this.why = why;
  }
}

const QELIB1_DEFS = new Map(
  QELIB1_DEFINITIONS.map((d) => {
    const r = readDefinition(d) as Definition;
    return [r.name, r];
  }),
);

// The circuit as steps the state can take: defined gates replaced by their
// bodies, angles worked out.
function steps(c: Circuit): Prim[] {
  const defs = new Map<string, Definition>();
  for (const text of c.frame?.defs ?? []) {
    const d = readDefinition(text);
    if ('error' in d) throw new Refused('definition', d.error);
    defs.set(d.name, d);
  }
  const out: Prim[] = [];
  const value = (src: string, names: Record<string, number>, where: string): number => {
    const v = angleValue(src, names);
    if (typeof v !== 'number') throw new Refused(where ? 'definition' : 'qasm', where ? `${where}: ${v.error}` : v.error);
    return v;
  };
  // `inside`: the definition being run, for messages; '' at the top level.
  function gate(name: string, params: number[], qubits: number[], inside: string, depth: number) {
    // As the reader does, a gate the file defines comes before qelib1.inc's.
    const def = defs.get(name) ?? (GATES[name] ? undefined : QELIB1_DEFS.get(name));
    if (def) {
      const where = `The definition of ${def.name}`;
      if (depth > 64) throw new Refused('definition', `${where} calls itself.`);
      if (params.length !== def.params.length || qubits.length !== def.qubits)
        throw new Refused('definition', `${where} takes ${def.params.length} angles and ${def.qubits} qubits${inside ? ` (called in ${inside})` : ''}.`);
      const names = Object.fromEntries(def.params.map((p, k) => [p, params[k]]));
      for (const call of def.body)
        gate(
          call.gate,
          call.params.map((p) => value(p, names, where)),
          call.args.map((a) => qubits[a]),
          def.name,
          depth + 1,
        );
      return;
    }
    const g = GATES[name];
    if (!g) throw new Refused('definition', `The definition of ${inside} uses ${name}, which isn’t a gate qelib1.inc or the file defines.`);
    if (params.length !== g.params || qubits.length !== g.qubits) throw new Refused('definition', `The definition of ${inside} gives ${name} the wrong number of angles or qubits.`);
    if (new Set(qubits).size !== qubits.length) throw new Refused('definition', `The definition of ${inside} uses a qubit twice in ${name}.`);
    const k = g.kernel(params);
    if (k.k === 'u') out.push({ k: 'u', t: qubits[qubits.length - 1], controls: qubits.slice(0, k.controls), m: k.m });
    else if (k.k === 'swap') out.push({ k: 'swap', a: qubits[qubits.length - 2], b: qubits[qubits.length - 1], controls: qubits.slice(0, k.controls) });
    else if (k.k === 'm4') out.push({ k: 'm4', a: qubits[0], b: qubits[1], m: k.m });
  }

  c.ops.forEach((o, i) => {
    if (o.gate === 'barrier') return;
    if (o.gate === 'reset') return out.push({ k: 'reset', q: o.qubits[0] });
    if (o.gate === 'measure') {
      const q = o.qubits[0];
      const bit = o.clbit ?? q;
      const later = c.ops.slice(i + 1);
      const touched = later.some((l) => l.gate !== 'barrier' && l.qubits.includes(q));
      const written = later.some((l) => l.gate === 'measure' && (l.clbit ?? l.qubits[0]) === bit);
      return out.push({ k: 'measure', q, c: bit, how: touched ? 'split' : written ? 'overwritten' : 'terminal' });
    }
    gate(
      o.gate,
      o.params.map((p) => value(p, {}, '')),
      o.qubits,
      '',
      0,
    );
  });
  return out;
}

// The state after a circuit's gates, for a circuit with no measurement or
// reset (they would split it). Compared with Qiskit's state in the tests.
export function stateAfter(qasm: string): State | SimError {
  const read = readQasm(qasm);
  if ('error' in read) return { error: read.error, why: 'qasm' };
  return stateOf(read.circuit);
}

// The same for a circuit already read (a Bloch sphere's, cut after a gate).
export function stateOf(c: Circuit): State | SimError {
  if (c.qubits > MAX_QUBITS) return { error: `The circuit has ${c.qubits} qubits; the simulator takes up to ${MAX_QUBITS}.`, why: 'too-many-qubits' };
  try {
    const state = new State(c.qubits);
    for (const s of steps(c)) {
      if (s.k === 'u') state.apply(s.t, s.controls, s.m);
      else if (s.k === 'swap') state.swap(s.a, s.b, s.controls);
      else if (s.k === 'm4') state.apply4(s.a, s.b, s.m);
      else return { error: 'The circuit has a measurement or reset, so it has no one state.', why: 'qasm' };
    }
    return state;
  } catch (e) {
    if (e instanceof Refused) return { error: e.message, why: e.why };
    throw e;
  }
}

type Part = { chance: number; state: State; bits: number };

// Each outcome's exact chance, or why the circuit can't be run.
export function exactChances(qasm: string): Chances | SimError {
  const read = readQasm(qasm);
  if ('error' in read) return { error: read.error, why: 'qasm' };
  return chancesOf(read.circuit);
}

export function chancesOf(c: Circuit): Chances | SimError {
  try {
    return run(c);
  } catch (e) {
    if (e instanceof Refused) return { error: e.message, why: e.why };
    throw e;
  }
}

function run(c: Circuit): Chances {
  if (c.qubits > MAX_QUBITS) throw new Refused('too-many-qubits', `The circuit has ${c.qubits} qubits; the simulator takes up to ${MAX_QUBITS}.`);
  const measures = c.ops.filter((o) => o.gate === 'measure');
  if (!measures.length) throw new Refused('no-measure', 'The circuit has no measurement, so there is nothing to count. Add one first.');

  // The bits outcomes are made of, lowest first here (outcome bit k is
  // written[k]); Chances lists them highest first.
  const written = [...new Set(measures.map((o) => o.clbit ?? o.qubits[0]))].sort((a, b) => a - b);
  if (written.length > MAX_OUTCOME_BITS) throw new Refused('too-many-bits', `The measurements write ${written.length} bits; an outcome can have up to ${MAX_OUTCOME_BITS}.`);
  const place = new Map(written.map((c, k) => [c, k]));
  const from = written.map((bit) => {
    const qs = new Set(measures.filter((o) => (o.clbit ?? o.qubits[0]) === bit).map((o) => o.qubits[0]));
    return qs.size === 1 ? [...qs][0] : null;
  });

  const prims = steps(c);
  let parts: Part[] = [{ chance: 1, state: new State(c.qubits), bits: 0 }];
  // Splits every part by what qubit q reads; `then` finishes each new part.
  const split = (q: number, then: (p: Part, v: 0 | 1) => void) => {
    const next: Part[] = [];
    for (const [at, p] of parts.entries()) {
      const one = p.state.chanceOfOne(q);
      const results: [0 | 1, number][] = [
        [0, 1 - one],
        [1, one],
      ];
      const kept = results.filter(([, ch]) => ch * p.chance > TINY);
      // The parts there will be at least, checked before a state is copied.
      if ((next.length + kept.length + parts.length - at - 1) * 2 ** c.qubits > MAX_AMPLITUDES)
        throw new Refused('memory', `The measurements and resets in the middle of the circuit split it into more parts than fit in memory with ${c.qubits} qubits.`);
      kept.forEach(([v, ch], k) => {
        const state = k === kept.length - 1 ? p.state : p.state.copy();
        if (ch < 1 - TINY) state.collapse(q, v, ch);
        const part = { chance: p.chance * ch, state, bits: p.bits };
        then(part, v);
        next.push(part);
      });
    }
    parts = next;
  };

  const terminal: [q: number, k: number][] = [];
  for (const s of prims) {
    if (s.k === 'u') for (const p of parts) p.state.apply(s.t, s.controls, s.m);
    else if (s.k === 'swap') for (const p of parts) p.state.swap(s.a, s.b, s.controls);
    else if (s.k === 'm4') for (const p of parts) p.state.apply4(s.a, s.b, s.m);
    else if (s.k === 'reset') split(s.q, (p, v) => v && p.state.apply(s.q, [], X));
    else if (s.how === 'terminal') terminal.push([s.q, place.get(s.c)!]);
    else if (s.how === 'split') {
      const k = place.get(s.c)!;
      split(s.q, (p, v) => (p.bits = (p.bits & ~(1 << k)) | (v << k)));
    }
  }

  // Reading the terminal measurements from each part's final state: an
  // amplitude's index gives the qubits' values, and three tables of 256 turn
  // its bytes into the outcome's bits.
  const tables = [0, 1, 2].map((byte) => {
    const t = new Int32Array(256);
    for (let v = 0; v < 256; v++) for (const [q, k] of terminal) if (q >> 3 === byte && v & (1 << (q & 7))) t[v] |= 1 << k;
    return t;
  });
  let tmask = 0;
  for (const [, k] of terminal) tmask |= 1 << k;
  const chances = new Float64Array(2 ** written.length);
  for (const p of parts) {
    const { re, im } = p.state;
    const fixed = p.bits & ~tmask;
    for (let i = 0; i < re.length; i++) {
      const a = re[i] * re[i] + im[i] * im[i];
      if (a === 0) continue;
      chances[fixed | tables[0][i & 255] | tables[1][(i >> 8) & 255] | tables[2][(i >> 16) & 255]] += p.chance * a;
    }
  }
  return { clbits: [...written].reverse(), from: [...from].reverse(), chances };
}

// Counts for `shots` shots drawn from the chances with `seed`: each shot takes
// a number in [0, 1) from the seed's random numbers and lands on the outcome
// whose share of the running total holds it.
export function drawShots(chances: Float64Array, shots: number, seed: number): Uint32Array {
  const total = new Float64Array(chances.length);
  let sum = 0;
  chances.forEach((ch, i) => (total[i] = sum += ch));
  const next = random(seed);
  const counts = new Uint32Array(chances.length);
  for (let s = 0; s < shots; s++) {
    const x = next() * sum;
    let lo = 0;
    let hi = total.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (total[mid] > x) hi = mid;
      else lo = mid + 1;
    }
    counts[lo]++;
  }
  return counts;
}

// A run's counts: every outcome with its count, in order (000, 001, …), or
// why it can't be run.
export type Run = { clbits: number[]; from: (number | null)[]; counts: [string, number][] };

export function runShots(qasm: string, shots: number, seed: number): Run | SimError {
  if (!Number.isInteger(shots) || shots < 1 || shots > MAX_SHOTS) return { error: `Shots must be a whole number from 1 to ${MAX_SHOTS.toLocaleString('en')}.`, why: 'shots' };
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) return { error: 'The seed must be a whole number from 0 to 4294967295.', why: 'seed' };
  const ch = exactChances(qasm);
  if ('error' in ch) return ch;
  const counts = drawShots(ch.chances, shots, seed);
  return { clbits: ch.clbits, from: ch.from, counts: outcomes(ch.clbits.length, (i) => counts[i]) };
}

// Every outcome of `bits` bits, in order, with its value.
export function outcomes(bits: number, value: (i: number) => number): [string, number][] {
  return Array.from({ length: 2 ** bits }, (_, i) => [bits ? i.toString(2).padStart(bits, '0') : '', value(i)]);
}
