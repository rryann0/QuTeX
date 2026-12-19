// Makes the stored records tests/sync.test.ts reads (v0.5 step 3): a few
// sample files compiled with the installed TeX (latexmk, pdfLaTeX) and with
// the Tectonic the app ships, each giving its SyncTeX record and where pdf.js
// finds each word of its PDF. Build files go to a temporary folder, deleted
// unless something failed. The build copy's path in each record is put as
// /build/<name>.tex, so no folder of this Mac is stored. Run it again when a
// sample file or the TeX changes:
//
//   node scripts/sync-fixtures.ts               (all of them)
//   node scripts/sync-fixtures.ts two-columns   (one)

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { binaryPath as tectonic, devCache, prepareCache } from './tectonic.ts';

export const SYNC_FILES = ['grover-sample', 'theorems-amsthm', 'theorems-ieee', 'revtex-prl-numbers', 'hand-written', 'circuits', 'two-columns', 'contents'];

const latexmk = '/Library/TeX/texbin/latexmk';
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const out = fileURLToPath(new URL('sync/', fixtures));
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'qutex-sync-'));
cpSync(new URL('figures/', fixtures), join(work, 'figures'), { recursive: true });
for (const f of readdirSync(fixtures).filter((f) => f.endsWith('.bib') || f.endsWith('.bbl'))) cpSync(new URL(f, fixtures), join(work, f));
if (!existsSync(tectonic)) {
  console.log('No Tectonic in src-tauri/binaries: run npm run tectonic first.');
  process.exit(1);
}
const extra = prepareCache(devCache);

// Each word of the PDF: its text, page, and middle in points from the
// page's top-left, rounded to a tenth.
async function words(pdfPath: string): Promise<[string, number, number, number][]> {
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(pdfPath)) }).promise;
  const all: [string, number, number, number][] = [];
  const r = (n: number) => Math.round(n * 10) / 10;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const vp = page.getViewport({ scale: 1 });
    for (const it of (await page.getTextContent()).items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [x, base] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const size = Math.hypot(it.transform[2], it.transform[3]);
      for (const m of it.str.matchAll(/\S+/g)) {
        const mid = (m.index + m[0].length / 2) / it.str.length;
        all.push([m[0], n, r(x + mid * it.width), r(base - size * 0.35)]);
      }
    }
  }
  return all;
}

// The record with the files read from the build folder put as /build/…, and
// quantikz2's library, read by Tectonic from its cache, as /extra/…; no
// other folder of this Mac is left in it.
function neutral(record: Buffer, name: string): Buffer {
  const folders: [string, string][] = [
    [work.replace(/^\/private/, ''), '/build'],
    [extra.replace(/^\/private/, ''), '/extra'],
  ];
  let text = gunzipSync(record).toString('utf8');
  text = text.replace(/^(Input:\d+:)(?:\/private)?(.*)$/gm, (line, head: string, path: string) => {
    const at = folders.find(([dir]) => path.startsWith(dir + '/'));
    return at ? head + at[1] + path.slice(at[0].length).replace(/^\/\.\//, '/') : line;
  });
  if (folders.some(([dir]) => text.includes(dir)) || text.includes('/Users/')) throw new Error(`${name}: a folder of this Mac is still in the record`);
  return gzipSync(Buffer.from(text, 'utf8'), { level: 9 });
}

let failed = false;
for (const name of SYNC_FILES.filter((f) => f === (process.argv[2] ?? f))) {
  writeFileSync(join(work, `${name}.tex`), readFileSync(new URL(`${name}.tex`, fixtures)));
  for (const engine of ['pdflatex', 'tectonic'] as const) {
    const dir = engine === 'pdflatex' ? work : join(work, 'tectonic');
    mkdirSync(dir, { recursive: true });
    try {
      if (engine === 'pdflatex')
        execFileSync(latexmk, ['-norc', '-pdf', '-synctex=1', '-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
          cwd: work,
          stdio: 'pipe',
          env: { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` },
        });
      else
        execFileSync(tectonic, ['-X', 'compile', '--synctex', '--keep-logs', '-Z', `search-path=${extra}`, '--outdir', dir, `${name}.tex`], {
          cwd: work,
          stdio: 'pipe',
          env: { ...process.env, TECTONIC_CACHE_DIR: devCache },
        });
      const record = neutral(readFileSync(join(dir, `${name}.synctex.gz`)), name);
      writeFileSync(join(out, `${name}.${engine}.synctex.gz`), record);
      writeFileSync(join(out, `${name}.${engine}.words.json`), JSON.stringify(await words(join(dir, `${name}.pdf`))) + '\n');
      console.log(`ok    ${name} with ${engine}`);
    } catch (e) {
      failed = true;
      console.log(`FAIL  ${name} with ${engine}: ${e instanceof Error ? e.message.split('\n')[0] : e} (see ${dir})`);
    }
  }
}
if (!failed) rmSync(work, { recursive: true, force: true });
process.exit(failed ? 1 : 0);
