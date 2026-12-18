// Going between the PDF and the text (v0.5 step 3) in Playwright's WebKit,
// with the installed TeX run by the dev server: a click in the PDF takes the
// editor to the block and the word clicked, a theorem's own blocks and
// figures included; the PDF marks the cursor's block, a paragraph's last
// line before a display included; Follow cursor is kept for every document;
// Page's PDF window does the same through its link. Words are found in the
// PDF the dev server made, by pdf.js in Node, so the clicks land on real
// words wherever TeX put them. Needs TeX; starts its own Vite server.
//
//   node scripts/sync-check.ts                 pdfLaTeX
//   node scripts/sync-check.ts tectonic        with QuTeX's own TeX

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');
const tectonic = process.argv.includes('tectonic');
const PORT = 1437;
const LIMIT = tectonic ? 180000 : 30000;

const server = await createServer({ root, logLevel: 'error', server: { port: PORT, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
// One context, so Page's PDF window hears the document's window.
const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
if (tectonic) await context.addInitScript(() => localStorage.setItem('qutex-tex', 'tectonic'));
let failed = 0;
let passed = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAILED: ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}

type Q = Required<DevHooks>['qutex'];
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;

async function open(page: Page, file: string, text: string) {
  await page.waitForFunction(() => 'qutex' in window);
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 });
}

async function compiled(page: Page, limit = LIMIT) {
  await page.waitForFunction(
    () => {
      const s = (window as unknown as Required<DevHooks>).qutex.compiler().getStatus();
      return s.upToDate && !s.running && !!s.pdf;
    },
    null,
    { timeout: limit, polling: 50 },
  );
}

// The words of the PDF shown, each with its page and middle in PDF points
// from the page's top-left, read by pdf.js from the dev server's copy.
type Word = { text: string; page: number; x: number; y: number; width: number }; // width: the page's
async function pdfWords(page: Page): Promise<Word[]> {
  const path = await inPage(page, (q) => q.compiler().getStatus().pdf!.path, null);
  const res = await fetch(`http://localhost:${PORT}/__qutex/pdf?path=${encodeURIComponent(path)}`);
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
  const words: Word[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    const vp = p.getViewport({ scale: 1 });
    for (const it of (await p.getTextContent()).items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [x, base] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const size = Math.hypot(it.transform[2], it.transform[3]);
      // Each word of the item, placed by its share of the item's characters.
      for (const m of it.str.matchAll(/\S+/g)) {
        const mid = (m.index + m[0].length / 2) / it.str.length;
        words.push({ text: m[0], page: n, x: x + mid * it.width, y: base - size * 0.35, width: vp.width });
      }
    }
  }
  return words;
}

// Clicks a word in the PDF pane of `page`, or points at it.
async function clickWord(page: Page, w: Word, how: 'click' | 'hover' = 'click') {
  const at = await toWord(page, w, 200);
  await page.locator(`.pdf-sheet[data-page="${w.page}"]`)[how]({ position: at });
}

// Scrolls the PDF pane of `page` so word `w` sits `top` pixels below the
// pane's top (a third of the way down when not given), and gives where it
// is on its sheet.
async function toWord(page: Page, w: Word, top?: number) {
  const sheet = page.locator(`.pdf-sheet[data-page="${w.page}"]`);
  await sheet.scrollIntoViewIfNeeded();
  const scale = await sheet.evaluate((el, pw) => el.clientWidth / pw, w.width);
  const at = { x: w.x * scale + 1, y: w.y * scale + 1 };
  await sheet.evaluate(
    (el, [y, top]) => {
      const pane = el.closest('.pdf-scroll')!;
      pane.scrollBy(0, el.getBoundingClientRect().top + el.clientTop + y - pane.getBoundingClientRect().top - (top ?? pane.clientHeight / 3));
    },
    [at.y, top ?? null] as const,
  );
  return at;
}

