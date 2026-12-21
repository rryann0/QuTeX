// The numbers' decorations keep last time's values when equal (`keeper` in
// src/editor/plugins.ts), so ProseMirror draws again only the blocks whose
// numbers changed: a letter typed in a long paper drew every theorem again.

import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import { schemaExtensions } from '../src/editor/schema.ts';
import { toEditorContent } from '../src/editor/convert.ts';
import { numbersKey, numbersPlugin } from '../src/editor/plugins.ts';
import { counting } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';

const schema = getSchema(schemaExtensions);

it('keeps equal values and gives changed ones anew', () => {
  const doc = readDocument(readFileSync(new URL('./fixtures/theorems-amsthm.tex', import.meta.url), 'utf8'));
  let state = EditorState.create({ doc: PMNode.fromJSON(schema, toEditorContent(doc)), plugins: [numbersPlugin] });
  state = state.apply(state.tr.setMeta(numbersKey, { counting: counting(doc.preamble), bbl: null }));
  const values = (s: EditorState) => numbersKey.getState(s)!.decos.find().flatMap((d) => Object.values(d.spec as object));
  const at = (name: string) => {
    let found = -1;
    state.doc.descendants((n, p) => {
      if (found < 0 && n.type.name === name) found = p;
      return found < 0;
    });
    return found;
  };

  // A letter typed in a paragraph: every value is the same object.
  const before = values(state);
  expect(before.some((v) => typeof v === 'object' && v !== null && 'number' in v)).toBe(true);
  const typed = state.apply(state.tr.insertText('x', at('paragraph') + 1));
  const after = values(typed);
  expect(after).toHaveLength(before.length);
  after.forEach((v, i) => expect(v).toBe(before[i]));

  // The first theorem-like block's note changed: its heading is a new value,
  // and the others' and the equation's are kept.
  const first = at('theorem');
  const noted = state.apply(state.tr.setNodeMarkup(first, undefined, { ...state.doc.nodeAt(first)!.attrs, note: 'Another' }));
  const changed = values(noted).filter((v) => !before.includes(v));
  expect(changed).toEqual([expect.objectContaining({ note: 'Another' })]);
  expect(values(noted).some((v) => before.includes(v) && Array.isArray(v))).toBe(true);
});
