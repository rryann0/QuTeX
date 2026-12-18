// A label renamed (a theorem's, in its heading or the Selected block; a
// figure's, in its Label field) is renamed in the document's refs to it too,
// in the same change, one ⌘Z, with a note saying how many, as a cite key is
// (references.ts): the \ref and \eqref chips, and the \ref-like commands in
// raw LaTeX, equations, inline math and theorems' notes. While a label is
// typed, the refs renamed so far are followed, so a label passed through on
// the way that another block has doesn't take that block's refs along; a
// label emptied on the way leaves its refs as they were until the next one.
// Undo and redo rename nothing: they take both back at once.

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { AttrStep, ReplaceAroundStep } from '@tiptap/pm/transform';
import { setAttrs } from './attrs.ts';
import { eachBlock } from './plugins.ts';
import { isCite } from '../latex/cites.ts';

// A ref followed: a chip, or refs in a block's LaTeX, each by which
// \ref-like command it is and which of its labels ("2.0": the third
// command's first label), which renaming doesn't change.
interface Place {
  pos: number;
  refs: string[] | null; // null for a chip
}

// The refs followed while one block's label is typed.
export interface Following {
  id: string; // the labelled block's
  from: string; // its label before the first step
  to: string | null; // its label now
  key: string; // the label the refs hold: `to`, or the last before it was emptied
  at: Place[];
}

interface Renaming {
  following: Following | null;
  note: string | null;
}

export const labelsKey = new PluginKey<Following | null>('labels');

// The \ref-like commands that name a label (cleveref's take several, with
// commas), in LaTeX typed as text.
const REF_TEXT = /\\(ref|eqref|pageref|autoref|nameref|vref|Vref|cref|Cref|cpageref|Cpageref)(\*?\s*\{)([^{}]*)\}/g;

// `text` with `from` renamed to `to` in its \ref-like commands (with
// `only`, just those refs), and which refs it renamed.
export function renameInLatex(text: string, from: string, to: string, only: readonly string[] | null = null): { text: string; refs: string[] } {
  const refs: string[] = [];
  let n = -1;
  const out = text.replace(REF_TEXT, (all, command: string, open: string, keys: string) => {
    n++;
    let hit = false;
    const parts = keys.split(',').map((p, k) => {
      const ref = `${n}.${k}`;
      if (p.trim() !== from || (only && !only.includes(ref))) return p;
      refs.push(ref);
      hit = true;
      return p.replace(from, to);
    });
    return hit ? `\\${command}${open}${parts.join(',')}}` : all;
  });
  return { text: out, refs };
}

// The attribute holding LaTeX typed as text, by block.
const LATEX_IN: Record<string, string> = { raw: 'latex', equation: 'latex', math: 'latex', tex: 'latex', theorem: 'note' };

// The refs to `from`, renamed to `to` in `tr` (with `to` null, only found);
// with `only`, just those. Where they are, and how many.
function renameRefs(tr: Transaction, from: string, to: string | null, only: Place[] | null): { at: Place[]; count: number } {
  const which = only ? new Map(only.map((p) => [p.pos, p.refs])) : null;
  const at: Place[] = [];
  let count = 0;
  tr.doc.descendants((node, pos) => {
    if (which && !which.has(pos)) return true;
    if (node.type.name === 'ref') {
      // \cref takes several labels, with commas.
      const keys = (node.attrs.key as string).split(',');
      if (!isCite(node.attrs.command) && keys.some((k) => k.trim() === from)) {
        if (to !== null) setAttrs(tr, pos, { ...node.attrs, key: keys.map((k) => (k.trim() === from ? k.replace(from, to) : k)).join(',') });
        at.push({ pos, refs: null });
        count++;
      }
      return false;
    }
    const attr = LATEX_IN[node.type.name];
    const text = attr ? node.attrs[attr] : null;
    if (typeof text === 'string') {
      const got = renameInLatex(text, from, to ?? from, which?.get(pos) ?? null);
      if (got.refs.length) {
        if (to !== null) setAttrs(tr, pos, { ...node.attrs, [attr]: got.text });
        at.push({ pos, refs: got.refs });
        count += got.refs.length;
      }
    }
    return true;
  });
  return { at, count };
}

// The labelled blocks' labels, by id.
function labelsOf(doc: PMNode): Map<string, string | null> {
  const out = new Map<string, string | null>();
  eachBlock(doc, (node) => {
    const { id, label } = node.attrs as { id?: unknown; label?: unknown };
    if (typeof id === 'string' && label !== undefined) out.set(id, typeof label === 'string' && label ? label : null);
  });
  return out;
}

// "Renamed lem:rotation to lem:turn in 2 refs"; "Renamed lem:rotation back
// in 2 refs" once the label is typed back.
export function renamedLabelText(from: string, to: string, count: number): string {
  const n = count === 1 ? '1 ref' : `${count} refs`;
  return from === to ? `Renamed ${to} back in ${n}` : `Renamed ${from} to ${to} in ${n}`;
}

// The note a change brought, among a transaction and those appended to it.
export const labelRenameNote = (trs: readonly Transaction[]): string | null =>
  trs.map((t) => (t.getMeta(labelsKey) as Renaming | undefined)?.note ?? null).find((n) => n !== null) ?? null;

// Undo and redo are the history's own transactions.
const isHistory = (tr: Transaction) => tr.getMeta('history$') !== undefined;

export const labelsPlugin = new Plugin<Following | null>({
  key: labelsKey,
  state: {
    init: () => null,
    // Followed only while nothing else in the document changes in between;
    // what another plugin adds to a change (an id for a new block) is
    // followed through.
    apply: (tr, value) => {
      const meta = tr.getMeta(labelsKey) as Renaming | undefined;
      if (meta) return meta.following;
      if (isHistory(tr) || (tr.docChanged && !tr.getMeta('appendedTransaction'))) return null;
      return value && tr.docChanged ? { ...value, at: value.at.map((p) => ({ ...p, pos: tr.mapping.map(p.pos) })) } : value;
    },
  },
  appendTransaction(trs, oldState, state) {
    if (trs.some((t) => isHistory(t) || t.getMeta(labelsKey))) return null;
    // A label changes by a node's attributes, never by typing text.
    if (!trs.some((t) => t.steps.some((s) => s instanceof AttrStep || s instanceof ReplaceAroundStep))) return null;
    const was = labelsOf(oldState.doc);
    const changed = [...labelsOf(state.doc)].filter(([id, label]) => was.has(id) && was.get(id) !== label);
    if (!changed.length) return null;
    const last = labelsKey.getState(oldState) ?? null;
    const lastAt = last?.at.map((p) => ({ ...p, pos: trs.reduce((q, t) => t.mapping.map(q), p.pos) })) ?? [];
    const tr = state.tr;
    let following: Following | null = null;
    let note: string | null = null;
    for (const [id, label] of changed) {
      const before = was.get(id) ?? null;
      const follows = last !== null && last.id === id && last.to === before;
      const key = follows ? last.key : before;
      if (key === null) continue;
      const { at, count } = renameRefs(tr, key, label, follows ? lastAt : null);
      const from = follows ? last.from : key;
      following = { id, from, to: label, key: label ?? key, at };
      if (label !== null && count) note = renamedLabelText(from, label, count);
    }
    return tr.setMeta(labelsKey, { following, note } satisfies Renaming);
  },
});

export const LabelRenames = Extension.create({
  name: 'labelRenames',
  addProseMirrorPlugins: () => [labelsPlugin],
});
