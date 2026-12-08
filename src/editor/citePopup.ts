// What the cite chip's popup does to the document (docs/DECISIONS.md,
// 2026-12-07: a popup on a cite chip to change its note or its form). The
// popup shows while a cite chip is selected, by a click or the arrow keys;
// each change is a change to the chip's node, and the chip stays selected.

import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { citeKeys } from '../latex/bib.ts';
import { isCite } from '../latex/cites.ts';

export interface SelectedCite {
  pos: number;
  command: string;
  key: string; // as written, spacing kept: "a, b"
  notes: string[];
}

// The cite chip the selection is on, or null.
export function selectedCite(state: EditorState): SelectedCite | null {
  const sel = state.selection;
  if (!(sel instanceof NodeSelection) || sel.node.type.name !== 'ref') return null;
  const { command, key, notes } = sel.node.attrs as { command: string; key: string; notes: string[] };
  if (!isCite(command)) return null;
  return { pos: sel.from, command, key, notes: notes ?? [] };
}

// The chip at `pos` changed, still selected.
function change(view: EditorView, pos: number, attrs: Partial<Omit<SelectedCite, 'pos'>>) {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'ref') return;
  const tr = view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
}

// A form that takes no notes (\citenum) drops them.
export const setCiteCommand = (view: EditorView, pos: number, command: string, notes: string[]) => change(view, pos, { command, notes });

// The notes as the command writes them: natbib's two, [before][after], with
// an empty after kept when there is a before (\citep[see][]{key}); LaTeX's
// \cite has one, the after.
export function notesFor(before: string, after: string, two: boolean): string[] {
  if (two && before) return [before, after];
  return after ? [after] : [];
}
export const setCiteNotes = (view: EditorView, pos: number, notes: string[]) => change(view, pos, { notes });

// A note as its field shows it: p.~3 as "p. 3". A note with other LaTeX in
// it (\S~3, {\em ibid.}) shows as written.
export const noteField = (latex: string): string => (/[\\{}$%#&_^]/.test(latex) ? latex : latex.replace(/~/g, ' '));
// What the field writes: a space after a full stop and before a number
// made LaTeX's tie, so "p. 3" doesn't break at a line's end (p.~3).
export function noteLatex(typed: string, shown: string, was: string): string {
  if (typed === shown) return was;
  if (/[\\{}]/.test(typed)) return typed;
  return typed.replace(/([%#&_$])/g, '\\$1').replace(/\.\s(?=\d)/g, '.~');
}

// One key taken out of the cite, the others' spacing kept.
export function removeCiteKey(view: EditorView, pos: number, key: string) {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const parts = (node.attrs.key as string).split(',');
  const kept = parts.filter((p) => p.trim() !== key);
  if (!kept.length || kept.length === parts.length) return;
  if (parts[0].trim() === key) kept[0] = kept[0].replace(/^\s+/, '');
  change(view, pos, { key: kept.join(',') });
}

// The whole cite taken out; the cursor where it was.
export function removeCite(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  const tr = view.state.tr.delete(pos, pos + node.nodeSize);
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos)));
  view.focus();
}

// The cursor just after the chip, so a reference picked next joins it.
export function cursorAfter(view: EditorView, pos: number) {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos + node.nodeSize)));
  view.focus();
}

export const keysOf = (key: string): string[] => citeKeys(key);
