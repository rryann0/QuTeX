// The circuit block in the editor (v0.2 step 2; docs/SPEC.md, "Circuit"): a
// figure read from a file becomes a circuit node with its caption as text,
// saves byte for byte when untouched and is written fresh when changed; a
// figure edited by hand waits as its LaTeX for Keep my LaTeX or Rewrite from
// the circuit; pasted OpenQASM (QSound's whole download included) becomes
// blocks; and a circuit adds TikZ, quantikz2 and adjustbox to the preamble.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { changeCircuit, keepMyLatex, rewriteFromCircuit, setCaption } from '../src/editor/circuits.ts';
import { nodeNeeds } from '../src/editor/packages.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';
import { circuitLatex, figureFile, figureFileName, labelProblem, quantikzCopy, quantikzFor, standaloneTex } from '../src/latex/circuit.ts';
import { parseInline } from '../src/latex/inline.ts';
import { addPackages, provides, twoColumn } from '../src/latex/preamble.ts';
import type { Block, CircuitData } from '../src/latex/model.ts';

type CircuitBlock = Extract<Block, { kind: 'circuit' }>;
import { labelFor, leftOutNote, readPasted } from '../src/circuit/paste.ts';

const schema = getSchema(schemaExtensions);
const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

// The editor's document for a file, and a stand-in for the editor's view
// that applies what the commands dispatch.
function open(text: string) {
  const doc = readDocument(text);
  let state = EditorState.create({ schema, doc: PMNode.fromJSON(schema, toEditorContent(doc)) });
  const view = {
    get state() {
      return state;
    },
    dispatch: (tr: Parameters<EditorView['dispatch']>[0]) => void (state = state.apply(tr)),
    focus: () => {},
  } as unknown as EditorView;
  const saved = () => writeDocument(fromEditor(state.doc, doc));
  return { doc, view, saved };
}

