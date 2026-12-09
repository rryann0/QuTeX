// Bloch spheres (docs/SPEC.md, "Bloch sphere"): the marker lines read and
// written (src/latex/bloch.ts), the state typed as a ket (src/bloch/state.ts),
// a qubit of a circuit after its first k gates against Qiskit's reduced
// states (src/sim/bloch.ts), the block in the editor (src/editor/bloch.ts),
// what the PDF says it shows, and Qiskit code's circuits (src/circuit/qiskit.ts).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { schemaExtensions } from '../src/editor/schema.ts';
import { blockJSON, fromEditor, nodeData, sameData } from '../src/editor/convert.ts';
import { nodeNeeds } from '../src/editor/packages.ts';
import { changeBloch, fromNow, insertBloch, takenFigures } from '../src/editor/bloch.ts';
import { followCircuit } from '../src/editor/histograms.ts';
import { blochLatex, readBloch, roundVector, sameVector } from '../src/latex/bloch.ts';
import type { BlochData, Block, Vec3 } from '../src/latex/model.ts';
import { numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { COMMON_STATES, anglesLatex, readState, vectorShown } from '../src/bloch/state.ts';
import { blochFrom, blochSteps, reducedVector } from '../src/sim/bloch.ts';
import { readQasm } from '../src/circuit/qasm.ts';
import { drawnVector } from '../src/editor/views/blochDrawing.ts';
import { looksLikeQiskit, qiskitCircuits } from '../src/circuit/qiskit.ts';
import { pickRefused, pythonPlace } from '../src/file/python.ts';

const fixture = readFileSync(new URL('./fixtures/bloch.tex', import.meta.url), 'utf8');
const reference = JSON.parse(readFileSync(new URL('./fixtures/sim/reference.json', import.meta.url), 'utf8')) as {
  bloch: { name: string; qasm: string; after: Vec3[][] }[];
};
const schema = getSchema(schemaExtensions);
const close = (a: Vec3, b: Vec3, d = 1e-9) => a.every((x, i) => Math.abs(x - b[i]) < d);

const blochs = (text: string) => readDocument(text).blocks.filter((b) => b.kind === 'bloch') as (Block & BlochData)[];

describe('reading a Bloch sphere', () => {
  const [typed, fromCircuit, above] = blochs(fixture);

  it('reads the typed state, the circuit it was taken from, and the vector', () => {
    expect(blochs(fixture)).toHaveLength(3);
    expect(typed.state).toEqual({ typed: '(|0> + e^(i pi/4)|1>)/sqrt(2)' });
    expect(typed.vector).toEqual([0.707107, 0.707107, 0]);
    expect(typed.marker).toBe('fig:bloch');
    expect(typed.path).toBe('figures/bloch.pdf');
    expect(typed.width).toBe(0.45);
    expect(fromCircuit.state).toEqual({ from: 'fig:bell', qubit: 0, after: 1 });
    expect(fromCircuit.vector).toEqual([1, 0, 0]);
  });

  it('keeps a figure as the file had it: caption above, placement, a share of the column', () => {
    expect(above.captionAbove).toBe(true);
    expect(above.placement).toBe('htbp');
    expect(above.unit).toBe('columnwidth');
    expect(above.width).toBe(0.33);
  });

  it('keeps anything else between the marker lines as raw LaTeX', () => {
    const raw = readDocument(fixture).blocks.filter((b) => b.kind === 'raw');
    expect(raw).toHaveLength(1);
    expect(raw[0].kind === 'raw' && raw[0].latex).toContain('\\clearpage');
  });

  it('refuses marker lines it cannot be sure of', () => {
    const figure = '\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.45\\linewidth]{figures/bloch.pdf}\n\\end{figure}';
    const with_ = (begin: string, state: string | null) => [begin, ...(state === null ? [] : [state]), figure, '% end bloch fig:b'].join('\n');
    expect(readBloch(with_('% begin bloch fig:b vector=0,0,1', '% state |0>'), 'fig:b')).not.toBeNull();
    // A vector longer than 1, or not three numbers.
    expect(readBloch(with_('% begin bloch fig:b vector=0,0,1.5', '% state |0>'), 'fig:b')).toBeNull();
    expect(readBloch(with_('% begin bloch fig:b vector=0,1', '% state |0>'), 'fig:b')).toBeNull();
    expect(readBloch(with_('% begin bloch fig:b vector=a,0,1', '% state |0>'), 'fig:b')).toBeNull();
    // A typed state and a circuit, or neither.
    expect(readBloch(with_('% begin bloch fig:b from fig:c qubit=0 after=1 vector=0,0,1', '% state |0>'), 'fig:b')).toBeNull();
    expect(readBloch(with_('% begin bloch fig:b vector=0,0,1', null), 'fig:b')).toBeNull();
    // A word it doesn't know.
    expect(readBloch(with_('% begin bloch fig:b vector=0,0,1 colour=red', '% state |0>'), 'fig:b')).toBeNull();
    // A vector rounded to six places may come out a hair over 1.
    expect(readBloch(with_('% begin bloch fig:b vector=0.577351,0.577351,0.577351', '% state (|0>+|1>)'), 'fig:b')).not.toBeNull();
  });
});

describe('writing a Bloch sphere', () => {
  it('writes the file back byte for byte, and the same blocks written fresh', () => {
    const doc = readDocument(fixture);
    expect(writeDocument(doc)).toBe(fixture);
    const fresh = writeDocument({ ...doc, blocks: doc.blocks.map((b) => ({ ...b, source: undefined })) });
    const again = readDocument(fresh);
    expect(again.blocks.map((b) => b.kind)).toEqual(doc.blocks.map((b) => b.kind));
    const [a, b] = [blochs(fixture), again.blocks.filter((x) => x.kind === 'bloch') as BlochData[]];
    for (let i = 0; i < a.length; i++) expect(sameData(a[i], b[i])).toBe(true);
  });

  it('writes the marker lines, with the state line only for a typed state', () => {
    const base = blochs(fixture)[0];
    const typed = blochLatex({ ...base, vector: [0.70710678, 0.70710678, -0.0000001] }, '\n').split('\n');
    expect(typed[0]).toBe('% begin bloch fig:bloch vector=0.707107,0.707107,0');
    expect(typed[1]).toBe('% state (|0> + e^(i pi/4)|1>)/sqrt(2)');
    expect(typed[typed.length - 1]).toBe('% end bloch fig:bloch');
    const from = blochLatex({ ...base, state: { from: 'fig:bell', qubit: 1, after: 2 }, vector: [0, 0, 0] }, '\r\n').split('\r\n');
    expect(from[0]).toBe('% begin bloch fig:bloch from fig:bell qubit=1 after=2 vector=0,0,0');
    expect(from[1]).toBe('\\begin{figure}[ht]');
  });

  it('rounds a vector to the six places the file keeps, without −0', () => {
    expect(roundVector([0.1234567, -0.0000001, 1])).toEqual([0.123457, 0, 1]);
    expect(Object.is(roundVector([-0.0000001, 0, 0])[0], 0)).toBe(true);
    expect(sameVector([0.7071068, 0, 0], [0.707107, 0, 0])).toBe(true);
    expect(sameVector([0.707, 0, 0], [0.708, 0, 0])).toBe(false);
  });

  it('numbers a Bloch sphere with a caption as a figure, and needs graphicx', () => {
    const doc = readDocument(fixture);
    const numbers = numbering(doc.blocks);
    expect(numbers.labels.get('fig:bloch')).toBe('1');
    expect(numbers.labels.get('fig:bell')).toBe('2');
    expect(numbers.labels.get('fig:bell-q0')).toBe('3');
    const node = schema.nodeFromJSON(blockJSON(blochs(fixture)[0]));
    // graphicx for the PDF; braket for the \ket in its caption.
    expect(nodeNeeds(node)).toEqual(['graphicx', 'braket']);
  });
});

describe('a typed state', () => {
  const vector = (typed: string) => {
    const r = readState(typed);
    if ('error' in r) throw new Error(r.error);
    return r.vector;
  };

  it('gives the six common states at the poles and on the axes', () => {
    const want: Record<string, Vec3> = { '|0>': [0, 0, 1], '|1>': [0, 0, -1], '|+>': [1, 0, 0], '|->': [-1, 0, 0], '|+i>': [0, 1, 0], '|-i>': [0, -1, 0] };
    for (const s of COMMON_STATES) expect(close(vector(s.typed), want[s.typed])).toBe(true);
  });

  it('reads kets, phases, roots and functions as written in a message', () => {
    expect(close(vector('(|0> + e^(i pi/4)|1>)/sqrt(2)'), [Math.SQRT1_2, Math.SQRT1_2, 0])).toBe(true);
    expect(close(vector('cos(pi/8)|0> + sin(pi/8)|1>'), [Math.sin(Math.PI / 4), 0, Math.cos(Math.PI / 4)])).toBe(true);
    // ⟩, \ket{}, π, √, and a state not of length 1, divided by its length.
    expect(close(vector('\\ket{0} + i|1⟩'), [0, 1, 0])).toBe(true);
    expect(close(vector('|0> + e^(iπ/2)|1>'), [0, 1, 0])).toBe(true);
    expect(close(vector('√3|0> + |1>'), [Math.sqrt(3) / 2, 0, 0.5])).toBe(true);
    expect(close(vector('2|0>'), [0, 0, 1])).toBe(true);
    // a = (1+i)/√3, b = −1/√3: x = 2 Re(a*b) = −2/3, y = 2 Im(a*b) = 2/3, z = |a|² − |b|² = 1/3.
    expect(close(vector('(1+i)|0> - |1>'), [-2 / 3, 2 / 3, 1 / 3])).toBe(true);
  });

  it('says why it can’t read a state', () => {
    const why = (typed: string) => {
      const r = readState(typed);
      return 'error' in r ? r.error : null;
    };
    expect(why('')).toMatch(/Type a state/);
    expect(why('|2>')).toMatch(/knows the kets/);
    expect(why('1/sqrt(2)')).toMatch(/not a state/);
    expect(why('|0> - |0>')).toMatch(/works out to 0/);
    expect(why('foo|0>')).toMatch(/doesn’t know “foo”/);
    expect(why('(|0>')).not.toBeNull();
  });

  it('shows the state as LaTeX, and its angles as fractions of π', () => {
    const r = readState('(|0> + e^(i pi/4)|1>)/sqrt(2)');
    expect('latex' in r && r.latex).toContain('\\ket{0}');
    expect(anglesLatex([Math.SQRT1_2, Math.SQRT1_2, 0])).toBe('\\theta = \\pi/2,\\ \\varphi = \\pi/4');
    expect(anglesLatex([0, 0, -1])).toBe('\\theta = \\pi');
    expect(vectorShown([-0.001, 0.7071, 1])).toBe('(0.00, 0.71, 1.00)');
  });
});

describe('a qubit of a circuit, against Qiskit', () => {
  it('gives each qubit’s vector after each gate as Qiskit’s reduced state does', () => {
    expect(reference.bloch.length).toBeGreaterThan(0);
    for (const c of reference.bloch) {
      const read = readQasm(c.qasm);
      if ('error' in read) throw new Error(read.error);
      const { steps } = blochSteps(read.circuit);
      expect(steps.length + 1, c.name).toBe(c.after.length);
      for (let after = 0; after < c.after.length; after++)
        for (let q = 0; q < read.circuit.qubits; q++) {
          const got = blochFrom(c.qasm, q, after);
          if ('error' in got) throw new Error(got.error);
          expect(close(got.vector, c.after[after][q], 1e-9), `${c.name}, q${q} after ${after}`).toBe(true);
        }
    }
  });

  it('stops at the first measurement or reset, and leaves out barriers', () => {
    const c = reference.bloch.find((x) => x.name.startsWith('three'))!;
    const read = readQasm(c.qasm);
    if ('error' in read) throw new Error(read.error);
    const { steps, end } = blochSteps(read.circuit);
    expect(end).toBe('measure');
    expect(steps.map((o) => o.gate)).toEqual(['h', 'h', 'h', 'ccx', 'rz', 'cry', 'sx']);
  });

  it('puts an entangled qubit inside the sphere', () => {
    const bell = reference.bloch.find((x) => x.name === 'bell')!;
    const got = blochFrom(bell.qasm, 0, 2);
    expect('vector' in got && close(got.vector, [0, 0, 0])).toBe(true);
  });

  it('says when the qubit or the gate isn’t there', () => {
    const bell = reference.bloch.find((x) => x.name === 'bell')!;
    expect(blochFrom(bell.qasm, 2, 0)).toEqual({ error: 'The circuit has no qubit q2.' });
    expect(blochFrom(bell.qasm, 0, 3)).toEqual({ error: 'The circuit has 2 gates before its first measurement, not 3.' });
  });

  it('works out a reduced vector from any state', () => {
    // |1⟩ on q1 of two qubits: index 2.
    expect(reducedVector({ re: Float64Array.from([0, 0, 1, 0]), im: new Float64Array(4) } as never, 1)).toEqual([0, 0, -1]);
  });
});

describe('the block in the editor', () => {
  const docJSON = readDocument(fixture);
  const content = docJSON.blocks.map(blockJSON);
  const state0 = () => EditorState.create({ schema, doc: schema.nodeFromJSON({ type: 'doc', content: [...content, { type: 'paragraph' }] }) });
  const view = (state: EditorState) => {
    const v = {
      state,
      dispatch(tr: Parameters<EditorView['dispatch']>[0]) {
        v.state = v.state.apply(tr);
      },
      focus() {},
    };
    return v as unknown as EditorView & { state: EditorState };
  };
  const storage = { qutex: { openOnMount: new Set<string>() } };
  const blochAt = (s: EditorState, i: number) => {
    const found: ReturnType<typeof nodeData>[] = [];
    s.doc.forEach((n) => void (n.type.name === 'bloch' && found.push(nodeData(n))));
    return found[i] as BlochData;
  };

  it('comes back from the editor as it went in', () => {
    const doc = fromEditor(state0().doc, docJSON);
    expect(writeDocument(doc)).toBe(fixture);
  });

  it('puts in |0⟩ with its file and a label of its own, and opens its State panel', () => {
    const v = view(state0());
    v.dispatch(v.state.tr.setSelection(TextSelection.create(v.state.doc, v.state.doc.content.size - 1)));
    expect(takenFigures(v.state)).toEqual(['figures/bloch.pdf', 'figures/bloch-bell.pdf', 'figures/bloch.pdf']);
    insertBloch(v, 'figures/bloch-2.pdf', storage);
    const added = blochAt(v.state, 3);
    expect(added).toMatchObject({ state: { typed: '|0>' }, vector: [0, 0, 1], path: 'figures/bloch-2.pdf', label: 'fig:bloch-2', marker: 'fig:bloch-2', width: 0.45 });
    expect(storage.qutex.openOnMount.size).toBe(1);
  });

  it('changes the state, keeps the vector to six places, and the marker follows the label', () => {
    const v = view(state0());
    const id = (() => {
      let found = '';
      v.state.doc.forEach((n) => void (n.type.name === 'bloch' && !found && (found = n.attrs.id)));
      return found;
    })();
    changeBloch(v, id, { state: { typed: '|+>' }, vector: [0.99999999, 0, 1e-9] });
    expect(blochAt(v.state, 0)).toMatchObject({ state: { typed: '|+>' }, vector: [1, 0, 0] });
    changeBloch(v, id, { label: 'fig:plus' });
    expect(blochAt(v.state, 0)).toMatchObject({ label: 'fig:plus', marker: 'fig:plus' });
  });

  it('follows its circuit’s new marker, and knows when the circuit no longer gives its vector', () => {
    const s = state0();
    const tr = s.tr;
    followCircuit(tr, { marker: 'fig:bell', label: 'fig:bell' }, { marker: 'fig:pair', label: 'fig:pair' });
    const after = s.apply(tr);
    expect(blochAt(after, 1).state).toEqual({ from: 'fig:pair', qubit: 0, after: 1 });
    // As read, the Bell circuit gives (1, 0, 0) after its H: the vector drawn.
    const b = blochAt(s, 1);
    const now = fromNow(s, b.state as { from: string; qubit: number; after: number }, b.vector);
    expect('changed' in now && now.changed).toBe(false);
    expect(fromNow(s, { from: 'fig:bell', qubit: 0, after: 2 }, b.vector)).toMatchObject({ changed: true, vector: [0, 0, 0] });
    expect(fromNow(s, { from: 'fig:gone', qubit: 0, after: 1 }, b.vector)).toEqual({ gone: true });
  });
});

describe('the PDF a sphere shows', () => {
  it('reads the vector QuTeX wrote into the PDF Qiskit drew, and nothing from any other PDF', () => {
    const drawn = readFileSync(new URL('./fixtures/figures/bloch.pdf', import.meta.url));
    expect(drawnVector(new Uint8Array(drawn))).toEqual([0.707107, 0.707107, 0]);
    const other = readFileSync(new URL('./fixtures/figures/grover-success.pdf', import.meta.url));
    expect(drawnVector(new Uint8Array(other))).toBeNull();
  });

  it('names the Python by its folder, under ~ when in the home folder', () => {
    expect(pythonPlace('/Users/x/anaconda3/envs/qiskit/bin/python', '/Users/x')).toBe('~/anaconda3/envs/qiskit');
    expect(pythonPlace('/opt/homebrew/bin/python3.12', '/Users/x')).toBe('/opt/homebrew');
  });

  it('names the file a refused pick was, in both windows', () => {
    expect(pickRefused('/Users/x/py/bin/python3-config', '/Users/x', 'it didn’t run as Python does, so it may not be one.')).toBe('Couldn’t use ~/py/bin/python3-config: it didn’t run as Python does, so it may not be one.');
    expect(pickRefused('/opt/py', '/Users/x', new Error('it isn’t there.'))).toBe('Couldn’t use /opt/py: it isn’t there.');
  });
});

describe('Qiskit code', () => {
  it('knows Qiskit code by its import', () => {
    expect(looksLikeQiskit('from qiskit import QuantumCircuit\nqc = QuantumCircuit(2)')).toBe(true);
    expect(looksLikeQiskit('import numpy as np\nimport qiskit\n')).toBe(true);
    expect(looksLikeQiskit('from qiskit.circuit.library import QFT')).toBe(true);
    expect(looksLikeQiskit('We used qiskit to make the circuit.')).toBe(false);
    expect(looksLikeQiskit('import qiskitty')).toBe(false);
  });

  it('turns what the code gave into circuits, leaving out the big ones and naming what failed', () => {
    const qasm = (n: number) => `OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[${n}];\nh q[0];`;
    const got = qiskitCircuits({
      circuits: [
        { name: 'qc', qasm: qasm(2) },
        { name: 'big', qasm: qasm(20) },
        { name: 'ansatz', error: 'QASM2ExportError: unbound parameter' },
        { name: 'odd', qasm: 'OPENQASM 2.0;\nqreg q[1];\nfoo q[0];' },
      ],
    });
    if ('error' in got) throw new Error(got.error);
    expect(got.circuits.map((c) => c.name)).toEqual(['qc']);
    expect(got.tooBig.map((c) => `${c.name} ${c.qubits}`)).toEqual(['big 20']);
    expect(got.failed.map((f) => f.name)).toEqual(['ansatz', 'odd']);
    expect(qiskitCircuits({ error: 'CircuitError: index 3 out of range', line: 3 })).toEqual({ error: 'The code stopped at line 3: CircuitError: index 3 out of range' });
  });
});
