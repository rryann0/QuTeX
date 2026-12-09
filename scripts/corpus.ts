// Runs the reader over real LaTeX written by other people: the .tex sources of
// the package manuals that ship with TeX Live (or any folder given). For each
// UTF-8 file it checks that opening and saving gives the same bytes, and that
// writing every block fresh reads back as the same blocks. Files that aren't
// UTF-8 are counted and skipped, as the app refuses them.
//
//   node scripts/corpus.ts [folder]

import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Block, TexDocument } from '../src/latex/model.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';

function texDocFolder(): string {
  const kpse = '/Library/TeX/texbin/kpsewhich';
  return join(execFileSync(kpse, ['-var-value', 'TEXMFDIST']).toString().trim(), 'doc');
}

function* texFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) yield* texFiles(p);
    else if (name.endsWith('.tex')) yield p;
  }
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

const root = process.argv[2] ?? texDocFolder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
let files = 0;
let notUtf8 = 0;
let bytesOk = 0;
const bytesBad: string[] = [];
const dataBad: string[] = [];
const crashed: string[] = [];
const kindCount = new Map<string, number>();
const kindBytes = new Map<string, number>();
const unknown = new Map<string, number>();
let slowest = { file: '', ms: 0 };
const started = performance.now();

const ALLOWED = new Set([
  'emph', 'textbf', 'textit', 'ref', 'eqref', 'cite',
  'textasciitilde', 'textasciicircum', 'textbackslash', 'textless', 'textgreater', 'textbar',
]);

for (const file of texFiles(root)) {
  files++;
  const raw = readFileSync(file);
  let text: string;
  try {
    text = decoder.decode(raw);
  } catch {
    notUtf8++;
    continue;
  }
  try {
    const t0 = performance.now();
    const doc = readDocument(text);
    const out = writeDocument(doc);
    const ms = performance.now() - t0;
    if (ms > slowest.ms) slowest = { file, ms };
    if (Buffer.from(out, 'utf8').equals(raw)) bytesOk++;
    else bytesBad.push(file);
    const again = readDocument(writeDocument(allEdited(doc)));
    const a = again.blocks.map(data);
    const b = doc.blocks.map(data);
    if (a.length !== b.length || a.some((x, i) => x !== b[i])) dataBad.push(file);
    for (const block of doc.blocks) {
      kindCount.set(block.kind, (kindCount.get(block.kind) ?? 0) + 1);
      kindBytes.set(block.kind, (kindBytes.get(block.kind) ?? 0) + (block.source?.length ?? 0));
      // What kept text paragraphs raw: commands outside the inline set.
      if (block.kind === 'raw' && /^[A-Za-z]/.test(block.latex.trimStart())) {
        const seen = new Set<string>();
        for (const m of block.latex.matchAll(/\\([A-Za-z]+)/g)) if (!ALLOWED.has(m[1])) seen.add(m[1]);
        for (const c of seen) unknown.set(c, (unknown.get(c) ?? 0) + 1);
      }
    }
  } catch (e) {
    crashed.push(`${file}: ${(e as Error).message}`);
  }
}

const read = files - notUtf8;
const totalBytes = [...kindBytes.values()].reduce((a, b) => a + b, 0);
console.log(`folder: ${root}`);
console.log(`.tex files: ${files}; not UTF-8 (skipped, as the app refuses them): ${notUtf8}; read: ${read}`);
console.log(`byte for byte the same: ${bytesOk} of ${read}`);
console.log(`blocks read back the same after writing fresh: ${read - dataBad.length - crashed.length} of ${read}`);
console.log(`reader errors: ${crashed.length}`);
console.log(`time: ${((performance.now() - started) / 1000).toFixed(1)} s in all; slowest file ${slowest.ms.toFixed(0)} ms (${slowest.file})`);
console.log('blocks by kind (count, share of block text):');
for (const [k, n] of [...kindCount].sort((a, b) => b[1] - a[1]))
  console.log(`  ${k.padEnd(10)} ${String(n).padStart(8)}  ${((100 * (kindBytes.get(k) ?? 0)) / totalBytes).toFixed(1)}%`);
console.log('commands most often keeping a text paragraph raw (paragraphs holding each):');
for (const [c, n] of [...unknown].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`  \\${c} ${n}`);
for (const [name, list] of [
  ['not byte for byte', bytesBad],
  ['blocks differ after writing fresh', dataBad],
  ['reader errors', crashed],
] as const) {
  if (list.length) console.log(`${name} (first 10):\n  ${list.slice(0, 10).join('\n  ')}`);
}
process.exitCode = bytesBad.length || dataBad.length || crashed.length ? 1 : 0;
