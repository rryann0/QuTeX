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
  await page.keyboard.press('Meta+ArrowUp'); // from the LaTeX's start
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
  await page.keyboard.press('Meta+ArrowUp');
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

  // Panes: the pieces keep their size (QuTeX's text size), and the column
  // scrolls sideways as a whole, with one bar (his pick, 2026-12-18).
  await page.getByRole('radio', { name: 'Panes' }).click();
  await page.waitForTimeout(500);
  const sizes = await page.locator(`${printed} img`).evaluateAll((is) => is.map((i) => ({ w: i.getBoundingClientRect().width, set: parseFloat((i as HTMLElement).style.getPropertyValue('--w')) })));
  check('in Panes the pieces keep their size', sizes.every((x) => Math.abs(x.w - x.set) < 1), JSON.stringify(sizes));
  const wide = () =>
    page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('.editor-scroll')!;
      const own = [...scroller.querySelectorAll('.ProseMirror, .ProseMirror *')].filter((e) => e.scrollWidth > e.clientWidth + 1 && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) && e.getClientRects().length > 0).length;
      return { goesOn: scroller.scrollWidth - scroller.clientWidth, bar: scroller.offsetHeight - scroller.clientHeight, own, left: scroller.scrollLeft };
    });
  let w = await wide();
  check('a piece wider than the pane: the column scrolls, with one bar, and no block has its own', w.goesOn > 20 && w.bar === 8 && w.own === 0, JSON.stringify(w));
  // Picking a wide block leaves the page where it is, its outline round all of it.
  await page.locator('.outline button', { hasText: 'Work Experience' }).click();
  await page.waitForTimeout(200);
  // By the mouse: Playwright's own click scrolls a wide block into view.
  const press = async () => {
    const b = (await page.locator(`${printed} img`).nth(2).boundingBox())!;
    const v = (await page.locator('.editor-scroll').boundingBox())!;
    await page.mouse.click(Math.max(b.x, v.x) + 60, b.y + b.height / 2);
  };
  await press();
  await page.waitForSelector('.cm-focused');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  w = await wide();
  const ring = await page.evaluate(() => {
    const d = document.querySelector<HTMLElement>('.b-raw.selected .raw-print');
    const img = d?.querySelector('img');
    return d && img ? { drawn: getComputedStyle(d).outlineStyle, holds: d.getBoundingClientRect().right >= img.getBoundingClientRect().right - 1 } : null;
  });
  check('a wide block picked: no sideways jump, and its outline holds the whole piece', w.left === 0 && ring?.drawn === 'solid' && ring.holds, JSON.stringify({ w, ring }));
  // The bar dragged, then a click on a piece: its LaTeX opens back at the left.
  const pane = (await page.locator('.editor-scroll').boundingBox())!;
  await page.mouse.move(pane.x + 60, pane.y + pane.height - 4);
  await page.mouse.down();
  await page.mouse.move(pane.x + 400, pane.y + pane.height - 4, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  w = await wide();
  check('dragging the bar scrolls the whole column', w.left > 20, JSON.stringify(w));
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-scrolled.png') });
  await press();
  await page.waitForSelector('.cm-focused');
  await page.waitForTimeout(200);
  const at = async (sel: string) =>
    page.evaluate((q) => {
      const c = document.querySelector(q)!.getBoundingClientRect();
      const v = document.querySelector('.editor-scroll')!.getBoundingClientRect();
      return { left: document.querySelector('.editor-scroll')!.scrollLeft, seen: c.left >= v.left && c.left <= v.right };
    }, sel);
  const entry = await at('.cm-focused .cm-cursor');
  check('an entry opened from there: the column goes back to the left, its cursor in view', entry.left === 0 && entry.seen, JSON.stringify(entry));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.locator('.editor-scroll').evaluate((e) => void (e.scrollLeft = 300));
  const title = (await page.locator('.printed-pieces').nth(2).boundingBox())!;
  await page.mouse.click(title.x + 380, title.y + title.height / 2);
  await page.waitForTimeout(200);
  const heading = await at('h2.b-h1:not(.printed-heading)');
  check('and so for a title', heading.left === 0 && heading.seen && (await count(page, '.printed-heading')) === 5, JSON.stringify(heading));
  await page.locator(printed).nth(2).locator('img').hover({ position: { x: 5, y: 5 } });
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });

  await page.getByRole('radio', { name: 'Page' }).click();
  await page.waitForTimeout(300);
  const fits = await page.locator(`${printed}`).evaluateAll((ds) => ds.every((d) => d.querySelector('img')!.getBoundingClientRect().right <= d.getBoundingClientRect().right + 1 && d.scrollWidth <= d.clientWidth + 1));
  check('back in Page, every piece fits the column', fits);

  // A click on a piece starts the cursor at the beginning of its LaTeX,
  // wherever on it the click is, and the cursor shows (his ask, 2026-12-18).
  const caret = () =>
    page.evaluate(() => {
      const box = document.querySelector('.cm-focused')!;
      const line = box.querySelector('.cm-line')!.getBoundingClientRect();
      const cursors = [...box.querySelectorAll('.cm-cursorLayer .cm-cursor')].map((c) => c.getBoundingClientRect());
      return { shown: cursors.length === 1 && cursors[0].height > 8, atStart: !!cursors[0] && cursors[0].top < line.bottom && cursors[0].left - line.left < 14 };
    });
  await page.keyboard.press('Escape');
  const piece = page.locator(`${printed} img`).nth(1);
  const pb = (await piece.boundingBox())!;
  await page.mouse.click(pb.x + pb.width * 0.3, pb.y + pb.height * 0.85);
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(100);
  check('a click low on a piece puts the cursor at the start of its LaTeX, showing', JSON.stringify(await caret()) === '{"shown":true,"atStart":true}', JSON.stringify(await caret()));
  await page.locator('.printed-heading').nth(1).click({ position: { x: 60, y: 10 } });
  await page.waitForTimeout(150);
  const inHeading = await page.evaluate(() => {
    const s = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection;
    return { block: s.$from.parent.type.name, at: s.$from.parentOffset, empty: s.empty };
  });
  check('and a click on a printed title puts it at the title’s start', JSON.stringify(inHeading) === '{"block":"heading","at":0,"empty":true}', JSON.stringify(inHeading));

  // A click beside the text deselects: no outline, no tag, no focus, and no
  // selection left in the text, where WebKit would still draw the cursor.
  await page.mouse.click(1400, 500);
  await page.waitForTimeout(300);
  check('a click in the grey beside the page deselects the block', (await count(page, '.ProseMirror > .block.selected')) === 0 && (await page.evaluate(() => document.activeElement === document.body && getSelection()!.rangeCount === 0)));
  await page.locator('.printed-heading').nth(1).click();
  await page.waitForTimeout(200);
  check('and a click in text selects again', (await count(page, '.ProseMirror > .block.selected')) === 1);
  const sheet = (await page.locator('.sheet').boundingBox())!;
  await page.mouse.click(sheet.x + sheet.width - 20, sheet.y + 300);
  await page.waitForTimeout(300);
  check('a click in the page’s margin deselects too, cursor and all', (await count(page, '.ProseMirror > .block.selected')) === 0 && (await page.evaluate(() => getSelection()!.rangeCount === 0)));

  // A thin line: a click shows the comment to edit.
  await page.locator('.raw-quiet').first().click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  check('with the cursor at its start', JSON.stringify(await caret()) === '{"shown":true,"atStart":true}', JSON.stringify(await caret()));
  check('a click on a thin line shows its LaTeX', ((await page.locator('.cm-focused .cm-content').textContent()) ?? '').includes('HEADING'));
  await page.close();
}

