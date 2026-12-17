// Git sync, part b (v0.5 step 6): picks on the page. A part changed on both
// sides is found in the editor by its text in place; a pick made there
// writes the file byte for byte as the same pick made on the merged text.
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { applyPick, mergeTex } from '../src/git/merge.ts';
import type { Choice, Part } from '../src/git/merge.ts';
import { blocksOf, comesAfter, pickMarks, pickOnPage, readingOrder } from '../src/editor/picks.ts';
import type { GitMark } from '../src/editor/gitMarks.ts';
import type { Pick, Picking } from '../src/git/docSync.ts';

const schema = getSchema(schemaExtensions);
const PRE = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n';
const tex = (...blocks: string[]) => `${PRE}${blocks.join('\n\n')}\n\\end{document}\n`;
const ONE = '\\section{One}';
const A = 'We are given N items, one of which is marked.';
const B = 'Grover’s algorithm finds it after about sqrt N queries.';
const EQ = '\\begin{equation}\nD = 2|s><s| - I.\n\\end{equation}';

// A stand-in for the editor: its state, and dispatch.
function open(text: string) {
  const doc = readDocument(text);
  const pm = PMNode.fromJSON(schema, toEditorContent(doc));
  const editor = {
    state: EditorState.create({ doc: pm }),
    view: { dispatch: (tr: Transaction) => void (editor.state = editor.state.apply(tr)) },
  };
  return { doc, editor: editor as unknown as Editor & { state: EditorState } };
}
const written = (e: { editor: Editor }, doc: ReturnType<typeof readDocument>) => writeDocument(fromEditor(e.editor.state.doc, doc));
const pickOf = (part: Part): Pick => ({ id: 'p1', file: 'main.tex', part, place: 'page', picture: null, figure: null, by: null, picked: null });

describe('picks on the page', () => {
  const base = tex(ONE, A, B, EQ);
  const ours = tex(ONE, A.replace('N items', 'N = 4 items'), B, EQ);
  const theirs = tex(ONE, A.replace('marked', 'the one sought'), B, EQ);
  const m = mergeTex(base, ours, theirs);

  it('finds the blocks a part’s text in place spans', () => {
    const { doc, editor } = open(m.text);
    const ids = blocksOf(editor.state.doc, doc, doc.preamble, m.parts[0]);
    expect(ids).toEqual([doc.blocks[1].id]);
  });

  it.each(['yours', 'theirs'] as Choice[])('writes the file as the merged text would be with Keep %s', (choice) => {
    const { doc, editor } = open(m.text);
    expect(pickOnPage(editor, doc, doc.preamble, pickOf(m.parts[0]), choice, [])).toBe(true);
    expect(written({ editor }, doc)).toBe(applyPick(m.text, m.parts[0], choice));
  });

  it('leaves a pick out of undo, so ⌘Z can’t take it back behind the panel’s back', () => {
    const { doc, editor } = open(m.text);
    const sent: Transaction[] = [];
    const dispatch = editor.view.dispatch;
    editor.view.dispatch = (tr) => (sent.push(tr), dispatch(tr));
    pickOnPage(editor, doc, doc.preamble, pickOf(m.parts[0]), 'theirs', []);
    expect(sent.map((tr) => tr.getMeta('addToHistory'))).toEqual([false]);
  });

  it('keeps both, theirs first, and deletes, byte for byte', () => {
    const added = mergeTex(tex(ONE, B), tex(ONE, A, B), tex(ONE, 'Their own new paragraph.', B));
    expect(added.parts.map((p) => p.kind)).toEqual(['added']);
    const both = open(added.text);
    pickOnPage(both.editor, both.doc, both.doc.preamble, pickOf(added.parts[0]), 'both', []);
    expect(written(both, both.doc)).toBe(tex(ONE, 'Their own new paragraph.', A, B));
    const gone = mergeTex(tex(ONE, A, EQ), tex(ONE, A, EQ.replace('I.', 'I,')), tex(ONE, A));
    expect(gone.parts.map((p) => p.kind)).toEqual(['deleted-there']);
    const del = open(gone.text);
    pickOnPage(del.editor, del.doc, del.doc.preamble, pickOf(gone.parts[0]), 'delete', []);
    expect(written(del, del.doc)).toBe(applyPick(gone.text, gone.parts[0], 'delete'));
  });

  it('outlines a part’s blocks, and follows them by id once he edits one', () => {
    const { doc, editor } = open(m.text);
    const picking: Picking = { label: 'Overleaf', items: [pickOf(m.parts[0])] };
    const show = { label: 'Overleaf', by: () => '', picture: () => () => Promise.resolve(new Uint8Array()), onPick: () => {} };
    const first = pickMarks(editor.state.doc, doc, doc.preamble, picking, show, []);
    expect(first.map((x) => ({ id: x.id, last: 'clash' in x && x.clash.last }))).toEqual([{ id: doc.blocks[1].id, last: true }]);
    // An edit inside the outlined paragraph: its text in place is gone.
    let at = -1;
    editor.state.doc.forEach((n, pos) => void (n.attrs.id === doc.blocks[1].id && (at = pos)));
    editor.view.dispatch(editor.state.tr.insertText('Indeed, ', at + 1));
    expect(blocksOf(editor.state.doc, doc, doc.preamble, m.parts[0])).toBeNull();
    const again: GitMark[] = pickMarks(editor.state.doc, doc, doc.preamble, picking, show, first);
    expect(again.map((x) => x.id)).toEqual([doc.blocks[1].id]);
    // Keep theirs then puts theirs in place of the edited paragraph.
    expect(pickOnPage(editor, doc, doc.preamble, pickOf(m.parts[0]), 'theirs', again)).toBe(true);
    expect(written({ editor }, doc)).toBe(applyPick(m.text, m.parts[0], 'theirs'));
  });

  it('says so when the part’s blocks are gone', () => {
    const { doc, editor } = open(m.text);
    const moved: Part = { ...m.parts[0], yours: '\n\nNot in this document.' };
    expect(pickOnPage(editor, doc, doc.preamble, pickOf(moved), 'theirs', [])).toBe(false);
    expect(pickOnPage(editor, doc, doc.preamble, pickOf(moved), 'yours', [])).toBe(true);
  });

  it('puts the picks in reading order: on the page by place, then the rest as listed', () => {
    const { doc, editor } = open(tex(ONE, A, B, EQ));
    const [, a, b, eq] = doc.blocks.map((x) => x.id);
    const p = (id: string, place: Pick['place']): Pick => ({ ...pickOf(m.parts[0]), id, place });
    const items = [p('pre', 'preamble'), p('eq', 'page'), p('gone', 'page'), p('ab', 'page'), p('bib', 'card')];
    const mark = (id: string, pick: string): GitMark => ({ id, clash: { pick, theirs: '', where: '127.0.0.1', by: '' } });
    const order = readingOrder(editor.state.doc, [mark(eq, 'eq'), mark(b, 'ab'), mark(a, 'ab')], items);
    expect(order.map((o) => [o.pick.id, o.at])).toEqual([
      ['ab', a],
      ['eq', eq],
      ['pre', null],
      ['gone', null],
      ['bib', null],
    ]);
    expect(comesAfter(order[1].key, order[0].key)).toBe(true);
    expect(comesAfter(order[2].key, order[1].key)).toBe(true);
    expect(comesAfter(order[0].key, order[4].key)).toBe(false);
    expect(readingOrder(null, [], items).map((o) => o.pick.id)).toEqual(['pre', 'eq', 'gone', 'ab', 'bib']);
  });
});
