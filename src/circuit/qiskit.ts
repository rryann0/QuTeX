// Circuits from Qiskit code (docs/SPEC.md, "Circuit"; v0.3 step 4): the code
// is run by the user's own Python (src-tauri/python/qiskit_code.py), and each
// QuantumCircuit it leaves in a variable comes back as OpenQASM 2, written by
// Qiskit. Each becomes a circuit block labelled from its variable's name
// (qc → fig:qc); one of more than MAX_QUBITS qubits is left out and named
// (his pick of 2026-12-06), as when pasting OpenQASM.

import type { QiskitAnswer } from '../file/python.ts';
import { readQasm } from './qasm.ts';
import { MAX_QUBITS } from './paste.ts';
import type { PastedCircuit } from './paste.ts';

// Text that imports Qiskit: ⌘V of it asks whether to run it (his pick of
// 2026-12-06), rather than pasting it as text.
export function looksLikeQiskit(text: string): boolean {
  return /^[ \t]*(?:from[ \t]+qiskit(?:[.\w]*)[ \t]+import\b|import[ \t]+qiskit\b)/m.test(text);
}

export interface QiskitCircuits {
  circuits: PastedCircuit[];
  tooBig: PastedCircuit[];
  failed: { name: string; error: string }[]; // circuits that couldn't become OpenQASM QuTeX reads
}

// What the code gave, as circuits to put in; or why the code stopped.
export function qiskitCircuits(answer: QiskitAnswer): QiskitCircuits | { error: string } {
  if ('error' in answer) return { error: answer.line ? `The code stopped at line ${answer.line}: ${answer.error}` : `The code stopped: ${answer.error}` };
  const out: QiskitCircuits = { circuits: [], tooBig: [], failed: [] };
  for (const c of answer.circuits) {
    if ('error' in c) {
      out.failed.push({ name: c.name, error: `Qiskit couldn’t write it as OpenQASM 2. ${c.error}` });
      continue;
    }
    const read = readQasm(c.qasm);
    if ('error' in read) {
      out.failed.push({ name: c.name, error: `QuTeX can’t read the OpenQASM Qiskit wrote for it. ${read.error}` });
      continue;
    }
    const p = { name: c.name, qasm: c.qasm, qubits: read.circuit.qubits };
    (p.qubits > MAX_QUBITS ? out.tooBig : out.circuits).push(p);
  }
  return out;
}

// "Couldn't put in ansatz: Qiskit couldn't write it as OpenQASM 2. …"
export function failedNotes(failed: QiskitCircuits['failed']): string[] {
  return failed.map((f) => `Couldn’t put in ${f.name}: ${f.error}`);
}

// When the code ran but left no circuit in a variable.
export const NO_CIRCUITS = 'The code ran, but left no QuantumCircuit in a variable.';
