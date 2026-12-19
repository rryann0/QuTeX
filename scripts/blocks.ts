// What the round-trip checks (scripts/corpus.ts, scripts/roundtrip.ts,
// tests/roundtrip.test.ts) compare blocks by.

import { mapInner } from '../src/latex/model.ts';
import type { Block, TexDocument } from '../src/latex/model.ts';

// A block's data, those inside it included, without what only the app or
// the file's layout knows.
export function bare(b: Block): unknown {
  const { id: _id, source: _s, sourceBefore: _sb, ...rest } = mapInner(b, (own) => bare(own) as Block);
  if (rest.kind === 'theorem') delete rest.trailing;
  if (rest.kind === 'circuit' || rest.kind === 'histogram') delete rest.handEdited;
  return rest;
}

// As if every block had been edited: each is written fresh from its data,
// those inside a theorem or a list too.
export const fresh = (b: Block): Block => ({ ...mapInner(b, fresh), source: undefined, sourceBefore: undefined, ...(b.kind === 'theorem' && { trailing: undefined }) }) as Block;
export const allEdited = (doc: TexDocument): TexDocument => ({ ...doc, blocks: doc.blocks.map(fresh) });
