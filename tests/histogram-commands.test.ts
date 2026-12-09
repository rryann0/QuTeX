// What Run, Run again and a histogram's settings do to the document
// (docs/SPEC.md, "Histogram"; src/editor/histograms.ts), on a stand-in for
// the editor's view. The simulator runs in place here (no Web Worker in Node).

import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { schemaExtensions } from '../src/editor/schema.ts';
import { labelsPlugin } from '../src/editor/labels.ts';
import { blockAt, changeHistogram, followCircuit, histogramData, jobFor, runAgain, runCircuit, sameOutcomes } from '../src/editor/histograms.ts';
import { changeCircuit, keepMyLatex, rewriteFromHistogram } from '../src/editor/circuits.ts';
import { blockJSON, fromEditor, nodeData } from '../src/editor/convert.ts';
import { histogramValues } from '../src/latex/histogram.ts';
import { writeInline } from '../src/latex/inline.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import type { Block, TexDocument } from '../src/latex/model.ts';
import { runJob } from '../src/sim/job.ts';

const schema = getSchema(schemaExtensions);
const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';
const GROVER_2Q = HEAD + 'qreg q[2];\ncreg c[2];\nh q;\ncz q[0],q[1];\nh q;\nx q;\ncz q[0],q[1];\nx q;\nh q;\nmeasure q -> c;';
const BELL = HEAD + 'qreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nmeasure q -> c;';
const NO_MEASURE = HEAD + 'qreg q[2];\nh q[0];';
const FIVE = HEAD + 'qreg q[5];\ncreg c[5];\nh q;\nmeasure q -> c;';
const SEVEN = HEAD + 'qreg q[7];\ncreg c[7];\nh q;\nmeasure q -> c;';

function circuit(id: string, qasm: string, label: string | null = 'fig:grover-2q'): JSONContent {
  return { type: 'circuit', attrs: { id, before: 'paragraph', marker: label ?? 'circuit', label, qasm, placement: 'ht', wide: false } };
}

function setup(...blocks: JSONContent[]) {
  // With the plugin that renames a label's \ref when it changes.
  let state = EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content: [...blocks, { type: 'paragraph', attrs: { id: 'end' } }] }), plugins: [labelsPlugin] });
  const notes: string[] = [];
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Parameters<EditorView['dispatch']>[0]) {
      state = state.apply(tr);
    },
    isDestroyed: false,
  } as unknown as EditorView;
  const opts = { twoColumn: false, note: (t: string) => void notes.push(t) };
  const histograms = () => {
    const list: ReturnType<typeof histogramData>[] = [];
    view.state.doc.forEach((n) => void (n.type.name === 'histogram' && list.push(histogramData(n))));
    return list;
  };
  return { view, opts, notes, histograms };
}

describe('Run on a circuit', () => {
  it('puts the counts under the circuit as a histogram, with its caption and label, the cursor at the caption’s end', async () => {
    const { view, opts, histograms } = setup(circuit('c1', GROVER_2Q));
    expect(await runCircuit(view, 'c1', opts)).toBe(true);
    const [h] = histograms();
    expect(h).toMatchObject({ marker: 'fig:grover-2q-counts', label: 'fig:grover-2q-counts', from: 'fig:grover-2q', bars: 'counts', shots: 1000, seed: 1 });
    expect(h!.values).toEqual([0, 0, 0, 1000]);
    expect(writeInline(h!.caption!)).toBe('Simulated measurement counts for Figure~\\ref{fig:grover-2q}, 1000 shots.');
    expect(view.state.doc.child(1).type.name).toBe('histogram');
    expect(view.state.selection.$head.parent.type.name).toBe('histogram');
    expect(view.state.selection.$head.parentOffset).toBe(view.state.selection.$head.parent.content.size);
  });

  it('runs the histogram again rather than making a second (his pick)', async () => {
    const { view, opts, histograms } = setup(circuit('c1', BELL));
    await runCircuit(view, 'c1', opts);
    await runCircuit(view, 'c1', opts, { shots: 500, seed: 7 });
    expect(histograms()).toHaveLength(1);
    expect(histograms()[0]).toMatchObject({ shots: 500, seed: 7 });
    expect(histograms()[0]!.values.reduce((a, b) => a + b)).toBe(500);
  });

  it('labels a histogram of a circuit with no label fig:histogram-1, with no "for Figure" in its caption', async () => {
    const { view, opts, histograms } = setup(circuit('c1', BELL, null));
    await runCircuit(view, 'c1', opts);
    expect(histograms()[0]).toMatchObject({ label: 'fig:histogram-1', from: 'circuit' });
    expect(writeInline(histograms()[0]!.caption!)).toBe('Simulated measurement counts, 1000 shots.');
  });

  it('refuses a circuit with no measurement, and one measuring more than 6 bits, with a notice', async () => {
    const a = setup(circuit('c1', NO_MEASURE));
    expect(await runCircuit(a.view, 'c1', a.opts)).toBe(false);
    expect(a.histograms()).toHaveLength(0);
    expect(a.notes).toEqual(['The circuit has no measurement, so there is nothing to count. Add one first.']);
    const b = setup(circuit('c1', SEVEN));
    expect(await runCircuit(b.view, 'c1', b.opts)).toBe(false);
    expect(b.notes[0]).toBe('The circuit measures 7 bits, so it has 128 outcomes; a histogram shows up to 6 bits (64 bars).');
  });

  it('ticks Full width for 32 bars in a two-column document, and not in one column', async () => {
    const a = setup(circuit('c1', FIVE));
    await runCircuit(a.view, 'c1', { ...a.opts, twoColumn: true });
    expect(a.histograms()[0]!.wide).toBe(true);
    const b = setup(circuit('c1', FIVE));
    await runCircuit(b.view, 'c1', b.opts);
    expect(b.histograms()[0]!.wide).toBe(false);
  });

  it('runs on the circuit as it is once the run is back, if it changed meanwhile', async () => {
    const { view, opts, histograms } = setup(circuit('c1', GROVER_2Q));
    const run = runCircuit(view, 'c1', opts);
    changeCircuit(view, 'c1', { qasm: BELL });
    await run;
    const v = histogramValues(BELL, { bars: 'counts', shots: 1000, seed: 1 });
    expect('error' in v ? null : v.values).toEqual(histograms()[0]!.values);
  });
});

