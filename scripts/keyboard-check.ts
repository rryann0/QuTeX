// Tabs through the window in Playwright's WebKit and checks that every
// control that can take focus is reached, and shows a visible focus ring
// when it has it (CLAUDE.md, "Done means"). Starts its own Vite server.
//
// It presses plain Tab, with the Mac's keyboard navigation setting off (its
// default): WebKit's Tab then skips a button that has no tabindex. The
// document and the raw LaTeX in it show focus as the selected block's
// outline, not a ring of their own.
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
  // Let the toolbar settle: Bold and Italic are greyed out until the cursor
  // is in text.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  // Tabs through the window once; every control that takes focus now must
  // be reached and show its ring.
  async function pass(label: string) {
    const all: string[] = await page.$$eval(FOCUSABLE, (els) =>
      els
        .filter((el) => !el.matches(':disabled'))
        .map((el) => el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName),
    );
    const reached: string[] = [];
    for (let i = 0; i < all.length + 2; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const name = el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 40) ?? el.tagName;
        if (el.isContentEditable) {
          // The selected block's outline, at least partly in the window.
          const block = document.querySelector('.ProseMirror > .block.selected');
          if (!block) return { name, ring: false };
          const s = getComputedStyle(block);
          const r = block.getBoundingClientRect();
          const seen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
          return { name, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && seen };
        }
        const s = getComputedStyle(el);
        // The ring must be drawn, and fall inside the window to be seen.
        const width = parseFloat(s.outlineWidth);
        const out = parseFloat(s.outlineOffset) + width;
        const r = el.getBoundingClientRect();
        const inside =
          r.left - out >= 0 && r.top - out >= 0 && r.right + out <= innerWidth && r.bottom + out <= innerHeight;
        const ring = s.outlineStyle !== 'none' && width > 0 && inside;
        return { name, ring };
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
    console.log(`${label}: controls that take focus: ${new Set(all).size}; reached with Tab: ${reached.length}`);
    console.log(`  reached: ${reached.join(', ')}`);
  }

  await pass('as opened');
  // With the cursor in a paragraph the style menu, Bold and Italic work too.
  await page.locator('.ProseMirror > p').first().click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.waitForTimeout(100);
  await pass('cursor in a paragraph');
  console.log(`problems: ${failures}`);
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failures ? 1 : 0;
