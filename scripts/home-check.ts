// Step 5 in the real editor, in Playwright's WebKit, on the disk and dialogs
// the page holds in memory (src/file/fake.ts): the home screen, a new
// document from a template, Recent and the samples, the Home button (a
// window for each document since v0.4 step 4: npm run test:windows checks
// the rest of that), the Document panel
// (its fields, its code box, undo), the \usepackage lines added for a block,
// the title block opening the panel, and Settings' "Layout for documents"
// and Autosave.
// Starts its own Vite server.
//
//   node scripts/home-check.ts

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1426, strictPort: true } });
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
const onDisk = (page: Page, path: string) => inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? null, path);
const answer = (page: Page, ...answers: string[]) => inPage(page, (q, a: string[]) => void q.fake.answers.push(...a), answers);
const asked = (page: Page) => inPage(page, (q) => q.fake.asked.splice(0), null);
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
// The preamble as it would be saved now.
const preamble = async (page: Page) => {
  const t = await tex(page);
  return t.slice(0, t.indexOf('\\begin{document}') + '\\begin{document}'.length);
};
const titleShown = (page: Page) => page.locator('.b-title-view .t').innerText();
const recentNames = (page: Page) => page.locator('.recent .r-name').allInnerTexts();
const layoutShown = (page: Page) => page.evaluate(() => (document.querySelector('.app.layout-panes') ? 'panes' : 'page'));

async function untilOnDisk(page: Page, path: string, test: (t: string | null) => boolean, limit = 3000) {
  const start = Date.now();
  while (Date.now() - start < limit) {
    if (test(await onDisk(page, path))) return true;
    await page.waitForTimeout(25);
  }
  return false;
}