describe('a circuit in the editor', () => {
  const text = fixture('grover-sample.tex');

  it('is a circuit block, its caption the text it holds', () => {
    const { view } = open(text);
    const nodes: PMNode[] = [];
    view.state.doc.forEach((n) => void (n.type.name === 'circuit' && nodes.push(n)));
    expect(nodes).toHaveLength(1);
    const a = nodes[0].attrs;
    expect([a.marker, a.label, a.placement, a.wide]).toEqual(['fig:grover-2q', 'fig:grover-2q', 'ht', false]);
    expect(a.qasm.split('\n')[0]).toBe('OPENQASM 2.0;');
    expect(nodes[0].textContent).toBe('Grover’s search for  on two qubits: the oracle, then the diffusion step.');
  });

  it('writes its figure fresh when its caption changes, and the rest of the file stays', () => {
    const { doc, view, saved } = open(text);
    const block = doc.blocks.find((b) => b.kind === 'circuit') as CircuitBlock;
    setCaption(view, block.id, parseInline('Two qubits, one iteration.')!);
    const fresh = circuitLatex({ ...block, caption: parseInline('Two qubits, one iteration.')! }, '\n');
    expect(fresh).toContain('\\caption{Two qubits, one iteration.}');
    expect(saved()).toBe(text.replace(block.source!, fresh));
  });

  it('changes its label, placement and width; the marker lines follow the label', () => {
    const { doc, view, saved } = open(text);
    const block = doc.blocks.find((b) => b.kind === 'circuit') as CircuitBlock;
    changeCircuit(view, block.id, { label: 'fig:search', placement: 't', wide: true });
    const out = saved();
    expect(out).toContain('% begin circuit fig:search\n');
    expect(out).toContain('% end circuit fig:search\n');
    expect(out).toContain('\\begin{figure*}[t]');
    expect(out).toContain('\\label{fig:search}');
    // Read again, the same circuit.
    const again = readDocument(out).blocks.find((b) => b.kind === 'circuit') as CircuitData;
    expect([again.label, again.placement, again.wide, again.handEdited]).toEqual(['fig:search', 't', true, undefined]);
    // A label taken away: no \label line, and the marker stays.
    changeCircuit(view, block.id, { label: null });
    expect(saved()).toContain('% begin circuit fig:search\n');
    expect(saved()).not.toContain('\\label{fig:search}');
  });

  it('changes its circuit, and the quantikz with it', () => {
    const { doc, view, saved } = open(text);
    const block = doc.blocks.find((b) => b.kind === 'circuit') as CircuitBlock;
    const qasm = 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\nh q[0];\ncx q[0],q[1];';
    changeCircuit(view, block.id, { qasm });
    expect(saved()).toContain(quantikzFor(qasm).split('\n').map((l) => '  ' + l).join('\n'));
    expect(saved()).toContain('% cx q[0],q[1];\n');
  });

  it('writes no \\caption when it has none, and keeps an empty one it was read with', () => {
    const plain = { kind: 'circuit' as const, marker: 'm', qasm: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[1];\nh q[0];', placement: 'ht', wide: false };
    expect(circuitLatex({ ...plain, caption: [] }, '\n')).not.toContain('\\caption');
    const file = `${circuitLatex(plain, '\n').replace('\\end{figure}', '  \\caption{}\n\\end{figure}')}\n`;
    expect(open(file).saved()).toBe(file);
  });
});

describe('a figure edited by hand', () => {
  const text = fixture('circuits.tex');
  const handEditedIn = (doc: ReturnType<typeof readDocument>) => doc.blocks.find((b) => b.kind === 'circuit' && b.handEdited) as CircuitData & { id: string; source: string };

  it('shows as its LaTeX until he picks, and saves unchanged', () => {
    const { view, saved } = open(text);
    const handEdited: PMNode[] = [];
    view.state.doc.forEach((n) => void (n.type.name === 'raw' && n.attrs.circuit && handEdited.push(n)));
    expect(handEdited).toHaveLength(1);
    expect(saved()).toBe(text);
  });

  it('Keep my LaTeX: raw LaTeX without its marker lines, so it opens as raw LaTeX next time', () => {
    const { doc, view, saved } = open(text);
    const block = handEditedIn(doc);
    keepMyLatex(view, block.id);
    const kept = block.source!.split('\n').slice(1, -1).join('\n');
    expect(saved()).toBe(text.replace(block.source!, kept));
    const again = readDocument(saved());
    expect(again.blocks.filter((b) => b.kind === 'circuit' && b.handEdited)).toHaveLength(0);
    expect(again.blocks.some((b) => b.kind === 'raw' && b.latex.includes(kept.split('\n')[0]))).toBe(true);
  });

  it('Rewrite from the circuit: the figure written again from its OpenQASM, caption and label', () => {
    const { doc, view, saved } = open(text);
    const block = handEditedIn(doc);
    rewriteFromCircuit(view, block.id);
    const { handEdited: _, source: __, ...data } = block;
    expect(saved()).toBe(text.replace(block.source!, circuitLatex(data, '\n')));
    const again = readDocument(saved()).blocks.find((b) => b.kind === 'circuit' && b.marker === block.marker) as CircuitData;
    expect(again.handEdited).toBeUndefined();
  });
});

describe('copying and saving a circuit', () => {
  const block = readDocument(fixture('grover-sample.tex')).blocks.find((b) => b.kind === 'circuit') as CircuitData;

  it('copies the quantikz after a line naming what it needs', () => {
    const copied = quantikzCopy(block.qasm).split('\n');
    expect(copied[0]).toBe('% Needs \\usepackage{tikz} and \\usetikzlibrary{quantikz2} in the preamble.');
    expect(copied.slice(1).join('\n')).toBe(`${quantikzFor(block.qasm)}\n`);
  });

  it('saves the whole marked figure, which reads back as the same circuit', () => {
    const file = figureFile(block);
    expect(file.split('\n')[1]).toBe('% begin circuit fig:grover-2q');
    const again = readDocument(file).blocks.find((b) => b.kind === 'circuit') as CircuitData;
    expect([again.qasm, again.label, again.handEdited]).toEqual([block.qasm, block.label, undefined]);
    expect(figureFileName(block.label)).toBe('grover-2q.tex');
    expect(figureFileName(undefined)).toBe('circuit.tex');
  });

  it('draws the picture from the same quantikz, on a page of its own', () => {
    const tex = standaloneTex(block.qasm);
    expect(tex.startsWith('\\documentclass[border=4pt]{standalone}\n')).toBe(true);
    expect(tex).toContain(`\\begin{document}\n${quantikzFor(block.qasm)}\n\\end{document}\n`);
  });

  it('takes only labels the marker lines can name', () => {
    expect(labelProblem('fig:grover-2q')).toBeNull();
    expect(labelProblem('')).toBeNull();
    expect(labelProblem('fig grover')).toMatch(/spaces/);
    expect(labelProblem('fig:{x}')).toMatch(/\{ \}/);
  });
});

describe('pasting OpenQASM', () => {
  it('makes a block of each circuit in QSound’s download small enough for a figure, and names the rest', () => {
    const pasted = readPasted(fixture('qsound/piece.qasm'));
    expect(pasted && 'circuits' in pasted).toBe(true);
    if (!pasted || !('circuits' in pasted)) return;
    expect(pasted.circuits.map((c) => [c.name, c.qubits])).toEqual([2, 3, 4, 6, 7, 8].map((n) => [`Harmony walk ${n}`, 4]));
    expect(pasted.tooBig.map((c) => c.name)).toEqual(['Groove', 'Melody', 'Crash groove', 'Glitch']);
    expect(leftOutNote(pasted.tooBig)).toBe(
      'Left out Groove (80 qubits), Melody (96 qubits), Crash groove (80 qubits) and Glitch (48 qubits): too many qubits for a figure.',
    );
    // Each circuit's OpenQASM is its own, without the next one's name.
    expect(pasted.circuits[0].qasm.startsWith('OPENQASM 2.0;')).toBe(true);
    expect(pasted.circuits[0].qasm).not.toContain('//');
    expect(pasted.circuits[0].qasm).toBe(fixture('qsound/harmony-walk.qasm').trim());
  });

  it('reads the names QSound’s page writes, with sizes after a colon', () => {
    const qasm = fixture('qsound/harmony-walk.qasm').trim();
    const pasted = readPasted(`// Harmony walk 2: 4 qubits, 1024 shots, seed 1197\n${qasm}\n// Harmony walk 3: 4 qubits, 1024 shots, seed 1198\n${qasm}\n`);
    expect(pasted && 'circuits' in pasted && pasted.circuits.map((c) => c.name)).toEqual(['Harmony walk 2', 'Harmony walk 3']);
  });

  it('pastes other text as text, and says why OpenQASM that doesn’t read can’t be a circuit', () => {
    expect(readPasted('Some words.')).toBeNull();
    expect(readPasted('See OPENQASM 2.0; below')).toBeNull();
    expect(readPasted('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2]\nh q[0];')).toEqual({ error: 'Line 3: the line should end with “;”.' });
  });

  it('labels each from its name, never a label the document has', () => {
    const taken = new Set(['fig:harmony-walk-2']);
    expect(labelFor('Harmony walk 2', taken)).toBe('fig:harmony-walk-2-2');
    expect(labelFor('Harmony walk 3', taken)).toBe('fig:harmony-walk-3');
    expect(labelFor(null, new Set())).toBe('fig:circuit-1');
    expect(labelFor(null, new Set(['fig:circuit-1']))).toBe('fig:circuit-2');
  });
});

describe('what a circuit needs in the preamble', () => {
  it('needs TikZ, its quantikz2 library and adjustbox, and braket for a ket in its caption', () => {
    const { view } = open(fixture('grover-sample.tex'));
    let needs: string[] = [];
    view.state.doc.forEach((n) => void (n.type.name === 'circuit' && (needs = nodeNeeds(n))));
    expect(needs.sort()).toEqual(['adjustbox', 'braket', 'quantikz2', 'tikz']);
  });

  it('adds them in order, braket before TikZ, the library as \\usetikzlibrary', () => {
    const p = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n';
    expect(addPackages(p, ['adjustbox', 'quantikz2', 'tikz', 'braket'])).toBe(
      '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{braket}\n\\usepackage{tikz}\n\\usetikzlibrary{quantikz2}\n\\usepackage{adjustbox}\n\\begin{document}\n',
    );
  });

  it('adds a line after the TikZ library line, not between TikZ and its library', () => {
    const p = '\\documentclass{article}\n\\usepackage{tikz}\n\\usetikzlibrary{quantikz2}\n\n\\title{T}\n\\begin{document}\n';
    expect(addPackages(p, ['adjustbox'])).toBe(p.replace('{quantikz2}\n', '{quantikz2}\n\\usepackage{adjustbox}\n'));
  });

  it('counts TikZ and quantikz2 as there when the quantikz package or the library is loaded', () => {
    expect(provides('\\usepackage{quantikz}\n', 'tikz')).toBe(true);
    expect(provides('\\usepackage{quantikz}\n', 'quantikz2')).toBe(true);
    expect(provides('\\usepackage{tikz}\n\\usetikzlibrary{calc, quantikz2}\n', 'quantikz2')).toBe(true);
    expect(provides('\\usepackage{tikz}\n', 'quantikz2')).toBe(false);
    expect(provides('% \\usetikzlibrary{quantikz2}\n', 'quantikz2')).toBe(false);
  });
});

describe('two columns', () => {
  it('knows a two-column document, where a circuit can be full width', () => {
    expect(twoColumn('\\documentclass[11pt,twocolumn]{article}\n')).toBe(true);
    expect(twoColumn('\\documentclass{IEEEtran}\n')).toBe(true);
    expect(twoColumn('\\documentclass[onecolumn]{IEEEtran}\n')).toBe(false);
    expect(twoColumn('\\documentclass{article}\n')).toBe(false);
    expect(twoColumn('\\documentclass{article}\n', ['\\twocolumn[\n\\maketitle\n]'])).toBe(true);
    expect(twoColumn(null)).toBe(false);
  });
});

describe('a new circuit', () => {
  it('written fresh, reads back as a circuit with the same data', () => {
    const block: CircuitData & { id: string; before: 'paragraph' } = {
      id: 'x',
      before: 'paragraph',
      kind: 'circuit',
      marker: 'fig:circuit-1',
      label: 'fig:circuit-1',
      qasm: 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];',
      placement: 'ht',
      wide: false,
    };
    const again = readDocument(`${blockLatex(block)}\n`).blocks[0] as CircuitData;
    expect([again.kind, again.qasm, again.label, again.handEdited]).toEqual(['circuit', block.qasm, block.label, undefined]);
  });
});
