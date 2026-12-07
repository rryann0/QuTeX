// Circuits in the .tex (docs/SPEC.md, "Circuit"): reading OpenQASM 2 (the
// spec's sample, QSound's export), writing quantikz, and reading a marked
// circuit figure back with the hand-edit check.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readQasm } from '../src/circuit/qasm.ts';
import { toQuantikz } from '../src/circuit/quantikz.ts';
import { angleLatex } from '../src/circuit/model.ts';
import type { Circuit } from '../src/circuit/model.ts';
import { readCircuit } from '../src/latex/circuit.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';
import { numbering } from '../src/latex/numbering.ts';
import type { CircuitData } from '../src/latex/model.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

function circuit(qasm: string): Circuit {
  const r = readQasm(qasm);
  if ('error' in r) throw new Error(r.error);
  return r.circuit;
}
const ops = (qasm: string) => circuit(qasm).ops.map((o) => `${o.gate}${o.params.length ? `(${o.params.join(',')})` : ''} ${o.qubits.join(',')}`);
const error = (qasm: string) => {
  const r = readQasm(qasm);
  return 'error' in r ? r.error : null;
};
const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';

// The spec's sample circuit, as docs/SPEC.md shows it.
const SAMPLE_QASM = [
  'OPENQASM 2.0;',
  'include "qelib1.inc";',
  'qreg q[2];',
  'creg c[2];',
  'h q;',
  'cz q[0],q[1];',
  'h q;',
  'x q;',
  'cz q[0],q[1];',
  'x q;',
  'h q;',
  'measure q -> c;',
].join('\n');

const SAMPLE_FIGURE = [
  '% begin circuit fig:grover-2q',
  ...SAMPLE_QASM.split('\n').map((l) => '% ' + l),
  '\\begin{figure}[ht]',
  '  \\centering',
  '  \\begin{adjustbox}{max width=\\linewidth}',
  '  \\begin{quantikz}',
  '    \\lstick{$\\ket{0}$} & \\gate{H} & \\ctrl{1} & \\gate{H} & \\gate{X} & \\ctrl{1} & \\gate{X} & \\gate{H} & \\meter{} \\\\',
  '    \\lstick{$\\ket{0}$} & \\gate{H} & \\control{} & \\gate{H} & \\gate{X} & \\control{} & \\gate{X} & \\gate{H} & \\meter{}',
  '  \\end{quantikz}',
  '  \\end{adjustbox}',
  "  \\caption{Grover's search for $\\ket{11}$ on two qubits: the oracle, then the diffusion step.}",
  '  \\label{fig:grover-2q}',
  '\\end{figure}',
  '% end circuit fig:grover-2q',
].join('\n');

// The same figure as written before the adjustbox lines (2026-12-05).
const OLD_FIGURE = SAMPLE_FIGURE.replace('  \\begin{adjustbox}{max width=\\linewidth}\n', '').replace('  \\end{adjustbox}\n', '');

const read = (source: string): CircuitData | null => readCircuit(source, 'fig:grover-2q');

