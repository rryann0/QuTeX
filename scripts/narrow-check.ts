// Narrow windows in the real editor, in Playwright's WebKit (docs/SPEC.md,
// "The main window"; his picks of 2026-12-06): the toolbar's steps down to
// the window's 720 (the third, a second row, below about 1070 with the
// sample and 970 for a saved file), every control still there and inside the window, by pointer and
// by Tab; Page's white page narrowed to fit, its equation numbers in view and
// the selected block's name on its outline; Three panes starting with the
// sidebar hidden under 1000 wide, and the sidebar coming back; a comma or
// full stop after inline math staying on the math's line. Starts its own
// Vite server.
//
//   node scripts/narrow-check.ts

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1430, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
let failed = 0;
let passed = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAILED: ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}

const settle = (page: Page, ms = 300) => page.waitForTimeout(ms);
const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());

async function open(page: Page, name: string, text: string) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 });
  await settle(page, 200);
}
async function openSample(page: Page) {
  await page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.showSample());
  await page.waitForSelector('.b-title-view');
  await settle(page, 200);
}
async function cursorAfter(page: Page, text: string) {
  await page.evaluate((t) => {
    const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
    let pos = -1;
    ed.state.doc.descendants((node, p) => {
      if (pos >= 0 || !node.isText) return;
      const i = node.text!.indexOf(t);
      if (i >= 0) pos = p + i + t.length;
    });
    ed.chain().focus().setTextSelection(pos).run();
  }, text);
  await settle(page, 150);
}
async function width(page: Page, w: number) {
  await page.setViewportSize({ width: w, height: 956 });
  await settle(page);
}

// The toolbar as it is drawn: its step, whether the band's last control and
// the second row's fit inside them, and whether the file name is cut.
const bar = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector<HTMLElement>('.titlebar')!;
    const end = (el: HTMLElement) => el.getBoundingClientRect().left + el.clientWidth - parseFloat(getComputedStyle(el).paddingRight);
    const row = document.querySelector<HTMLElement>('.toolrow');
    const n = h.querySelector<HTMLElement>('.docname-text')!;
    const eq = document.querySelector<HTMLElement>('[aria-label="Equation"] .lbl');
    return {
      step: h.classList.contains('rows') ? 3 : h.classList.contains('tight-2') ? 2 : h.classList.contains('tight') ? 1 : 0,
      fits: h.querySelector('.seg')!.getBoundingClientRect().right <= end(h) + 0.5,
      rowFits: !row || row.lastElementChild!.getBoundingClientRect().right <= end(row) + 0.5,
      cut: n.scrollWidth > n.clientWidth + 1,
      words: !!eq && eq.offsetWidth > 0,
    };
  });

// Every control of the toolbar, by its name, drawn inside the window.
const CONTROLS: [string, string][] = [
  ['button', 'Home'],
  ['button', 'Hide sidebar'],
  ['combobox', 'Text style'],
  ['button', 'Bold'],
  ['button', 'Italic'],
  ['button', 'Inline math'],
  ['button', 'Equation'],
  ['button', 'List'],
  ['button', 'Raw LaTeX'],
  ['button', 'Circuit'],
  ['button', 'Kets, states and gates'],
  ['button', 'Save…'],
  ['button', 'Compile'],
  ['button', 'Open PDF'],
  ['radio', 'Page'],
  ['radio', 'Panes'],
];
async function outside(page: Page): Promise<string[]> {
  const bad: string[] = [];
  const w = page.viewportSize()!.width;
  for (const [role, name] of CONTROLS) {
    const el = page.getByRole(role as 'button', { name, exact: true });
    const box = (await el.count()) === 1 ? await el.boundingBox() : null;
    if (!box || box.width < 10 || box.x < 0 || box.x + box.width > w + 0.5) bad.push(name);
  }
  return bad;
}