const find = (words: Word[], text: string, nth = 0) => {
  const all = words.filter((w) => w.text === text || w.text.replace(/[.,:;]+$/, '') === text);
  if (!all[nth]) throw new Error(`no word ${text} in the PDF`);
  return all[nth];
};

// Whether one of the marks `sel` in `on` spans the height of word `w`.
async function beside(on: Page, sel: string, w: Word) {
  const boxes = await on.locator(sel).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().toJSON() as DOMRect));
  const sheet = await on.locator(`.pdf-sheet[data-page="${w.page}"]`).boundingBox();
  const y = sheet!.y + w.y * ((sheet!.width - 2) / w.width);
  return boxes.some((b) => y > b.y && y < b.y + b.height);
}

// The block the cursor is in, its kind, and the text from the cursor on.
const cursor = (page: Page) =>
  page.evaluate(() => {
    const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
    const { selection, doc } = ed.state;
    const $h = selection.$head;
    const node = 'node' in selection ? (selection.node as import('@tiptap/pm/model').Node) : null;
    const block = node ?? $h.parent;
    const after = node ? '' : doc.textBetween($h.pos, Math.min($h.end(), $h.pos + 30));
    return { type: block.type.name, text: block.textContent.slice(0, 40), after, selected: !!node, focused: ed.isFocused, inTheorem: $h.depth >= 1 && $h.node(1).type.name === 'theorem' };
  });