describe('reading OpenQASM 2', () => {
  it('reads the spec’s sample, a whole register standing for each of its qubits', () => {
    expect(ops(SAMPLE_QASM)).toEqual([
      'h 0',
      'h 1',
      'cz 0,1',
      'h 0',
      'h 1',
      'x 0',
      'x 1',
      'cz 0,1',
      'x 0',
      'x 1',
      'h 0',
      'h 1',
      'measure 0',
      'measure 1',
    ]);
    expect(circuit(SAMPLE_QASM).qubits).toBe(2);
  });

  // tests/fixtures/qsound/harmony-walk.qasm is QSound's own export: `python
  // compose.py --bars 8` (its defaults otherwise) on 2026-12-05, the circuit
  // after "// Harmony walk 2" in the piece's .qasm file.
  it('reads QSound’s harmony walk, with the mcx its file defines', () => {
    const c = circuit(fixture('qsound/harmony-walk.qasm'));
    expect(c.qubits).toBe(4);
    const count: Record<string, number> = {};
    for (const o of c.ops) count[o.gate] = (count[o.gate] ?? 0) + 1;
    expect(count).toEqual({ ry: 6, s: 1, p: 15, z: 5, mcx: 10, ccx: 10, cx: 10, x: 10, measure: 3 });
    expect(c.ops.find((o) => o.gate === 'mcx')!.qubits).toEqual([3, 0, 1, 2]);
    expect(c.ops.filter((o) => o.gate === 'p').map((o) => o.params[0]).slice(0, 3)).toEqual(['0.8', '1.6', '3.2']);
    expect(c.ops.filter((o) => o.gate === 'ry').map((o) => o.params[0])).toContain('2*pi/5');
  });

  it('numbers qubits across registers, in the order they are declared', () => {
    expect(ops(`${HEAD}qreg a[2];\nqreg b[1];\ncx a[1],b[0];\nh b;`)).toEqual(['cx 1,2', 'h 2']);
    expect(ops(`${HEAD}qreg a[2];\nqreg b[2];\ncx a,b;`)).toEqual(['cx 0,2', 'cx 1,3']);
    expect(ops(`${HEAD}qreg a[1];\nqreg b[3];\ncx a[0],b;`)).toEqual(['cx 0,1', 'cx 0,2', 'cx 0,3']);
  });

  it('keeps angles as the file writes them, and skips comments', () => {
    expect(ops(`${HEAD}qreg q[1];\n// a comment\nry( 2*pi / 5 ) q[0]; // another\nu(pi/2, 0, -pi) q[0];`)).toEqual([
      'ry(2*pi / 5) 0',
      'u(pi/2,0,-pi) 0',
    ]);
  });

  it('reads a barrier as one op over the wires it names, and resets', () => {
    expect(ops(`${HEAD}qreg q[3];\nbarrier q[2],q[0];\nbarrier q;\nreset q[1];`)).toEqual(['barrier 0,2', 'barrier 0,1,2', 'reset 1']);
  });

  it('refuses if and opaque, naming the line', () => {
    expect(error(`${HEAD}qreg q[1];\ncreg c[1];\nmeasure q[0] -> c[0];\nif (c==1) x q[0];`)).toBe(
      'Line 6: a gate that runs only after a measurement (if) can’t be drawn.',
    );
    expect(error(`${HEAD}qreg q[1];\nopaque magic a;`)).toBe('Line 4: opaque gates have no definition, so they can’t be drawn.');
  });

  it('says what is wrong with OpenQASM it can’t read, and on which line', () => {
    expect(error(`${HEAD}qreg q[2];\nfoo q[0];`)).toBe('Line 4: there is no gate called foo (qelib1.inc doesn’t have it and the file doesn’t define it).');
    expect(error(`${HEAD}qreg q[2];\nrx q[0];`)).toBe('Line 4: rx takes 1 angle, not 0.');
    expect(error(`${HEAD}qreg q[2];\ncx q[0];`)).toBe('Line 4: cx acts on 2 qubits, not 1.');
    expect(error(`${HEAD}qreg q[2];\ncx q[0],q[0];`)).toBe('Line 4: cx uses a qubit twice.');
    expect(error(`${HEAD}qreg q[2];\nh q[2];`)).toBe('Line 4: q[2] is past the end of q, which has 2.');
    expect(error(`${HEAD}qreg q[2]\nh q[0];`)).toBe('Line 3: the line should end with “;”.');
    expect(error(`${HEAD}h r;\nqreg q[1];`)).toBe('Line 3: there is no qreg called r.');
    expect(error(`${HEAD}creg c[1];`)).toBe('Line 3: the circuit has no qubits (no qreg line).');
    expect(error('OPENQASM 3.0;\nqubit q;')).toBe('Line 1: only OpenQASM 2 can be read.');
    expect(error('include "stdgates.inc";\nqreg q[1];')).toBe('Line 1: only qelib1.inc can be included, not stdgates.inc.');
    expect(error(`${HEAD}qreg q[1];\nh q[0]; @`)).toBe('Line 4: OpenQASM 2 has no “@”.');
  });
});

