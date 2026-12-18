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

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

// A control with tabindex -1 is reached by the arrow keys in its group (the
// circuit editor's gate list), not by Tab.
const FOCUSABLE =
  'button:not([disabled]):not([tabindex="-1"]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1422, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
let failures = 0;
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  await page.goto('http://localhost:1422/');
  await page.waitForFunction(() => 'qutex' in window);
  // Let the toolbar settle: Bold and Italic are greyed out until the cursor
  // is in text.
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  // Tabs through the window once; every control that takes focus now must
  // be reached and show its ring.
  async function pass(label: string) {
    const all: string[] = await page.$$eval(FOCUSABLE, (els) =>
      els
        // A control that isn't shown can't take focus.
        .filter((el) => !el.matches(':disabled') && el.getClientRects().length > 0)
        .map((el) => {
          // Named with the part of the window it is in: the toolbar and the
          // insert list both have an Equation button.
          const part = el.closest('.titlebar') ? 'toolbar' : el.closest('.doc-panel') ? 'Document panel' : el.closest('aside') ? 'sidebar' : el.closest('.rightpane') ? 'right pane' : el.closest('.ce-dock') ? 'circuit editor' : 'page';
          // An input by its label; a group of radios is one stop for Tab.
          const input = el instanceof HTMLInputElement ? el : null;
          const labelled = (el as HTMLInputElement).labels?.[0];
          const label = input?.type === 'radio' ? `${input.name} choices` : (labelled?.querySelector('span span')?.textContent ?? labelled?.querySelector('span')?.textContent);
          return `${part}: ${el.getAttribute('aria-label') ?? label ?? el.textContent?.trim().slice(0, 40) ?? el.tagName}`;
        }),
    );
    const reached: string[] = [];
    for (let i = 0; i < all.length + 2; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const part = el.closest('.titlebar') ? 'toolbar' : el.closest('.doc-panel') ? 'Document panel' : el.closest('aside') ? 'sidebar' : el.closest('.rightpane') ? 'right pane' : el.closest('.ce-dock') ? 'circuit editor' : 'page';
        const input = el instanceof HTMLInputElement ? el : null;
        const labelled = (el as HTMLInputElement).labels?.[0];
        const label = input?.type === 'radio' ? `${input.name} choices` : (labelled?.querySelector('span span')?.textContent ?? labelled?.querySelector('span')?.textContent);
        const name = `${part}: ${el.getAttribute('aria-label') ?? label ?? el.textContent?.trim().slice(0, 40) ?? el.tagName}`;
        const box = el.closest('.dp-code');
        if (box) {
          // The preamble's box wears the ring itself.
          const s = getComputedStyle(box);
          return { name, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 };
        }
        if (el.isContentEditable) {
          // The selected block's outline, at least partly in the window.
          const block = document.querySelector('.ProseMirror > .block.selected');
          if (!block) return { name, ring: false };
          const s = getComputedStyle(block);
          const r = block.getBoundingClientRect();
          const seen = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
          return { name, ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && seen };
        }
        if (el.classList.contains('ce-grid')) {
          // The circuit editor's grid shows the keyboard's place as its
          // dashed cursor box or the selected gate (round 1's mockup took
          // the ring round the whole grid off), inside the window.
          const mark = el.querySelector('.ce-cursor, .ce-op.sel .ce-box, .ce-op.sel .ce-swap, .ce-barrier.sel');
          const r = mark?.getBoundingClientRect();
          return { name, ring: !!r && r.width > 0 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth };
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

  const blur = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.waitForTimeout(100);
  };

  // The home screen (step 5): Open…, the template tiles, Recent and the samples.
  await page.waitForSelector('.home .tpl-canvas canvas[data-rendered="yes"]', { timeout: 10000 });
  await pass('the home screen');
  await page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.showSample());
  await page.waitForSelector('.blocks');
  await page.waitForTimeout(300);

  await pass('as opened');

  // The Document panel: its fields and code box take the keyboard, and Esc
  // puts the focus back on the file name.
  {
    await page.locator('.titlebar .docname').focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.doc-panel');
    const inTitle = await page.evaluate(() => document.activeElement?.closest('.dp-field')?.querySelector('span')?.textContent === 'Title');
    await blur();
    await pass('the Document panel');
    await page.locator('.doc-panel input').first().focus();
    await page.keyboard.press('Escape');
    const back = await page.evaluate(() => !document.querySelector('.doc-panel') && document.activeElement?.classList.contains('docname'));
    console.log(`Document panel: opens in Title ${inTitle}, Esc closes it and back to the file name ${back}`);
    if (!inTitle || !back) failures++;
  }

  // v0.4 step 3: an IEEE paper's panel has Layout, and with two authors each
  // has Remove.
  {
    const two = readFileSync(new URL('../tests/fixtures/template-ieee.tex', import.meta.url), 'utf8').replace('{[Email]}}}', '{[Email]}}\n\\and\n\\IEEEauthorblockN{[Author 2]}}');
    await page.evaluate(async (text) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      q.fake.put('/Users/sample/ieee.tex', text);
      await q.open('/Users/sample/ieee.tex');
    }, two);
    await page.waitForSelector('.titlebar .docname:has-text("ieee.tex")');
    await page.locator('.titlebar .docname').focus();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.doc-panel .dp-remove');
    await blur();
    await pass('the Document panel of an IEEE paper');
    await page.locator('.doc-panel input').first().focus();
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.showSample());
    await page.waitForSelector('.titlebar .docname:has-text("grover-sample.tex")');
    await page.waitForTimeout(300);
  }

  // With the cursor in a paragraph the style menu, Bold and Italic work too.
  await page.locator('.ProseMirror > p').first().click();
  await blur();
  await pass('cursor in a paragraph');

  // The circuit selected: its toolbar, and its settings once opened.
  await page.locator('.b-circuit canvas[data-rendered="yes"]').waitFor({ timeout: 30000 });
  await page.locator('.b-circuit .fig-picture').click();
  await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
  await page.waitForSelector('.circuit-settings');
  await blur();
  await pass('circuit selected, settings open');
  await page.locator('.ProseMirror > p').first().click();

  // The circuit editor (v0.2 step 3), opened from the block's toolbar: its
  // bar, the gate list (one Tab stop, the arrow keys move in it), the grid
  // and Done; then with a gate selected, its settings.
  {
    await page.locator('.b-circuit .fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
    await page.waitForSelector('.ce-dock .ce-grid');
    const inGrid = await page.evaluate(() => document.activeElement?.classList.contains('ce-grid') ?? false);
    await blur();
    await pass('the circuit editor');
    await page.locator('.ce-gates .ce-chip[tabindex="0"]').focus();
    const moved: string[] = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'End', 'Home']) {
      await page.keyboard.press(key);
      moved.push(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.gate ?? ''));
    }
    const stops = await page.locator('.ce-gates [tabindex="0"]').count();
    console.log(`circuit editor: keys in the grid on opening ${inGrid}; gate list by arrow keys: ${moved.join(' ')}; Tab stops in it: ${stops}`);
    if (!inGrid || moved.join(' ') !== 'x y z y barrier h' || stops !== 1) failures++;
    await page.locator('.ce-grid').focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    const toSetting = await page.evaluate(() => document.activeElement?.closest('.ce-gate-set') !== null && document.activeElement?.tagName === 'SELECT');
    await blur();
    await pass('the circuit editor, a gate selected');
    // v0.3 step 2: under 1100 wide, the gate and the outcomes are two tabs.
    await page.setViewportSize({ width: 1000, height: 956 });
    await page.waitForSelector('.ce-tabs');
    await blur();
    await pass('the circuit editor at 1000 wide, its Gate and Outcomes tabs');
    await page.setViewportSize({ width: 1470, height: 956 });
    await page.waitForTimeout(200);
    await page.locator('.ce-grid').focus();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    const closed = await page.evaluate(() => !document.querySelector('.ce-dock') && document.activeElement?.classList.contains('ProseMirror'));
    console.log(`circuit editor: ↩ on a gate to its first setting ${toSetting}; Esc, Esc closes it and back to the document ${closed}`);
    if (!toSetting || !closed) failures++;
  }
  await page.locator('.ProseMirror > p').first().click();

  // Three panes: the insert list, the right pane's tabs, the zoom and the
  // pages; then the Selected block tab.
  await page.getByRole('radio', { name: 'Panes' }).click();
  await page.waitForSelector('canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 });
  await blur();
  await pass('three panes, PDF tab');
  await page.getByRole('tab', { name: 'Selected block' }).click();
  await blur();
  await pass('three panes, Selected block tab');
  await page.locator('.b-circuit .fig-picture').click();
  await page.waitForSelector('.inspector .codebox.qasm');
  await blur();
  await pass('three panes, a circuit in the Selected block');
  await page.locator('.inspector').getByRole('button', { name: 'Edit circuit' }).click();
  await page.waitForSelector('.ce-dock .ce-grid');
  await blur();
  await pass('three panes, the circuit editor open');
  await page.locator('.ce-dock').getByRole('button', { name: 'Done' }).click();
  await page.getByRole('tab', { name: 'PDF' }).click();
  await page.getByRole('radio', { name: 'Page' }).click();

  // Two columns: a figure's settings with Full width; a figure changed by
  // hand, with its offer's two buttons.
  const circuits = readFileSync(new URL('../tests/fixtures/circuits.tex', import.meta.url), 'utf8');
  await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('circuits.tex', t), circuits);
  await page.waitForSelector('.hand-edit');
  await page.locator('.b-circuit canvas[data-rendered="yes"]').first().waitFor({ timeout: 30000 });
  await page.locator('.b-circuit .fig-picture').first().click();
  await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
  await page.waitForSelector('.circuit-settings input[name=wide]');
  await blur();
  await pass('two columns: a figure’s settings, and a figure changed by hand');

  // v0.3 step 2: a histogram selected with its Settings open, in a file
  // where one is out of date (its note has Run again) and two were edited by
  // hand; then a histogram in Three panes' Selected block.
  const histograms = readFileSync(new URL('../tests/fixtures/histograms.tex', import.meta.url), 'utf8').replace('(00,0) (01,0) (10,0) (11,1000)}', '(00,0) (01,12) (10,0) (11,988)}');
  await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('histograms.tex', t), histograms);
  await page.waitForSelector('.stale-note', { timeout: 15000 });
  await page.locator('.b-histogram canvas[data-rendered="yes"]').nth(1).waitFor({ timeout: 30000 });
  await page.locator('.b-histogram .fig-picture').nth(1).click();
  await page.getByRole('toolbar', { name: 'Histogram block' }).getByRole('button', { name: 'Settings' }).click();
  await page.waitForSelector('.circuit-settings select[name=bars]');
  await blur();
  await pass('a histogram selected, its settings open; one out of date; two changed by hand');
  // Without the raw blocks at the file's end: Tab into one selects it, and
  // the Selected block pane shows that block instead.
  const head = histograms.slice(0, histograms.indexOf('% begin histogram fig:grover-3q-tall')) + '\\end{document}\n';
  await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('histograms.tex', t), head);
  await page.locator('.b-histogram canvas[data-rendered="yes"]').nth(1).waitFor({ timeout: 30000 });
  await page.getByRole('radio', { name: 'Panes' }).click();
  await page.getByRole('tab', { name: 'Selected block' }).click();
  await page.locator('.b-histogram .fig-picture').nth(1).click();
  await page.waitForSelector('.inspector .counts-table');
  await blur();
  await pass('three panes, a histogram in the Selected block');
  await page.getByRole('tab', { name: 'PDF' }).click();
  await page.getByRole('radio', { name: 'Page' }).click();

  // v0.3 step 3: an image figure selected, its Settings open (Label,
  // Placement, Full width, the slider); then in Three panes. The test file
  // is opened where it is, so its images are drawn (the page never writes it).
  {
    const at = fileURLToPath(new URL('../tests/fixtures/images.tex', import.meta.url));
    await page.evaluate(([p, t]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      q.fake.put(p, t);
      return q.open(p);
    }, [at, readFileSync(at, 'utf8')]);
    await page.locator('.b-image img[data-rendered="yes"]').first().waitFor({ timeout: 30000 });
    await page.locator('.b-image .fig-picture').first().click();
    await page.getByRole('toolbar', { name: 'Image block' }).getByRole('button', { name: 'Settings' }).click();
    await page.waitForSelector('.circuit-settings input[name=width]');
    await blur();
    await pass('an image figure selected, its settings open');
    // Without the raw figures at the end, as for the histogram above.
    const text = readFileSync(at, 'utf8');
    const head = text.slice(0, text.indexOf('These stay raw LaTeX')) + '\\end{document}\n';
    await page.evaluate(([p, t]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      q.fake.put(p, t);
      return q.open(p);
    }, [at, head]);
    await page.locator('.b-image img[data-rendered="yes"]').first().waitFor({ timeout: 30000 });
    await page.getByRole('radio', { name: 'Panes' }).click();
    await page.getByRole('tab', { name: 'Selected block' }).click();
    await page.locator('.b-image .fig-picture').nth(1).click();
    await page.waitForSelector('.inspector input[name=width]');
    await blur();
    await pass('three panes, an image figure in the Selected block');
    await page.getByRole('tab', { name: 'PDF' }).click();
    await page.getByRole('radio', { name: 'Page' }).click();
  }

  // v0.5 step 4: a table. Esc in a cell selects it whole, so Tab goes on to
  // its toolbar (Row, Column, the alignment, Lines, Settings) and the
  // settings once opened; its menus open with ↓ on their button, take the
  // arrow keys and give the focus back with Esc. In a cell Tab goes to the
  // next cell (checked in test:editor).
  {
    const tables = readFileSync(new URL('../tests/fixtures/tables.tex', import.meta.url), 'utf8');
    await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('tables.tex', t), tables);
    await page.waitForSelector('.b-table');
    await page.locator('.b-table td').nth(4).click();
    await page.keyboard.press('Escape');
    await page.getByRole('toolbar', { name: 'Table block' }).getByRole('button', { name: 'Settings' }).click();
    await page.waitForSelector('.circuit-settings input[name=label]');
    // The raw blocks change from their LaTeX to what prints once compiled.
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLElement>('.b-raw .codebox')].every((b) => b.hidden), undefined, { timeout: 20000 });
    await blur();
    await pass('a table selected, its settings open');
    // The walk ends past the table, so it is clicked again.
    await page.locator('.b-table td').nth(4).click();
    const row = page.getByRole('toolbar', { name: 'Table block' }).getByRole('button', { name: 'Row', exact: true });
    await row.focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForSelector('.insert-menu');
    const item = () => page.evaluate(() => document.activeElement?.textContent ?? '');
    const onFirst = (await item()) === 'Insert row above';
    await page.keyboard.press('ArrowDown');
    const moved = (await item()) === 'Insert row below';
    await page.keyboard.press('Escape');
    const menuBack = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Row' && !document.querySelector('.insert-menu'));
    console.log(`a table's Row menu: opens on its first item ${onFirst}, ↓ to the next ${moved}, Esc back to the button ${menuBack}`);
    if (!onFirst || !moved || !menuBack) failures++;
  }

  // A file with errors: the toolbar's count is a button; its list takes the
  // keyboard, and Esc gives the focus back.
  const errors = readFileSync(new URL('../tests/fixtures/errors.tex', import.meta.url), 'utf8');
  await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('errors.tex', t), errors);
  await page.waitForSelector('.block-error', { timeout: 15000 });
  await blur();
  await pass('a file with errors');
  await page.locator('.titlebar .compile-state').focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.error-list');
  const first = await page.evaluate(() => document.activeElement?.classList.contains('error-item') ?? false);
  await page.keyboard.press('Tab');
  const second = await page.evaluate(() => [...document.querySelectorAll('.error-item')].indexOf(document.activeElement!) === 1);
  await page.keyboard.press('Escape');
  const back = await page.evaluate(() => document.activeElement?.classList.contains('compile-state') ?? false);
  console.log(`error list: first item focused ${first}, Tab to the next ${second}, Esc back to the button ${back}`);
  if (!first || !second || !back) failures++;

  // The toolbar's |ψ⟩ menu: Return on its button opens it with the keyboard
  // on Ket; the arrow keys move through it; Esc closes it and gives the focus
  // back to the button.
  await page.getByRole('button', { name: 'Kets, states and gates' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.ket-menu');
  const name = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  const onKet = (await name()).startsWith('Ket:');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  const moved = (await name()) === 'Ket 1';
  await page.keyboard.press('Escape');
  const ketBack = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Kets, states and gates' && !document.querySelector('.ket-menu'));
  console.log(`|ψ⟩ menu: opens on Ket ${onKet}, arrows to Ket 1 ${moved}, Esc back to the button ${ketBack}`);
  if (!onKet || !moved || !ketBack) failures++;

  // A problem notice at the bottom (it stays until closed): its × takes the
  // keyboard.
  await page.evaluate(() =>
    (window as unknown as { qutexEditor: { storage: { qutex: { note: (t: string, p: boolean) => void } } } }).qutexEditor.storage.qutex.note(
      'Couldn’t read the pasted OpenQASM. A check’s own notice.',
      true,
    ),
  );
  await page.waitForSelector('.notice.problem');
  await blur();
  await pass('a notice at the bottom');

  // The Settings window (step 5).
  await page.goto('http://localhost:1422/?window=settings');
  await page.waitForSelector('.settings-window input:checked');
  await pass('the Settings window');
  // Its layout choices are one group: Tab reaches the chosen one, the arrow
  // keys choose the others, each with its ring.
  await page.locator('input[name=layout]:checked').focus();
  const chosen: string[] = [];
  for (let i = 0; i < 3; i++) {
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLInputElement;
      const s = getComputedStyle(el);
      return { value: el.checked ? el.value : '', ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 };
    });
    chosen.push(r.value);
    if (!r.ring) {
      failures++;
      console.log(`  Settings radio without its ring: ${r.value}`);
    }
    await page.keyboard.press('ArrowDown');
  }
  console.log(`Settings by arrow keys: ${chosen.join(', ')}`);
  if (new Set(chosen).size !== 3 || chosen.includes('')) failures++;
  // Its tabs (his pick of 2026-12-08): ← → and Home, End go from tab to tab
  // and show each pane, the tab focused with its ring and the window's title
  // the pane's name; then Tab through the TeX and Python panes.
  await page.locator('.settings-tab[aria-selected="true"]').focus();
  const tabs: string[] = [];
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'End', 'Home', 'ArrowLeft']) {
    await page.keyboard.press(key);
    const r = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const s = getComputedStyle(el);
      return { tab: el.getAttribute('aria-selected') === 'true' ? el.innerText : '', ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0, title: document.title };
    });
    tabs.push(r.tab);
    if (!r.ring || r.tab !== r.title) {
      failures++;
      console.log(`  Settings tab after ${key}: ${JSON.stringify(r)}`);
    }
  }
  console.log(`Settings tabs by arrow keys: ${tabs.join(', ')}`);
  if (tabs.join() !== 'TeX,Python,Sync,Sync,General,Sync') failures++;
  await page.goto('http://localhost:1422/?window=settings&pane=tex');
  await page.waitForSelector('.settings-window input[name="tex"]:checked, .settings-window .tex-line');
  await pass('the Settings window, TeX');
  await page.goto('http://localhost:1422/?window=settings&pane=python');
  await page.waitForFunction(() => !document.querySelector('.python-line')?.textContent?.startsWith('Looking'), null, { timeout: 30000 });
  await pass('the Settings window, Python');
  await page.goto('http://localhost:1422/?window=settings&pane=sync');
  await page.waitForSelector('.settings-window label.field input');
  await page.waitForTimeout(300); // its settings, from the dev server
  await pass('the Settings window, Sync');

  console.log(`problems: ${failures}`);
} finally {
  await browser.close();
  await server.close();
}
process.exitCode = failures ? 1 : 0;
