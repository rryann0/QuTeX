// Lists whose items have their own labels, displays, paragraphs and lists in
// them (v0.5 step 7, round 2) in Playwright's WebKit: the markers, numbers
// and math shown; an item's label changed and removed in the toolbar; ↩
// giving the next label; an equation put in an item; the file as written.
// Starts its own Vite server.
//
//   node scripts/list-check.ts [folder for pictures]

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = readFileSync(new URL('../tests/fixtures/lists.tex', import.meta.url), 'utf8');
const PORT = 1439;
const shots = process.argv[2];
const server = await createServer({ root, logLevel: 'error', server: { port: PORT, strictPort: true } });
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

try {
  const page = await (await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => check('no errors in the page', false, e.message));
  const picture = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, `${name}.png`) })));
  const tex = () => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
  const open = async () => {
    await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('lists.tex', t), source);
    await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, source);
  };
  // The cursor at the end of the paragraph that holds `words`.
  const cursorAfter = async (words: string) => {
    await page.locator('.ProseMirror p').filter({ hasText: words }).last().click({ position: { x: 4, y: 10 } });
    await page.keyboard.press('Meta+ArrowRight');
    await page.waitForFunction(() => {
      const { $from } = (window as unknown as { qutexEditor: Editor }).qutexEditor.state.selection;
      return $from.parentOffset === $from.parent.content.size;
    });
  };
  const label = page.locator('.block-toolbar input[name="item-label"]');

  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => 'qutex' in window);
  await open();
  const labels = await page.locator('.li-label').evaluateAll((els) => els.map((e) => e.textContent));
  check('each item’s own label is drawn', labels.length === 6 && labels.slice(0, 3).join() === '(i),(ii),(iii)' && labels[4] === 'Step 1:' && labels[5] === 'a)', JSON.stringify(labels));
  check('no list is raw LaTeX', (await page.locator('.ProseMirror > .b-raw').count()) === 0);