describe('A histogram’s settings', () => {
  async function ran(qasm = BELL) {
    const s = setup(circuit('c1', qasm));
    await runCircuit(s.view, 'c1', s.opts);
    const id = String(s.view.state.doc.child(1).attrs.id);
    return { ...s, id, h: () => s.histograms()[0]! };
  }

  it('runs again with new shots or a new seed, and its default caption follows', async () => {
    const s = await ran();
    await changeHistogram(s.view, s.id, { shots: 2000 }, s.opts);
    expect(s.h().values.reduce((a, b) => a + b)).toBe(2000);
    expect(writeInline(s.h().caption!)).toBe('Simulated measurement counts for Figure~\\ref{fig:grover-2q}, 2000 shots.');
    const before = s.h().values;
    await changeHistogram(s.view, s.id, { seed: 99 }, s.opts);
    expect(s.h().seed).toBe(99);
    expect(s.h().values).not.toEqual(before);
  });

  it('leaves a caption typed by hand as it is', async () => {
    const s = await ran();
    const at = blockAt(s.view.state, s.id)!;
    s.view.dispatch(s.view.state.tr.replaceWith(at.pos + 1, at.pos + at.node.nodeSize - 1, schema.text('My own words.')));
    await changeHistogram(s.view, s.id, { shots: 2000 }, s.opts);
    expect(writeInline(s.h().caption!)).toBe('My own words.');
  });

  it('shows chances from the same counts without a run, and exact chances with no shots or seed', async () => {
    const s = await ran();
    const counts = s.h().values;
    await changeHistogram(s.view, s.id, { bars: 'chances' }, s.opts);
    expect(s.h()).toMatchObject({ bars: 'chances', shots: 1000, seed: 1, values: counts });
    expect(writeInline(s.h().caption!)).toBe('Simulated measurement probabilities for Figure~\\ref{fig:grover-2q}, from 1000 shots.');
    await changeHistogram(s.view, s.id, { bars: 'exact' }, s.opts);
    expect(s.h()).toMatchObject({ bars: 'exact', values: [0.5, 0, 0, 0.5] });
    expect(s.h().shots).toBeUndefined();
    expect(writeInline(s.h().caption!)).toBe('Exact measurement probabilities for Figure~\\ref{fig:grover-2q}.');
    await changeHistogram(s.view, s.id, { bars: 'counts' }, s.opts);
    expect(s.h()).toMatchObject({ bars: 'counts', shots: 1000, seed: 1, values: counts });
  });

  it('keeps 2 decimals as the default the file doesn’t name', async () => {
    const s = await ran();
    await changeHistogram(s.view, s.id, { bars: 'chances' }, s.opts);
    await changeHistogram(s.view, s.id, { decimals: 3 }, s.opts);
    expect(s.h().decimals).toBe(3);
    await changeHistogram(s.view, s.id, { decimals: 2 }, s.opts);
    expect(s.h().decimals).toBeUndefined();
  });

  it('keeps its marker with its label', async () => {
    const s = await ran();
    await changeHistogram(s.view, s.id, { label: 'fig:bell-counts' }, s.opts);
    expect(s.h()).toMatchObject({ label: 'fig:bell-counts', marker: 'fig:bell-counts' });
  });

  it('can count another circuit (Counts of)', async () => {
    const s = setup(circuit('c1', BELL), circuit('c2', GROVER_2Q, 'fig:other'));
    await runCircuit(s.view, 'c1', s.opts);
    const id = String(s.view.state.doc.child(1).attrs.id);
    await changeHistogram(s.view, id, { from: 'fig:other' }, s.opts);
    expect(s.histograms()[0]).toMatchObject({ from: 'fig:other', values: [0, 0, 0, 1000] });
    expect(writeInline(s.histograms()[0]!.caption!)).toBe('Simulated measurement counts for Figure~\\ref{fig:other}, 1000 shots.');
  });

  it('says so when its circuit isn’t in the document', async () => {
    const s = await ran();
    const at = blockAt(s.view.state, 'c1')!;
    s.view.dispatch(s.view.state.tr.delete(at.pos, at.pos + at.node.nodeSize));
    expect(await runAgain(s.view, s.id, s.opts)).toBe(false);
    expect(s.notes[0]).toContain('was run from a circuit marked fig:grover-2q, which isn’t in the document');
  });
});

