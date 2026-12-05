// Tabs through the window in Playwright's WebKit and checks that every
// control that can take focus is reached, and shows a visible focus ring
// when it has it (CLAUDE.md, "Done means"). Starts its own Vite server.
//
//   node scripts/keyboard-check.ts

import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';

const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1422, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
let failures = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  await page.goto('http://localhost:1422/');
  await page.waitForSelector('.blocks');
  const all: string[] = await page.$$eval(FOCUSABLE, (els) =>
    els.map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName),
  );
  const reached: string[] = [];
  for (let i = 0; i < all.length + 2; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      // The ring must be drawn, and fall inside the window to be seen.
      const width = parseFloat(s.outlineWidth);
      const out = parseFloat(s.outlineOffset) + width;
      const r = el.getBoundingClientRect();
      const inside =
        r.left - out >= 0 && r.top - out >= 0 && r.right + out <= innerWidth && r.bottom + out <= innerHeight;
      const ring = s.outlineStyle !== 'none' && width > 0 && inside;
      return { name: el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName, ring };
    });
    if (!info) continue;
    if (!reached.includes(info.name)) reached.push(info.name);
    if (!info.ring) {
      failures++;
      console.log(`no visible focus ring: ${info.name}`);
    }
  }
  const missed = all.filter((n) => !reached.includes(n));
  for (const n of missed) console.log(`never reached with Tab: ${n}`);
  failures += missed.length;
  console.log(`controls that take focus: ${all.length}; reached with Tab: ${reached.length}; problems: ${failures}`);
  console.log(`reached: ${reached.join(', ')}`);
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failures ? 1 : 0;
