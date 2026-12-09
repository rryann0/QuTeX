// A label renamed is renamed in the document's refs to it, in the same
// change (src/editor/labels.ts): the \ref and \eqref chips, a theorem's
// note, raw LaTeX and equations; followed while it is typed; undo takes both
// back and renames nothing.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, Plugin } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { history, undo } from '@tiptap/pm/history';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { labelRenameNote, labelsPlugin, renameInLatex, renamedLabelText } from '../src/editor/labels.ts';
import { changeTheorem } from '../src/editor/theorems.ts';
import { changeCircuit } from '../src/editor/circuits.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';

const schema = getSchema(schemaExtensions);
const load = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

// As the app's ids do on a document's first change: an id for the empty
// line the editor put at its end, added after the change.
const lateId = new Plugin({
  appendTransaction(_trs, _old, state) {
    const last = state.doc.lastChild!;
    if (last.attrs.id) return null;
    return state.tr.setNodeMarkup(state.doc.content.size - last.nodeSize, undefined, { ...last.attrs, id: 'late' });
  },
});

function setup(text: string) {
  const doc = readDocument(text);
  const json = toEditorContent(doc);
  json.content!.push({ type: 'paragraph' });
  let state = EditorState.create({ doc: PMNode.fromJSON(schema, json), plugins: [labelsPlugin, lateId, history()] });
  const notes: (string | null)[] = [];
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Transaction) {
      const got = state.applyTransaction(tr);
      state = got.state;
      notes.push(labelRenameNote(got.transactions.slice(1)));
    },
    isDestroyed: false,
  } as unknown as EditorView;
  const tex = () => writeDocument(fromEditor(view.state.doc, doc));
  // The id of the block labelled `label`.
  const idOf = (label: string) => {
    let id = '';
    view.state.doc.descendants((n) => {
      if (n.attrs.label === label) id = n.attrs.id;
    });
    return id;
  };
  const relabel = (from: string, to: string | null, id = idOf(from)) => changeTheorem(view, id, { label: to });
  const back = () => undo(view.state, view.dispatch);
  const type = (text: string) => view.dispatch(view.state.tr.insertText(text, 1));
  return { view, tex, idOf, relabel, back, type, notes };
}

const THEOREMS = load('theorems-amsthm.tex');

// Two lemmas, one labelled lem:a2 and one lem:a, each with a ref, and refs to
// lem:a2 in raw LaTeX and in an equation.
const TWO = `\\documentclass{article}
\\usepackage{amsmath,amsthm}
\\newtheorem{lemma}{Lemma}
\\begin{document}

\\begin{lemma}\\label{lem:a2}
First.
\\end{lemma}

\\begin{lemma}\\label{lem:a}
Second.
\\end{lemma}

By Lemma~\\ref{lem:a2} and Lemma~\\ref{lem:a}.

\\begin{center}
See \\ref{lem:a2}, \\cref{lem:a, lem:a2} and \\ref{lem:a20}.
\\end{center}

\\begin{equation}
  x = y \\quad \\text{by \\eqref{lem:a2}}
\\end{equation}

\\end{document}
`;

describe('Renaming the label in LaTeX typed as text', () => {
  it('renames it in \\ref-like commands, cleveref’s lists included, and nowhere else', () => {
    expect(renameInLatex('\\ref{a} \\eqref{a} \\ref {a} \\pageref*{a} \\cref{b, a}', 'a', 'z')).toEqual({
      text: '\\ref{z} \\eqref{z} \\ref {z} \\pageref*{z} \\cref{b, z}',
      refs: ['0.0', '1.0', '2.0', '3.0', '4.1'],
    });
    expect(renameInLatex('\\label{a} \\ref{ab} \\cite{a} \\refx{a}', 'a', 'z')).toEqual({ text: '\\label{a} \\ref{ab} \\cite{a} \\refx{a}', refs: [] });
  });

  it('renames just the refs asked for, by command and place in its list', () => {
    expect(renameInLatex('\\cref{a, a} \\ref{a}', 'a', 'z', ['0.1', '1.0'])).toEqual({ text: '\\cref{a, z} \\ref{z}', refs: ['0.1', '1.0'] });
  });

  it('says how many refs it renamed, or that it went back', () => {
    expect(renamedLabelText('lem:rotation', 'lem:turn', 1)).toBe('Renamed lem:rotation to lem:turn in 1 ref');
    expect(renamedLabelText('lem:rotation', 'lem:rotation', 3)).toBe('Renamed lem:rotation back in 3 refs');
  });
});

