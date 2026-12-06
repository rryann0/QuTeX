// Step 5 in the real editor, in Playwright's WebKit, on the disk and dialogs
// the page holds in memory (src/file/fake.ts): the home screen, a new
// document from a template, Recent and the samples, ⌘N, the Document panel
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
  await page.waitForSelector('.home .tpl-canvas canvas[data-rendered="yes"]', { timeout: 10000 });
  check('the app starts at the home screen', (await page.locator('.home').count()) === 1 && (await page.locator('.ProseMirror').count()) === 0);
  check('both template tiles show their compiled first page', (await page.locator('.tpl-canvas canvas[data-rendered="yes"]').count()) === 2);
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
    // A field that would break the command stays out of the preamble.
    await page.getByRole('textbox', { name: 'Author' }).fill('100% sure');
    await page.waitForTimeout(100);
    check('a % in a field is explained, not written', (await page.locator('.dp-problem').innerText()).includes('\\%') && (await preamble(page)).includes('\\author{[Author]}'));
    await page.getByRole('textbox', { name: 'Author' }).fill('100\\% sure');
    await page.waitForTimeout(100);
    check('written once it is \\%', (await preamble(page)).includes('\\author{100\\% sure}') && (await page.locator('.dp-problem').count()) === 0);
    // A backslash typed at the end would turn the closing brace into a printed
    // one, and the field would drop out of the panel (his report of 2026-12-05).
    const author = page.getByRole('textbox', { name: 'Author' });
    await author.click();
    await page.keyboard.press('End');
    await page.keyboard.type(' \\');
    await page.waitForTimeout(100);
    check(
      'a \\ typed at the end of a field is held there, with the reason',
      (await author.count()) === 1 &&
        (await author.inputValue()) === '100\\% sure \\' &&
        (await page.locator('.dp-problem').innerText()).includes('starts a command') &&
        (await preamble(page)).includes('\\author{100\\% sure }\n'), // the space before it is written
      await preamble(page),
    );
    await page.keyboard.type('\\');
    await page.waitForTimeout(100);
    check('a second \\ (a new line in LaTeX) is written', (await preamble(page)).includes('\\author{100\\% sure \\\\}') && (await page.locator('.dp-problem').count()) === 0, await preamble(page));
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
    await page.waitForTimeout(100);
    check('and deleting them gives the field back as it was', (await preamble(page)).includes('\\author{100\\% sure}') && (await author.count()) === 1, await preamble(page));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    check('Esc closes the panel and goes back to the file name', (await page.locator('.doc-panel').count()) === 0 && (await page.evaluate(() => document.activeElement?.classList.contains('docname'))) === true);
    check('all of it saved', await untilOnDisk(page, path, (t) => t?.includes('\\author{100\\% sure}') ?? false));
  }

  // ---- Recent, ⌘N and the samples ----------------------------------------------
  {
    await home(page);
    const names = await recentNames(page);
    check('⌘N shows the home screen, the document just closed first in Recent', names[0] === 'harmony.tex' && names.at(-1) === 'homework-sample.tex', String(names));
    const row = await page.locator('.recent li').first().innerText();
    check('Recent gives the folder and when it was edited', row.includes('/Users/sample/Documents') && row.includes('Edited today'), row);
    await inPage(page, (q) => q.fake.put('/Users/sample/gone.tex', '\\documentclass{article}\n\\begin{document}\nx\n\\end{document}\n'), null);
    await inPage(page, (q) => q.open('/Users/sample/gone.tex'), null);
    await home(page);
    await inPage(page, (q) => q.fake.remove('/Users/sample/gone.tex'), null);
    await home(page);
    await page.getByRole('button', { name: /homework-sample/ }).click(); // leave and come back, so Recent is read again
    await page.waitForSelector('.ProseMirror');
    check('a sample opens, tagged as one', (await page.locator('.titlebar .docname').innerText()).includes('Sample'));
    await home(page);
    check('a file moved or deleted leaves Recent', !(await recentNames(page)).includes('gone.tex'), String(await recentNames(page)));
    await page.locator('.recent button', { hasText: 'harmony.tex' }).click();
    await page.waitForSelector('.ProseMirror');
    check('a Recent row opens its file', (await titleShown(page)) === 'Harmony from Grover’s search');
    // The Home button (his rule: a main feature has a button) goes home as ⌘N does.
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.waitForSelector('.home');
    check('the Home button goes to the home screen', (await page.locator('.home').count()) === 1 && (await page.locator('.ProseMirror').count()) === 0);
    await page.locator('.recent button', { hasText: 'harmony.tex' }).click();
    await page.waitForSelector('.ProseMirror');
    // With autosave off, ⌘N asks first; Cancel stays.
    await inPage(page, (q) => q.setAutosave(false), null);
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.type('x');
    await answer(page, 'cancel');
    await inPage(page, (q) => q.home(), null);
    await page.waitForTimeout(150);
    check('⌘N with unsaved changes asks, and Cancel stays', (await asked(page)).some((a) => a.startsWith('Do you want to save')) && (await page.locator('.home').count()) === 0);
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
    check('a double click on the author opens the panel at Author', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Author');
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
} finally {
  await browser.close();
  await server.close();
}
console.log(`home checks: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
