// Pasting OpenQASM into the document (docs/SPEC.md, "Circuit"): one circuit,
// or QSound's .qasm download, which holds every circuit of a piece, each after
// a comment line naming it:
//
//   // Harmony walk 2: 4 qubits, 1024 shots, seed 1197    (QSound's page)
//   // Harmony walk 2                                     (compose.py)
//   OPENQASM 2.0;
//   …
//
// Each circuit of up to MAX_QUBITS qubits becomes a block, labeled from its
// name; bigger ones are left out and named (decision of 2026-12-05).

import { readQasm } from './qasm.ts';

export const MAX_QUBITS = 16;

export interface PastedCircuit {
  name: string | null; // from its comment line, without what follows a ':'
  qasm: string;
  qubits: number;
}

// null: the text isn't OpenQASM, so it pastes as text.
export type Pasted = { circuits: PastedCircuit[]; tooBig: PastedCircuit[] } | { error: string } | null;

const isComment = (l: string) => l.trim() === '' || l.trim().startsWith('//');

export function readPasted(text: string): Pasted {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const starts = lines.flatMap((l, i) => (/^\s*OPENQASM\b/.test(l) ? [i] : []));
  // OpenQASM, with nothing but comments and blank lines before it.
  if (!starts.length || !lines.slice(0, starts[0]).every(isComment)) return null;
  const circuits: PastedCircuit[] = [];
  const tooBig: PastedCircuit[] = [];
  for (const [k, start] of starts.entries()) {
    // The comment lines just before a circuit name it; they end the circuit above.
    let end = starts[k + 1] ?? lines.length;
    while (end > start + 1 && isComment(lines[end - 1])) end--;
    let first = start;
    while (first > 0 && isComment(lines[first - 1]) && lines[first - 1].trim() !== '') first--;
    const comment = lines.slice(first, start).find((l) => l.trim() !== '');
    const name = comment ? comment.trim().replace(/^\/\/\s*/, '').split(':')[0].trim() || null : null;
    const qasm = lines.slice(start, end).join('\n').trim();
    const read = readQasm(qasm);
    if ('error' in read) return { error: name ? `${name}: ${read.error}` : read.error };
    const c = { name, qasm, qubits: read.circuit.qubits };
    (c.qubits > MAX_QUBITS ? tooBig : circuits).push(c);
  }
  return { circuits, tooBig };
}

// "fig:harmony-walk-2" for "Harmony walk 2", unlike any label in `taken`.
export function labelFor(name: string | null, taken: Set<string>): string {
  const stem = (name ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const base = `fig:${stem || 'circuit'}`;
  if (!taken.has(base) && stem) return base;
  for (let n = stem ? 2 : 1; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// "Left out Groove (80 qubits) and Melody (96 qubits): too many qubits for a figure."
export function leftOutNote(tooBig: PastedCircuit[]): string | null {
  if (!tooBig.length) return null;
  const names = tooBig.map((c) => `${c.name ?? 'a circuit'} (${c.qubits} qubits)`);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  return `Left out ${list}: too many qubits for a figure.`;
}