describe('A theorem’s label renamed', () => {
  it('renames the refs to it in the same change, with a note', () => {
    const s = setup(THEOREMS);
    s.relabel('lem:rotation', 'lem:turn');
    expect(s.tex()).toBe(THEOREMS.replaceAll('lem:rotation', 'lem:turn'));
    expect(s.notes.at(-1)).toBe('Renamed lem:rotation to lem:turn in 1 ref');
  });

  it('renames a ref in a theorem’s note', () => {
    const s = setup(THEOREMS);
    s.relabel('cor:queries', 'cor:search');
    expect(s.tex()).toBe(THEOREMS.replaceAll('cor:queries', 'cor:search'));
  });

  it('renames refs in raw LaTeX and equations, leaving refs to other labels', () => {
    const s = setup(TWO);
    s.relabel('lem:a2', 'lem:b');
    expect(s.tex()).toBe(
      TWO.replace('\\label{lem:a2}', '\\label{lem:b}')
        .replace('Lemma~\\ref{lem:a2}', 'Lemma~\\ref{lem:b}')
        .replace('See \\ref{lem:a2}, \\cref{lem:a, lem:a2}', 'See \\ref{lem:b}, \\cref{lem:a, lem:b}')
        .replace('\\eqref{lem:a2}', '\\eqref{lem:b}'),
    );
    expect(s.notes.at(-1)).toBe('Renamed lem:a2 to lem:b in 4 refs');
  });

  it('is taken back with its refs by one undo, which renames nothing else', () => {
    const s = setup(TWO);
    // Onto the other lemma's label: its refs and these become one.
    s.relabel('lem:a2', 'lem:a');
    s.back();
    expect(s.tex()).toBe(TWO);
  });

  it('follows the refs it renamed while typed, leaving those of a label passed on the way', () => {
    const s = setup(TWO);
    const id = s.idOf('lem:a2');
    s.relabel('lem:a2', 'lem:a', id);
    s.relabel('lem:a', 'lem:a3', id);
    const t = s.tex();
    expect(t).toContain('By Lemma~\\ref{lem:a3} and Lemma~\\ref{lem:a}.');
    expect(t).toContain('\\cref{lem:a, lem:a3}');
    expect(s.notes.at(-1)).toBe('Renamed lem:a2 to lem:a3 in 4 refs');
    s.relabel('lem:a3', 'lem:a2', id);
    expect(s.tex()).toBe(TWO);
    expect(s.notes.at(-1)).toBe('Renamed lem:a2 back in 4 refs');
  });

  it('emptied on the way, leaves its refs until the next label', () => {
    const s = setup(TWO);
    const id = s.idOf('lem:a2');
    s.relabel('lem:a2', null, id);
    expect(s.tex()).toContain('By Lemma~\\ref{lem:a2} and');
    expect(s.notes.at(-1)).toBe(null);
    s.relabel('lem:a2', 'lem:c', id);
    expect(s.tex()).toContain('By Lemma~\\ref{lem:c} and');
  });

  it('follows afresh after another change to the document', () => {
    const s = setup(TWO);
    const id = s.idOf('lem:a2');
    s.relabel('lem:a2', 'lem:a', id);
    s.type('x');
    s.relabel('lem:a', 'lem:d', id);
    expect(s.tex()).toContain('By Lemma~\\ref{lem:d} and Lemma~\\ref{lem:d}.');
  });
});

describe('A figure’s label renamed', () => {
  it('renames the refs to it too', () => {
    const text = load('grover-sample.tex');
    const label = /\\label\{(fig:[^}]*)\}/.exec(text)![1]!;
    const s = setup(text);
    const at = s.idOf(label);
    expect(at).not.toBe('');
    changeCircuit(s.view, at, { label: 'fig:renamed' });
    expect(s.tex()).not.toContain(`{${label}}`);
    expect(s.notes.at(-1)).toMatch(new RegExp(`^Renamed ${label} to fig:renamed in \\d+ refs?$`));
  });
});
