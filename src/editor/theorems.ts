// What the menus and fields do to theorem blocks (docs/SPEC.md, "Theorem"):
// putting one in, turning a paragraph into one and back, and changing its
// kind, note and label. The window adds the \newtheorem line a new kind needs
// (addTheoremLines in src/latex/theorem.ts), as it adds \usepackage lines.

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { newId } from '../latex/model.ts';
import { OFFERED, envFor, isProof, kindOf, theoremsOf } from '../latex/theorem.ts';
import type { Theorems } from '../latex/theorem.ts';
import { setAttrs } from './attrs.ts';
import { numbersKey } from './plugins.ts';

// The theorem block with this id, and where it is.
export function theoremAt(state: EditorState, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  state.doc.forEach((node, pos) => {
    if (!found && node.type.name === 'theorem' && node.attrs.id === id) found = { node, pos };
  });
  return found;
}

// The theorem holding the cursor, if any.
export function theoremHere(state: EditorState): { node: PMNode; pos: number } | null {
  const { $from } = state.selection;
  if ($from.depth >= 1 && $from.node(1).type.name === 'theorem') return { node: $from.node(1), pos: $from.before(1) };
  const node = state.doc.nodeAt(state.selection.from);
  if (node?.type.name === 'theorem' && state.selection.$from.depth === 0) return { node, pos: state.selection.from };
  return null;
}

// The document's theorem kinds as the editor knows them (the preamble's,
// through the numbering context).
export const theoremsIn = (state: EditorState): Theorems => numbersKey.getState(state)?.ctx.counting.thms ?? theoremsOf(null);

// The kinds a menu offers: the usual five, then the document's own others,
// then Proof. Each with the environment it goes in as.
export function kindsOffered(thms: Theorems): { env: string; title: string }[] {
  const out = OFFERED.map((o) => ({ env: envFor(thms, o.title), title: o.title }));
  const seen = new Set(out.map((o) => o.title));
  for (const k of thms.kinds.values()) {
    if (seen.has(k.title)) continue;
    seen.add(k.title);
    out.push({ env: k.env, title: k.title });
  }
  out.push({ env: proofEnv(thms), title: 'Proof' });
  return out;
}

// IEEEtran's own proof is IEEEproof; elsewhere amsthm's proof.
export const proofEnv = (thms: Theorems) => (thms.look === 'ieee' ? 'IEEEproof' : 'proof');

export const titleOf = (thms: Theorems, env: string) => (isProof(env) ? 'Proof' : (kindOf(thms, env)?.title ?? env));

// Puts a new theorem of kind `env` after the block holding the cursor (after
// the theorem, when the cursor is in one), or in place of an empty paragraph,
// with the cursor in its first line.
export function insertTheorem(editor: Editor, env: string) {
  const { state, view } = editor;
  const { schema } = state;
  const sel = state.selection;
  let from: number;
  let to: number;
  if (sel.$from.depth === 0) from = to = sel.to;
  else {
    const top = sel.$from.node(1);
    const start = sel.$from.before(1);
    if (top.type.name === 'paragraph' && top.content.size === 0) [from, to] = [start, start + top.nodeSize];
    else from = to = sel.$from.after(1);
  }
  const node = schema.nodes.theorem.create({ id: newId(), env }, schema.nodes.paragraph.create({ id: newId() }));
  const tr = from === to ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  tr.setSelection(TextSelection.create(tr.doc, from + 2));
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// Turns the paragraph holding the cursor into a theorem of kind `env` (the
// Text style menu); in a theorem, changes its kind.
export function makeTheorem(editor: Editor, env: string) {
  const { state, view } = editor;
  const here = theoremHere(state);
  if (here) return changeTheorem(view, here.node.attrs.id, { env });
  const { $from } = state.selection;
  if ($from.depth !== 1 || $from.parent.type.name !== 'paragraph') return insertTheorem(editor, env);
  const pos = $from.before(1);
  const para = $from.parent;
  const inner = state.schema.nodes.paragraph.create({ id: newId() }, para.content);
  const node = state.schema.nodes.theorem.create({ id: para.attrs.id ?? newId(), before: para.attrs.before, env }, inner);
  const offset = $from.parentOffset;
  const tr = state.tr.replaceWith(pos, pos + para.nodeSize, node);
  tr.setSelection(TextSelection.create(tr.doc, pos + 2 + offset));
  view.dispatch(tr);
  view.focus();
}

// Takes the theorem holding the cursor apart: its blocks stay, as blocks of
// their own (the Text style menu's Paragraph).
export function unmakeTheorem(editor: Editor) {
  const { state, view } = editor;
  const here = theoremHere(state);
  if (!here) return;
  const offset = state.selection.from - (here.pos + 1);
  const tr = state.tr.replaceWith(here.pos, here.pos + here.node.nodeSize, here.node.content);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(here.pos + Math.max(offset, 0), tr.doc.content.size))));
  view.dispatch(tr);
  view.focus();
}

// ↩ on an empty last line of a theorem leaves it, as ↩ on an empty item ends
// a list: the line goes after the theorem, or onto the empty line already
// there. A theorem's only line stays in it, so the cursor just goes below.
export function leaveTheorem(view: EditorView): boolean {
  const { state } = view;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 2 || $from.node(1).type.name !== 'theorem') return false;
  const thm = $from.node(1);
  if ($from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0 || $from.index(1) !== thm.childCount - 1) return false;
  const tr = state.tr;
  if (thm.childCount > 1) tr.delete($from.before(2), $from.after(2));
  const after = tr.mapping.map($from.after(1));
  const next = tr.doc.resolve(after).nodeAfter;
  if (next?.type.name !== 'paragraph' || next.content.size > 0) tr.insert(after, state.schema.nodes.paragraph.create({ id: newId() }));
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

export interface TheoremChange {
  env?: string;
  note?: string | null;
  label?: string | null;
}

// A change to a theorem's kind, note or label, one step of undo of its own.
export function changeTheorem(view: EditorView, id: string, change: TheoremChange, tr: Transaction = view.state.tr) {
  const at = theoremAt(view.state, id);
  if (!at) return;
  closeHistory(tr);
  setAttrs(tr, at.pos, { ...at.node.attrs, ...change });
  view.dispatch(closeHistory(tr));
}

// Theorem kinds added by a change that the preamble doesn't define yet (and
// proofs, which may need amsthm). Undo and redo add nothing, as for
// packages (src/editor/packages.ts).
export function theoremEnvsAfter(tr: Transaction, after: PMNode, preamble: string | null): string[] {
  if (preamble === null || !tr.docChanged || tr.getMeta('history$')) return [];
  const before = new Set<PMNode>();
  tr.before.forEach((n) => void before.add(n));
  const thms = theoremsOf(preamble);
  const envs = new Set<string>();
  after.forEach((n) => {
    if (n.type.name !== 'theorem' || before.has(n)) return;
    const env = n.attrs.env as string;
    if (env === 'proof' ? thms.look === 'latex' : !isProof(env) && !thms.kinds.has(env)) envs.add(env);
  });
  return [...envs];
}