try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:1430/');
  await page.waitForFunction(() => 'qutex' in window);

  // ---- The toolbar's steps, with the sample (its tag and Save… make it widest) ----------
  await openSample(page);
  const steps: string[] = [];
  for (const w of [1470, 1280, 1100, 1000, 900, 800, 735, 720]) {
    await width(page, w);
    const b = await bar(page);
    steps.push(`${w}:${b.step}`);
    const wantRows = w <= 1060;
    check(`at ${w} the toolbar fits${wantRows ? ', in two rows' : ' in one row'}`, b.fits && b.rowFits && (b.step === 3) === wantRows, JSON.stringify(b));
    const bad = await outside(page);
    check(`at ${w} every control is there and inside the window`, bad.length === 0, bad.join(', '));
    if (wantRows) check(`at ${w} the file name is whole and the insert buttons keep their words`, !b.cut && b.words, JSON.stringify(b));
  }
  console.log('steps by width:', steps.join(' '));
  await width(page, 1470);
  let b = await bar(page);
  check('back at 1470: one row, the step it started at', b.step === 1 && !b.cut, JSON.stringify(b));
  await width(page, 1100);
  b = await bar(page);
  check('at 1100 after that: one row again', b.step === 2 && b.fits, JSON.stringify(b));

  // A saved file has no Sample tag and no Save…, so one row holds lower.
  await open(page, 'grover-sample.tex', fixture('grover-sample.tex'));
  await width(page, 1000);
  b = await bar(page);
  const kept = await page.locator('.docname-text').evaluate((n) => n.clientWidth);
  check('a saved file at 1000: still one row, its name whole or at least 120px of it', b.step === 2 && b.fits && (!b.cut || kept >= 119), `${JSON.stringify(b)} name ${kept}px`);
  await width(page, 940);
  b = await bar(page);
  check('and at 940, two rows, the name whole', b.step === 3 && b.fits && b.rowFits && !b.cut, JSON.stringify(b));

  // ---- The second row works -------------------------------------------------------------
  await openSample(page);
  await width(page, 735);
  await cursorAfter(page, 'queries.');
  const equations = () => page.locator('.b-eq-view').count();
  const before = await equations();
  await page.getByRole('button', { name: 'Equation', exact: true }).click();
  await settle(page);
  check('Equation in the second row puts in an equation', (await equations()) === before + 1);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+z');
  await settle(page);
  check('and ⌘Z takes it out again', (await equations()) === before);
  await cursorAfter(page, 'queries.');
  await page.getByRole('button', { name: 'Kets, states and gates', exact: true }).click();
  await settle(page, 200);
  const card = await page.locator('.ket-menu').boundingBox();
  check('the |ψ⟩ menu opens from the second row, inside the window', !!card && card.x >= 0 && card.x + card.width <= 735 - 7.5, JSON.stringify(card));
  await page.keyboard.press('Escape');
  await settle(page, 100);
  check('and Esc closes it', (await page.locator('.ket-menu').count()) === 0);

  // ---- Tab through both rows ----------------------------------------------------------------
  await page.getByRole('button', { name: 'Home', exact: true }).focus();
  const reached: string[] = [];
  let ringsIn = true;
  for (let i = 0; i < 30; i++) {
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const r = el.getBoundingClientRect();
      const name = el.getAttribute('aria-label') || el.textContent?.trim() || el.title;
      return { name, inside: r.left >= 0 && r.right <= innerWidth, bar: !!el.closest('.titlebar, .toolrow') };
    });
    if (!at.bar) break;
    reached.push(at.name);
    ringsIn &&= at.inside;
    await page.keyboard.press('Tab');
  }
  const order = ['Home', 'Hide sidebar', 'Save…', 'Compile', 'Open PDF', 'Page', 'Panes', 'Text style', 'Bold', 'Italic', 'Inline math', 'Equation', 'List', 'Raw LaTeX', 'Circuit', 'Kets, states and gates'];
  check('Tab reaches the band, then the second row, every control in order', reached.filter((n) => order.includes(n)).join('|') === order.join('|'), reached.join(' | '));
  check('each with its focus inside the window', ringsIn);

  // ---- Page's white page --------------------------------------------------------------------
  const sheet = () =>
    page.evaluate(() => {
      const s = document.querySelector<HTMLElement>('.sheet')!;
      const r = s.getBoundingClientRect();
      const main = s.parentElement!.getBoundingClientRect();
      const numbers = [...document.querySelectorAll<HTMLElement>('.b-eq .eqn')].map((e) => e.getBoundingClientRect().right);
      return {
        inside: r.left >= main.left && r.right <= innerWidth,
        width: Math.round(r.width),
        margin: getComputedStyle(s).paddingLeft,
        numbersIn: numbers.length > 0 && numbers.every((x) => x <= r.right - 20),
        type: getComputedStyle(document.querySelector('.blocks')!).fontSize,
      };
    });
  let s = await sheet();
  check('at 735 the page fits beside the sidebar, equation numbers inside it, type 17px', s.inside && s.numbersIn && s.type === '17px', JSON.stringify(s));
  const tagTop = () => page.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror > .block.selected')!, '::after').top);
  check('and the selected block’s name sits on its outline', (await tagTop()) === '-16px', await tagTop());
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await settle(page);
  s = await sheet();
  check('with the sidebar hidden, the page takes the room', s.inside && s.width === 703, JSON.stringify(s));
  await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
  await width(page, 1470);
  s = await sheet();
  check('at 1470 the page is as before: 816 wide, margins 104px', s.width === 816 && s.margin === '104px' && s.numbersIn, JSON.stringify(s));
  await cursorAfter(page, 'queries.');
  check('and the block’s name is back in the margin', (await tagTop()) === '0px', await tagTop());

  // ---- Three panes ------------------------------------------------------------------------
  const sidebar = () => page.locator('.sidebar').count().then((n) => n === 1);
  const panes = () => page.getByRole('radio', { name: 'Panes', exact: true }).click().then(() => settle(page));
  const pageLayout = () => page.getByRole('radio', { name: 'Page', exact: true }).click().then(() => settle(page));
  await width(page, 735);
  check('at 735 in Page the sidebar shows', await sidebar());
  await panes();
  check('switched to Three panes, it starts hidden', !(await sidebar()));
  const column = await page.evaluate(() => {
    const c = document.querySelector<HTMLElement>('.column')!;
    const st = getComputedStyle(c);
    return Math.round(c.clientWidth - parseFloat(st.paddingLeft) - parseFloat(st.paddingRight));
  });
  check('the column leaves the text room (its margins narrowed)', column >= 280, `${column}px`);
  await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
  await settle(page);
  check('its button brings it back', await sidebar());
  await width(page, 760);
  check('and it stays while the window is still narrow', await sidebar());
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await width(page, 1200);
  check('hidden by hand, it stays hidden when the window widens', !(await sidebar()));
  await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
  await width(page, 800);
  check('made narrow in Three panes, it hides', !(await sidebar()));
  await width(page, 1200);
  check('made wide again, it comes back', await sidebar());
  await width(page, 735);
  check('narrow again: hidden', !(await sidebar()));
  await pageLayout();
  check('back to Page: it comes back', await sidebar());
  await width(page, 1470);
  await panes();
  check('Three panes at 1470: the sidebar shows', await sidebar());
  await pageLayout();

  // ---- A comma or full stop after inline math -----------------------------------------------
  // The paragraph is narrowed a pixel at a time, so the math ends some line
  // exactly at its edge; the punctuation must stay on the math's line.
  const PUNCT = '\\documentclass{article}\n\\begin{document}\n\nWe are given the value $x^2+y^2$, so a single line. And so on $a+b$. Then more.\n\n\\end{document}\n';
  await open(page, 'punct.tex', PUNCT);
  const sweep = () =>
    page.evaluate(() => {
      const p = document.querySelector<HTMLElement>('.ProseMirror p')!;
      const result: Record<string, number> = {};
      for (const math of p.querySelectorAll<HTMLElement>('.node-math')) {
        const after = math.nextSibling as Text;
        const ch = after.textContent![0];
        let off = 0;
        let ends = 0;
        for (let w = 120; w <= 460; w++) {
          p.style.width = `${w}px`;
          const m = math.getBoundingClientRect();
          const range = document.createRange();
          range.setStart(after, 0);
          range.setEnd(after, 1);
          const c = range.getBoundingClientRect();
          if (c.top > m.bottom - 2) off++;
          if (m.right > p.getBoundingClientRect().right - 12) ends++;
        }
        result[ch] = off;
        result[`${ch} at a line's end`] = ends;
      }
      p.style.width = '';
      return result;
    });
  const sw = await sweep();
  check('a comma after inline math never starts a line', sw[','] === 0 && sw[", at a line's end"] > 0, JSON.stringify(sw));
  check('nor does a full stop', sw['.'] === 0 && sw[". at a line's end"] > 0, JSON.stringify(sw));
  check(
    'a space at a line’s end hangs past it (not pushed to the next line)',
    await page.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror p')!).whiteSpace === 'pre-wrap'),
  );
  check('and the file is unchanged', (await tex(page)) === PUNCT);
} finally {
  await browser.close();
  await server.close();
}

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
