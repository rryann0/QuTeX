// Git sync, part b (v0.5 step 6): the picks that show on the page. A part
// of the document changed on both sides is found by its text left in place
// (src/git/merge.ts), in the file as the editor would write it now, so it
// follows his edits elsewhere; its blocks are outlined, the other side's
// version under the last (gitMarks.ts). Once outlined, the blocks are known
// by their ids, so editing one keeps its outline. A pick puts the other
// side's blocks in, as read, so they are written byte for byte.

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { TexDocument } from '../latex/model.ts';
import { readDocument, gapKind } from '../latex/read.ts';
import { mainText, writeAll } from '../latex/inputs.ts';
import { emptyLayout } from '../latex/write.ts';
import { adoptBlocks, blockJSON, fromEditor } from './convert.ts';
import { findBlock } from './sync.ts';
import { inPlace, locate } from '../git/merge.ts';
import type { Choice, Part } from '../git/merge.ts';
import type { Clash, GitMark } from './gitMarks.ts';
import type { Pick, Picking } from '../git/docSync.ts';

// The ids of the blocks a part's text in place spans, in order; null when
// that text isn't there any more (changed here since).
export function blocksOf(pm: PMNode, doc: TexDocument, preamble: string | null, part: Part): string[] | null {
  const layout = emptyLayout();
  const now = fromEditor(pm, doc, preamble);
  const text = mainText(writeAll(now, layout));
  const kept = inPlace(part);
  const at = locate(text, kept, part.at);
  if (at < 0) return null;
  const end = at + kept.length;
  const ids = layout.blocks.filter((b) => !b.file && b.from !== undefined && b.to! > at && b.from < end).map((b) => b.id);
  // With a line that brings in a file among them, it is picked in the card.
  return ids.length && !now.blocks.some((b) => b.kind === 'file' && ids.includes(b.id)) ? ids : null;
}

// The other side's blocks, as read, for the place of the first.
function theirBlocks(doc: TexDocument, text: string) {
  const blocks = readDocument(text).blocks;
  // Read alone, the first block starts a paragraph; in the document, its
  // gap says.
  if (blocks[0]?.sourceBefore !== undefined) blocks[0].before = gapKind(blocks[0].sourceBefore, false);
  adoptBlocks(doc, blocks);
  return blocks;
}

// The blocks outlined for a pick, in order, those still there.
function outlined(pm: PMNode, marks: GitMark[], pick: string): string[] {
  const ids = new Set(marks.flatMap((m) => ('clash' in m && m.clash.pick === pick ? [m.id] : [])));
  const out: string[] = [];
  pm.forEach((node) => void (ids.has(node.attrs.id as string) && out.push(node.attrs.id as string)));
  return out;
}

// The picks in reading order, for Show it and the status bar's "Pick a
// version…": those outlined on the page by where their first block is
// (`at`), then the rest in the Document panel's order: the preamble, other
// files, and a pick whose blocks are gone.
export interface Placed {
  pick: Pick;
  key: readonly [number, number];
  at: string | null;
}
export function readingOrder(pm: PMNode | null, marks: GitMark[], items: Pick[]): Placed[] {
  const pickOf = new Map(marks.flatMap((m) => ('clash' in m && m.clash.pick ? [[m.id, m.clash.pick] as const] : [])));
  const first = new Map<string, { pos: number; id: string }>();
  pm?.forEach((node, pos) => {
    const id = node.attrs.id as string;
    const pick = pickOf.get(id);
    if (pick && !first.has(pick)) first.set(pick, { pos, id });
  });
  return items
    .map((pick, i): Placed => {
      const f = first.get(pick.id);
      return f ? { pick, key: [0, f.pos], at: f.id } : { pick, key: [1, i], at: null };
    })
    .sort((a, b) => a.key[0] - b.key[0] || a.key[1] - b.key[1]);
}

// Whether `a` comes after `b` in reading order.
export const comesAfter = (a: Placed['key'], b: Placed['key']) => a[0] > b[0] || (a[0] === b[0] && a[1] > b[1]);

// A pick on the page: its outlined blocks, or found by their text; false
// when neither is there any more. Keep yours and Keep it leave the page as
// it is.
export function pickOnPage(editor: Editor, doc: TexDocument, preamble: string | null, pick: Pick, choice: Choice, marks: GitMark[]): boolean {
  if (choice === 'yours' || choice === 'keep') return true;
  const part = pick.part;
  const shown = outlined(editor.state.doc, marks, pick.id);
  const ids = shown.length ? shown : blocksOf(editor.state.doc, doc, preamble, part);
  if (!ids) return false;
  const { state } = editor;
  const first = findBlock(state.doc, ids[0]);
  const last = findBlock(state.doc, ids[ids.length - 1]);
  if (!first || !last) return false;
  const from = first.pos;
  const to = last.pos + last.node.nodeSize;
  const tr = state.tr;
  if (choice === 'delete') {
    tr.delete(from, to);
    if (tr.doc.childCount === 0) tr.insert(0, state.schema.nodes.paragraph.create());
  } else {
    const nodes = theirBlocks(doc, part.theirs).map((b) => state.schema.nodeFromJSON(blockJSON(b)));
    if (!nodes.length) return false;
    if (choice === 'theirs') tr.replaceWith(from, to, nodes);
    else tr.insert(from, nodes); // both: theirs, then yours
  }
  // Out of undo: ⌘Z would put the other version back while the panel
  // still says this one was picked.
  editor.view.dispatch(tr.setMeta('addToHistory', false));
  return true;
}

export interface PickShow {
  label: string; // "Overleaf"
  by: (p: Pick) => string; // "by A. Coauthor, 14 min ago", or ''
  picture: (p: Pick) => () => Promise<Uint8Array>; // their picture's bytes
  onPick: (p: Pick, choice: Choice) => void;
}

// The marks for the picks waiting: on the page, the blocks each spans (as
// outlined in `had`, else found by their text); for a picture, its figure.
// Those found neither way have none, and are picked in the Document panel.
export function pickMarks(pm: PMNode, doc: TexDocument, preamble: string | null, picking: Picking, show: PickShow, had: GitMark[]): GitMark[] {
  const marks: GitMark[] = [];
  for (const p of picking.items) {
    if (p.picked) continue;
    const base: Clash = {
      where: show.label,
      by: show.by(p),
      theirs: p.part.theirs,
      yours: p.part.yours,
      kind: p.part.kind,
      pick: p.id,
      onPick: (c) => show.onPick(p, c),
    };
    if (p.place === 'page') {
      const shown = outlined(pm, had, p.id);
      const ids = shown.length ? shown : blocksOf(pm, doc, preamble, p.part);
      ids?.forEach((id, i) => marks.push({ id, clash: { ...base, last: i === ids.length - 1 } }));
    } else if (p.place === 'figure' && p.picture?.theirs) {
      const fig = figureOf(pm, p.figure);
      const share = fig?.attrs.width as number | null | undefined;
      if (fig) marks.push({ id: fig.attrs.id as string, clash: { ...base, theirs: '', yours: '', picture: show.picture(p), ...(share && { width: `${Math.round(share * 100)}%` }) } });
    }
  }
  return marks;
}

// The image figure that names `path`.
export function figureOf(pm: PMNode, path: string | null): PMNode | null {
  let found: PMNode | null = null;
  pm.forEach((node) => {
    if (!found && node.type.name === 'image' && node.attrs.path === path) found = node;
  });
  return found;
}
