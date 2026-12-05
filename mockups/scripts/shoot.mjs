// Takes the mockup pictures at Ryan's screen size (1470x956 points, @2x) with
// Playwright's WebKit, the same engine Tauri uses on macOS.
// Run from mockups/: node scripts/shoot.mjs [chromium]
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pw = await import('/Users/ryanlee/Documents/GitHub/personal-webs/node_modules/playwright/index.mjs');
const engine = process.argv[2] === 'chromium' ? pw.chromium : pw.webkit;

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../screens/phase2/round-2/', import.meta.url));
mkdirSync(out, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 5191, strictPort: true } });
await server.listen();

const shots = [
  { q: 'view=home', file: 'home.png' },
  { q: 'view=page&doc=homework', file: 'page-homework.png' },
  { q: 'view=panes&doc=grover&tab=block', file: 'panes-paper.png' },
  { q: 'view=panes&doc=grover&tab=pdf', file: 'panes-paper-pdf-tab.png' },
  { q: 'view=page&doc=grover', file: 'page-paper.png' },
];

const browser = await engine.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (const s of shots) {
    await page.goto(`http://localhost:5191/?${s.q}`);
    await page.waitForFunction(() => {
      // Rendered once the window is up and every PDF canvas (if any) is drawn.
      const all = [...document.querySelectorAll('canvas')];
      return document.querySelector('.window') && all.every((c) => c.dataset.rendered === 'yes');
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(800);
    await page.evaluate(() => window.settle());
    await page.waitForTimeout(200);
    await page.screenshot({ path: out + s.file });
    console.log('saved screens/phase2/round-2/' + s.file);
  }
} finally {
  await browser.close();
  await server.close();
}
