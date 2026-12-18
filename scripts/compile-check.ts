// Compiling in the real window, in Playwright's WebKit (the engine Tauri uses
// on a Mac), with the installed TeX run by the dev server (scripts/dev-
// compile.ts) and files held in memory (src/file/fake.ts): the PDF drawn,
// errors on their blocks, the last good PDF kept, when compiles start, ⌘↩,
// the PDF put next to the .tex only once its text is saved, Page and Three
// panes, and Page's PDF window; then QuTeX's own TeX, Tectonic (v0.4 step
// 2), with and without the internet. Needs TeX and npm run tectonic; starts
// its own Vite server.
//
//   node scripts/compile-check.ts

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';
import type { CompileStatus } from '../src/compile/compiler.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1425, strictPort: true } });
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

type Q = Required<DevHooks>['qutex'];
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;

type Status = Pick<CompileStatus, 'running' | 'upToDate' | 'failure' | 'seconds' | 'placeProblem'> & { errors: number; serial: number | null };
const status = (page: Page) =>
  inPage(page, (q) => {
    const s = q.compiler().getStatus();
    return { running: s.running, upToDate: s.upToDate, failure: s.failure, seconds: s.seconds, placeProblem: s.placeProblem, errors: s.errors.length, serial: s.pdf?.serial ?? null };
  }, null) as Promise<Status>;

// Waits for a compile that has finished with the text shown now.
async function compiled(page: Page, limit = 20000): Promise<Status> {
  await page.waitForFunction(
    () => {
      const s = (window as unknown as Required<DevHooks>).qutex.compiler().getStatus();
      return s.upToDate && !s.running;
    },
    null,
    { timeout: limit, polling: 50 },
  );
  return status(page);
}

const toolbarState = (page: Page) => page.locator('.titlebar .compile-state').innerText();
const drawnPages = (page: Page) => page.locator('canvas.pdf-page[data-rendered="yes"]').count();

async function open(page: Page, file: string, text: string) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 });
  return `/sample/${file}`;
}

// Sets a raw LaTeX block's text, as typing in it would.
const setRaw = (page: Page, index: number, latex: string) =>
  page.evaluate(
    ([i, l]) => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      const found: number[] = [];
      ed.state.doc.forEach((node, pos) => void (node.type.name === 'raw' && found.push(pos)));
      const pos = found[i];
      const node = ed.state.doc.nodeAt(pos)!;
      ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, latex: l }));
    },
    [index, latex] as const,
  );

const SMALL = `\\documentclass{article}
\\begin{document}

First paragraph.

\\begin{center}
Centered.
\\end{center}

Last paragraph.

\\end{document}
`;