describe('writing quantikz', () => {
  it('writes the spec’s sample byte for byte', () => {
    const lines = SAMPLE_FIGURE.split('\n');
    const expected = lines
      .slice(lines.indexOf('  \\begin{quantikz}'), lines.indexOf('  \\end{quantikz}') + 1)
      .map((l) => l.slice(2))
      .join('\n');
    expect(toQuantikz(circuit(SAMPLE_QASM))).toBe(expected);
  });

  const rows = (qasm: string) => toQuantikz(circuit(HEAD + qasm)).split('\n').slice(1, -1).map((r) => r.trim().replace(/ \\\\$/, ''));

  it('puts each gate in the first column its wires leave free; a barrier keeps gates apart', () => {
    expect(rows('qreg q[2];\nh q[0];\nh q[1];\nx q[0];')).toEqual(['\\lstick{$\\ket{0}$} & \\gate{H} & \\gate{X}', '\\lstick{$\\ket{0}$} & \\gate{H} &']);
    expect(rows('qreg q[2];\nh q[0];\nbarrier q;\nh q[1];')).toEqual(['\\lstick{$\\ket{0}$} & \\gate{H} &', '\\lstick{$\\ket{0}$} &  & \\gate{H}']);
    // A gate on wires 0 and 2 also takes wire 1 in its column.
    expect(rows('qreg q[3];\ncx q[0],q[2];\nh q[1];')).toEqual([
      '\\lstick{$\\ket{0}$} & \\ctrl{2} &',
      '\\lstick{$\\ket{0}$} &  & \\gate{H}',
      '\\lstick{$\\ket{0}$} & \\targ{} &',
    ]);
  });

  it('draws controls above and below their target, as QSound’s mcx has them', () => {
    expect(rows('gate mcx a,b,c,d { ccx a,b,c; }\nqreg q[4];\nmcx q[3],q[0],q[1],q[2];')).toEqual([
      '\\lstick{$\\ket{0}$} & \\ctrl{2}',
      '\\lstick{$\\ket{0}$} & \\ctrl{1}',
      '\\lstick{$\\ket{0}$} & \\targ{}',
      '\\lstick{$\\ket{0}$} & \\ctrl{-1}',
    ]);
  });

  it('draws each kind of gate', () => {
    const cell = (qasm: string) => rows(qasm).map((r) => r.replace(/^\\lstick\{\$\\ket\{0\}\$\} &\s?/, '').replace(/ &$/, ''));
    expect(cell('qreg q[1];\nsdg q[0];')).toEqual(['\\gate{S^\\dagger}']);
    expect(cell('qreg q[1];\nsx q[0];')).toEqual(['\\gate{\\sqrt{X}}']);
    expect(cell('qreg q[1];\nrx(pi/2) q[0];')).toEqual(['\\gate{R_x(\\pi/2)}']);
    expect(cell('qreg q[1];\np(0.8) q[0];')).toEqual(['\\gate{P(0.8)}']);
    expect(cell('qreg q[1];\nu(pi/2,0,pi) q[0];')).toEqual(['\\gate{U(\\pi/2,0,\\pi)}']);
    expect(cell('qreg q[1];\nu1(pi) q[0];')).toEqual(['\\gate{\\mathrm{u1}(\\pi)}']);
    expect(cell('qreg q[1];\nreset q[0];')).toEqual(['\\gate{\\ket{0}}']);
    expect(cell('qreg q[1];\ncreg c[1];\nmeasure q[0] -> c[0];')).toEqual(['\\meter{}']);
    expect(cell('qreg q[2];\ncz q[1],q[0];')).toEqual(['\\control{}', '\\ctrl{-1}']);
    expect(cell('qreg q[2];\ncp(pi/4) q[0],q[1];')).toEqual(['\\ctrl{1}', '\\gate{P(\\pi/4)}']);
    expect(cell('qreg q[2];\nswap q[1],q[0];')).toEqual(['\\swap{1}', '\\targX{}']);
    expect(cell('qreg q[3];\ncswap q[0],q[1],q[2];')).toEqual(['\\ctrl{2}', '\\swap{1}', '\\targX{}']);
    expect(cell('qreg q[3];\nccx q[0],q[2],q[1];')).toEqual(['\\ctrl{1}', '\\targ{}', '\\ctrl{-1}']);
    expect(cell('qreg q[2];\nrzz(pi/4) q[0],q[1];')).toEqual(['\\gate[wires=2]{\\mathrm{rzz}(\\pi/4)}', '']);
  });

  it('draws a gate the file defines as a box from its top wire to its bottom one', () => {
    expect(rows('gate my_oracle a,b { cz a,b; }\nqreg q[3];\nmy_oracle q[2],q[0];')).toEqual([
      '\\lstick{$\\ket{0}$} & \\gate[wires=3]{\\mathrm{my\\_oracle}}',
      '\\lstick{$\\ket{0}$} &',
      '\\lstick{$\\ket{0}$} &',
    ]);
  });

  it('writes angles as the file has them, in math', () => {
    expect(angleLatex('pi/2')).toBe('\\pi/2');
    expect(angleLatex('3*pi/4')).toBe('3\\pi/4');
    expect(angleLatex('-pi/8')).toBe('-\\pi/8');
    expect(angleLatex('0.8')).toBe('0.8');
    expect(angleLatex('2.6905658417935303')).toBe('2.6905658417935303');
    expect(angleLatex('pi*2')).toBe('\\pi\\cdot 2');
    expect(angleLatex('sqrt(2)/2')).toBe('\\sqrt{2}/2');
    expect(angleLatex('pi/2^3')).toBe('\\pi/2^{3}');
    expect(angleLatex('2^(1/2)')).toBe('2^{(1/2)}');
    expect(angleLatex('sin(pi/4)')).toBe('\\sin(\\pi/4)');
    expect(angleLatex('1e-3')).toBe('1e-3');
  });
});