// ---- The lists TeX makes by itself ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, 'contents.tex', fixture('contents.tex'));
  await compiled(page);
  check('\\tableofcontents and \\listoffigures are shown as printed', await shown(page, '.ProseMirror > .b-raw .raw-print img', 3));
  const heights = await page.locator('.ProseMirror > .b-raw').evaluateAll((els) => els.map((e) => [...e.querySelectorAll('.raw-print img')].reduce((h, i) => h + i.getBoundingClientRect().height, 0)));
  check('the contents with their lines, not the heading alone', heights[0] > 80 && heights.at(-1)! > 40, heights.join());
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-contents.png') });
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
  check('\\label{sec:defs} under a heading belongs to it (v0.5 step 7), no thin line of its own', quiet.length > 0 && !quiet.some((t) => t.includes('\\label')), JSON.stringify(quiet));
  // The pieces' lines start where the text's do (they sat 13 px to the right).
  const off = await page.evaluate((s) => {
    const text = document.querySelector('.blocks p.block')!.getBoundingClientRect().left;
    return [...document.querySelectorAll<HTMLElement>(`.ProseMirror > .block ${s} img`)].map((i) => i.getBoundingClientRect().left + 4.5 - text);
  }, printed);
  check('the printed pieces line up with the text', off.length >= 3 && off.every((x) => Math.abs(x) < 1.5), JSON.stringify(off));
  check('the comment between two blocks is a thin line', quiet.some((t) => t.includes('A comment line between two blocks.')));
  await page.close();
}

// ---- Raw LaTeX as a proof's only text ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(
    page,
    '~/Documents/Papers/proof.tex',
    '\\documentclass{article}\n\\usepackage{amsmath,amsthm}\n\\begin{document}\n\nBefore it.\n\n\\begin{proof}\n\\begin{center}\nBy hand, with raw LaTeX in it.\n\\end{center}\n\\end{proof}\n\nAfter it.\n\n\\end{document}\n',
  );
  await compiled(page);
  await shown(page, `${printed} img`, 1);
  const proof = () =>
    page.evaluate(() => ({
      heading: getComputedStyle(document.querySelector('.b-thm .thm-h')!).display,
      box: getComputedStyle(document.querySelector('.b-thm .thm-body .block:last-child')!, '::after').content,
    }));
  const drawn = await proof();
  check('a proof’s printed piece has its heading and box, so ours aren’t drawn too', drawn.heading === 'none' && drawn.box === 'none', JSON.stringify(drawn));
  await page.locator(printed).first().click();
  await page.waitForSelector('.cm-focused', { timeout: 3000 }).catch(() => {});
  const typed = await proof();
  check('with its LaTeX shown, they are ours again', typed.heading !== 'none' && typed.box !== 'none', JSON.stringify(typed));
  await page.close();
}

// ---- A page of two columns ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, '~/Documents/Papers/two-columns.tex', fixture('two-columns.tex'));
  await compiled(page);
  await shown(page, `${printed} img`, 8);
  const pieces = await page.locator(printed).evaluateAll((all) => all.map((d) => [...d.querySelectorAll('img')].map((i) => Math.round(i.getBoundingClientRect().width))));
  check('each raw block shows its own column only: a footnote’s text and the next column’s part are pieces of their own', pieces.map((p) => p.length).join() === '2,2,1,3' && pieces.flat().every((w) => w < 400), JSON.stringify(pieces));
  await page.close();
}

console.log(`${passed} passed, ${failed} failed`);
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
