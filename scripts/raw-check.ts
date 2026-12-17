// Raw LaTeX and restyled headings shown as printed (2026-12-17) in
// Playwright's WebKit, with the installed TeX run by the dev server: the
// pieces of the PDF appear; a click shows the LaTeX (or the heading's text)
// to edit; an edit shows the new piece once compiled; a mistake leaves the
// LaTeX showing; a block that prints nothing is a thin line of its text; a
// theorem's raw blocks are covered; the keyboard goes into a printed block.
// Needs TeX; starts its own Vite server.
//
//   node scripts/raw-check.ts

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const look = (f: string) => readFileSync(new URL(`./looks/raw/${f}`, import.meta.url), 'utf8');
const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');
const PORT = 1438;
const LIMIT = 30000;

const server = await createServer({ root, logLevel: 'error', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
let failed = 0;
let passed = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAILED: ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}

async function open(page: Page, file: string, text: string) {
  await page.waitForFunction(() => 'qutex' in window);
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 });
}

const compiled = (page: Page) =>
  page.waitForFunction(
    () => {
      const s = (window as unknown as Required<DevHooks>).qutex.compiler().getStatus();
      return s.upToDate && !s.running && !!s.pdf;
    },
    null,
    { timeout: LIMIT, polling: 50 },
  );

// Pieces drawn: images under `sel` that have loaded, at least `n`.
const shown = (page: Page, sel: string, n: number) =>
  page
    .waitForFunction(([s, k]) => [...document.querySelectorAll<HTMLImageElement>(s)].filter((i) => i.complete && i.naturalWidth > 0).length >= k, [sel, n] as const, { timeout: LIMIT })
    .then(() => true)
    .catch(() => false);
const count = (page: Page, sel: string) => page.locator(sel).count();
const printed = '.raw-print:not(.raw-quiet)';

