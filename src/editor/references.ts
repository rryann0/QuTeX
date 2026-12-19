// What citing and the References block do to the document (docs/SPEC.md,
// "Citations"): a \cite put in at the cursor, or joined to the cite chip
// just before it (his pick of 2026-12-07); a References block put in at the
// document's end; a written list's items changed; a key renamed in the
// document's cites (his answer of 2026-12-07).

import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { newId } from '../latex/model.ts';
import type { BibItem, ReferencesData } from '../latex/model.ts';
import { citeKeys } from '../latex/bib.ts';
import { isCite } from '../latex/cites.ts';
import { referencesNode } from './plugins.ts';
import { nodeData, referencesAttrs } from './convert.ts';

// How many times the document cites each key; a \cite{a,b} counts once for
// each. \citep and \citet count; \nocite doesn't, as it prints nothing.
export function citedCounts(doc: PMNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants((n) => {
    if (n.type.name === 'ref' && isCite(n.attrs.command) && n.attrs.command !== 'nocite')
      for (const k of citeKeys(n.attrs.key)) counts.set(k, (counts.get(k) ?? 0) + 1);
  });
  return counts;
}

// The keys a \nocite puts in the list without citing them; '*' when one
// puts in every reference.
export function listedKeys(doc: PMNode): Set<string> {
  const keys = new Set<string>();
  doc.descendants((n) => {
    if (n.type.name === 'ref' && n.attrs.command === 'nocite') for (const k of citeKeys(n.attrs.key)) keys.add(k);
  });
  return keys;
}

// "Cited twice"; "Listed, not cited" for a key only a \nocite names.
export const citedTimes = (n: number, listed = false): string =>
  n === 0 ? (listed ? 'Listed, not cited' : 'Not cited yet') : n === 1 ? 'Cited once' : n === 2 ? 'Cited twice' : `Cited ${n} times`;

// ---- A key renamed --------------------------------------------------------------

// The cite chips renamed so far while a key is typed, and the key they have
// now. Followed through the document's changes (mapped), so the next step
// renames these and no others: a key passed through on the way that another
// cite already uses doesn't take that cite along.
export interface Renamed {
  from: string; // the key before the first step
  to: string;
  at: number[];
}

// The cite chips (any citation, \nocite too) using `from`, renamed to `to`
// in `tr`, keeping the cite's spacing; a cite that already has `to` loses
// `from` instead. With `only`, just the chips at those places.
export function renameCites(tr: Transaction, from: string, to: string, only: number[] | null): number[] {
  const at: number[] = [];
  const which = only ? new Set(only) : null;
  tr.doc.descendants((n, pos) => {
    if (n.type.name !== 'ref' || !isCite(n.attrs.command) || (which && !which.has(pos))) return;
    const parts: string[] = n.attrs.key.split(',');
    if (!parts.some((p) => p.trim() === from)) return;
    const has = parts.some((p) => p.trim() === to);
    const kept = parts.flatMap((p) => {
      if (p.trim() !== from) return [p];
      if (has) return [];
      return [p.replace(from, to)];
    });
    // Taking out the first key leaves the next one's leading space.
    if (kept.length && parts[0].trim() === from && has) kept[0] = kept[0].replace(/^\s+/, '');
    at.push(pos);
    tr.setNodeMarkup(pos, undefined, { ...n.attrs, key: kept.join(',') });
  });
  return at;
}

// A step of renaming a key: its cites renamed, followed from the last step
// when it renamed `from`. In `tr`, with the change to the key itself.
export function renameStep(tr: Transaction, from: string, to: string, last: Renamed | null): Renamed {
  const following = last !== null && last.to === from;
  const at = renameCites(tr, from, to, following ? last.at : null);
  return { from: following ? last.from : from, to, at };
}

// A Renamed followed through a change to the document.
export const mapRenamed = (r: Renamed, tr: Transaction): Renamed => ({ ...r, at: r.at.map((p) => tr.mapping.map(p)) });

// "Renamed grover96 to grover1996 in 3 cites"; "Renamed grover96 back in
// 3 cites" once the key is typed back.
export function renamedText(r: Renamed): string {
  const n = r.at.length === 1 ? '1 cite' : `${r.at.length} cites`;
  return r.from === r.to ? `Renamed ${r.to} back in ${n}` : `Renamed ${r.from} to ${r.to} in ${n}`;
}

// The References block's data, and where it is.
export function referencesAt(state: EditorState): { data: ReferencesData; pos: number; node: PMNode } | null {
  const found = referencesNode(state.doc);
  const data = found ? nodeData(found.node) : null;
  return found && data?.kind === 'references' ? { data, pos: found.pos, node: found.node } : null;
}

// Can a cite go at the cursor: in text, not a run-in title or a figure's caption?
export function canCite(state: EditorState): boolean {
  const { $from } = state.selection;
  return $from.parent.inlineContent && !!state.schema.nodes.ref && $from.parent.type.contentMatch.matchType(state.schema.nodes.ref) !== null;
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
  // Joined to a citation without notes (\cite, \citep, \citeauthor and the
  // rest); never to a \nocite, which prints nothing, and not where a note
  // would then cover both.
  const joins = (n: PMNode | null | undefined): n is PMNode =>
    !!n && n.type.name === 'ref' && isCite(n.attrs.command) && n.attrs.command !== 'nocite' && !(n.attrs.notes as string[]).length;
  if (joins(before)) {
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

// Changes the References block: its style, or a written list's items; with
// `rename`, a key renamed in the document's cites in the same change
// (returned for the next step).
export function changeReferences(view: EditorView, change: Partial<Pick<ReferencesData, 'style' | 'items'>>, rename?: { from: string; to: string; last: Renamed | null }): Renamed | null {
  const at = referencesAt(view.state);
  if (!at) return null;
  const next = { ...at.data, ...change };
  const tr = view.state.tr.setNodeMarkup(at.pos, undefined, { ...at.node.attrs, ...referencesAttrs(next) });
  const renamed = rename ? renameStep(tr, rename.from, rename.to, rename.last) : null;
  view.dispatch(tr);
  return renamed;
}

export type { BibItem };
