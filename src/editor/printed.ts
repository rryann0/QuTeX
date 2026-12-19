// Raw LaTeX blocks and restyled headings as they print (2026-12-17): the
// piece of the PDF each one made, cut out by the window (src/view/useSync.ts)
// and shown by the block (views/RawView.tsx, printedHeadings.ts) while it is
// as it was compiled.

import { useSyncExternalStore } from 'react';
import type { Node as PMNode } from '@tiptap/pm/model';
import type { Part } from '../sync/cut.ts';
import { SCALE } from './views/TexPicture.tsx';

export interface Printed {
  // The block as compiled: a raw block's LaTeX, a heading's headingKey.
  key: string;
  // Its pieces (src/sync/cut.ts, piecesOf), in PDF points; none when it prints nothing.
  parts: Part[];
}

// A piece's measures at circuit pictures' scale, for its picture's style
// (.raw-print img in styles.css).
export const pieceStyle = (p: Part): Record<string, string> => ({ '--x': `${p.x * SCALE}px`, '--w': `${p.w * SCALE}px`, '--ratio': `${p.w / p.h}` });

export const headingKey = (node: PMNode) => JSON.stringify(node.toJSON());

interface Store {
  prints: Map<string, Printed>;
  listeners: Set<() => void>;
}

const stores = new WeakMap<object, Store>(); // by editor
const storeOf = (editor: object): Store => {
  let s = stores.get(editor);
  if (!s) stores.set(editor, (s = { prints: new Map(), listeners: new Set() }));
  return s;
};

export function setPrinted(editor: object, prints: Map<string, Printed>) {
  const s = storeOf(editor);
  const old = s.prints;
  s.prints = prints;
  s.listeners.forEach((l) => l());
  // Once the blocks show the new pieces.
  setTimeout(() => old.forEach((p) => p.parts.forEach((part) => URL.revokeObjectURL(part.url))), 1000);
}

export const printedOf = (editor: object, id: string): Printed | null => storeOf(editor).prints.get(id) ?? null;

export function onPrinted(editor: object, listener: () => void): () => void {
  const s = storeOf(editor);
  s.listeners.add(listener);
  return () => void s.listeners.delete(listener);
}

export const usePrinted = (editor: object, id: string): Printed | null =>
  useSyncExternalStore(
    (l) => onPrinted(editor, l),
    () => printedOf(editor, id),
  );
