// Edit > Undo and Redo in the menu bar (src-tauri/src/lib.rs) do what ⌘Z and
// ⇧⌘Z do where the keys are (his pick of 2026-12-06). macOS's own items
// reached only WebKit's list of typed text, so they missed the document's
// other changes and did nothing in the circuit editor.
//
// ⌘Z typed still goes to the page first: ProseMirror, CodeMirror, MathLive
// and the circuit editor handle it there. The menu item hears it only when
// nothing on the page did, as in a text field.

import { EditorView } from '@codemirror/view';
import { redo as codeRedo, undo as codeUndo } from '@codemirror/commands';
import type { Editor } from '@tiptap/core';

export type EditAction = 'undo' | 'redo';

type MathField = HTMLElement & { executeCommand: (command: string) => boolean };

export function editMenu(editor: Editor | null, action: EditAction, active: Element | null = document.activeElement): void {
  const el = active instanceof HTMLElement ? active : null;
  // A code box (raw LaTeX, an equation's LaTeX, the preamble, the OpenQASM
  // field) keeps its own history.
  const code = el?.closest<HTMLElement>('.cm-editor');
  const view = code ? EditorView.findFromDOM(code) : null;
  if (view) {
    (action === 'undo' ? codeUndo : codeRedo)(view);
    return;
  }
  // An equation being typed.
  const math = el?.closest('math-field') as MathField | null;
  if (math) {
    math.executeCommand(action);
    return;
  }
  // A text field: the browser's own undo, as the menu's item did.
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
    document.execCommand(action);
    return;
  }
  // The document, and the circuit editor, whose changes are the document's.
  if (!editor || editor.isDestroyed) return;
  if (action === 'undo') editor.commands.undo();
  else editor.commands.redo();
}
