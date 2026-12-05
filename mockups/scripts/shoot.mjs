// Takes the mockup pictures at Ryan's screen size (1470x956 points, @2x) with
// Playwright's WebKit, the same engine Tauri uses on macOS.
// Run from mockups/: node scripts/shoot.mjs [chromium]
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pw = await import('/Users/ryanlee/Documents/GitHub/personal-webs/node_modules/playwright/index.mjs');
const engine = process.argv[2] === 'chromium' ? pw.chromium : pw.webkit;

const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../screens/phase2/', import.meta.url));
mkdirSync(out, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 5191, strictPort: true } });
await server.listen();

const shots = [
  { layout: 'a', file: 'layout-a-page.png' },
  { layout: 'b', file: 'layout-b-side-by-side.png' },
  { layout: 'c', file: 'layout-c-three-panes.png' },
  { layout: 'c-pdf', file: 'layout-c-three-panes-pdf-tab.png' },
];

const browser = await engine.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (const s of shots) {
    await page.goto(`http://localhost:5191/?layout=${s.layout}`);
    await page.waitForFunction(() => {
      const all = [...document.querySelectorAll('canvas')];
      return all.length > 0 && all.every((c) => c.dataset.rendered === 'yes');
    });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.evaluate(() => window.settle());
    await page.waitForTimeout(200);
    await page.screenshot({ path: out + s.file });
    console.log('saved screens/phase2/' + s.file);
  }
} finally {
  await browser.close();
  await server.close();
}