const numbers = (await page.locator('.b-list .b-eq-view').allTextContents()).map((t) => /\((\d)\)(?=\D*$)/.exec(t)?.[1] ?? '');
  check('the equations in items are numbered', numbers.join() === '1,,2,', JSON.stringify(numbers));
  check('the paper’s own commands are drawn in math', (await page.locator('.ProseMirror .math .katex').count()) === 4 && (await page.locator('.ProseMirror .katex-error, .ProseMirror .math code').count()) === 0, `${await page.locator('.ProseMirror .math .katex').count()} drawn, ${await page.locator('.ProseMirror .math code').count()} not`);
  await picture('lists-top');

  await cursorAfter('is kept by every gate');
  check('the toolbar has the item’s label', (await label.inputValue()) === '(ii)');
  await picture('lists-selected');
  await label.fill('[x]');
  check('a label LaTeX can’t take says so and isn’t written', (await page.locator('.block-toolbar .field-problem').count()) === 1 && (await tex()) === source);
  await label.fill('(2)');
  check('a label typed is the item’s', (await tex()).includes('\\item[(2)] The norm') && (await page.locator('.li-label').nth(1).textContent()) === '(2)');
  await label.fill('');
  check('an emptied one gives it LaTeX’s own', /\\item The norm/.test(await tex()) && (await page.locator('.li-label').count()) === 5);

  await open();
  await cursorAfter('see');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Nothing else.');
  check('↩ gives the next label', (await tex()).includes('\\item[(iv)] Nothing else.'), (await tex()).slice(900, 1500));
  await page.keyboard.press('Meta+Shift+E');
  await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD');
  await page.keyboard.type('a=b');
  await page.waitForFunction(() => (window as unknown as { currentTex: () => string }).currentTex().includes('a=b'));
  const withEquation = await tex();
  check('an equation put in goes in the item', /\\item\[\(iv\)\] Nothing else\.\n {2}\\begin\{equation\}\n {4}a=b\n {2}\\end\{equation\}\n\\end\{enumerate\}/.test(withEquation), withEquation.slice(900, 1500));
  check('and the items it wasn’t typed in keep their equations as they were', withEquation.includes('  \\begin{equation}\\label{eq:norm}\n    \\sum_x |\\amp{x}|^2 = 1 .\n  \\end{equation}'));
  await picture('lists-equation');

  await open();
  await cursorAfter('for one marked item');
  await page.keyboard.press('Enter');
  await page.keyboard.type('new');
  check('↩ in an item of a list in a list makes the next one there', /\\item for one marked item;\n\s*\\item new\n\s*\\item\[\$\\star\$\]/.test(await tex()), (await tex()).slice(1400, 2000));

  // Math is drawn again only when what it shows changed (src/editor/redraw.ts).
  await open();
  const amplitude = page.locator('.b-list .b-eq-view').first();
  const was = await amplitude.locator('.katex-html').innerText();
  await page.locator('.titlebar .docname').click();
  await page.locator('.doc-panel .cm-content').click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.type('\n\\renewcommand{\\amp}[1]{\\beta_{#1}}');
  await page.waitForFunction(() => document.querySelector('.b-list .b-eq-view .katex-html')?.textContent?.includes('β'), null, { timeout: 5000 }).catch(() => {});
  check('a command changed in the preamble draws the math again', was.includes('α') && (await amplitude.locator('.katex-html').innerText()).includes('β'), `${was} / ${await amplitude.locator('.katex-html').innerText()}\n${(await tex()).slice(0, 600)}`);

  // Labels from enumitem's options and \setlist, and descriptions.
  const formats = readFileSync(new URL('../tests/fixtures/list-labels.tex', import.meta.url), 'utf8');
  await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('list-labels.tex', t), formats);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, formats);
  const marked = () => page.locator('.ProseMirror li[data-marked]').evaluateAll((els) => els.map((e) => e.querySelector('.li-label')?.textContent ?? ''));
  check('a list’s own label format is drawn on its items', (await marked()).slice(0, 5).join() === '(i),(ii),RQ3:,RQ4:,5.', (await marked()).join());
  const refs = await page.locator('.ProseMirror > .b-p .ref').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.num));
  check('and the refs to them say what LaTeX prints', refs.join(' ') === '(ii) (ii)a RQ4: 5 (A3) I I.1. 1', refs.join(' '));
  check('a format in bold is bold, as it prints', (await page.locator('.li-label span', { hasText: 'RQ3:' }).last().evaluate((e) => getComputedStyle(e).fontWeight)) === '700');
  check('no list is raw LaTeX there either', (await page.locator('.ProseMirror > .b-raw').count()) === 0);
  await picture('labels-top');
  const onStyle = () => page.locator('.block-toolbar [aria-pressed="true"]').allInnerTexts();
  await cursorAfter('Turns the amplitudes');
  check('a description is the Terms style, with the item’s term', (await onStyle()).join().trim() === 'Terms' && (await page.locator('.block-toolbar .field', { hasText: 'Term' }).count()) === 1 && (await label.inputValue()) === 'Diffusion $D$', `${(await onStyle()).join()} ${await label.inputValue()}`);
  await picture('labels-terms');
  await label.fill('Mean');
  check('a term typed is the item’s', (await tex()).includes('\\item[Mean] Turns'), (await tex()).slice(-600));
  await page.locator('.block-toolbar').getByRole('button', { name: 'Bullets' }).click();
  check('Bullets makes it a list of bullets', !(await tex()).includes('\\begin{description}') && (await onStyle()).join().trim() === 'Bullets', (await tex()).slice(-600));
  await page.locator('.block-toolbar').getByRole('button', { name: 'Terms' }).click();
  check('and Terms a description again', (await tex()).includes('\\begin{description}'));
  // Its toolbar, with either field's name, stays inside the list and off its text at every width.
  const wrong: string[] = [];
  for (const layout of ['page', 'panes'] as const) {
    await page.evaluate((l) => (window as unknown as Required<DevHooks>).qutex.setLayout(l), layout);
    for (const width of [735, 800, 900, 1000, 1070, 1100, 1180, 1280, 1470]) {
      await page.setViewportSize({ width, height: 900 });
      for (const words of ['Turns the amplitudes', 'It goes on']) {
        const bar = await page.evaluate(async (w) => {
          const e = (window as unknown as { qutexEditor: Editor }).qutexEditor;
          e.state.doc.descendants((n, pos) => void (n.isText && n.text!.includes(w) && e.chain().focus().setTextSelection(pos + 2).run()));
          for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); // drawn and measured
          const bar = document.querySelector('.block-toolbar.floating')?.getBoundingClientRect();
          if (!bar) return null;
          const list = document.querySelector('.ProseMirror > .b-list.selected')!;
          const ends = [...document.querySelectorAll('.block-toolbar.floating button, .block-toolbar.floating input')].map((b) => b.getBoundingClientRect().right);
          return { over: Math.round(Math.max(...ends) - list.getBoundingClientRect().right), text: Math.round(list.querySelector('li')!.getBoundingClientRect().top - bar.bottom) };
        }, words);
        if (bar && (bar.over > 0 || bar.text < 4)) wrong.push(`${layout} ${width} ${words}: ${JSON.stringify(bar)}`);
      }
      if (width === 735) await picture(`labels-735-${layout}`);
    }
  }
  check('the list’s toolbar stays inside the list, off its text, at every width', wrong.length === 0, wrong.join('\n  '));
} finally {
  await browser.close();
  await server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