describe('Out of date', () => {
  it('is out of date once its circuit changes, and up to date after Run again', async () => {
    const { view, opts, histograms } = setup(circuit('c1', GROVER_2Q));
    await runCircuit(view, 'c1', opts);
    const id = String(view.state.doc.child(1).attrs.id);
    const fresh = () => {
      const d = histograms()[0]!;
      const r = runJob(jobFor(view.state, d)!);
      return !('error' in r) && sameOutcomes(d, r);
    };
    expect(fresh()).toBe(true);
    changeCircuit(view, 'c1', { qasm: BELL });
    expect(fresh()).toBe(false);
    await runAgain(view, id, opts);
    expect(fresh()).toBe(true);
  });

  it('is out of date when a count in the file was changed by hand', () => {
    const d = { bits: ['q_1', 'q_0'], values: [0, 0, 1, 999] };
    const r = runJob({ qasm: GROVER_2Q, settings: { bars: 'counts', shots: 1000, seed: 1 } });
    expect(!('error' in r) && sameOutcomes(d, r)).toBe(false);
  });
});

describe('A circuit’s label', () => {
  it('carries its histograms’ link and their captions’ \\ref with it', async () => {
    const { view, opts, histograms } = setup(circuit('c1', GROVER_2Q));
    await runCircuit(view, 'c1', opts);
    changeCircuit(view, 'c1', { label: 'fig:search' });
    expect(histograms()[0]).toMatchObject({ from: 'fig:search' });
    expect(writeInline(histograms()[0]!.caption!)).toBe('Simulated measurement counts for Figure~\\ref{fig:search}, 1000 shots.');
  });

  it('leaves alone histograms of other circuits', () => {
    const { view } = setup(circuit('c1', GROVER_2Q));
    const tr = view.state.tr;
    followCircuit(tr, 'a', 'b');
    expect(tr.docChanged).toBe(false);
  });
});

describe('A histogram edited by hand', () => {
  it('is kept as raw LaTeX, or written again from its counts', async () => {
    const { view, opts } = setup(circuit('c1', GROVER_2Q));
    await runCircuit(view, 'c1', opts);
    const base: TexDocument = { bom: false, preamble: '\\documentclass{article}\n\\begin{document}\n', blocks: [], trailing: '\n', end: '\\end{document}\n', newline: '\n' };
    const text = writeDocument(fromEditor(view.state.doc, base)).replace('height=5cm', 'height=6cm');
    const doc = readDocument(text);
    const h = doc.blocks.find((b): b is Block & { kind: 'histogram' } => b.kind === 'histogram')!;
    expect(h.handEdited).toBe(true);
    const json = blockJSON(h);
    expect(json.type).toBe('raw');
    const s = setup(circuit('c1', GROVER_2Q), json);
    // Run on its circuit asks to pick first.
    expect(await runCircuit(s.view, 'c1', s.opts)).toBe(false);
    expect(s.notes[0]).toContain('was changed by hand');
    rewriteFromHistogram(s.view, h.id);
    expect(nodeData(s.view.state.doc.child(1))).toMatchObject({ kind: 'histogram', values: [0, 0, 0, 1000] });
    const k = setup(circuit('c1', GROVER_2Q), json);
    keepMyLatex(k.view, h.id);
    const kept = k.view.state.doc.child(1);
    expect(kept.attrs).toMatchObject({ histogram: null });
    expect(String(kept.attrs.latex)).not.toContain('% begin histogram');
    expect(String(kept.attrs.latex)).toContain('height=6cm');
  });
});