// ---- The sample in Three panes ----
{
  const page = await context.newPage();
  if (process.env.WORDS) page.on('console', (m) => console.log('console:', m.text()));
  if (process.env.WORDS) page.on('requestfailed', (r) => console.log('failed:', r.url()));
  if (process.env.WORDS) page.on('response', (r) => r.url().includes('synctex') && console.log('synctex:', r.status()));
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, 'grover-sample.tex', load('grover-sample.tex'));
  await inPage(page, (q) => q.setLayout('panes'), null);
  await compiled(page);
  await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 });
  const words = await pdfWords(page);
  if (process.env.WORDS) console.log(words.map((w) => `${w.page}:${w.text}`).join(" "));

  // The zoom changed: the spot a third of the way down the pane stays there.
  {
    const spot = find(words, '(2)');
    const below = async () => {
      const box = (await page.locator(`.pdf-sheet[data-page="${spot.page}"]`).boundingBox())!;
      const pane = (await page.locator('.pdf-scroll').boundingBox())!;
      return box.y + (spot.y * box.width) / spot.width - pane.y - pane.height / 3;
    };
    await page.getByLabel('Zoom', { exact: true }).selectOption('2');
    await toWord(page, spot);
    await page.waitForTimeout(150);
    const zoomed: number[] = [await below()];
    for (const z of ['1', '1.5', 'fit']) {
      await page.getByLabel('Zoom', { exact: true }).selectOption(z);
      await page.waitForTimeout(150);
      zoomed.push(await below());
    }
    // At 100% or to fit, the page can end before the pane does.
    const ends = await page.locator('.pdf-scroll').evaluate((e) => e.scrollTop + e.clientHeight >= e.scrollHeight - 2 || e.scrollTop <= 1);
    check('the PDF keeps its place when the zoom changes', zoomed.slice(0, 3).every((d) => Math.abs(d) < 12) && (ends || Math.abs(zoomed[3]) < 12), JSON.stringify(zoomed));
  }

  await page.locator('.pdf-scroll').evaluate((e) => void (e.scrollTop = 0));

  // A word in a paragraph: the cursor lands on it.
  await clickWord(page, find(words, 'uniform'));
  await page.waitForTimeout(300);
  let c = await cursor(page);
  check('a word of a paragraph puts the cursor on it', c.type === 'paragraph' && c.after.startsWith('uniform superposition'), JSON.stringify(c));
  check('the editor has the keyboard after the click', c.focused, JSON.stringify(c));
  const flashes = await page.locator('.blocks .sync-flash').count();
  check('the block reached flashes', flashes === 1, `${flashes} flashing`);

  // The paragraph TeX broke at a displayed equation: its line still reaches it.
  await clickWord(page, find(words, 'Start'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('the line before a displayed equation reaches its paragraph', c.type === 'paragraph' && c.after.startsWith('Start from'), JSON.stringify(c));

  // A word that comes twice in one paragraph: the one clicked.
  await clickWord(page, find(words, 'marked', 2));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a word twice in a paragraph: the second', c.type === 'paragraph' && c.after.startsWith('marked item with'), JSON.stringify(c));
  await clickWord(page, find(words, 'marked', 1));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a word twice in a paragraph: the first', c.type === 'paragraph' && c.after.startsWith('marked. Checking'), JSON.stringify(c));
  // Well past a line's last word (80 points of blank): the line's end.
  const operator = find(words, 'operator');
  await clickWord(page, { ...operator, x: operator.x + 80 });
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('past the end of a line: its end', c.type === 'paragraph' && c.after === '' && c.text.startsWith('Each iteration applies'), JSON.stringify(c));

  // A displayed equation is selected whole.
  await clickWord(page, find(words, '(2)'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('an equation is selected', c.type === 'equation' && c.selected, JSON.stringify(c));

  // A list item, a heading, the title block.
  await clickWord(page, find(words, 'controlled-'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a list item', c.type === 'paragraph' && c.after.startsWith('controlled-'), JSON.stringify(c));
  await clickWord(page, find(words, 'iteration'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a heading', c.type === 'heading' && c.after.startsWith('iteration'), JSON.stringify(c));

  // The circuit figure, on page 2: selected whole, in view.
  await clickWord(page, find(words, 'oracle,'));
  await page.waitForTimeout(400);
  c = await cursor(page);
  check('a figure is selected', c.type === 'circuit' && c.selected, JSON.stringify(c));
  const inView = await page.locator('.blocks .b-circuit').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const v = el.closest('.editor-scroll')!.getBoundingClientRect();
    return { ok: r.top >= v.top && r.bottom <= v.bottom, at: [r.top, r.bottom, v.top, v.bottom] };
  });
  check('the figure is brought into view', inView.ok, JSON.stringify(inView.at));

  // From the text to the PDF.
  const oracle = page.locator('.blocks p.block', { hasText: 'Each iteration applies the oracle' });
  await oracle.click({ position: { x: 30, y: 10 } });
  await page.waitForTimeout(200);
  const diffusion = find(words, 'diffusion', 1);
  await page.waitForSelector('.sync-bar', { timeout: 3000 }).catch(() => {});
  check('the bar marks the cursor block', (await page.locator('.sync-bar').count()) === 1);
  check('the bar sits beside the block', await beside(page, '.sync-bar', diffusion));
  const kind = await page.locator('.sync-bar').getAttribute('data-kind');
  check('in the colour of its kind', kind === 'paragraph', String(kind));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/panes.png` });

  // A block put in since the PDF was made: the block before stands in.
  await inPage(page, (q) => q.setAutosave(false), null);
  await oracle.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('A paragraph since the PDF.');
  await page.waitForTimeout(300);
  await page.waitForTimeout(300);
  check('a new block: the bar is beside the block before', (await page.locator('.sync-bar').count()) === 1 && (await beside(page, '.sync-bar', diffusion)));
  await page.keyboard.press('Meta+z');
  await page.waitForTimeout(200);
  await inPage(page, (q) => q.setAutosave(true), null);

  // The pointer over the PDF tints the block under it; off the PDF, none.
  await clickWord(page, find(words, 'uniform'), 'hover');
  await page.waitForSelector('.sync-hover', { timeout: 3000 }).catch(() => {});
  check('the block under the pointer is tinted', (await page.locator('.sync-hover').count()) >= 1 && (await beside(page, '.sync-hover', find(words, 'uniform'))));
  await page.mouse.move(200, 400);
  await page.waitForTimeout(200);
  check('and not once the pointer leaves', (await page.locator('.sync-hover').count()) === 0);

  // Follow cursor off: no bar; on again: back.
  const follow = page.locator('.pdfpane .sync-follow');
  await follow.click();
  await page.waitForTimeout(200);
  check('Follow cursor turns off', (await follow.getAttribute('aria-pressed')) === 'false' && (await page.locator('.sync-bar').count()) === 0);
  await oracle.click({ position: { x: 30, y: 10 } });
  await page.waitForTimeout(300);
  check('and the bar stays away as the cursor moves', (await page.locator('.sync-bar').count()) === 0);

  // Kept for every document: a document opened now starts with it off,
  // and one open already hears it turned on again.
  {
    const other = await context.newPage();
    await other.goto(`http://localhost:${PORT}/`);
    await open(other, 'grover-sample.tex', load('grover-sample.tex'));
    await inPage(other, (q) => q.setLayout('panes'), null);
    await compiled(other);
    await other.waitForSelector('.rightpane .sync-follow', { timeout: 15000 });
    await other.locator('.blocks p.block', { hasText: 'Each iteration applies the oracle' }).click({ position: { x: 30, y: 10 } });
    await other.waitForTimeout(400);
    const otherFollow = other.locator('.pdfpane .sync-follow');
    check('another document opens with Follow cursor off', (await otherFollow.getAttribute('aria-pressed')) === 'false' && (await other.locator('.sync-bar').count()) === 0);
    await follow.click();
    await other.waitForSelector('.sync-bar', { timeout: 3000 }).catch(() => {});
    check('and turns it on when this one does', (await otherFollow.getAttribute('aria-pressed')) === 'true' && (await other.locator('.sync-bar').count()) === 1);
    await other.close();
  }
  await page.waitForSelector('.sync-bar', { timeout: 3000 }).catch(() => {});
  check('on again, the bar is back', (await follow.getAttribute('aria-pressed')) === 'true' && (await page.locator('.sync-bar').count()) === 1);

  // ↩ on the pages: the spot a third of the way down the pane.
  await toWord(page, find(words, 'Start'));
  await page.locator('.pdf-scroll').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('↩ on the pages does the same', c.type === 'paragraph' && c.text.startsWith('Start from') && c.focused, JSON.stringify(c));
  await page.close();
}

// ---- A theorem's own blocks ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, 'theorems-amsthm.tex', load('theorems-amsthm.tex'));
  await inPage(page, (q) => q.setLayout('panes'), null);
  await compiled(page);
  await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 });
  const words = await pdfWords(page);
  if (process.env.WORDS) console.log(words.map((w) => `${w.page}:${w.text}`).join(' '));

  await clickWord(page, find(words, 'turns'));
  await page.waitForTimeout(300);
  let c = await cursor(page);
  check('a lemma’s paragraph: the word clicked', c.type === 'paragraph' && c.inTheorem && c.after.startsWith('turns the state'), JSON.stringify(c));
  await clickWord(page, find(words, '(1)'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('the equation inside it, selected', c.type === 'equation' && c.selected && c.inTheorem, JSON.stringify(c));
  await clickWord(page, find(words, 'reflections.'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a proof’s paragraph', c.type === 'paragraph' && c.inTheorem && c.after.startsWith('reflections'), JSON.stringify(c));
  await clickWord(page, find(words, 'constant.'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a remark’s paragraph', c.type === 'paragraph' && c.inTheorem && c.after.startsWith('constant'), JSON.stringify(c));
  await clickWord(page, find(words, 'Lemma'));
  await page.waitForTimeout(300);
  c = await cursor(page);
  check('a theorem’s heading: the start of its text', c.inTheorem && c.text.startsWith('Each iteration turns'), JSON.stringify(c));
  await page.waitForTimeout(300);
  check('the bar beside the lemma’s paragraph', (await page.locator('.sync-bar').count()) >= 1 && (await beside(page, '.sync-bar', find(words, 'turns'))));
  if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/theorem.png` });
  await page.close();
}

// ---- Two columns: a paragraph's last word alone before a display, and
// text beside a circuit shrunk to fit ----
for (const [file, word, expect] of [
  ['theorems-ieee.tex', 'where', 'where'],
  ['circuits.tex', 'wider', 'wider than a column'],
] as const) {
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, file, load(file));
  await inPage(page, (q) => q.setLayout('panes'), null);
  await compiled(page);
  await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 });
  const words = await pdfWords(page);
  await clickWord(page, find(words, word));
  await page.waitForTimeout(400);
  const c = await cursor(page);
  check(`${file}: “${word}” reaches its paragraph`, c.type === 'paragraph' && c.after.startsWith(expect), JSON.stringify(c));
  // The bar beside that paragraph takes in the word's line.
  await page.waitForTimeout(300);
  check(`${file}: the bar takes in “${word}”`, (await page.locator('.sync-bar').count()) >= 1 && (await beside(page, '.sync-bar', find(words, word))));
  // The tint under the pointer shows the same block.
  await page.mouse.move(10, 400);
  await clickWord(page, find(words, word), 'hover');
  await page.waitForSelector('.sync-hover', { timeout: 3000 }).catch(() => {});
  const kinds = await page.locator('.sync-hover').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.kind));
  check(`${file}: the tint over “${word}” is its paragraph’s`, kinds.length > 0 && kinds.every((k) => k === 'paragraph'), JSON.stringify(kinds));
  if (file === 'theorems-ieee.tex') {
    // Far right of a last word alone on its line: still the paragraph, at its end.
    await clickWord(page, { ...find(words, word), x: find(words, word).x + 80 });
    await page.waitForTimeout(400);
    const end = await cursor(page);
    check(`${file}: right of “${word}”, the paragraph’s end`, end.type === 'paragraph' && end.after === '' && end.text.startsWith('Each iteration turns'), JSON.stringify(end));
    // The equation after it: its bar leaves that line to the paragraph.
    await clickWord(page, find(words, '(1)'));
    await page.waitForTimeout(400);
    const eq = await cursor(page);
    check(`${file}: the equation after it`, eq.type === 'equation' && eq.selected, JSON.stringify(eq));
    check(`${file}: its bar leaves out “${word}”`, (await page.locator('.sync-bar').count()) >= 1 && !(await beside(page, '.sync-bar', find(words, word))));
    if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/ieee-equation.png` });
  }
  await page.close();
}

// ---- A paragraph's last line led by a formula ----
// TeX breaks "a $\theta$-rotation." at its hyphen in one paragraph and not
// in the other (both TeXs, measured 2026-12-09). Alone on the last line,
// "rotation." is recorded on the equation's first line and given back by
// its text; "θ-rotation." stays its paragraph's, as the formula's own
// pieces carry the paragraph's line.
{
  const filler = 'the state turns by an angle each time the oracle and the diffusion step are applied in turn so that after a few steps'.split(' ');
  const text = ['\\documentclass{article}', '\\begin{document}', ...[11, 12].flatMap((n) => ['', `Case ${n}: ${filler.slice(0, n).join(' ')} gives a $\\theta$-rotation.`, '\\begin{equation}', '  U = R(\\theta)', '\\end{equation}']), '', '\\end{document}', ''].join('\n');
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, 'formula-last.tex', text);
  await inPage(page, (q) => q.setLayout('panes'), null);
  await compiled(page);
  await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 });
  const words = await pdfWords(page);
  const alone = (w: Word) => words.filter((o) => o.page === w.page && Math.abs(o.y - w.y) < 1).length;
  const ends = words.filter((w) => /rotation\.$/.test(w.text));
  const lone = ends.find((w) => w.text === 'rotation.' && alone(w) === 1);
  const led = ends.find((w) => w.text !== 'rotation.' && alone(w) <= 2 && words.some((o) => o.page === w.page && Math.abs(o.y - w.y) < 1 && o.text.startsWith('θ')));
  check('the test text still sets “rotation.” alone and “θ-rotation.” alone', !!lone && !!led, JSON.stringify(ends.map((w) => [w.text, alone(w)])));
  for (const [w, n] of [[lone, 11], [led, 12]] as const) {
    if (!w) continue;
    await clickWord(page, { ...w, x: w.x + 60 });
    await page.waitForTimeout(400);
    const c = await cursor(page);
    check(`case ${n}: right of its last line, the paragraph’s end`, c.type === 'paragraph' && c.after === '' && c.text.startsWith(`Case ${n}`), JSON.stringify(c));
    await page.waitForTimeout(300);
    check(`case ${n}: the bar takes in its last line`, (await page.locator('.sync-bar').count()) >= 1 && (await beside(page, '.sync-bar', w)));
    // The equation after it: selected, its bar without that line.
    const eq = words.filter((o) => o.page === w.page && o.y > w.y && o.text === '(' + (n - 10) + ')')[0] ?? words.find((o) => o.page === w.page && o.y > w.y + 5);
    await clickWord(page, eq);
    await page.waitForTimeout(400);
    const e = await cursor(page);
    check(`case ${n}: the equation after it, and its bar leaves the line out`, e.type === 'equation' && e.selected && !(await beside(page, '.sync-bar', w)), JSON.stringify(e));
  }
  await page.close();
}

// ---- Page's PDF window ----
{
  const page = await context.newPage();
  await page.goto(`http://localhost:${PORT}/`);
  await open(page, 'grover-sample.tex', load('grover-sample.tex'));
  await inPage(page, (q) => q.setLayout('page'), null);
  await compiled(page);
  const words = await pdfWords(page);
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Open PDF' }).click()]);
  await popup.waitForSelector('canvas.pdf-page[data-rendered="yes"]', { timeout: 10000 });
  await popup.waitForSelector('.pdfpane[data-sync]', { timeout: 5000 }).catch(() => {});
  check('the PDF window goes to the text too', (await popup.locator('.pdfpane').getAttribute('data-sync')) !== null);

  await clickWord(popup, find(words, 'uniform'));
  await page.waitForTimeout(400);
  const c = await cursor(page);
  check('a click in the PDF window reaches the text', c.type === 'paragraph' && c.after.startsWith('uniform superposition'), JSON.stringify(c));
  check('which flashes', (await page.locator('.blocks .sync-flash').count()) === 1);

  await page.locator('.blocks p.block', { hasText: 'Each iteration applies the oracle' }).click({ position: { x: 30, y: 10 } });
  await page.waitForTimeout(300);
  await popup.waitForSelector('.sync-bar', { timeout: 3000 }).catch(() => {});
  check('the bar in the PDF window follows the cursor', await beside(popup, '.sync-bar', find(words, 'diffusion', 1)));
  await clickWord(popup, find(words, 'uniform'), 'hover');
  await popup.waitForSelector('.sync-hover', { timeout: 3000 }).catch(() => {});
  check('the block under the pointer is tinted there', await beside(popup, '.sync-hover', find(words, 'uniform')));
  await popup.locator('.sync-follow').click();
  await popup.waitForTimeout(300);
  check('Follow cursor there turns it off', (await popup.locator('.sync-follow').getAttribute('aria-pressed')) === 'false' && (await popup.locator('.sync-bar').count()) === 0);
  check('and is kept', (await page.evaluate(() => localStorage.getItem('qutex-follow-cursor'))) === 'off');
  await popup.locator('.sync-follow').click();
  await popup.waitForSelector('.sync-bar', { timeout: 3000 }).catch(() => {});
  check('and on again', (await popup.locator('.sync-bar').count()) === 1);
  if (process.env.SHOT) await popup.screenshot({ path: `${process.env.SHOT}/window.png` });
  await popup.close();
  await page.close();
}

console.log(`${passed} passed, ${failed} failed`);
await browser.close();
await server.close();
process.exit(failed ? 1 : 0);
