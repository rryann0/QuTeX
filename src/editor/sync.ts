// The editor's side of going between the PDF and the blocks (v0.5 step 3):
// which block the cursor is in, and taking the editor to a block the PDF
// pointed at, with the cursor on the word clicked when its letters are found
// (src/sync/match.ts).

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Selection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { addLetters, endOfBefore, findSpot, mathLetters } from '../sync/match.ts';
import type { Letters } from '../sync/match.ts';
import { FIGURES } from './schema.ts';
import { printedText } from '../latex/printed.ts';

// The block with this id, at any depth (a theorem's own blocks included).
export function findBlock(doc: PMNode, id: string): { pos: number; node: PMNode } | null {
  let found: { pos: number; node: PMNode } | null = null;
  doc.descendants((node, pos) => {
    if (found) return false;
    if (node.attrs.id === id) {
      found = { pos, node };
      return false;
    }
    return node.isBlock;
  });
  return found;
}

// Every block's id in the order they come, a theorem's own blocks after it.
export function blockIds(doc: PMNode): string[] {
  const ids: string[] = [];
  doc.descendants((node) => {
    if (typeof node.attrs.id === 'string' && node.attrs.id) ids.push(node.attrs.id);
    return node.isBlock;
  });
  return ids;
}

// The innermost block holding the cursor, or the block selected.
export function blockAtCursor(state: EditorState): string | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.attrs.id) return sel.node.attrs.id as string;
  const $h = sel.$head;
  for (let d = $h.depth; d > 0; d--) {
    const id = $h.node(d).attrs.id as string | undefined;
    if (id) return id;
  }
  return null;
}

// The block's letters, each at its place in the document; an inline
// formula's at the formula.
export function blockLetters(node: PMNode, pos: number): Letters {
  const out: Letters = { text: '', at: [] };
  node.descendants((child, offset) => {
    const at = pos + 1 + offset;
    if (child.isText) addLetters(out, child.text ?? '', (i) => at + i);
    else if (child.type.name === 'math') addLetters(out, mathLetters(String(child.attrs.latex)), () => at);
    else if (child.type.name === 'tex') addLetters(out, printedText(String(child.attrs.latex)), () => at);
    return child.type.name !== 'footnote'; // its text prints elsewhere
  });
  return out;
}

// The text either side of a spot in the PDF, and where in the block it is
// expected (0 its start, 1 its end), from which of its lines was clicked.
export interface TextSpot {
  before: string;
  after: string;
  near?: number;
}

// The selection for block `id`: a figure, an equation, raw LaTeX or a block
// with no text of its own is selected whole; in text, the cursor goes to
// `spot` when it is found; else as far into the block as `spot.near` says,
// at a word's start (a click well clear of any word); else to its start.
export function selectionFor(state: EditorState, id: string, spot?: TextSpot): { selection: Selection; pos: number } | null {
  const found = findBlock(state.doc, id);
  if (!found) return null;
  const { pos, node } = found;
  if (node.isAtom || FIGURES.has(node.type.name)) return { selection: NodeSelection.create(state.doc, pos), pos };
  if (spot) {
    const letters = blockLetters(node, pos);
    const i = findSpot(letters, spot.before, spot.after, spot.near);
    // In one of its footnotes' text, at the page's foot.
    let inNote: number | null = null;
    if (i === null)
      node.descendants((n, offset) => {
        if (n.type.name !== 'footnote' || inNote !== null) return inNote === null;
        const text = blockLetters(n, pos + 1 + offset);
        const k = findSpot(text, spot.before, spot.after, spot.near);
        if (k !== null) inNote = text.at[k] ?? pos + offset + n.nodeSize;
        return false;
      });
    if (inNote !== null) return { selection: TextSelection.create(state.doc, inNote), pos };
    if (i !== null && letters.at.length) {
      // Past the block's last letter: its end, after the closing full stop.
      const at = i < letters.at.length ? letters.at[i] : pos + node.nodeSize - 1;
      return { selection: TextSelection.create(state.doc, at), pos };
    }
    if (spot.near !== undefined && letters.at.length) {
      let k = Math.min(letters.at.length - 1, Math.floor(spot.near * letters.at.length));
      // The letters keep no spaces: where they skip a position, one was dropped.
      while (k > 0 && letters.at[k] - letters.at[k - 1] <= 1) k--;
      return { selection: TextSelection.create(state.doc, letters.at[k]), pos };
    }
  }
  return { selection: TextSelection.near(state.doc.resolve(pos + 1)), pos };
}

// When SyncTeX gave the first line of block `id` and that block isn't a
// line of text, the spot may be the last words of the text block before
// (src/sync/match.ts, endOfBefore): that block's id, or null.
export function textBefore(doc: PMNode, id: string, after: string): string | null {
  const ids = blockIds(doc);
  const i = ids.indexOf(id);
  const here = findBlock(doc, id);
  const prev = i > 0 ? findBlock(doc, ids[i - 1]) : null;
  if (!here || here.node.isTextblock || !prev?.node.isTextblock) return null;
  return endOfBefore(blockLetters(prev.node, prev.pos), blockLetters(here.node, here.pos), after) === null ? null : ids[i - 1];
}

// The block reached flashes once: a decoration, as ProseMirror sets a
// block's class itself whenever its decorations change. The transaction's
// meta is the block's position to flash, or null to stop.
const flashKey = new PluginKey<DecorationSet>('syncFlash');
export const SyncFlash = Extension.create({
  name: 'syncFlash',
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key: flashKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, set) {
          const pos = tr.getMeta(flashKey) as number | null | undefined;
          if (pos === null) return DecorationSet.empty;
          if (pos === undefined) return set.map(tr.mapping, tr.doc);
          const node = tr.doc.nodeAt(pos);
          return node ? DecorationSet.create(tr.doc, [Decoration.node(pos, pos + node.nodeSize, { class: 'sync-flash' })]) : DecorationSet.empty;
        },
      },
      props: { decorations: (state) => flashKey.getState(state) },
    }),
  ],
});

// The element that scrolls the page around `el`.
function scroller(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

const FLASH_MS = 1300;
let flashTimer: ReturnType<typeof setTimeout> | undefined;

// Takes the editor to block `id` (see selectionFor) and brings it into view
// when it isn't whole in view already: a short block to the middle, a tall
// one so the cursor shows. The block flashes once. False when the block is
// no longer in the document.
export function revealBlock(view: EditorView, id: string, spot?: TextSpot): boolean {
  const got = selectionFor(view.state, id, spot);
  if (!got) return false;
  clearTimeout(flashTimer);
  // The keyboard first, as in goTo (commands.ts): WebKit scrolls to the old
  // cursor when the editor takes it.
  view.focus();
  view.dispatch(view.state.tr.setMeta(flashKey, null));
  view.dispatch(view.state.tr.setSelection(got.selection).setMeta(flashKey, got.pos));
  flashTimer = setTimeout(() => {
    if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(flashKey, null));
  }, FLASH_MS);
  const dom = view.nodeDOM(got.pos);
  if (dom instanceof HTMLElement) {
    const box = scroller(dom);
    const r = dom.getBoundingClientRect();
    const v = box?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight, height: innerHeight };
    if (r.top < v.top || r.bottom > v.bottom) {
      if (r.height < v.height * 0.8 || got.selection instanceof NodeSelection) dom.scrollIntoView({ block: 'center' });
      else view.dispatch(view.state.tr.scrollIntoView());
    }
  }
  return true;
}
