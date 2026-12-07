// What citing and the References block do to the document (docs/SPEC.md,
// "Citations"): a \cite put in at the cursor, or joined to the cite chip
// just before it (his pick of 2026-12-07); a References block put in at the
// document's end; a written list's items changed.

import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { newId } from '../latex/model.ts';
import type { BibItem, ReferencesData } from '../latex/model.ts';
import { citeKeys } from '../latex/bib.ts';
import { referencesNode } from './plugins.ts';
import { nodeData, referencesAttrs } from './convert.ts';

// How many times the document cites each key; a \cite{a,b} counts once for each.
export function citedCounts(doc: PMNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants((n) => {
    if (n.type.name === 'ref' && n.attrs.command === 'cite') for (const k of citeKeys(n.attrs.key)) counts.set(k, (counts.get(k) ?? 0) + 1);
  });
  return counts;
}

// "Cited twice"
export const citedTimes = (n: number): string => (n === 0 ? 'Not cited yet' : n === 1 ? 'Cited once' : n === 2 ? 'Cited twice' : `Cited ${n} times`);

// The References block's data, and where it is.
export function referencesAt(state: EditorState): { data: ReferencesData; pos: number; node: PMNode } | null {
  const found = referencesNode(state.doc);
  const data = found ? nodeData(found.node) : null;
  return found && data?.kind === 'references' ? { data, pos: found.pos, node: found.node } : null;
}

// Can a cite go at the cursor: in text, not a run-in title or a figure's caption?
export function canCite(state: EditorState): boolean {
  const { $from } = state.selection;
  return $from.parent.isTextblock && !!state.schema.nodes.ref && $from.parent.type.contentMatch.matchType(state.schema.nodes.ref) !== null;
}

// \cite{key} in place of from–to (the text typed for the picker, or the
// selection); joined to a cite chip just before it, as \cite{a,key}. The
// cursor goes after the chip.
export function insertCite(view: EditorView, key: string, range?: { from: number; to: number }) {
  const { state } = view;
  const from = range?.from ?? state.selection.from;
  const to = range?.to ?? state.selection.to;
  const $from = state.doc.resolve(from);
  const before = $from.nodeBefore;
  const tr = state.tr;
  if (before?.type.name === 'ref' && before.attrs.command === 'cite') {
    const keys = citeKeys(before.attrs.key);
    tr.delete(from, to);
    if (!keys.includes(key)) {
      // The separator the cite already uses: "a, b" stays spaced.
      const sep = /,\s/.test(before.attrs.key) ? ', ' : ',';
      tr.setNodeMarkup(from - before.nodeSize, undefined, { ...before.attrs, key: `${before.attrs.key}${sep}${key}` });
    }
    tr.setSelection(TextSelection.create(tr.doc, from));
  } else {
    const marks = (state.storedMarks ?? $from.marks()).filter((m) => m.type.name !== 'runIn');
    const node = state.schema.nodes.ref.create({ command: 'cite', key }, null, marks);
    tr.replaceWith(from, to, node);
    tr.setSelection(TextSelection.create(tr.doc, from + node.nodeSize));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// Where a new References block goes: the document's end, before the empty
// paragraph the editor keeps there.
function endOfDocument(state: EditorState): number {
  const doc = state.doc;
  const last = doc.lastChild;
  if (last && last.type.name === 'paragraph' && last.content.size === 0 && doc.childCount > 1) return doc.content.size - last.nodeSize;
  return doc.content.size;
}

// A References block of the .bib form at the document's end, selected. An
// empty paragraph holding the cursor goes, as it does for other blocks put
// in (the line "/bib" was typed on).
export function insertReferences(view: EditorView, data: ReferencesData) {
  const { state } = view;
  const tr = state.tr;
  const { $from } = state.selection;
  if ($from.depth === 1 && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0 && state.doc.lastChild !== $from.parent)
    tr.delete($from.before(1), $from.after(1));
  const at = endOfDocument(state.apply(tr));
  const node = state.schema.nodes.references.create({ id: newId(), before: 'paragraph', ...referencesAttrs(data) });
  tr.insert(at, node);
  tr.setSelection(NodeSelection.create(tr.doc, at));
  view.dispatch(tr.scrollIntoView());
}

// Changes the References block: its style, or a written list's items.
export function changeReferences(view: EditorView, change: Partial<Pick<ReferencesData, 'style' | 'items'>>) {
  const at = referencesAt(view.state);
  if (!at) return;
  const next = { ...at.data, ...change };
  view.dispatch(view.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...referencesAttrs(next) }));
}

export type { BibItem };