// ---- The resume layout (titlesec restyles \section) ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, '~/Documents/resume/resume.tex', look('resume-layout.tex'));
  await compiled(page);
  check('the resume’s 7 raw blocks show their pieces', await shown(page, `${printed} img`, 7), `${await count(page, `${printed} img`)} shown`);
  check('its 6 restyled section titles show theirs', await shown(page, '.printed-heading .printed-pieces img', 6), `${await count(page, '.printed-heading')} printed`);
  const quiet = await page.locator('.raw-quiet').allTextContents();
  check('its comment lines show as thin lines of their text', quiet.length >= 6 && quiet.every((t) => t.startsWith('%')), JSON.stringify(quiet.slice(0, 3)));
  check('a printed title hides its own text and number', await page.locator('.printed-heading').first().evaluate((h) => getComputedStyle(h.querySelector('.printed-hidden')!).display === 'none' && getComputedStyle(h, '::before').content === 'none'));
  check('and names it for a screen reader', (await page.locator('.printed-heading').first().getAttribute('aria-label')) === 'Education');
  check('no raw block shows its LaTeX', (await page.locator('.b-raw-view .codebox:not([hidden])').count()) === 0);

  // A click on the Education entry: its LaTeX, with the cursor in it.
  const edu = page.locator(printed).nth(1);
  const before = await edu.evaluate((d) => d.getBoundingClientRect().height);
  await edu.click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  check('a click on a piece shows its LaTeX with the cursor in it', (await count(page, '.cm-focused')) === 1 && (await count(page, printed)) === 6);
  check('the LaTeX is the entry’s', ((await page.locator('.cm-focused .cm-content').textContent()) ?? '').includes('Coursework'));
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('\\resumeItem{Activities}{[Activities]}');
  await page.keyboard.press('Escape');
  check('changed and left, it shows its LaTeX until the compile', (await count(page, printed)) === 6);
  await compiled(page);
  await page.waitForFunction((s) => document.querySelectorAll(s).length === 7, printed, { timeout: LIMIT }).catch(() => {});
  check('then its new piece', (await count(page, printed)) === 7 && (await shown(page, `${printed} img`, 7)));
  const after = await page.locator(printed).nth(1).evaluate((d) => d.getBoundingClientRect().height);
  check('a line taller, with the line added', after > before + 10, `${before} → ${after}`);

  // A mistake in the Skills entry: its LaTeX stays, the others keep theirs.
  await page.locator(printed).nth(6).click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  await page.keyboard.type('\\oops ');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as unknown as Required<DevHooks>).qutex.compiler().getStatus().errors.length > 0, null, { timeout: LIMIT }).catch(() => {});
  await page.waitForTimeout(500);
  check('a mistake leaves that block’s LaTeX showing', (await page.locator('.b-raw-view .codebox:not([hidden])').filter({ hasText: '\\oops' }).count()) === 1);
  check('and the others printed', (await count(page, printed)) === 6);
  // Typed at the start (a click on a piece puts the cursor there): taken out from there.
  await page.locator('.cm-content').filter({ hasText: '\\oops' }).click();
  await page.keyboard.press('Meta+ArrowUp');
  for (let i = 0; i < 6; i++) await page.keyboard.press('Delete');
  await page.keyboard.press('Escape');
  await compiled(page);
  await page.waitForFunction((s) => document.querySelectorAll(s).length === 7, printed, { timeout: LIMIT }).catch(() => {});
  check('mended, it is printed again', (await count(page, printed)) === 7);

  // A title: a click shows its text to edit; changed, it waits for the compile.
  await page.locator('.printed-heading').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.printed-heading').length === 5, null, { timeout: 3000 }).catch(() => {});
  check('a click on a printed title shows its text', (await count(page, '.printed-heading')) === 5 && (await page.locator('h2.b-h1').first().isVisible()));
  check('with no number, as the document prints none (titlesec, an empty label)', (await page.locator('h2.b-h1').first().getAttribute('data-num')) === null);
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.type(' [Extra]');
  await page.locator(printed).nth(3).click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  check('changed and left, it shows its text until the compile', (await count(page, '.printed-heading')) === 5 && ((await page.locator('h2.b-h1').first().textContent()) ?? '').includes('[Extra]'));
  await page.keyboard.press('Escape');
  await compiled(page);
  await page.waitForFunction(() => document.querySelectorAll('.printed-heading').length === 6, null, { timeout: LIMIT }).catch(() => {});
  check(
    'then its new piece',
    (await count(page, '.printed-heading')) === 6 && (await page.locator('.printed-heading').first().getAttribute('aria-label')) === 'Education [Extra]',
    JSON.stringify(await page.locator('h2.b-h1').evaluateAll((hs) => hs.map((h) => [h.className, h.textContent]))),
  );

  // The keyboard: from the title into the entry under it.
  await page.locator('.printed-heading').first().click();
  await page.keyboard.press('ArrowDown');
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  check('ArrowDown from a title goes into the printed entry under it', ((await page.locator('.cm-focused .cm-content').textContent()) ?? '').includes('Coursework'));
  await page.keyboard.press('Escape');

  // Panes: the pieces keep their size (QuTeX's text size), each scrolling
  // sideways where the column is narrower.
  await page.getByRole('radio', { name: 'Panes' }).click();
  await page.waitForTimeout(500);
  const sizes = await page.locator(`${printed}`).evaluateAll((ds) =>
    ds.map((d) => {
      const img = d.querySelector('img')!;
      return { w: img.getBoundingClientRect().width, set: parseFloat(img.style.width), scrolls: d.scrollWidth > d.clientWidth + 1 };
    }),
  );
  check('in Panes the pieces keep their size', sizes.every((x) => Math.abs(x.w - x.set) < 1), JSON.stringify(sizes));
  check('and those wider than the column scroll sideways', sizes.some((x) => x.scrolls), JSON.stringify(sizes));
  await page.getByRole('radio', { name: 'Page' }).click();
  await page.waitForTimeout(300);
  const fits = await page.locator(`${printed}`).evaluateAll((ds) => ds.every((d) => d.querySelector('img')!.getBoundingClientRect().right <= d.getBoundingClientRect().right + 1 && d.scrollWidth <= d.clientWidth + 1));
  check('back in Page, every piece fits the column', fits);

  // A thin line: a click shows the comment to edit.
  await page.locator('.raw-quiet').first().click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  check('a click on a thin line shows its LaTeX', ((await page.locator('.cm-focused .cm-content').textContent()) ?? '').includes('HEADING'));
  await page.close();
}

// ---- A raw block inside a theorem ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  const long = look('theorem.tex');
  await open(page, '~/Documents/Papers/theorem.tex', long);
  await compiled(page);
  check('a theorem’s own raw block shows its piece', await shown(page, `${printed} img`, 1));
  const height = (p: Page) => p.locator(`${printed} img`).first().evaluate((i: HTMLImageElement) => i.getBoundingClientRect().height);
  const withWrap = await height(page);
  // The same table after a paragraph that fits on one line: the piece must
  // be as tall, so a wrapped paragraph's last line ("it.") isn't in it.
  await open(page, '~/Documents/Papers/theorem2.tex', long.replace('With $N = 4$ items and one marked, one Grover iteration finds it.', 'One iteration finds it.'));
  await compiled(page);
  await shown(page, `${printed} img`, 1);
  const alone = await height(page);
  check('without the last line of the paragraph before it', Math.abs(withWrap - alone) < 2, `${withWrap} vs ${alone}`);
  check('its headings, not restyled, stay QuTeX’s own', (await count(page, '.printed-heading')) === 0);
  await page.close();
}

// ---- A file written by hand: \label and comments print nothing ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, '~/Documents/Papers/hand-written.tex', fixture('hand-written.tex'));
  await compiled(page);
  await shown(page, `${printed} img`, 3);
  const quiet = await page.locator('.raw-quiet').allTextContents();
  check('\\label{sec:defs} is a thin line', quiet.some((t) => t.trim() === '\\label{sec:defs}'), JSON.stringify(quiet));
  check('the comment between two blocks is a thin line', quiet.some((t) => t.includes('A comment line between two blocks.')));
  await page.close();
}

console.log(`${passed} passed, ${failed} failed`);
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
