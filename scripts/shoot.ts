// Takes pictures of the app's window contents at Ryan's screen size
// (1470x956 points, @2x) in Playwright's WebKit, the engine Tauri uses on
// macOS, and writes a page that shows them all. Starts its own Vite server.
//
//   node scripts/shoot.ts <folder under screens/>      e.g. v0.1-step-1

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL(`../screens/${process.argv[2] ?? 'latest'}/`, import.meta.url));
mkdirSync(out, { recursive: true });

// Each picture: a sample file, and where the page is scrolled to.
const shots = [
  { file: 'grover-sample.tex', scroll: 'top', png: 'paper-top.png', about: 'The paper sample as the app opens it: title, abstract, headings, paragraphs, equations.' },
  { file: 'grover-sample.tex', scroll: 'bottom', png: 'paper-end.png', about: 'Its end: the numbered list, and the circuit as a raw LaTeX block (circuits are read in v0.2).' },
  { file: 'homework-sample.tex', scroll: 'top', png: 'homework.png', about: 'The homework sample: unnumbered headings, a lettered list, a table kept as raw LaTeX.' },
  { file: 'hand-written.tex', scroll: 'top', png: 'hand-written.png', about: 'A hand-written file: comments, \\label lines, \\noindent and theorems stay raw LaTeX; the rest is read into blocks.' },
  { file: 'inline-markup.tex', scroll: 'middle', png: 'all-markup.png', about: 'Every block and inline markup v0.1 reads: styles, inline math, references, dashes, escapes, numbered equations and align.' },
];

const server = await createServer({ root, logLevel: 'error', server: { port: 1421, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:1421/');
  await page.waitForFunction(() => 'showTex' in window);
  for (const s of shots) {
    const text = readFileSync(new URL(`../tests/fixtures/${s.file}`, import.meta.url), 'utf8');
    await page.evaluate(([name, t]) => (window as unknown as { showTex: (n: string, t: string) => void }).showTex(name, t), [s.file, text]);
    await page.waitForTimeout(400);
    await page.evaluate((where) => {
      const el = document.querySelector('.editor-scroll')!;
      el.scrollTop = where === 'top' ? 0 : where === 'bottom' ? el.scrollHeight : el.scrollHeight * 0.35;
    }, s.scroll);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    await page.screenshot({ path: out + s.png });
    console.log('wrote', out + s.png);
  }
} finally {
  await browser.close();
  await server.close();
}

const figures = shots
  .map((s) => `<figure><img src="${s.png}" alt=""><figcaption><b>${s.png}</b>: ${s.about.replace(/</g, '&lt;')}</figcaption></figure>`)
  .join('\n');
writeFileSync(
  out + 'index.html',
  `<!doctype html><meta charset="utf-8"><title>v0.1 step 1</title>
<style>body{font:14px/1.5 -apple-system,sans-serif;margin:24px;color:#18181b}img{width:1470px;max-width:100%;border:1px solid #d4d4d8}figure{margin:0 0 32px}</style>
<h1>v0.1, step 1: documents read into blocks (read-only)</h1>
<p>Playwright's WebKit at 1470&times;956. Sample content.</p>
${figures}
`,
);