try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  page.on('pageerror', (e) => check('no errors in the page', false, String(e)));
  await page.goto('http://localhost:1425/');
  await page.waitForFunction(() => 'qutex' in window);
  // The app starts at the home screen (step 5): nothing compiles until a
  // document opens.
  check('nothing compiles at the home screen', (await page.locator('.home').count()) === 1 && (await page.locator('.compile-state').count()) === 0);
  await inPage(page, (q) => q.showSample(), null);
  await page.waitForSelector('.ProseMirror');

  // ---- The sample ----------------------------------------------------------
  {
    const s = await compiled(page);
    await page.waitForFunction(() => /\d+ pages?/.test(document.querySelector('.statusbar')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {});
    check('the sample compiles when it opens', s.errors === 0 && s.serial !== null && s.failure === null, JSON.stringify(s));
    check('the toolbar says the PDF is up to date', (await toolbarState(page)) === 'PDF up to date', await toolbarState(page));
    const bar = await page.locator('.statusbar').innerText();
    check('the status bar names TeX, the compile time and the pages', /pdfLaTeX, TeX Live \d{4}/.test(bar) && /Last compile \d+(\.\d)? s/.test(bar) && /\d+ pages?/.test(bar), bar);
    check('the sample has no file, so no PDF is put anywhere', (await inPage(page, (q) => q.fake.placed.length, null)) === 0);

    // Page to Three panes and back: the same editor, the same selection.
    await page.locator('.ProseMirror').evaluate((el) => void (el.dataset.check = 'kept'));
    await page.locator('.ProseMirror p').first().click();
    const before = await page.evaluate(() => (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection.toJSON());
    await page.getByRole('radio', { name: 'Panes' }).click();
    await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 10000 });
    check('Three panes draws the PDF in the right pane', (await drawnPages(page)) >= 1);
    const header = await page.locator('.pdfpane .pane-h').innerText();
    check('the PDF pane names the PDF and the page shown', /grover-sample\.pdf/.test(header) && /Page 1 of \d+/.test(header), header);
    await page.getByRole('radio', { name: 'Page' }).click();
    await page.waitForSelector('.sheet');
    const kept = await page.locator('.ProseMirror').evaluate((el) => el.dataset.check);
    const after = await page.evaluate(() => (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection.toJSON());
    check('the toggle keeps the editor and the selection', kept === 'kept' && JSON.stringify(before) === JSON.stringify(after), `${kept} ${JSON.stringify(before)} ${JSON.stringify(after)}`);
  }

  // ---- Errors on their blocks ----------------------------------------------
  {
    await open(page, 'errors.tex', load('errors.tex'));
    const s = await compiled(page);
    check('errors.tex: four errors', s.errors === 4, JSON.stringify(s));
    check('errors.tex: no PDF yet', s.serial === null);
    check('each error is on its block', (await page.locator('.ProseMirror .has-error').count()) === 4 && (await page.locator('.ProseMirror .block-error').count()) === 4);
    const kinds = await page.locator('.ProseMirror .has-error').evaluateAll((els) => els.map((e) => [...e.classList].find((c) => c.startsWith('b-'))));
    check('on a paragraph, an equation, a list and raw LaTeX', JSON.stringify(kinds) === JSON.stringify(['b-p', 'b-eqblock', 'b-list', 'b-raw']), JSON.stringify(kinds));
    const note = await page.locator('.ProseMirror .block-error').first().innerText();
    check('the note gives the message, the command and the line', /Undefined control sequence: \\Oracle/.test(note) && /line 19/.test(note), note);
    check('the toolbar counts them', (await toolbarState(page)) === '4 errors', await toolbarState(page));

    await page.locator('.titlebar .compile-state').click();
    const items = page.locator('.error-list .error-item');
    check('the toolbar lists them', (await items.count()) === 4);
    const where = await items.nth(1).locator('.err-where').innerText();
    check('each with where it is', where === 'Equation, line 23', where);
    await items.nth(2).click();
    const selected = await page.evaluate(() => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      return ed.state.selection.$from.node(1)?.type.name ?? null;
    });
    check('picking one selects its block', selected === 'list', String(selected));
    check('and closes the list', (await page.locator('.error-list').count()) === 0);
    // Each pick goes to its own block at once (it went to the one before).
    await page.setViewportSize({ width: 1470, height: 420 });
    for (const i of [3, 0]) {
      await page.locator('.titlebar .compile-state').click();
      await items.nth(i).click();
      await page.waitForTimeout(250);
      const there = await page.locator('.ProseMirror .has-error').nth(i).evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.bottom > 40 && r.top < innerHeight - 30;
      });
      check(`picking error ${i + 1} scrolls to its block`, there);
    }
    await page.setViewportSize({ width: 1470, height: 956 });
    await page.locator('.titlebar .compile-state').click();
    for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
    check('Tab out of the list closes it', (await page.locator('.error-list').count()) === 0);
    await page.getByRole('radio', { name: 'Panes' }).click();
    const empty = await page.locator('.pdfpane .pdf-note').innerText();
    check('the PDF pane says why there is no PDF', empty === 'The PDF appears once TeX’s errors are fixed.', empty);
    await page.getByRole('radio', { name: 'Page' }).click();
  }

  // ---- An error in the preamble ----------------------------------------------
  {
    await open(page, 'preamble.tex', '\\documentclass{article}\n\\usepackage{amsmath}\n\\nosuchthing\n\\begin{document}\n\nText.\n\n\\end{document}\n');
    const s = await compiled(page);
    check('a wrong command in the preamble is an error', s.errors === 1, JSON.stringify(s));
    await page.locator('.titlebar .compile-state').click();
    await page.locator('.error-list .error-item').first().click();
    await page.waitForSelector('.doc-panel .cm-focused', { timeout: 3000 }).catch(() => {});
    const line = await page.evaluate(() => getSelection()?.toString() ?? '');
    check('picking it opens the Document panel at its line', line.trim() === '\\nosuchthing', JSON.stringify(line));
    const note = await page.locator('.doc-panel .block-error').innerText().catch(() => '');
    check('with TeX’s message under the preamble', /Undefined control sequence/.test(note) && /line 3/.test(note), note);
    await page.keyboard.press('Escape');
  }

  // ---- The last good PDF, timing, ⌘↩, placing ---------------------------------
  {
    const path = await open(page, 'small.tex', SMALL);
    const good = await compiled(page);
    check('a clean file compiles', good.errors === 0 && good.serial !== null, JSON.stringify(good));
    await page.waitForFunction((p) => (window as unknown as Required<DevHooks>).qutex.fake.placed.some((x) => x.tex === p), path, { timeout: 3000 }).catch(() => {});
    check('its PDF is put next to it, as its text is saved', await inPage(page, (q, p: string) => q.fake.placed.some((x) => x.tex === p), path));
    await page.getByRole('radio', { name: 'Panes' }).click();
    await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 10000 });

    // An error: the PDF made before stays.
    const edited = Date.now();
    await setRaw(page, 0, '\\begin{center}\nCentered \\nosuch.\n\\end{center}');
    await page.waitForFunction(() => (window as unknown as Required<DevHooks>).qutex.compiler().getStatus().running, null, { timeout: 5000, polling: 20 });
    const waited = Date.now() - edited;
    check('a compile starts about a second after typing stops', waited >= 900 && waited < 1800, `${waited} ms`);
    const bad = await compiled(page);
    check('the error is found', bad.errors === 1);
    check('and the last good PDF stays', bad.serial === good.serial && (await drawnPages(page)) >= 1);
    check('on the raw LaTeX block', (await page.locator('.ProseMirror .b-raw.has-error').count()) === 1);

    // Fixed: a new PDF, and the error goes.
    await setRaw(page, 0, '\\begin{center}\nCentered again.\n\\end{center}');
    const fixed = await compiled(page);
    check('fixing it makes a new PDF', fixed.errors === 0 && fixed.serial !== null && fixed.serial !== good.serial, JSON.stringify(fixed));
    check('and the note goes', (await page.locator('.ProseMirror .block-error').count()) === 0);

    // ⌘↩ compiles at once, even with nothing changed.
    await page.locator('.ProseMirror p').first().click();
    const pressed = Date.now();
    await page.keyboard.press('Meta+Enter');
    await page.waitForFunction(() => (window as unknown as Required<DevHooks>).qutex.compiler().getStatus().running, null, { timeout: 2000, polling: 20 });
    check('⌘↩ compiles at once', Date.now() - pressed < 500, `${Date.now() - pressed} ms`);
    const again = await compiled(page);
    check('and makes a new PDF', again.serial !== fixed.serial);

    // Typing during a compile: one more compile, once it ends.
    const started: number[] = [];
    await page.exposeFunction('noteRun', (t: number) => void started.push(t));
    await page.evaluate(() => {
      const c = (window as unknown as Required<DevHooks>).qutex.compiler();
      let was = false;
      c.subscribe(() => {
        const r = c.getStatus().running;
        if (r && !was) (window as unknown as { noteRun: (t: number) => void }).noteRun(Date.now());
        was = r;
      });
    });
    await page.keyboard.press('Meta+Enter');
    await page.waitForFunction(() => (window as unknown as Required<DevHooks>).qutex.compiler().getStatus().running, null, { timeout: 2000, polling: 20 });
    await page.keyboard.type(' More.');
    await page.keyboard.press('Meta+Enter');
    await compiled(page);
    await page.waitForTimeout(1500);
    check('one compile at a time: a second asked for during one runs after it', started.length === 2, `${started.length} compiles`);

    // With autosave off, the PDF waits for ⌘S.
    await inPage(page, (q) => q.setAutosave(false), null);
    const placedBefore = await inPage(page, (q) => q.fake.placed.length, null);
    await page.keyboard.type(' Unsaved.');
    await page.keyboard.press('Meta+Enter');
    await compiled(page);
    await page.waitForTimeout(300);
    check('a PDF of unsaved text is not put next to the file', (await inPage(page, (q) => q.fake.placed.length, null)) === placedBefore);
    await inPage(page, (q) => q.session().save(), null);
    await page.waitForTimeout(300);
    check('until the text is saved', (await inPage(page, (q) => q.fake.placed.length, null)) === placedBefore + 1);
    await inPage(page, (q) => q.setAutosave(true), null);
    await page.getByRole('radio', { name: 'Page' }).click();
  }

  // ---- Page's PDF window -----------------------------------------------------
  {
    const [popup] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: 'Open PDF' }).click()]);
    await popup.waitForSelector('canvas.pdf-page[data-rendered="yes"]', { timeout: 10000 });
    check('Open PDF shows the PDF in its own window', (await drawnPages(popup)) >= 1);
    check('named for the file', (await popup.title()) === 'small.pdf', await popup.title());
    // A new PDF reaches it.
    const marked = await popup.locator('canvas.pdf-page').first().evaluate((c) => void (c.dataset.old = 'yes'));
    void marked;
    await setRaw(page, 0, '\\begin{center}\nCentered once more.\n\\end{center}');
    await compiled(page);
    await popup.waitForFunction(() => document.querySelector('canvas.pdf-page:not([data-old])[data-rendered="yes"]'), null, { timeout: 10000 }).catch(() => {});
    check('a new PDF replaces the one in the PDF window', (await popup.locator('canvas.pdf-page:not([data-old])').count()) >= 1);
    // Another file: the window follows.
    await open(page, 'errors.tex', load('errors.tex'));
    await compiled(page);
    await popup.waitForFunction(() => document.title === 'errors.pdf', null, { timeout: 5000 }).catch(() => {});
    check('the PDF window follows the file shown', (await popup.title()) === 'errors.pdf', await popup.title());
    const note = await popup.locator('.pdf-note').innerText().catch(() => '');
    check('and says why there is no PDF', note === 'The PDF appears once TeX’s errors are fixed.', note);
    await popup.close();
  }

  // ---- QuTeX's own TeX, Tectonic (v0.4 step 2) -------------------------------
  // Picked in Settings; the dev server runs it on the cache that lasts
  // (fetched once, by npm run test:tex or the first time here), or on a
  // fresh one with no internet.
  {
    const texTest = (r: object) => fetch('http://localhost:1425/__qutex/tex-test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
    const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
    await context.addInitScript(() => localStorage.setItem('qutex-tex', 'tectonic'));
    const own = await context.newPage();
    own.on('pageerror', (e) => check('no errors in the page', false, String(e)));
    await texTest({});
    await own.goto('http://localhost:1425/');
    await own.waitForFunction(() => 'qutex' in window);
    await inPage(own, (q) => q.showSample(), null);
    const s = await compiled(own, 180000);
    check('Tectonic compiles the sample, its circuit drawn with quantikz2', s.errors === 0 && s.serial !== null && s.failure === null, JSON.stringify(s));
    const bar = await own.locator('.statusbar').innerText();
    check('the status bar names XeLaTeX from Tectonic', /XeLaTeX, Tectonic 0\.17\.0/.test(bar), bar);

    await open(own, 'errors.tex', load('errors.tex'));
    const e = await compiled(own, 60000);
    const kinds = await own.locator('.ProseMirror .has-error').evaluateAll((els) => els.map((x) => [...x.classList].find((c) => c.startsWith('b-'))));
    check('Tectonic: errors.tex’s four errors on their blocks, as with pdfLaTeX', e.errors === 4 && JSON.stringify(kinds) === JSON.stringify(['b-p', 'b-eqblock', 'b-list', 'b-raw']), `${JSON.stringify(e)} ${JSON.stringify(kinds)}`);
    const note = await own.locator('.ProseMirror .block-error').first().innerText();
    check('with the message, the command and the line', /Undefined control sequence: \\Oracle/.test(note) && /line 19/.test(note), note);

    // Its first compile with no internet.
    await texTest({ fresh: true, offline: true });
    await own.reload();
    await own.waitForFunction(() => 'qutex' in window);
    await inPage(own, (q) => q.showSample(), null);
    await own.waitForFunction(() => {
      const st = (window as unknown as Required<DevHooks>).qutex.compiler().getStatus();
      return !st.running && st.notFetched !== null;
    }, null, { timeout: 60000, polling: 50 }).catch(() => {});
    const off = await status(own);
    const state = await toolbarState(own).catch(() => '');
    check('with no internet the first time, it says so, with no TeX errors', off.errors === 0 && /needs the internet once/.test(off.failure ?? ''), JSON.stringify(off));
    check('and the toolbar says it couldn’t get TeX files', state === 'Couldn’t get TeX files', state);
    await texTest({});
    await context.close();

    // At 1470 the sample's toolbar has room for “Downloading…” with its other
    // words (100 px), so a first download takes no step. The first download
    // is played by telling the page its TeX has no files yet.
    const steps = await browser.newContext({ viewport: { width: 1470, height: 956 } });
    await steps.addInitScript(() => localStorage.setItem('qutex-tex', 'tectonic'));
    const p = await steps.newPage();
    await p.route(/\/__qutex\/info/, (r) => r.fulfill({ json: { found: true, distribution: 'Tectonic 0.17.0', engine: 'tectonic', ready: false, installed: null, choice: 'tectonic', own: true } }));
    await p.goto('http://localhost:1425/');
    await p.waitForFunction(() => 'qutex' in window);
    await p.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as { seenSteps: string[] }).seenSteps = seen;
      new MutationObserver(() => {
        const h = document.querySelector('header.titlebar');
        const now = h && `${h.className} | ${h.querySelector('.compile-state .lbl')?.textContent ?? ''}`;
        if (now && seen.at(-1) !== now) seen.push(now);
      }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'], childList: true, characterData: true });
    });
    const seenSteps = () => p.evaluate(() => (window as unknown as { seenSteps: string[] }).seenSteps.splice(0));
    await inPage(p, (q) => q.showSample(), null);
    await compiled(p, 60000);
    await p.waitForTimeout(300);
    const first = await seenSteps();
    check('“Downloading…” fits in the sample’s toolbar at 1470, with no step', first.some((x) => x.endsWith('| Downloading…')) && first.every((x) => x.startsWith('titlebar tight |')), JSON.stringify(first));

    // A wider state that rarely shows, “Couldn’t compile”, does take a step;
    // once its words go, the step comes back (it stayed down before the fix).
    await p.route(/\/__qutex\/compile$/, (r) =>
      r.fulfill({ json: { exit: 1, timed_out: false, log: '', output: 'TeX stopped.', pdf: null, source: '/build/grover-sample.tex', seconds: 0.1, bbl: null, engine: 'tectonic', diagnostics: '', not_fetched: null, fetched: 0 } }),
    );
    await inPage(p, (q) => q.compiler().compileNow(), null);
    await p.waitForFunction(() => document.querySelector('.titlebar .compile-state .lbl')?.textContent === 'Couldn’t compile', null, { timeout: 10000 }).catch(() => {});
    await p.waitForTimeout(300);
    await p.unroute(/\/__qutex\/compile$/);
    await inPage(p, (q) => q.compiler().compileNow(), null);
    await compiled(p, 60000);
    await p.waitForTimeout(300);
    const second = await seenSteps();
    const last = await p.locator('header.titlebar').getAttribute('class');
    check('a step taken for “Couldn’t compile” comes back after it', second.some((x) => x.includes('tight-2') && x.endsWith('| Couldn’t compile')) && last === 'titlebar tight', `${JSON.stringify(second)} → ${last}`);
    await steps.close();
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
