// Where a position in the document is after a reload, when another app
// changed the file (src/file/session.ts). The new document is read afresh,
// so positions are mapped by block: blocks that are the same from the start,
// or the same from the end, are the same blocks; a position keeps its offset
// inside its block. A position in a changed block keeps its block's number.

import type { Node as PMNode } from '@tiptap/pm/model';

// A block as JSON without the ids the app gives blocks (new on every read).
function key(node: PMNode): string {
  return JSON.stringify(node.toJSON(), (k, v) => (k === 'id' ? undefined : v));
}

function starts(doc: PMNode): number[] {
  const at: number[] = [];
  doc.forEach((_node, offset) => at.push(offset));
  return at;
}

export function mapPosition(from: PMNode, to: PMNode, pos: number): number {
  const a = from.childCount;
  const b = to.childCount;
  const oldStarts = starts(from);
  let i = 0; // the block holding pos
  while (i + 1 < a && oldStarts[i + 1] <= pos) i++;
  const inside = pos - oldStarts[i];

  const oldKeys = Array.from({ length: a }, (_, k) => key(from.child(k)));
  const newKeys = Array.from({ length: b }, (_, k) => key(to.child(k)));
  let same = 0;
  while (same < a && same < b && oldKeys[same] === newKeys[same]) same++;
  let sameAtEnd = 0;
  while (sameAtEnd < a - same && sameAtEnd < b - same && oldKeys[a - 1 - sameAtEnd] === newKeys[b - 1 - sameAtEnd]) sameAtEnd++;

  const j = i < same ? i : i >= a - sameAtEnd ? b - (a - i) : Math.min(i, b - 1);
  return starts(to)[j] + Math.min(inside, to.child(j).nodeSize);
}
