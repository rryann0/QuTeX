// Changing a table in the editor (src/editor/tables.ts; docs/SPEC.md,
// "Table"): each change writes that table fresh and leaves the rest of the
// file as it was; rows, columns, the Lines menu, the caption's side, the
// keys in a cell and a new table.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import type { Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { nodeNeeds } from '../src/editor/packages.ts';
import { addColumn, addRow, alignColumn, boxScale, deleteColumn, deleteRow, enterInTable, insertTable, mergeSelected, moveCaption, setLines, setTableSettings, tabInTable, tableAt } from '../src/editor/tables.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import type { Block } from '../src/latex/model.ts';
import type { TableData } from '../src/latex/table.ts';

const schema = getSchema(schemaExtensions);
const text = readFileSync(new URL('./fixtures/tables.tex', import.meta.url), 'utf8');

// A view enough for the commands: its state, dispatch and focus.
function open(source = text) {
  const doc = readDocument(source);
  const pm = PMNode.fromJSON(schema, toEditorContent(doc));
  let state = EditorState.create({ schema, doc: pm });
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      state = state.apply(tr);
    },
    focus() {},
  } as unknown as EditorView;
  const editor = { get state() { return state; }, view } as unknown as Editor;
  const written = () => writeDocument(fromEditor(state.doc, doc));
  const tables = () => readDocument(written()).blocks.filter((b): b is Block & TableData => b.kind === 'table');
  return { view, editor, written, tables, get state() { return state; } };
}

// Puts the cursor just after `word` in the document.
function cursorAfter(view: EditorView, word: string) {
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    if (at >= 0 || !node.isText) return;
    const i = node.text!.indexOf(word);
    if (i >= 0) at = pos + i + word.length;
  });
  if (at < 0) throw new Error(`no ${word}`);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
}

