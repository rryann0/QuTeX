// One qubit of a circuit on the Bloch sphere (docs/SPEC.md, "Bloch sphere"):
// the circuit's state after its first k gates, worked out by QuTeX's own
// simulator, then the qubit's reduced state, whose Bloch vector is inside the
// sphere when the qubit is entangled with the others. Checked against
// Qiskit's partial_trace in tests/bloch.test.ts.
//
// The gates one can stop after are those before the circuit's first
// measurement or reset, which would leave no one state; barriers aren't gates.

import { readQasm } from '../circuit/qasm.ts';
import type { Circuit, Op } from '../circuit/model.ts';
import { listGate } from '../circuit/edit.ts';
import type { Vec3 } from '../latex/model.ts';
import { stateOf } from './run.ts';
import type { State } from './state.ts';

// The most qubits a circuit for a Bloch sphere may have: the most a pasted
// circuit's figure has, and quick to work out as the panel's slider moves.
export const BLOCH_MAX_QUBITS = 16;

// The gates of `c` one can stop after, and what ends them: its first
// measurement or reset, or nothing.
export function blochSteps(c: Circuit): { steps: Op[]; end: 'measure' | 'reset' | null } {
  const steps: Op[] = [];
  for (const o of c.ops) {
    if (o.gate === 'measure' || o.gate === 'reset') return { steps, end: o.gate };
    if (o.gate !== 'barrier') steps.push(o);
  }
  return { steps, end: null };
}

// "H on q2", "CNOT on q0, q1".
export function stepName(o: Op): string {
  return `${listGate.get(o.gate)?.short ?? o.gate} on ${o.qubits.map((q) => `q${q}`).join(', ')}`;
}

// The Bloch vector of qubit q in a state of several qubits: from its reduced
// state ρ, x = 2 Re ρ₀₁, y = −2 Im ρ₀₁, z = ρ₀₀ − ρ₁₁.
export function reducedVector(state: State, q: number): Vec3 {
  const { re, im } = state;
  const bit = 1 << q;
  let p0 = 0;
  let p1 = 0;
  let cr = 0; // conj(a)·b summed over the other qubits: ρ₁₀
  let ci = 0;
  for (let i = 0; i < re.length; i++) {
    if (i & bit) continue;
    const j = i | bit;
    const ar = re[i];
    const ai = im[i];
    const br = re[j];
    const bi = im[j];
    p0 += ar * ar + ai * ai;
    p1 += br * br + bi * bi;
    cr += ar * br + ai * bi;
    ci += ar * bi - ai * br;
  }
  return [2 * cr, 2 * ci, p0 - p1];
}

export interface FromCircuit {
  vector: Vec3;
  qubits: number;
  steps: Op[];
  end: 'measure' | 'reset' | null;
}

// Qubit `qubit` of the circuit `qasm` after its first `after` gates, or why
// it can't be worked out.
export function blochFrom(qasm: string, qubit: number, after: number): FromCircuit | { error: string } {
  const read = readQasm(qasm);
  if ('error' in read) return { error: read.error };
  const c = read.circuit;
  if (c.qubits > BLOCH_MAX_QUBITS) return { error: `The circuit has ${c.qubits} qubits; a Bloch sphere is taken from a circuit of up to ${BLOCH_MAX_QUBITS}.` };
  const { steps, end } = blochSteps(c);
  if (!Number.isInteger(qubit) || qubit < 0 || qubit >= c.qubits) return { error: `The circuit has no qubit q${qubit}.` };
  if (!Number.isInteger(after) || after < 0 || after > steps.length)
    return { error: `The circuit has ${steps.length} gate${steps.length === 1 ? '' : 's'}${end ? ` before its first ${end === 'measure' ? 'measurement' : 'reset'}` : ''}, not ${after}.` };
  // The ops up to the chosen gate, barriers included.
  const cut = after === 0 ? 0 : c.ops.indexOf(steps[after - 1]) + 1;
  const state = stateOf({ ...c, ops: c.ops.slice(0, cut) });
  if ('error' in state) return { error: state.error };
  return { vector: reducedVector(state, qubit), qubits: c.qubits, steps, end };
}
