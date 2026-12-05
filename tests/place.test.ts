// Positions mapped across a reload (src/editor/place.ts), on the paper
// sample read twice: once as it was, once as another app changed it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { schemaExtensions } from '../src/editor/schema.ts';
import { toEditorContent } from '../src/editor/convert.ts';
import { readDocument } from '../src/latex/read.ts';
import { mapPosition } from '../src/editor/place.ts';

const schema = getSchema(schemaExtensions);
const sample = readFileSync(new URL('./fixtures/grover-sample.tex', import.meta.url), 'utf8');
const doc = (text: string) => PMNode.fromJSON(schema, toEditorContent(readDocument(text)));

// The position just after `text` in the document.
function after(d: PMNode, text: string): number {
  let pos = -1;
  d.descendants((node, p) => {
    if (pos >= 0 || !node.isText) return;
    const i = node.text!.indexOf(text);
    if (i >= 0) pos = p + i + text.length;
  });
  if (pos < 0) throw new Error(`not found: ${text}`);
  return pos;
}

const firstEquation = (d: PMNode) => {
  let at = -1;
  d.forEach((node, offset) => {
    if (at < 0 && node.type.name === 'equation') at = offset;
  });
  return at;
};

describe('a position across a reload', () => {
  const before = doc(sample);

  it('stays put when the change is below it', () => {
    const changed = doc(sample.replace('One iteration', 'A single iteration'));
    const pos = after(before, 'one of which is marked');
    expect(mapPosition(before, changed, pos)).toBe(after(changed, 'one of which is marked'));
  });

  it('moves with its block when the change is above it', () => {
    const changed = doc(sample.replace('One iteration', 'A single iteration'));
    expect(mapPosition(before, changed, firstEquation(before))).toBe(firstEquation(changed));
    expect(mapPosition(before, changed, after(before, 'and runs one iteration'))).toBe(after(changed, 'and runs one iteration'));
  });

  it('moves with its block when a block is added above it', () => {
    const changed = doc(sample.replace('\\section{One iteration}', 'A new paragraph.\n\n\\section{One iteration}'));
    expect(mapPosition(before, changed, firstEquation(before))).toBe(firstEquation(changed));
  });

  it('stays in its block, at most at its end, when that block changed', () => {
    const changed = doc(sample.replace('one of which is marked', 'one marked'));
    const pos = mapPosition(before, changed, after(before, 'one of which is marked'));
    const $pos = changed.resolve(pos);
    expect($pos.parent.textContent.startsWith('We are given')).toBe(true);
  });

  it('stays inside the document when blocks were removed', () => {
    const short = doc(sample.slice(0, sample.indexOf('\\section{One iteration}')) + '\\end{document}\n');
    const pos = mapPosition(before, short, before.content.size);
    expect(pos).toBeLessThanOrEqual(short.content.size);
  });
});