// The lines of the file that differ, as [before, after] pairs of whole runs.
const changed = (a: string, b: string) => {
  const x = a.split('\n');
  const y = b.split('\n');
  let s = 0;
  while (s < x.length && x[s] === y[s]) s++;
  let e = 0;
  while (e < x.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  return [x.slice(s, x.length - e).join('\n'), y.slice(s, y.length - e).join('\n')];
};

describe('a cell typed in', () => {
  it('writes that table fresh and leaves the rest of the file alone', () => {
    const t = open();
    cursorAfter(t.view, 'CNOT');
    t.view.dispatch(t.view.state.tr.insertText(' gate'));
    const [before, after] = changed(text, t.written());
    expect(before).toContain('CNOT          & 2               & see Section~\\ref{sec:gates} \\\\');
    expect(after).toContain('CNOT gate & 2 & see Section~\\ref{sec:gates} \\\\');
    // Only the first table: the next one starts after the change.
    expect(after).not.toContain('Iterations');
    expect(t.tables()[0].rows[3].cells[0]).toEqual({ content: [{ type: 'text', text: 'CNOT gate', marks: [] }] });
  });

  it('keeps a cell of LaTeX as LaTeX', () => {
    const t = open();
    cursorAfter(t.view, '\\texttt{anc');
    t.view.dispatch(t.view.state.tr.insertText('illa'));
    expect(t.written()).toContain('\\texttt{ancilla} & 1');
  });
});

describe('rows and columns', () => {
  it('puts a row in under the header with booktabs’ rules where they were', () => {
    const t = open();
    cursorAfter(t.view, 'Qubits');
    addRow(t.view, tableAt(t.state)!.pos, 0, 'below');
    const g = t.tables()[0];
    expect(g.rows).toHaveLength(5);
    expect(g.rows[1].cells.every((c) => c && 'content' in c && c.content.length === 0)).toBe(true);
    expect(g.rules.map((r) => r.map((x) => x.kind))).toEqual([['toprule'], ['midrule'], [], [], [], ['bottomrule']]);
    // The cursor goes into the new row.
    expect(tableAt(t.state)).toMatchObject({ row: 1, col: 0 });
  });

  it('takes a row out, keeping the rule at the foot', () => {
    const t = open();
    cursorAfter(t.view, 'CNOT');
    deleteRow(t.view, tableAt(t.state)!.pos, 3);
    const g = t.tables()[0];
    expect(g.rows.map((r) => (r.cells[0] as { content: { text?: string }[] }).content[0]?.text)).toEqual(['Gate', 'Hadamard', undefined]);
    expect(g.rules.at(-1)!.map((x) => x.kind)).toEqual(['bottomrule']);
  });

  it('puts a column in a grid with | each side', () => {
    const t = open();
    cursorAfter(t.view, 'Iterations');
    addColumn(t.view, tableAt(t.state)!.pos, 2, 'right');
    expect(t.written()).toContain('\\begin{tabular}{|c|c|c|c|}');
    expect(tableAt(t.state)).toMatchObject({ col: 3 });
  });

  it('takes a column out and moves \\cline to the columns that stay', () => {
    const t = open();
    cursorAfter(t.view, 'Register');
    deleteColumn(t.view, tableAt(t.state)!.pos, 0);
    const g = t.tables()[3];
    expect(g.columns).toEqual([{ align: 'r' }]);
    expect(g.rules[1]).toEqual([{ kind: 'cline', span: [1, 1] }]);
  });

  it('aligns the cursor’s column', () => {
    const t = open();
    cursorAfter(t.view, 'Hadamard');
    alignColumn(t.view, tableAt(t.state)!.pos, 0, 'r');
    expect(t.written()).toContain('\\begin{tabular}{rcc}');
  });

  it('Tab goes to the next cell, and from the last makes a row', () => {
    const t = open();
    cursorAfter(t.view, '32');
    expect(tableAt(t.state)).toMatchObject({ row: 3, col: 1 });
    tabInTable(t.view, 1);
    expect(tableAt(t.state)).toMatchObject({ row: 3, col: 2 });
    tabInTable(t.view, 1);
    expect(tableAt(t.state)).toMatchObject({ row: 4, col: 0 });
    expect(t.tables()[1].rows).toHaveLength(5);
    tabInTable(t.view, -1);
    expect(tableAt(t.state)).toMatchObject({ row: 3, col: 2 });
  });

  it('↩ goes to the cell below, and from the last row to a line after the table', () => {
    const t = open();
    cursorAfter(t.view, 'Qubits');
    enterInTable(t.view);
    expect(tableAt(t.state)).toMatchObject({ row: 1, col: 1 });
    cursorAfter(t.view, 'CNOT');
    enterInTable(t.view);
    expect(tableAt(t.state)).toBeNull();
    expect(t.state.selection.$from.parent.type.name).toBe('paragraph');
  });
});

describe('the Lines menu, the caption and the settings', () => {
  it('Lines puts \\hline where booktabs had its rules, and booktabs is no longer needed', () => {
    const t = open();
    cursorAfter(t.view, 'Hadamard');
    const pos = tableAt(t.state)!.pos;
    setLines(t.view, pos, 'lines');
    expect(t.tables()[0].rules.map((r) => r.map((x) => x.kind))).toEqual([['hline'], ['hline'], [], [], ['hline']]);
    // amsmath stays, for the pmatrix in its cells.
    expect(nodeNeeds(t.state.doc.nodeAt(pos)!)).not.toContain('booktabs');
    setLines(t.view, pos, 'grid');
    expect(t.written()).toContain('\\begin{tabular}{|l|c|c|}');
    setLines(t.view, pos, 'booktabs');
    expect(t.written()).toContain('\\begin{tabular}{lcc}');
    expect(nodeNeeds(t.state.doc.nodeAt(pos)!)).toContain('booktabs');
  });

  it('moves the caption, with its label, below the table', () => {
    const t = open();
    cursorAfter(t.view, 'Hadamard');
    moveCaption(t.view, tableAt(t.state)!.pos, false);
    const out = t.written();
    expect(out.indexOf('\\caption{The gates of one iteration.}')).toBeGreaterThan(out.indexOf('\\end{tabular}'));
    expect(out).toContain('\\caption{The gates of one iteration.}\n  \\label{tab:gates}\n\\end{table}');
  });

  it('changes the label and the placement', () => {
    const t = open();
    const id = t.state.doc.child(2).attrs.id as string;
    setTableSettings(t.view, id, { label: 'tab:steps', placement: 't' });
    const out = t.written();
    expect(out).toContain('\\begin{table}[t]');
    expect(out).toContain('\\label{tab:steps}');
  });
});

describe('a new table', () => {
  it('goes in under the paragraph, three columns over three rows, booktabs, the caption above', () => {
    const t = open();
    cursorAfter(t.view, 'iterations it needs.');
    insertTable(t.editor);
    expect(tableAt(t.state)).toMatchObject({ row: 0, col: 0 });
    t.view.dispatch(t.view.state.tr.insertText('Gate'));
    tabInTable(t.view, 1);
    t.view.dispatch(t.view.state.tr.insertText('Qubits'));
    expect(t.written()).toContain(
      [
        'Table~\\ref{tab:iterations} the iterations it needs.',
        '',
        '\\begin{table}[ht]',
        '  \\centering',
        '  \\begin{tabular}{lll}',
        '    \\toprule',
        '    Gate & Qubits & \\\\',
        '    \\midrule',
        '         &        & \\\\',
        '         &        & \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{table}',
        '',
        '\\begin{table}[ht]',
        '  \\centering',
        '  \\caption{The gates of one iteration.}',
      ].join('\n'),
    );
  });
});

describe('the size a box sets', () => {
  it('a factor, a width, or a width it only shrinks to', () => {
    expect(['\\scalebox{0.8}{', '\\begin{adjustbox}{scale=0.9,center}', '\\resizebox{!}{3cm}{', ''].map(boxScale)).toEqual([0.8, 0.9, 1, 1]);
    expect(boxScale('\\resizebox{0.9\\textwidth}{!}{')).toEqual({ width: '90.0%', max: false });
    expect(boxScale('\\begin{adjustbox}{max width=\\linewidth}')).toEqual({ width: '100.0%', max: true });
    expect(boxScale('\\adjustbox{width=\\columnwidth,center}{')).toEqual({ width: '100.0%', max: false });
  });
});

it('merging takes in the whole of a merged cell the selection cuts through', () => {
  const e = open('\\begin{document}\n\\begin{table}\n\\begin{tabular}{lll}\na & \\multicolumn{2}{c}{b} \\\\\nc & d & e \\\\\nf & g & h\n\\end{tabular}\n\\end{table}\n\\end{document}\n');
  const cells: number[] = [];
  e.state.doc.descendants((n, pos) => void (n.type.spec.tableRole === 'cell' && cells.push(pos)));
  // From a to d, under the left half of b.
  e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, cells[0], cells[3])));
  mergeSelected(e.view, tableAt(e.state)!.pos);
  expect(e.tables()[0].rows.map((r) => r.cells.filter((c) => c).length)).toEqual([1, 0, 3]);
  expect(e.written()).toContain('\\multicolumn{3}{c}{\\multirow{2}{*}{a b c d e}}');
});