describe('a circuit figure read back', () => {
  it('reads the spec’s sample into its parts', () => {
    const c = read(SAMPLE_FIGURE)!;
    expect(c).toMatchObject({ kind: 'circuit', marker: 'fig:grover-2q', qasm: SAMPLE_QASM, label: 'fig:grover-2q', placement: 'ht', wide: false });
    expect(c.handEdited).toBeUndefined();
    expect(c.caption!.map((n) => (n.type === 'text' ? n.text : n.type === 'math' ? `$${n.latex}$` : '')).join('')).toBe(
      'Grover’s search for $\\ket{11}$ on two qubits: the oracle, then the diffusion step.', // ' shows as ’
    );
  });

  it('writes the spec’s sample figure byte for byte', () => {
    const c = read(SAMPLE_FIGURE)!;
    expect(blockLatex({ id: 'x', before: 'paragraph', ...c })).toBe(SAMPLE_FIGURE);
  });

  it('counts a figure written before the adjustbox lines as the app’s own', () => {
    const c = read(OLD_FIGURE)!;
    expect(c.handEdited).toBeUndefined();
    // Written fresh, it gets them.
    expect(blockLatex({ id: 'x', before: 'paragraph', ...c })).toBe(SAMPLE_FIGURE);
  });

  it('ignores spaces and line breaks', () => {
    const reflowed = OLD_FIGURE.replace(/ \\\\\n {4}/, ' \\\\ ').replace(/ & /g, '&').replace(/^ {2}/gm, '\t');
    expect(read(reflowed)!.handEdited).toBeUndefined();
    expect(read(SAMPLE_FIGURE.replace(/\n/g, '\r\n'))!.handEdited).toBeUndefined();
  });

  it('notices a quantikz edited by hand', () => {
    expect(read(SAMPLE_FIGURE.replace('\\gate{X} & \\ctrl{1}', '\\gate{Z} & \\ctrl{1}'))!.handEdited).toBe(true);
    expect(read(SAMPLE_FIGURE.replace('\\meter{} \\\\', '\\meter{} & \\gate{H} \\\\'))!.handEdited).toBe(true);
  });

  it('notices an OpenQASM edited without its quantikz', () => {
    expect(read(SAMPLE_FIGURE.replace('% x q;', '% y q;'))!.handEdited).toBe(true);
  });

  it('notices other lines added to the figure', () => {
    expect(read(SAMPLE_FIGURE.replace('  \\centering\n', '  \\centering\n  \\vspace{-1em}\n'))!.handEdited).toBe(true);
    expect(read(SAMPLE_FIGURE.replace('\\end{figure}\n', '\\end{figure}\nA sentence.\n'))!.handEdited).toBe(true);
  });

  it('reads figure*, and a figure with no placement, caption or label', () => {
    const wide = read(SAMPLE_FIGURE.replace(/\{figure\}/g, '{figure*}'))!;
    expect(wide.wide).toBe(true);
    expect(wide.handEdited).toBeUndefined();
    const bare = read(SAMPLE_FIGURE.replace('[ht]', '').replace(/ {2}\\caption\{.*\}\n/, '').replace('  \\label{fig:grover-2q}\n', ''))!;
    expect(bare).toMatchObject({ placement: null, wide: false });
    expect(bare.caption).toBeUndefined();
    expect(bare.label).toBeUndefined();
    expect(bare.handEdited).toBeUndefined();
  });

  it('leaves as raw LaTeX what can’t be a circuit block', () => {
    // OpenQASM it can't read
    expect(read(SAMPLE_FIGURE.replace('% measure q -> c;', '% measure q -> c;\n% if (c==1) x q[0];'))).toBeNull();
    // a caption with more than a paragraph's inline markup
    expect(read(SAMPLE_FIGURE.replace("Grover's search", '\\textsc{Grover} search'))).toBeNull();
    expect(read(SAMPLE_FIGURE.replace('\\caption{', '\\caption[Short]{'))).toBeNull();
    // no figure
    expect(read(SAMPLE_FIGURE.replace(/\{figure\}/g, '{center}'))).toBeNull();
  });

  it('opens and saves a file with a hand-edited circuit byte for byte, keeping its text', () => {
    const text = `\\begin{document}\n\n${SAMPLE_FIGURE.replace('\\gate{X} & \\ctrl{1}', '\\gate{Z} & \\ctrl{1}')}\n\n\\end{document}\n`;
    const doc = readDocument(text);
    expect(doc.blocks.map((b) => b.kind)).toEqual(['circuit']);
    expect(writeDocument(doc)).toBe(text);
  });

  it('gives a circuit the next figure number, and its label that number', () => {
    const doc = readDocument(`\\begin{document}\n\n\\begin{figure}\n\\caption{A}\n\\end{figure}\n\n${SAMPLE_FIGURE}\n\n\\end{document}\n`);
    expect(numbering(doc.blocks).labels.get('fig:grover-2q')).toBe('2');
  });

  it('counts a figure before it only when that figure has a caption, as LaTeX does', () => {
    const doc = readDocument(`\\begin{document}\n\n\\begin{figure}\n\\end{figure}\n\n${SAMPLE_FIGURE}\n\n\\end{document}\n`);
    expect(numbering(doc.blocks).labels.get('fig:grover-2q')).toBe('1');
  });
});
