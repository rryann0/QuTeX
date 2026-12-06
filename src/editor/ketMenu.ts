// Where the |ψ⟩ menu puts what it puts in (docs/SPEC.md, "Notation
// helpers"): at the caret when typing math (in MathLive, or in an equation's
// or a raw LaTeX block's LaTeX); else in the text at the cursor, for an empty
// ket or a state's symbol alone; else as a new equation under the block
// holding the cursor, open for typing.

import type { Editor } from '@tiptap/core';
import { EditorView as CodeView } from '@codemirror/view';
import { MathfieldElement } from 'mathlive';
import { inText, insertBlock } from './commands.ts';
import { insertInField } from './mathfield.ts';
import { BRA_SLOT, KET_SLOT } from './notation.ts';
import { inlineMath, startInlineMath, storageOf } from './plugins.ts';

// `slot`: an empty ket or bra with the caret in it, for typing its name.
// `latex`: a state or gate; `inline` when it may sit in a sentence.
export type Put = { slot: 'ket' | 'bra' } | { latex: string; inline: boolean };

export function putNotation(editor: Editor, put: Put) {
  const { state, view } = editor;
  const active = document.activeElement;
  const inDocument = active instanceof HTMLElement && view.dom.contains(active);

  if (inDocument && active instanceof MathfieldElement) {
    if ('slot' in put) insertInField(active, put.slot === 'ket' ? KET_SLOT : BRA_SLOT, true);
    else insertInField(active, put.latex);
    return;
  }
  const box = inDocument ? active.closest<HTMLElement>('.cm-editor') : null;
  const code = box ? CodeView.findFromDOM(box) : null;
  if (code) {
    const text = 'slot' in put ? `\\${put.slot}{}` : put.latex;
    const r = code.state.selection.main;
    // An empty \ket{} has the caret between its braces.
    const caret = r.from + text.length - ('slot' in put ? 1 : 0);
    code.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: caret }, scrollIntoView: true });
    code.focus();
    return;
  }

  const storage = storageOf(editor.storage);
  const { from, to } = state.selection;
  if ('slot' in put) {
    storage.openSlot = put.slot === 'ket' ? KET_SLOT : BRA_SLOT;
    if (inText(state)) startInlineMath(view, storage, from, to);
    else insertBlock(editor, 'equation');
    return;
  }
  if (put.inline && inText(state)) {
    view.dispatch(state.tr.replaceWith(from, to, inlineMath(state, from, put.latex)).scrollIntoView());
    view.focus();
    return;
  }
  insertBlock(editor, 'equation', put.latex);
}
