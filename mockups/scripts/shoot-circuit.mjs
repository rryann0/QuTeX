// Takes the pictures of v0.2's circuit editor (docked at the window's foot) at Ryan's screen size
// (1470x956 points, @2x) in Playwright's WebKit, the engine Tauri uses on
// macOS. Circuit pictures are compiled by the installed TeX through the dev
// server (vite.config.ts). Run from mockups/: node scripts/shoot-circuit.mjs [name ...]
import { createServer } from 'vite';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pw = await import('../../node_modules/playwright/index.mjs');
const root = fileURLToPath(new URL('..', import.meta.url));
const out = fileURLToPath(new URL('../../screens/v0.2-circuit-1/', import.meta.url));
mkdirSync(out, { recursive: true });

const only = new Set(process.argv.slice(2));
// Its own port, so the demo can keep running on 5191 meanwhile.
const PORT = 5192;
const server = await createServer({ root, logLevel: 'error', server: { port: PORT, strictPort: true } });
await server.listen();

// Waits until every PDF canvas is drawn and the circuit's picture is current.
async function ready(page) {
  await page.waitForFunction(
    () => {
      const all = [...document.querySelectorAll('canvas')];
      const fig = document.querySelector('.ce-figure');
      return (
        document.querySelector('.window') &&
        all.every((c) => c.dataset.rendered === 'yes') &&
        (!fig || fig.dataset.busy === 'no')
      );
    },
    null,
    { timeout: 30_000 },
  );
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}

async function open(page, q) {
  await page.goto(`http://localhost:${PORT}/?${q}`);
  await ready(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => window.settle());
  await page.waitForTimeout(200);
}

const center = async (loc) => {
  const b = await loc.boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};
// The first controlled-Z: its dot sits on q0, its Z box on q1.
const selectFirstCZ = (page) => page.locator('.ce-box', { hasText: 'Z' }).first().click();

const shots = [
  { file: 'docked.png', q: 'view=panes&circuit=grover2', act: selectFirstCZ },
  { file: 'page.png', q: 'view=page&circuit=grover2' },
  { file: 'long.png', q: 'view=panes&circuit=grover3' },
  {
    file: 'new.png',
    q: 'view=panes&circuit=new',
    act: async (page) => {
      await page.locator('.ce-grid').focus();
      await page.keyboard.press('h');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('c');
    },
  },
  {
    // Ry dragged from the gate list onto q0, before the first CZ, and held.
    file: 'dragging.png',
    q: 'view=panes&circuit=grover2',
    keepDrag: true,
    act: async (page) => {
      const from = await center(page.locator('.ce-chip[aria-label="Rotation about y"]'));
      const to = await center(page.locator('.ce-dot').first());
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 40, from.y - 10, { steps: 4 });
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.waitForTimeout(200);
    },
  },
  {
    // Dropped, then its angle set to pi/4; the picture is compiled again.
    file: 'angle.png',
    q: 'view=panes&circuit=grover2',
    act: async (page) => {
      const from = await center(page.locator('.ce-chip[aria-label="Rotation about y"]'));
      const to = await center(page.locator('.ce-dot').first());
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x + 40, from.y - 10, { steps: 4 });
      await page.mouse.move(to.x, to.y, { steps: 12 });
      await page.mouse.up();
      const angle = page.locator('.ce-settings input[type="text"]');
      await angle.click();
      await angle.fill('pi/4');
      await angle.press('Enter');
      await page.waitForTimeout(500);
    },
  },
];

const browser = await pw.webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  for (const s of shots) {
    if (only.size && !only.has(s.file.replace(/\.png$/, ''))) continue;
    await open(page, s.q);
    if (s.act) await s.act(page);
    if (!s.keepDrag) await ready(page);
    await page.screenshot({ path: out + s.file });
    if (s.keepDrag) await page.mouse.up();
    console.log('saved screens/v0.2-circuit-1/' + s.file);
  }
} finally {
  await browser.close();
  await server.close();
}
