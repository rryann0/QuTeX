// Downloads the LaTeX sources of the newest quant-ph papers on arXiv into
// `arxiv/` (git ignores it), to count what papers use (docs/DECISIONS.md,
// 2026-12-08). One request every 3 s through export.arxiv.org, as arXiv asks
// of scripts. Each paper goes into its own new folder; a PDF-only paper is
// skipped. Writes `arxiv/papers.json`.
//
//   node scripts/arxiv/fetch.ts [count]     (50 by default)

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const want = Number(process.argv[2] ?? 50);
const root = resolve(import.meta.dirname, '../../arxiv');
const agent = 'QuTeX-corpus/0.1 (open-source LaTeX editor; counting LaTeX features)';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let last = 0;
async function get(url: string): Promise<Response> {
  const since = Date.now() - last;
  if (since < 3100) await wait(3100 - since);
  last = Date.now();
  const res = await fetch(url, { headers: { 'User-Agent': agent } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res;
}

type Paper = { id: string; title: string; published: string; folder: string; kind: 'tar' | 'tex' };

function entries(xml: string) {
  const out: { id: string; title: string; published: string; primary: string }[] = [];
  for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const id = /<id>https?:\/\/arxiv\.org\/abs\/([^<]+)<\/id>/.exec(e)?.[1];
    const primary = /<arxiv:primary_category[^>]*term="([^"]+)"/.exec(e)?.[1];
    const title = /<title>([\s\S]*?)<\/title>/.exec(e)?.[1].replace(/\s+/g, ' ').trim();
    const published = /<published>([^<]+)<\/published>/.exec(e)?.[1];
    if (id && primary && title && published) out.push({ id, title, published, primary });
  }
  return out;
}

const isTar = (b: Buffer) => b.length > 262 && b.subarray(257, 262).toString('latin1') === 'ustar';

async function main() {
  mkdirSync(root, { recursive: true });
  const papers: Paper[] = [];
  const skipped: { id: string; why: string }[] = [];
  let start = 0;
  while (papers.length < want && start < 1000) {
    const url = `https://export.arxiv.org/api/query?search_query=cat:quant-ph&sortBy=submittedDate&sortOrder=descending&start=${start}&max_results=100`;
    const list = entries(await (await get(url)).text());
    if (!list.length) break;
    start += list.length;
    for (const e of list) {
      if (papers.length >= want) break;
      if (e.primary !== 'quant-ph') continue;
      const folder = e.id.replace(/[^\w.-]/g, '_');
      const dir = join(root, folder);
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
      let body: Buffer;
      try {
        body = Buffer.from(await (await get(`https://export.arxiv.org/e-print/${e.id}`)).arrayBuffer());
      } catch (err) {
        skipped.push({ id: e.id, why: String(err) });
        continue;
      }
      if (body.subarray(0, 4).toString('latin1') === '%PDF') {
        skipped.push({ id: e.id, why: 'PDF only' });
        continue;
      }
      mkdirSync(dir);
      let kind: Paper['kind'];
      if (body[0] === 0x1f && body[1] === 0x8b) {
        const raw = gunzipSync(body);
        if (isTar(raw)) {
          writeFileSync(join(dir, '..', `${folder}.tar`), raw);
          execFileSync('tar', ['-xf', join(root, `${folder}.tar`), '-C', dir]);
          rmSync(join(root, `${folder}.tar`));
          kind = 'tar';
        } else {
          writeFileSync(join(dir, 'main.tex'), raw);
          kind = 'tex';
        }
      } else if (isTar(body)) {
        writeFileSync(join(root, `${folder}.tar`), body);
        execFileSync('tar', ['-xf', join(root, `${folder}.tar`), '-C', dir]);
        rmSync(join(root, `${folder}.tar`));
        kind = 'tar';
      } else {
        writeFileSync(join(dir, 'main.tex'), body);
        kind = 'tex';
      }
      if (!readdirSync(dir, { recursive: true }).some((f) => String(f).endsWith('.tex'))) {
        rmSync(dir, { recursive: true, force: true });
        skipped.push({ id: e.id, why: 'no .tex' });
        continue;
      }
      papers.push({ id: e.id, title: e.title, published: e.published, folder, kind });
      console.log(`${papers.length}/${want} ${e.id} ${e.title.slice(0, 70)}`);
    }
  }
  writeFileSync(join(root, 'papers.json'), JSON.stringify({ fetched: new Date().toISOString(), papers, skipped }, null, 2));
  console.log(`${papers.length} papers, ${skipped.length} skipped`);
}

await main();