async function home(page: Page) {
  await inPage(page, (q) => q.home(), null);
  await page.waitForSelector('.home');
  await page.waitForTimeout(150);
}

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1426/');
  await page.waitForFunction(() => 'qutex' in window);

  // ---- The home screen at start ---------------------------------------------
  await page.waitForFunction(() => document.querySelectorAll('.home .tpl-canvas canvas[data-rendered="yes"]').length === 5, null, { timeout: 10000 }).catch(() => {});
  check('the app starts at the home screen', (await page.locator('.home').count()) === 1 && (await page.locator('.ProseMirror').count()) === 0);
  check('all five template tiles show their compiled first page', (await page.locator('.tpl-canvas canvas[data-rendered="yes"]').count()) === 5);
  check('Recent starts with the two samples', JSON.stringify(await recentNames(page)) === '["grover-sample.tex","homework-sample.tex"]', String(await recentNames(page)));
  check('the window is named QuTeX', (await page.title()) === 'QuTeX', await page.title());
  {
    const [settings] = await Promise.all([context.waitForEvent('page'), page.getByRole('button', { name: 'Settings' }).click()]);
    check('the home screen’s Settings button opens Settings', settings.url().endsWith('/?window=settings'));
    await settings.close();
  }

  // ---- A new document from the Paper template -------------------------------
  {
    const path = '/Users/sample/Documents/harmony.tex';
    await answer(page, path);
    await page.getByRole('button', { name: /^Paper/ }).click();
    await page.waitForSelector('.doc-panel');
    check('picking Paper asks for a name and a place', JSON.stringify(await asked(page)) === '["Save paper.tex"]');
    check('the template is written there', (await onDisk(page, path)) === fixture('template-paper.tex'));
    check('the new document opens, named for its file', (await page.locator('.titlebar .docname').innerText()).includes('harmony.tex'));
    const focused = await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.getAttribute('aria-label'));
    check('the Document panel opens at the title, ready to type over', focused === 'Title' && (await page.evaluate(() => getSelection()?.toString() ?? '')) !== null, String(focused));
    await page.keyboard.type('Harmony from Grover’s search');
    await page.waitForTimeout(100);
    check('the title block redraws as the field changes', (await titleShown(page)) === 'Harmony from Grover’s search', await titleShown(page));
    check(
      'the change is saved into \\title{}',
      await untilOnDisk(page, path, (t) => t === fixture('template-paper.tex').replace('\\title{[Title]}', '\\title{Harmony from Grover’s search}')),
    );
    // The code box: the fields' lines left out, the rest editable.
    const code = await page.locator('.doc-panel .cm-content').innerText();
    check('the code box shows the class and packages, not the fields', code.includes('\\documentclass[11pt]{article}') && !code.includes('\\title') && !code.includes('\\begin{document}'), code);
    await page.locator('.doc-panel .cm-content').click();
    await page.keyboard.press('Meta+ArrowUp');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('\\usepackage{xcolor}');
    check(
      'a line typed in the code box goes into the preamble',
      await untilOnDisk(page, path, (t) => t?.includes('\\usepackage{amsmath}\n\\usepackage{xcolor}\n\n\\title{Harmony') ?? false),
      (await onDisk(page, path)) ?? '',
    );
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(100);
    check('⌘Z in the code box takes it back', !(await preamble(page)).includes('xcolor'), await preamble(page));
    await page.keyboard.press('Meta+Shift+KeyZ');
    await page.waitForTimeout(100);
    check('and ⇧⌘Z puts it back', (await preamble(page)).includes('\\usepackage{amsmath}\n\\usepackage{xcolor}\n'), await preamble(page));
    // One author with no affiliation or email is one field, Author (his pick
    // of 2026-12-08), with Add author and Affiliation and email under it.
    check(
      'one author with nothing else: one Author field, and the two buttons',
      (await page.getByRole('textbox', { name: 'Author', exact: true }).count()) === 1 &&
        (await page.getByRole('textbox', { name: 'Author 1, name' }).count()) === 0 &&
        (await page.getByRole('button', { name: 'Add author' }).count()) === 1 &&
        (await page.getByRole('button', { name: 'Affiliation and email' }).count()) === 1,
    );
    // A field that would break the command stays out of the preamble.
    await page.getByRole('textbox', { name: 'Author', exact: true }).fill('100% sure');
    await page.waitForTimeout(100);
    check('a % in a field is explained, not written', (await page.locator('.dp-problem').innerText()).includes('\\%') && (await preamble(page)).includes('\\author{[Author]}'));
    await page.getByRole('textbox', { name: 'Author', exact: true }).fill('100\\% sure');
    await page.waitForTimeout(100);
    check('written once it is \\%', (await preamble(page)).includes('\\author{100\\% sure}') && (await page.locator('.dp-problem').count()) === 0);
    // A backslash typed at the end would turn the closing brace into a printed
    // one, and the field would drop out of the panel (his report of 2026-12-05).
    const author = page.getByRole('textbox', { name: 'Author', exact: true });
    await author.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' \\');
    await page.waitForTimeout(100);
    check(
      'a \\ typed at the end of a field is held there, with the reason',
      (await author.count()) === 1 &&
        (await author.inputValue()) === '100\\% sure \\' &&
        (await page.locator('.dp-problem').innerText()).includes('starts a command') &&
        (await preamble(page)).includes('\\author{100\\% sure}\n'), // a name is written without the spaces around it
      await preamble(page),
    );
    await page.keyboard.type('\\');
    await page.waitForTimeout(100);
    // In a name, \\ would start a new line under it, which the list keeps as
    // an affiliation line: held too.
    check('a second \\ (a new line in LaTeX) is held as well, with the reason', (await preamble(page)).includes('\\author{100\\% sure}\n') && (await page.locator('.dp-problem').innerText()).includes('differently'), await preamble(page));
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
    await page.waitForTimeout(100);
    check('and deleting them gives the field back as it was', (await preamble(page)).includes('\\author{100\\% sure}') && (await author.count()) === 1, await preamble(page));
    // Affiliation and email opens the author's other fields, at the first.
    await page.getByRole('button', { name: 'Affiliation and email' }).click();
    await page.waitForTimeout(100);
    check('Affiliation and email opens the full list at the affiliation', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Author 1, affiliation' && (await page.getByRole('textbox', { name: 'Author 1, email' }).count()) === 1);
    await page.keyboard.type('Analytical Engines');
    await page.waitForTimeout(100);
    check('and the affiliation goes under the name', (await preamble(page)).includes('\\author{100\\% sure \\\\ Analytical Engines}'), await preamble(page));
    await page.keyboard.press('Meta+A');
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(100);
    check('emptied, the list stays open', (await preamble(page)).includes('\\author{100\\% sure}') && (await page.getByRole('textbox', { name: 'Author 1, name' }).count()) === 1, await preamble(page));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    check('Esc closes the panel and goes back to the file name', (await page.locator('.doc-panel').count()) === 0 && (await page.evaluate(() => document.activeElement?.classList.contains('docname'))) === true);
    check('all of it saved', await untilOnDisk(page, path, (t) => t?.includes('\\author{100\\% sure}') ?? false));
  }

  // ---- Recent, the Home button and the samples ------------------------------------
  {
    await home(page);
    const names = await recentNames(page);
    check('the home screen again, the document just closed first in Recent', names[0] === 'harmony.tex' && names.at(-1) === 'homework-sample.tex', String(names));
    const row = await page.locator('.recent li').first().innerText();
    check('Recent gives the folder and when it was edited', row.includes('/Users/sample/Documents') && row.includes('Edited today'), row);
    await inPage(page, (q) => q.fake.put('/Users/sample/gone.tex', '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n'), null);
    await inPage(page, (q) => q.open('/Users/sample/gone.tex'), null);
    await home(page);
    await inPage(page, (q) => q.fake.remove('/Users/sample/gone.tex'), null);
    await home(page);
    await page.getByRole('button', { name: /^homework-sample/ }).click(); // leave and come back, so Recent is read again
    await page.waitForSelector('.ProseMirror');
    check('a sample opens, tagged as one', (await page.locator('.titlebar .docname').innerText()).includes('Sample'));
    await home(page);
    check('a file moved or deleted leaves Recent', !(await recentNames(page)).includes('gone.tex'), String(await recentNames(page)));
    // Deleted by another app while Recent is in view: a click says so, and
    // the row goes.
    await inPage(page, (q) => q.fake.put('/Users/sample/gone.tex', '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n'), null);
    await inPage(page, (q) => q.open('/Users/sample/gone.tex'), null);
    await home(page);
    await inPage(page, (q) => q.fake.remove('/Users/sample/gone.tex'), null);
    await page.locator('.recent button', { hasText: 'gone.tex' }).first().click();
    await page.waitForFunction(() => ![...document.querySelectorAll('.recent .r-name')].some((e) => e.textContent === 'gone.tex'), null, { timeout: 3000 }).catch(() => {});
    check('a click on a file since deleted says so and takes its row away', (await asked(page)).some((a) => a.includes('Couldn’t open')) && !(await recentNames(page)).includes('gone.tex'), `${await asked(page)} | ${await recentNames(page)}`);
    await page.locator('.recent button', { hasText: 'harmony.tex' }).click();
    await page.waitForSelector('.ProseMirror');
    check('a Recent row opens its file', (await titleShown(page)) === 'Harmony from Grover’s search');
    // The Home button (his rule: a main feature has a button) shows the
    // home screen in this window, the document closed (his ask of
    // 2026-12-15; from v0.4 step 4 it asked for a window of its own).
    await inPage(page, (q) => void q.fake.windows.splice(0), null);
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.waitForSelector('.home');
    const wanted = await inPage(page, (q) => q.fake.windows.splice(0), null);
    check('the Home button shows the home screen in this window, asking for no other', wanted.length === 0 && (await page.locator('.ProseMirror').count()) === 0, wanted.join());
    await page.locator('.recent button', { hasText: 'harmony.tex' }).click();
    await page.waitForSelector('.ProseMirror');
    // With autosave off, closing asks first; Cancel stays.
    await inPage(page, (q) => q.setAutosave(false), null);
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.type('x');
    await answer(page, 'cancel');
    await inPage(page, (q) => q.home(), null);
    await page.waitForTimeout(150);
    check('closing with unsaved changes asks, and Cancel stays', (await asked(page)).some((a) => a.startsWith('Do you want to save')) && (await page.locator('.home').count()) === 0);
    await answer(page, 'dont-save');
    await home(page);
    await inPage(page, (q) => q.setAutosave(true), null);
  }

  // ---- \usepackage lines for blocks ---------------------------------------------
  {
    const bare = '\\documentclass{article}\n\n\\begin{document}\n\nSome text.\n\n\\end{document}\n';
    await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('bare.tex', t), bare);
    await page.waitForSelector('.ProseMirror');
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.press('Meta+Shift+KeyE');
    await page.waitForSelector('math-field', { timeout: 5000 });
    await page.waitForTimeout(400); // MathLive takes keys once it is set up
    await page.keyboard.type('x+1');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    check('an equation typed adds \\usepackage{amsmath} after \\documentclass', (await preamble(page)) === '\\documentclass{article}\n\\usepackage{amsmath}\n\n\\begin{document}', await preamble(page));
    const note = await page.locator('.notice .notice-text').last().innerText().catch(() => '');
    check('a notice says so', note === 'Added \\usepackage{amsmath} to the preamble', note);
    await page.evaluate(() => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      ed.commands.setTextSelection(ed.state.doc.content.size - 1);
      ed.view.focus();
    });
    await page.getByRole('button', { name: 'List' }).first().click();
    await page.keyboard.type('first');
    await page.evaluate(() => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let pos = -1;
      ed.state.doc.forEach((n, o) => {
        if (n.type.name === 'list') pos = o;
      });
      ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...ed.state.doc.nodeAt(pos)!.attrs, style: 'lettered' }));
    });
    await page.waitForTimeout(100);
    check('a lettered list adds \\usepackage{enumitem} after the last \\usepackage', (await preamble(page)).includes('\\usepackage{amsmath}\n\\usepackage{enumitem}\n'), await preamble(page));
    check('the file as saved has both', (await tex(page)).startsWith('\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{enumitem}\n\n\\begin{document}'));
  }

  // ---- The title block opens the panel ----------------------------------------
  {
    await inPage(page, (q) => q.showSample(), null);
    await page.waitForSelector('.b-title-view');
    await page.locator('.b-title-view .t').click();
    await page.keyboard.press('Enter');
    await page.waitForSelector('.doc-panel');
    check('Enter on the selected title block opens the panel at Title', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Title');
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    check('Esc goes back to the page', (await page.evaluate(() => !!document.activeElement?.closest('.ProseMirror'))) === true);
    await page.locator('.b-title-view .a').dblclick();
    await page.waitForSelector('.doc-panel');
    check('a double click on the author opens the panel at the Author field', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Author');
    await page.keyboard.press('Escape');
    // Look B in Three panes takes the right pane's place while open.
    await inPage(page, (q) => q.setLayout('panes'), null);
    await page.locator('.titlebar .docname').click();
    await page.waitForSelector('.doc-panel');
    check('in Three panes the panel stands in for the right pane', (await page.locator('.rightpane').count()) === 0);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    check('and gives it back when closed', (await page.locator('.rightpane').count()) === 1);
    await inPage(page, (q) => q.setLayout('page'), null);
  }

  // ---- Settings: Layout for documents ---------------------------------------
  {
    const file = '/Users/sample/layouts.tex';
    await inPage(page, (q, f: string) => q.fake.put(f, '\\documentclass{article}\n\\begin{document}\nHi.\n\\end{document}\n'), file);
    const openIt = async () => {
      await inPage(page, (q, f: string) => q.open(f), file);
      await page.waitForSelector('.ProseMirror');
      return layoutShown(page);
    };
    // Opened from the sidebar's Settings button: a page of its own, sharing
    // the main page's storage as the app's two windows share its settings file.
    await openIt();
    const [settings] = await Promise.all([context.waitForEvent('page'), page.locator('.sidebar .side-foot').click()]);
    await settings.setViewportSize({ width: 460, height: 350 });
    await settings.waitForSelector('.settings-window input:checked');
    check('the sidebar’s Settings button opens Settings', settings.url().endsWith('/?window=settings'));
    check('Settings starts at By document', (await settings.locator('input[name=layout]:checked').getAttribute('value')) === 'document');
    check('by document, a document opens as a Page', (await openIt()) === 'page');
    await inPage(page, (q) => q.setLayout('panes'), null);
    check('and as it was last switched', (await openIt()) === 'panes');
    await settings.getByRole('radio', { name: /Always Page/ }).check();
    check('always Page opens it as a Page', (await openIt()) === 'page');
    await settings.getByRole('radio', { name: /Always Three panes/ }).check();
    check('always Three panes opens it in Three panes', (await openIt()) === 'panes');
    await inPage(page, (q) => q.setLayout('page'), null); // switched while open: remembered
    await settings.getByRole('radio', { name: /By document/ }).check();
    check('back to by document, it opens as last switched (Page)', (await openIt()) === 'page');
    // Autosave, the same switch as File > Autosave: it reaches the open
    // document at once, and documents opened later.
    const autosave = settings.getByRole('checkbox', { name: /Autosave/ });
    const off = () => page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.session().getStatus().autosave === false);
    check('Settings shows Autosave on', await autosave.isChecked());
    await autosave.uncheck();
    await page.waitForTimeout(100);
    check('unticked, the open document stops saving on its own', (await off()) && (await page.locator('.statusbar').innerText()).includes('Autosave off'));
    await openIt();
    check('and so does the next one opened', await off());
    await autosave.check();
    await page.waitForTimeout(100);
    check('ticked again, it saves on its own', !(await off()));
    await settings.close();
  }

  // ---- v0.4 step 3: IEEE, APS and arXiv from their tiles: Layout, the Authors
  // list, and the title lines IEEE and APS set after \begin{document} ----
  const body = async (page: Page) => {
    const t = await tex(page);
    return t.slice(t.indexOf('\\begin{document}'));
  };
  const focusedLabel = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'));
  {
    await home(page);
    const path = '/Users/sample/Documents/ieee.tex';
    await answer(page, path);
    await page.getByRole('button', { name: /^IEEE/ }).click();
    await page.waitForSelector('.doc-panel .dp-authors');
    check('the IEEE template is written as it is', (await onDisk(page, path)) === fixture('template-ieee.tex'));
    check('IEEE opens with the panel at Title, read from after \\begin{document}', (await focusedLabel()) === 'Title', String(await focusedLabel()));
    await page.keyboard.type('Search on two qubits');
    await page.waitForTimeout(100);
    check('the title is written where IEEE’s template has it', (await body(page)).includes('\\title{Search on two qubits}') && !(await preamble(page)).includes('\\title'), await body(page));
    check('the title block draws it', (await titleShown(page)) === 'Search on two qubits', await titleShown(page));
    check('IEEE’s look: no date, and the first section is I.', (await page.locator('.b-title-view .d').count()) === 0 && (await page.locator('.b-h1').first().getAttribute('data-num')) === 'I.');
    check('Layout shows Conference', (await page.getByRole('radio', { name: 'Conference' }).getAttribute('aria-checked')) === 'true');
    await page.getByRole('radio', { name: 'Journal' }).click();
    await page.waitForTimeout(100);
    check('Journal changes the class option, and the title block’s look', (await preamble(page)).startsWith('\\documentclass[journal]{IEEEtran}') && (await page.locator('.b-title-view .ieee-journal').count()) === 1, await preamble(page));
    // The authors follow: IEEE's journal form (his pick of 2026-12-08).
    check('and writes the authors in IEEE’s journal form', (await body(page)).includes('\\author{[Author]\\thanks{[Affiliation] (e-mail: [Email]).}}\n'), await body(page));
    check(
      'the title block shows the affiliation and email as a footnote without a mark',
      (await page.locator('.b-title-view .fn.unmarked').innerText()) === '[Affiliation] (e-mail: [Email]).',
      await page.locator('.b-title-view').innerText(),
    );
    check('in the journal form the affiliation is one line', (await page.getByRole('textbox', { name: 'Author 1, affiliation' }).evaluate((e) => e.tagName)) === 'INPUT');
    await page.getByRole('radio', { name: 'Conference' }).click();
    await page.waitForTimeout(100);
    check(
      'and Conference changes both back, to the template as it was',
      (await tex(page)) === fixture('template-ieee.tex').replace('\\title{[Title]}', '\\title{Search on two qubits}'),
      await tex(page),
    );
    await page.getByRole('textbox', { name: 'Author 1, name' }).fill('Ada Lovelace');
    await page.getByRole('textbox', { name: 'Author 1, affiliation' }).fill('Analytical Engines\nLondon');
    await page.waitForTimeout(100);
    check(
      'a name and affiliation lines are written as IEEE’s author block',
      (await body(page)).includes('\\author{\\IEEEauthorblockN{Ada Lovelace}\n\\IEEEauthorblockA{Analytical Engines\\\\\nLondon\\\\\n{[Email]}}}'),
      await body(page),
    );
    check('the title block shows them', (await page.locator('.b-title-view .a').innerText()).includes('Ada Lovelace'));
    await page.getByRole('button', { name: 'Add author' }).click();
    await page.waitForTimeout(100);
    check('Add author adds a block, its name ready to type', (await body(page)).includes('\\and\n\\IEEEauthorblockN{}') && (await focusedLabel()) === 'Author 2, name', String(await focusedLabel()));
    await page.keyboard.type('Charles Babbage');
    await page.waitForTimeout(100);
    check('and the name is written as typed', (await body(page)).includes('\\IEEEauthorblockN{Charles Babbage}}'), await body(page));
    await page.getByRole('button', { name: 'Remove author 1' }).click();
    await page.waitForTimeout(100);
    check('Remove takes an author out', !(await body(page)).includes('Ada Lovelace') && (await body(page)).includes('\\author{\\IEEEauthorblockN{Charles Babbage}}'), await body(page));
    check('and the focus goes to the name now in its place', (await focusedLabel()) === 'Author 1, name', String(await focusedLabel()));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    check('so Esc still closes the panel', (await page.locator('.doc-panel').count()) === 0);
    await page.locator('.b-h1').first().click();
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(100);
    check(
      '⌘Z on the page takes back the removal alone, a step of the document’s undo',
      (await body(page)).includes('\\IEEEauthorblockN{Ada Lovelace}') && (await body(page)).includes('\\IEEEauthorblockN{Charles Babbage}') && (await body(page)).includes('\\title{Search on two qubits}'),
      await body(page),
    );
    check('all of it saved', await untilOnDisk(page, path, (t) => t?.includes('Ada Lovelace') ?? false));
    // Two authors to the journal form and back: the affiliation's lines are
    // joined, as the footnote is one line.
    await page.locator('.titlebar .docname').click();
    await page.waitForSelector('.doc-panel');
    await page.getByRole('radio', { name: 'Journal' }).click();
    await page.waitForTimeout(100);
    check(
      'two authors in the journal form: "A and B", the first with its footnote',
      (await body(page)).includes('\\author{Ada Lovelace\\thanks{Analytical Engines, London (e-mail: [Email]).} and Charles Babbage}'),
      await body(page),
    );
    check('the title block joins the names', (await page.locator('.b-title-view .ieee-journal').innerText()) === 'Ada Lovelace and Charles Babbage', await page.locator('.b-title-view .ieee-journal').innerText());
    await page.getByRole('textbox', { name: 'Author 2, email' }).fill('cb@example.org');
    await page.waitForTimeout(100);
    check('an email alone is "e-mail: …"', (await body(page)).includes('Charles Babbage\\thanks{e-mail: cb@example.org.}}'), await body(page));
    await page.getByRole('radio', { name: 'Conference' }).click();
    await page.waitForTimeout(100);
    check(
      'Conference writes author blocks again',
      (await body(page)).includes('\\author{\\IEEEauthorblockN{Ada Lovelace}\n\\IEEEauthorblockA{Analytical Engines, London\\\\\n{[Email]}}\n\\and\n\\IEEEauthorblockN{Charles Babbage}\n\\IEEEauthorblockA{cb@example.org}}'),
      await body(page),
    );
    await page.keyboard.press('Escape');
  }
  {
    await home(page);
    const path = '/Users/sample/Documents/aps.tex';
    await answer(page, path);
    await page.getByRole('button', { name: /^APS/ }).click();
    await page.waitForSelector('.doc-panel .dp-authors');
    check('APS opens at Title too', (await focusedLabel()) === 'Title', String(await focusedLabel()));
    check('PRL numbers no sections', (await page.locator('.b-h1').first().getAttribute('data-num')) === null);
    await page.getByRole('combobox', { name: 'Journal' }).selectOption('pra');
    await page.waitForTimeout(100);
    check(
      'Journal changes the class option, and PRA numbers sections',
      (await preamble(page)).startsWith('\\documentclass[aps,pra,reprint,amsmath,amssymb]{revtex4-2}') && (await page.locator('.b-h1').first().getAttribute('data-num')) === 'I.',
      await preamble(page),
    );
    await page.getByRole('radio', { name: 'Preprint' }).click();
    await page.waitForTimeout(100);
    check('Preprint changes reprint to preprint', (await preamble(page)).startsWith('\\documentclass[aps,pra,preprint,amsmath,amssymb]{revtex4-2}'), await preamble(page));
    await page.getByRole('textbox', { name: 'Author 1, email' }).fill('ada@example.org');
    await page.getByRole('button', { name: 'Add author' }).click();
    await page.keyboard.type('Charles Babbage');
    await page.getByRole('textbox', { name: 'Author 2, affiliation' }).fill('[Affiliation]');
    await page.waitForTimeout(100);
    check(
      'authors at the same place share one \\affiliation, as REVTeX groups them',
      (await body(page)).includes('\\author{[Author]}\n\\email{ada@example.org}\n\\author{Charles Babbage}\n\\affiliation{[Affiliation]}\n\n\\date{\\today}'),
      await body(page),
    );
    check('the title block joins them over it', (await page.locator('.b-title-view .group .n').first().innerText()).replace(/\s+/g, ' ') === '[Author]∗ and Charles Babbage', await page.locator('.b-title-view .group .n').first().innerText());
    check('APS saved', await untilOnDisk(page, path, (t) => t?.includes('Charles Babbage') ?? false));
  }
  {
    // A \ref to a section in PRL prints nothing; the editor says so (his
    // pick of 2026-12-08), and an equation's \ref keeps its number.
    await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), ['prl.tex', fixture('revtex-prl-numbers.tex')]);
    await page.waitForSelector('.ref[data-key="sec:circuit"]');
    const ref = (key: string) => page.locator(`.ref[data-key="${key}"]`).first();
    const shown = (key: string) => ref(key).evaluate((e) => getComputedStyle(e, '::after').content);
    check('in PRL a \\ref to a section shows "no number"', (await ref('sec:circuit').getAttribute('data-empty')) === '' && (await shown('sec:circuit')) === '"no number"', String(await shown('sec:circuit')));
    check('and says why when pointed at', ((await ref('sec:circuit').getAttribute('title')) ?? '').includes('prints nothing in the PDF'));
    check('a \\ref to an equation shows its number', (await ref('eq:queries').getAttribute('data-empty')) === null && (await shown('eq:queries')) === '"1"', String(await shown('eq:queries')));
  }
  {
    await home(page);
    await answer(page, '/Users/sample/Documents/arxiv.tex');
    await page.getByRole('button', { name: /^arXiv/ }).click();
    await page.waitForSelector('.doc-panel .dp-authors');
    const code = await page.locator('.doc-panel .cm-content').innerText();
    check('arXiv: the code box leaves out the authors’ \\author and \\affil lines', !code.includes('\\author') && !code.includes('\\affil') && code.includes('authblk'), code);
    check('no Email field, as authblk has none, and no Layout', (await page.getByRole('textbox', { name: 'Author 1, email' }).count()) === 0 && (await page.locator('.doc-panel').getByRole('radiogroup', { name: 'Layout' }).count()) === 0);
    await page.getByRole('button', { name: 'Add author' }).click();
    await page.keyboard.type('B');
    await page.getByRole('textbox', { name: 'Author 2, affiliation' }).fill('Elsewhere');
    await page.waitForTimeout(100);
    check(
      'two places number the affiliations',
      (await preamble(page)).includes('\\author[1]{[Author]}\n\\author[2]{B}\n\\affil[1]{[Affiliation]}\n\\affil[2]{Elsewhere}\n\\date{\\today}'),
      await preamble(page),
    );
  }
  {
    // A long paper opening (250 blocks or more): the little window at the
    // centre with its name and blocks (his answer, 2026-12-20), gone once the
    // paper is shown. A short paper opens without it.
    const long = `\\documentclass{article}\n\n\\begin{document}\n\n${Array.from({ length: 300 }, (_, i) => `Paragraph ${i} with $x_{${i}}$ and $y^{${i}}$.`).join('\n\n')}\n\n\\end{document}\n`;
    // It may come and go within a few frames here: noted as it comes and goes.
    type Seen = { text: string; opacity: string; gone: boolean };
    await page.evaluate(() => {
      const w = window as unknown as { openingSeen?: Seen };
      new MutationObserver((records, observer) => {
        for (const r of records) {
          for (const n of r.addedNodes) if (n instanceof HTMLElement && n.matches('.opening[role="status"]')) w.openingSeen = { text: [...n.children].map((c) => c.textContent).join(' | '), opacity: getComputedStyle(n).opacity, gone: false };
          for (const n of r.removedNodes)
            if (n instanceof HTMLElement && n.matches('.opening') && w.openingSeen) {
              w.openingSeen.gone = true;
              observer.disconnect();
            }
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    void page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('long.tex', t), long);
    await page.waitForFunction((t) => (window as unknown as { currentTex: () => string }).currentTex() === t, long, { timeout: 30000 });
    await page.waitForFunction(() => (window as unknown as { openingSeen?: Seen }).openingSeen?.gone, null, { timeout: 3000 }).catch(() => {});
    const seen = await page.evaluate(() => (window as unknown as { openingSeen?: Seen }).openingSeen ?? null);
    check('opening a paper puts up a little window with its name and blocks', seen?.text === 'long.tex | Opening 300 blocks | ', JSON.stringify(seen));
    check('seen at once', seen?.opacity === '1', JSON.stringify(seen));
    check('and gone once the paper is shown', !!seen?.gone && (await page.locator('.opening').count()) === 0, JSON.stringify(seen));
    await page.evaluate(() => delete (window as unknown as { openingSeen?: Seen }).openingSeen);
    const short = long.replace(/\n\nParagraph (2\d\d|1\d\d|[5-9]\d) [^\n]*/g, '');
    await page.evaluate(() => {
      new MutationObserver((records, observer) => {
        if (records.some((r) => [...r.addedNodes].some((n) => n instanceof HTMLElement && n.matches('.opening')))) {
          (window as unknown as { openingSeen?: Seen }).openingSeen = { text: '', opacity: '', gone: false };
          observer.disconnect();
        }
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.evaluate((t) => (window as unknown as Required<DevHooks>).showTex('short.tex', t), short);
    await page.waitForFunction((t) => (window as unknown as { currentTex: () => string }).currentTex() === t, short, { timeout: 30000 });
    check('a short paper opens without it', (await page.evaluate(() => (window as unknown as { openingSeen?: Seen }).openingSeen ?? null)) === null);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`home checks: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
