// Reads .tex files the way the app does and reports, for each, whether
// saving it again would give the same bytes, and which parts became blocks
// and which stay raw LaTeX. Only reads; it never writes to the files.
//
//   npm run roundtrip -- path/to/paper.tex [more.tex ...]

import { readFileSync } from 'node:fs';
import type { Block, TexDocument } from '../src/latex/model.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const files = process.argv.slice(2);
if (!files.length) {
  console.log('Usage: npm run roundtrip -- path/to/paper.tex [more.tex ...]');
  process.exit(1);
}

// A block's data, a theorem's own blocks included, without what only the
// app or the file's layout knows.
const bare = (b: Block): unknown => {
  const { id: _id, source: _s, sourceBefore: _sb, ...rest } = b;
  if (rest.kind === 'theorem') {
    const { trailing: _t, ...thm } = rest;
    return { ...thm, blocks: thm.blocks.map(bare) };
  }
  return rest;
};
const data = (b: Block) => JSON.stringify(bare(b));
// Every block written fresh, a theorem's own blocks too.
const fresh = (b: Block): Block =>
  ({ ...b, source: undefined, sourceBefore: undefined, ...(b.kind === 'theorem' && { blocks: b.blocks.map(fresh), trailing: undefined }) }) as Block;
const allEdited = (doc: TexDocument): TexDocument => ({ ...doc, blocks: doc.blocks.map(fresh) });

let problems = 0;
for (const file of files) {
  console.log(`\n${file}`);
  const bytes = readFileSync(file);
  let text: string;
  try {
    text = decoder.decode(bytes);
  } catch {
    console.log('  Not UTF-8: the app would refuse to open it.');
    problems++;
    continue;
  }
  const doc = readDocument(text);
  const same = Buffer.from(writeDocument(doc), 'utf8').equals(bytes);
  const again = readDocument(writeDocument(allEdited(doc))).blocks.map(data);
  const stable = again.length === doc.blocks.length && again.every((d, i) => d === data(doc.blocks[i]));
  console.log(`  Saved again without edits: ${same ? 'byte for byte the same' : 'DIFFERENT'}`);
  console.log(`  Every block written fresh reads back the same: ${stable ? 'yes' : 'NO'}`);
  if (!same || !stable) problems++;

  // Where each block starts, as a line number in the file.
  let offset = (doc.bom ? 1 : 0) + (doc.preamble?.length ?? 0);
  const counts = new Map<string, number>();
  const raws: string[] = [];
  for (const b of doc.blocks) {
    offset += b.sourceBefore?.length ?? 0;
    const line = text.slice(0, offset).split('\n').length;
    counts.set(b.kind, (counts.get(b.kind) ?? 0) + 1);
    if (b.kind === 'raw') {
      const first = b.latex.split(/\r?\n/)[0].trim();
      const more = b.latex.split('\n').length - 1;
      raws.push(`  line ${String(line).padStart(4)}: ${first.slice(0, 70)}${more ? ` (+${more} lines)` : ''}`);
    }
    offset += b.source?.length ?? 0;
  }
  console.log(`  Blocks: ${[...counts].map(([k, n]) => `${n} ${k}`).join(', ') || 'none'}`);
  if (raws.length) console.log(`  Kept as raw LaTeX:\n${raws.join('\n')}`);
}
process.exitCode = problems ? 1 : 0;
