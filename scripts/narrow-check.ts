// Narrow windows in the real editor, in Playwright's WebKit (docs/SPEC.md,
// "The main window"; his picks of 2026-12-06): the toolbar's steps down to
// the window's 720 (the third, a second row, below about 1100 with the
// sample and 1000 for a saved file), every control still there and inside the window, by pointer and
// by Tab; Page's white page narrowed to fit, its equation numbers in view and
// the selected block's name on its outline; Three panes starting with the
// sidebar hidden under 1000 wide, and the sidebar coming back; closing
// punctuation after inline math staying on the math's line. Starts its own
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
  ['button', 'Cite'],
  ['button', 'Footnote'],
  ['button', 'Equation'],
  ['button', 'List'],
  ['button', 'Raw LaTeX'],
  ['button', 'Circuit'],
  ['button', 'Table'],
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
  for (const w of [1470, 1280, 1130, 1000, 920, 900, 800, 795, 735, 720]) {
    await width(page, w);
    const b = await bar(page);
    steps.push(`${w}:${b.step}`);
    const wantRows = w <= 1080;
    check(`at ${w} the toolbar fits${wantRows ? ', in two rows' : ' in one row'}`, b.fits && b.rowFits && (b.step === 3) === wantRows, JSON.stringify(b));
    const bad = await outside(page);
    check(`at ${w} every control is there and inside the window`, bad.length === 0, bad.join(', '));
    // Since Table (v0.5 step 4) the second row keeps its words down to about
    // 790; below, its buttons show their icons, with their tooltips.
    if (wantRows) check(`at ${w} the file name is whole and the insert buttons ${w >= 790 ? 'keep their words' : 'show their icons'}`, !b.cut && b.words === w >= 790, JSON.stringify(b));
  }
  console.log('steps by width:', steps.join(' '));
  await width(page, 1470);
  let b = await bar(page);
  check('back at 1470: one row, the step it started at', b.step === 1 && !b.cut, JSON.stringify(b));
  await width(page, 1130);
  b = await bar(page);
  check('at 1130 after that: one row again', b.step === 2 && b.fits, JSON.stringify(b));
  {
    // Opened at 735 and made 1470 at once: the steps were all taken at 735,
    // and the toolbar kept the second one (seen in WebKit, 2026-12-15).
    const p2 = await browser.newPage({ viewport: { width: 735, height: 956 } });
    await p2.goto('http://localhost:1430/');
    await p2.waitForFunction(() => 'qutex' in window);
    await openSample(p2);
    await width(p2, 1470);
    const b2 = await bar(p2);
    check('opened at 735, then made 1470 at once: one row, the step a 1470 window starts at', b2.step === 1 && b2.fits && !b2.cut, JSON.stringify(b2));
    // The status bar at 735 with Sync and its line in it: the page count whole.
    await p2.goto('http://localhost:1430/?git=synced');
    await p2.waitForFunction(() => 'qutex' in window);
    await p2.setViewportSize({ width: 735, height: 956 });
    await openSample(p2);
    await p2.waitForFunction(() => /pages?$/.test(document.querySelector('.statusbar')?.lastElementChild?.textContent ?? ''), null, { timeout: 15000 });
    const count = await p2.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.statusbar')!.lastElementChild as HTMLElement;
      return { whole: el.scrollWidth <= el.clientWidth, right: Math.round(el.getBoundingClientRect().right), sync: !!document.querySelector('.statusbar .sb-sync') };
    });
    check('at 735 with Sync in the status bar, the page count is whole and inside the window', count.sync && count.whole && count.right <= 735, JSON.stringify(count));
    await p2.close();
  }

  // A saved file has no Sample tag and no Save…, so one row holds lower.
  await open(page, 'grover-sample.tex', fixture('grover-sample.tex'));
  await width(page, 1030);
  b = await bar(page);
  const kept = await page.locator('.docname-text').evaluate((n) => n.clientWidth);
  check('a saved file at 1030: still one row, its name whole or at least 120px of it', b.step === 2 && b.fits && (!b.cut || kept >= 119), `${JSON.stringify(b)} name ${kept}px`);
  await width(page, 970);
  b = await bar(page);
  check('and at 970, two rows, the name whole', b.step === 3 && b.fits && b.rowFits && !b.cut, JSON.stringify(b));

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
  const tagTop = () => page.evaluate(() => {
    const tag = document.querySelector('.block-tag')!.getBoundingClientRect();
    return tag.right < document.querySelector('.ProseMirror > .block.selected')!.getBoundingClientRect().left ? 'margin' : 'edge';
  });
  check('and the selected block’s name sits on its outline', (await tagTop()) === 'edge', await tagTop());
  const into = await page.evaluate(() => document.querySelector('.block-tag')!.getBoundingClientRect().bottom - document.querySelector('.ProseMirror > .block.selected')!.getBoundingClientRect().top);
  check('above its first line, covering none of it', into <= 2, `${into} px into it`);
  await page.getByRole('button', { name: 'Hide sidebar', exact: true }).click();
  await settle(page);
  s = await sheet();
  check('with the sidebar hidden, the page takes the room', s.inside && s.width === 703, JSON.stringify(s));
  await page.getByRole('button', { name: 'Show sidebar', exact: true }).click();
  await width(page, 1470);
  s = await sheet();
  check('at 1470 the page is as before: 816 wide, margins 104px', s.width === 816 && s.margin === '104px' && s.numbersIn, JSON.stringify(s));
  await cursorAfter(page, 'queries.');
  check('and the block’s name is back in the margin', (await tagTop()) === 'margin', await tagTop());

  // ---- A figure's toolbar stays inside the figure (v0.3 step 2 added Run) -------------------
  {
    await openSample(page);
    await page.locator('.b-circuit canvas[data-rendered="yes"]').waitFor({ timeout: 30000 });
    const fits = async () => {
      await page.locator('.b-circuit .fig-picture').click();
      await settle(page, 200);
      return page.evaluate(() => {
        const fig = document.querySelector('.b-circuit')!.getBoundingClientRect();
        const bar = document.querySelector('.circuit-tools .block-toolbar')!.getBoundingClientRect();
        const words = [...document.querySelectorAll('.circuit-tools .block-toolbar button')].every((b) => b.getBoundingClientRect().height <= 30);
        return { inside: bar.right <= fig.right && bar.left >= fig.left, words, rows: Math.round(bar.height / 30) };
      });
    };
    for (const w of [1470, 1000, 735]) {
      await width(page, w);
      const f = await fits();
      check(`at ${w} the circuit’s toolbar is inside the figure, each button’s words on one line`, f.inside && f.words, JSON.stringify(f));
    }
    await width(page, 1470);
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
    await settle(page, 400);
    const rows = await page.evaluate(() => Math.round(document.querySelector('.circuit-tools .block-toolbar')!.getBoundingClientRect().height / 30));
    check('at 1470, with the circuit editor open (Editing below), the toolbar keeps one row', rows === 1, String(rows));
    await page.getByRole('region', { name: 'Circuit editor' }).getByRole('button', { name: 'Done' }).click();
    await settle(page);
  }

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

  // ---- The Document panel in Page at 735 (v0.5 step 6) ------------------------------------
  // The sidebar gives the panel its room while it's open, as in Three panes.
  await width(page, 735);
  await page.locator('.titlebar .docname').click();
  await page.waitForSelector('.doc-panel');
  await settle(page);
  const pageArea = () => page.evaluate(() => Math.round(document.querySelector<HTMLElement>('.page-bg')!.getBoundingClientRect().width));
  check('at 735 the Document panel hides the sidebar', !(await sidebar()));
  check('and the page beside it is wide enough to read (300px or more)', (await pageArea()) >= 300, `${await pageArea()}px`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.doc-panel', { state: 'detached' });
  await settle(page);
  check('closed, the sidebar comes back', await sidebar());
  await width(page, 1470);
  await page.locator('.titlebar .docname').click();
  await page.waitForSelector('.doc-panel');
  await settle(page);
  check('at 1470 the Document panel leaves the sidebar', await sidebar());
  await page.keyboard.press('Escape');
  await page.waitForSelector('.doc-panel', { state: 'detached' });

  // ---- Closing punctuation after inline math ------------------------------------------------
  // The editor is narrowed a pixel at a time, so each piece of math ends some
  // line exactly at its edge; the punctuation after it must stay on the
  // math's line (a comma or full stop by CSS, the rest by src/editor/hang.ts),
  // and punctuation that hangs must end its line, never sit over the next word.
  const PUNCT =
    '\\documentclass{article}\n\\begin{document}\n\nWe are given the value $x^2+y^2$, so a single line. And so on $a+b$. Then more $c_1$; and $d$: then the state $e$) with $f$? Yes $g$! And $h+1$). Then $k$] on.\n\n\\end{document}\n';
  await open(page, 'punct.tex', PUNCT);
  const MARKS = [',', '.', ';', ':', ')', '?', '!', ').', ']'];
  const sweep = () =>
    page.evaluate(async (marks) => {
      const view = (window as unknown as { qutexEditor: Editor }).qutexEditor.view;
      const p = view.dom.querySelector<HTMLElement>('p')!;
      const inset = view.dom.getBoundingClientRect().width - p.getBoundingClientRect().width;
      // Each piece of math and the punctuation after it, by position.
      const runs: { mark: string; math: number; from: number; to: number }[] = [];
      view.state.doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        node.forEach((child, off, i) => {
          if (child.type.name !== 'math' || i + 1 >= node.childCount) return;
          const text = node.child(i + 1).text ?? '';
          const mark = marks.find((m) => text.startsWith(m) && !marks.some((n) => n.length > m.length && text.startsWith(n)));
          if (mark) runs.push({ mark, math: pos + 1 + off, from: pos + 1 + off + child.nodeSize, to: pos + 1 + off + child.nodeSize + mark.length });
        });
        return false;
      });
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
      const result: Record<string, { below: number; ends: number; hung: number; over: number }> = {};
      for (const r of runs) result[r.mark] = { below: 0, ends: 0, hung: 0, over: 0 };
      let hungAt: { width: number; to: number } | null = null;
      for (let w = 120; w <= 460; w++) {
        view.dom.style.width = `${w + inset}px`;
        await frame();
        for (const r of runs) {
          const m = (view.nodeDOM(r.math) as HTMLElement).getBoundingClientRect();
          const c = view.coordsAtPos(r.from, 1);
          const row = result[r.mark];
          if (c.top > m.bottom - 2) row.below++;
          if (m.right > p.getBoundingClientRect().right - 12) row.ends++;
          const after = (view.nodeDOM(r.math) as HTMLElement).nextSibling;
          if (after instanceof HTMLElement && after.classList.contains('hang')) {
            row.hung++;
            if (r.mark === ')' && !hungAt) hungAt = { width: w, to: r.to };
            // The next word after it starts a new line.
            const text = view.state.doc.textBetween(r.to, view.state.doc.resolve(r.to).end());
            const skip = text.length - text.trimStart().length;
            if (skip < text.length && view.coordsAtPos(r.to + skip, 1).top < m.bottom - 2) {
              row.over++;
              const n = view.coordsAtPos(r.to + skip, 1);
              const e = view.coordsAtPos(r.to, -1);
              (row as unknown as { at: string[] }).at = [...((row as unknown as { at?: string[] }).at ?? []), `w${w} math ${m.left.toFixed(1)}-${m.right.toFixed(1)} top ${m.top.toFixed(1)} bottom ${m.bottom.toFixed(1)}; run ${c.left.toFixed(1)}-${e.left.toFixed(1)} top ${c.top.toFixed(1)}; next ${n.left.toFixed(1)} top ${n.top.toFixed(1)}; p right ${p.getBoundingClientRect().right.toFixed(1)}; style ${after.getAttribute('style')}`];
            }
          }
        }
      }
      view.dom.style.width = '';
      await frame();
      return { result, hungAt };
    }, MARKS);
  const { result: sw, hungAt } = await sweep();
  const all = JSON.stringify(sw);
  console.log(`punctuation after math, of 341 widths (at a line's end / hung): ${MARKS.map((m) => `${m} ${sw[m]?.ends}/${sw[m]?.hung}`).join('  ')}`);
  for (const mark of MARKS) {
    const r = sw[mark];
    check(`“${mark}” after inline math never starts a line (341 widths)`, !!r && r.below === 0 && r.ends > 0, all);
  }
  check('marks other than a comma or full stop hang into the margin when they have to', MARKS.slice(2).every((m) => sw[m]?.hung > 0), all);
  check('and one that hangs always ends its line (never drawn over the next word)', MARKS.every((m) => sw[m]?.over === 0), all);
  check(
    'a space at a line’s end hangs past it (not pushed to the next line)',
    await page.evaluate(() => getComputedStyle(document.querySelector('.ProseMirror p')!).whiteSpace === 'pre-wrap'),
  );
  check('and the file is unchanged', (await tex(page)) === PUNCT);
  // Typing right after punctuation that hangs.
  if (hungAt) {
    await page.evaluate(
      ([w, to]) => {
        const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
        const p = ed.view.dom.querySelector<HTMLElement>('p')!;
        ed.view.dom.style.width = `${w + ed.view.dom.getBoundingClientRect().width - p.getBoundingClientRect().width}px`;
        ed.chain().focus().setTextSelection(to).run();
      },
      [hungAt.width, hungAt.to],
    );
    await settle(page, 150);
    await page.keyboard.type('Z');
    await settle(page, 150);
    check('typing right after a “)” that hangs puts the letter after it', (await tex(page)).includes('$e$)Z with'));
    await page.keyboard.press('Meta+z');
    await settle(page, 150);
    check('and ⌘Z takes it back', (await tex(page)) === PUNCT);
    await page.evaluate(() => ((window as unknown as { qutexEditor: Editor }).qutexEditor.view.dom.style.width = ''));
  } else check('a “)” hung at some width, to type after', false, all);
} finally {
  await browser.close();
  await server.close();
}

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
