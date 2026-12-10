// A block's boxes on the PDF, and the block at a spot, with a text block's
// last line put right (v0.5 step 3, round 2). TeX finishes a paragraph's
// last line once it reads what comes next, so when that line is set alone
// before a displayed equation, a list or a theorem, the record gives it the
// next block's first line. The PDF's text on that line says whose it is:
// it is the text block's when its words run to that block's end (the same
// check as for a click on its words, src/sync/match.ts, endOfBefore).

import type { Layout } from '../latex/write.ts';
import { linesOf } from './lines.ts';
import { endOfBefore } from './match.ts';
import type { Letters } from './match.ts';
import { rectsFor } from './synctex.ts';
import type { PageRect, Synctex } from './synctex.ts';

export interface Placing {
  sync: Synctex;
  tag: number; // the build copy's, in the record
  layout: Layout; // of the compile the PDF came from
  block(id: string): { text: boolean; letters: Letters } | null; // as it is now; null when it is gone
  textIn(r: PageRect): Promise<string>; // the PDF's text in a box
}

// Every block the layout has, in the order of their lines, a theorem's own
// blocks after it.
export const blockOrder = (layout: Layout): string[] => [...layout.blocks, ...(layout.inner ?? [])].sort((a, b) => a.line - b.line).map((b) => b.id);

const same = (a: PageRect, b: PageRect) => a.page === b.page && a.x === b.x && a.y === b.y;

// The text block just before block `id` when its last line is the first
// box of `id`'s first line, with that box; else null.
export async function endBefore(p: Placing, id: string): Promise<{ id: string; rect: PageRect } | null> {
  const order = blockOrder(p.layout);
  const prev = order[order.indexOf(id) - 1];
  const own = linesOf(p.layout, id);
  if (!prev || !own) return null;
  const before = p.block(prev);
  const here = p.block(id);
  if (!before?.text || !here || here.text) return null;
  const first = rectsFor(p.sync, p.tag, own.from, own.from)[0];
  if (!first) return null;
  return endOfBefore(before.letters, here.letters, await p.textIn(first)) === null ? null : { id: prev, rect: first };
}

// Block `id`'s boxes: those of its lines, with its last line when the
// block after has it, and without the block before's.
export async function boxesOf(p: Placing, id: string): Promise<PageRect[]> {
  const own = linesOf(p.layout, id);
  if (!own) return [];
  let rects = rectsFor(p.sync, p.tag, own.from, own.to);
  const order = blockOrder(p.layout);
  const next = order[order.indexOf(id) + 1];
  const mine = next ? await endBefore(p, next) : null;
  if (mine?.id === id) rects = [...rects, mine.rect];
  const theirs = await endBefore(p, id);
  if (theirs) rects = rects.filter((r) => !same(r, theirs.rect));
  return rects;
}
