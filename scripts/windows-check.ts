// v0.4 step 4, a window for each document, as the page sees it, in
// Playwright's WebKit on the disk and dialogs the page holds in memory
// (src/file/fake.ts). In a plain browser the page is one window: what it asks
// of the others (the home window, a file in a window of its own, a window
// that already shows a file brought forward) is logged in `fake.windows`,
// and `fake.elsewhere` says which files other windows show. The windows
// themselves (made, cascaded, brought forward, closed, asked in turn when
// quitting, Finder and the Dock) are the back end's and are tried in the real
// app (src-tauri/src/windows.rs has their rules' tests).
// Starts its own Vite server.
//
//   node scripts/windows-check.ts

import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1436, strictPort: true } });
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
const answer = (page: Page, ...answers: string[]) => inPage(page, (q, a: string[]) => void q.fake.answers.push(...a), answers);
const asked = (page: Page) => inPage(page, (q) => q.fake.asked.splice(0), null);
const wanted = (page: Page) => inPage(page, (q) => q.fake.windows.splice(0), null);
const elsewhere = (page: Page, keys: string[]) =>
  inPage(
    page,
    (q, k: string[]) => {
      q.fake.elsewhere.clear();
      k.forEach((key) => q.fake.elsewhere.add(key));
    },
    keys,
  );
const put = (page: Page, path: string, title: string) =>
  inPage(page, (q, [p, t]: string[]) => q.fake.put(p, `\\documentclass{article}\n\\title{${t}}\n\\begin{document}\n\\maketitle\nText.\n\\end{document}\n`), [path, title]);
const titleShown = (page: Page) =>
  page
    .locator('.b-title-view .t')
    .innerText()
    .catch(() => null);
const onHome = async (page: Page) => (await page.locator('.home').count()) === 1 && (await page.locator('.ProseMirror').count()) === 0;
const docName = (page: Page) => page.locator('.titlebar .docname').innerText();

// The template tiles drawn (pdf.js): leaving the home screen while one still
// loads makes WebKit report its worker as failed.
const tilesDrawn = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll('.home .tpl-canvas canvas[data-rendered="yes"]').length === 5, null, { timeout: 10000 }).catch(() => {});

async function homeHere(page: Page) {
  await inPage(page, (q) => q.home(), null);
  await page.waitForSelector('.home');
  await tilesDrawn(page);
}

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1436/');
  await page.waitForFunction(() => 'qutex' in window);
  await page.waitForSelector('.home');
  await tilesDrawn(page);
  check('the first window starts at the home screen, asking for nothing', (await wanted(page)).length === 0 && (await asked(page)).length === 0);

  await put(page, '/Users/sample/a.tex', 'Paper A');
  await put(page, '/Users/sample/b.tex', 'Paper B');

  // ---- From the home screen: the window turns into the document --------------------
  await answer(page, '/Users/sample/a.tex');
  await page.getByRole('button', { name: /^Open…/ }).first().click();
  await page.waitForSelector('.ProseMirror');
  check('Open… on the home screen opens the file in that window', (await titleShown(page)) === 'Paper A' && (await wanted(page)).length === 0);

  // ---- From a document: other windows ----------------------------------------------
  {
    await inPage(page, (q) => q.homeWindow(), null);
    check('⌘N asks for the home window; the document stays', (await wanted(page)).join() === 'home' && (await titleShown(page)) === 'Paper A');
    // The Home button: the home screen in this window (his ask, 2026-12-15).
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.waitForSelector('.home');
    check('the Home button shows the home screen in this window, asking for no other', (await wanted(page)).length === 0 && (await page.locator('.ProseMirror').count()) === 0);
    await inPage(page, (q) => q.open('/Users/sample/a.tex'), null);
    await page.waitForSelector('.ProseMirror');

    await answer(page, '/Users/sample/b.tex');
    await inPage(page, (q) => q.openMenu(), null);
    await page.waitForTimeout(150);
    const log = await wanted(page);
    check('Open… from a document opens the file in a window of its own; this one keeps its document', log.join() === 'open /Users/sample/b.tex' && (await titleShown(page)) === 'Paper A', log.join());
    await inPage(page, (q) => q.openMenu(), null); // no answer queued: Cancel
    await page.waitForTimeout(100);
    check('Open… cancelled asks for no window', (await wanted(page)).length === 0 && (await titleShown(page)) === 'Paper A');

    // With unsaved changes, nothing is asked: nothing closes.
    await inPage(page, (q) => q.setAutosave(false), null);
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Unsaved.');
    await answer(page, '/Users/sample/b.tex');
    await inPage(page, (q) => q.openMenu(), null);
    await page.waitForTimeout(150);
    const questions = (await asked(page)).filter((a) => a.startsWith('Do you want to save'));
    const both = (await wanted(page)).join();
    check(
      'with unsaved changes, Open… asks nothing and keeps them',
      questions.length === 0 && both === 'open /Users/sample/b.tex' && (await page.locator('.ProseMirror').innerText()).includes('Unsaved.'),
      `${questions} | ${both}`,
    );
    // The Home button closes this window's document, so it asks first, as
    // closing does; Cancel keeps it.
    await answer(page, 'cancel');
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.waitForTimeout(150);
    check(
      'with unsaved changes, the Home button asks first, and Cancel keeps the document',
      (await asked(page)).some((a) => a.startsWith('Do you want to save')) && (await page.locator('.home').count()) === 0 && (await page.locator('.ProseMirror').innerText()).includes('Unsaved.'),
    );
    await inPage(page, (q) => void q.fake.answers.splice(0), null);
    await answer(page, 'dont-save');
    await homeHere(page);
    await inPage(page, (q) => q.setAutosave(true), null);
    await asked(page);
  }

  // ---- A file another window shows comes forward instead -------------------------
  {
    await elsewhere(page, ['/Users/sample/a.tex', 'sample:grover-sample.tex']);
    await page.locator('.recent button', { hasText: 'a.tex' }).click();
    await page.waitForTimeout(200);
    check('a Recent file shown in another window brings it forward; the home screen stays', (await wanted(page)).join() === 'front /Users/sample/a.tex' && (await onHome(page)));
    await page.getByRole('button', { name: /^grover-sample\.tex/ }).click();
    await page.waitForTimeout(200);
    check('a sample shown in another window brings it forward too', (await wanted(page)).join() === 'front sample:grover-sample.tex' && (await onHome(page)));
    await answer(page, '/Users/sample/a.tex');
    await page.getByRole('button', { name: /^Open…/ }).first().click();
    await page.waitForTimeout(200);
    check('so does Open… on the home screen', (await wanted(page)).join() === 'front /Users/sample/a.tex' && (await onHome(page)));
    await page.getByRole('button', { name: /^homework-sample\.tex/ }).click();
    await page.waitForSelector('.ProseMirror');
    check('another sample opens here', (await docName(page)).includes('homework-sample') && (await wanted(page)).length === 0);
    await answer(page, '/Users/sample/a.tex');
    await inPage(page, (q) => q.openMenu(), null);
    await page.waitForTimeout(150);
    check('Open… from a document for a file another window shows brings that one forward', (await wanted(page)).join() === 'front /Users/sample/a.tex' && (await docName(page)).includes('homework-sample'));
    await elsewhere(page, []);
    await homeHere(page);
  }

  // ---- Recent is read again when the home window comes forward --------------------
  {
    const before = await page.locator('.recent .r-name').allInnerTexts();
    await put(page, '/Users/sample/c.tex', 'Paper C');
    await inPage(page, (q) => q.fake.recent.unshift('/Users/sample/c.tex'), null); // another window opened it
    await page.evaluate(() => dispatchEvent(new Event('focus')));
    await page.waitForTimeout(200);
    const after = await page.locator('.recent .r-name').allInnerTexts();
    check('the home window reads Recent again when it comes forward', !before.includes('c.tex') && after[0] === 'c.tex', `${before} → ${after}`);
  }

  // ---- Nothing on the home screen can be selected (his ask, 2026-12-08) -------------
  {
    await page.locator('.home h1').dblclick();
    await page.locator('.home h2').click({ clickCount: 3 });
    const box = (await page.locator('.home-col').boundingBox())!;
    await page.mouse.move(box.x + 5, box.y + 5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width - 5, box.y + box.height - 5, { steps: 5 });
    await page.mouse.up();
    const selected = await page.evaluate(() => getSelection()?.toString() ?? '');
    check('a double click, a triple click or a drag on the home screen selects no text', selected === '', JSON.stringify(selected));
  }

  // ---- A Recent row's menu: ⋯ or a right-click (his picks of 2026-12-08) ----------
  // In the app it is macOS's own menu; here the menu macOS would show is
  // kept in fake.menu, and the check picks from it.
  {
    const rowOf = (name: string) => page.locator('.recent li', { hasText: name }).first();
    const names = () => page.locator('.recent .r-name').allInnerTexts();
    const menuNow = () => inPage(page, (q) => q.fake.menu?.items ?? null, null);
    const pick = async (label: string) => {
      await inPage(page, (q, l: string) => q.fake.menu!.pick(l), label);
      await page.waitForTimeout(150);
    };
    const menuOf = async (name: string) => {
      await rowOf(name).click({ button: 'right' });
      return menuNow();
    };
    await asked(page);
    const more = rowOf('a.tex').locator('.r-more');
    const opacity = () => more.evaluate((b) => getComputedStyle(b).opacity);
    await page.mouse.move(5, 5);
    const hidden = await opacity();
    await rowOf('a.tex').hover();
    check('a row’s ⋯ button shows only while the pointer is on the row', hidden === '0' && (await opacity()) === '1', `${hidden} → ${await opacity()}`);
    await more.click();
    const items = (await menuNow())?.join('|');
    check('⋯ shows the row’s menu', items === 'Open|Open in New Window|— Show in Finder|Rename…|Duplicate|— Remove from Recent|Move to Trash…', items);
    await pick('Open in New Window');
    check('Open in New Window asks for a window, and the home screen stays', (await wanted(page)).join() === 'open /Users/sample/a.tex' && (await onHome(page)));
    check('a right-click shows the same menu', (await menuOf('a.tex'))?.join('|') === items);
    await pick('Show in Finder');
    check('Show in Finder asks Finder', (await inPage(page, (q) => q.fake.actions.splice(0), null)).join() === 'reveal /Users/sample/a.tex');

    await menuOf('a.tex');
    await pick('Duplicate');
    check('Duplicate makes “a copy.tex” beside it, first in Recent', (await names())[0] === 'a copy.tex' && (await inPage(page, (q) => q.fake.files.has('/Users/sample/a copy.tex'), null)), String(await names()));

    await menuOf('a copy.tex');
    await pick('Rename…');
    const field = page.getByRole('textbox', { name: 'New name for a copy.tex' });
    const picked = await field.evaluate((f: HTMLInputElement) => f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0));
    await page.keyboard.press('Escape');
    check('Rename… makes the name a field with the part before .tex selected; Esc keeps the name', picked === 'a copy' && (await field.count()) === 0 && (await names()).includes('a copy.tex'), picked);
    await menuOf('a copy.tex');
    await pick('Rename…');
    await page.keyboard.type('c');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const refused = (await asked(page)).join();
    check('a name already taken is refused, and the file keeps its name', refused === 'Couldn’t rename the file' && (await inPage(page, (q) => q.fake.files.has('/Users/sample/a copy.tex'), null)), refused);
    const again = await field.evaluate((f: HTMLInputElement) => [f.value, f.value.slice(f.selectionStart ?? 0, f.selectionEnd ?? 0), document.activeElement === f]).catch(() => null);
    check('after a refusal the field comes back with the name typed, to fix, as in Finder', again?.join() === 'c.tex,c,true', String(again));
    await page.keyboard.type('draft');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    const renamed = await inPage(page, (q) => [q.fake.files.has('/Users/sample/draft.tex'), q.fake.files.has('/Users/sample/a copy.tex')], null);
    check('Return renames it (.tex added), in Recent too', (await names()).includes('draft.tex') && !(await names()).includes('a copy.tex') && renamed.join() === 'true,false', `${await names()} ${renamed}`);
    await elsewhere(page, ['/Users/sample/draft.tex']);
    await menuOf('draft.tex');
    await pick('Rename…');
    await page.keyboard.type('notes');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    check('a file another window shows is renamed by that window', (await wanted(page)).join() === 'rename-asked /Users/sample/draft.tex');
    await elsewhere(page, []);

    await menuOf('draft.tex');
    await pick('Remove from Recent');
    check('Remove from Recent takes it off the list and leaves the file', !(await names()).includes('draft.tex') && (await inPage(page, (q) => q.fake.files.has('/Users/sample/draft.tex'), null)));

    await put(page, '/Users/sample/c.pdf', 'PDF');
    await menuOf('c.tex');
    await pick('Move to Trash…');
    const question = (await asked(page)).join();
    check('Move to Trash… asks first; Cancel keeps the file', question === 'Move c.tex to the Trash?' && (await names()).includes('c.tex') && (await inPage(page, (q) => q.fake.actions.length, null)) === 0, question);
    await answer(page, 'both');
    await menuOf('c.tex');
    await pick('Move to Trash…');
    const trashed = (await inPage(page, (q) => q.fake.actions.splice(0), null)).join();
    check('Move Both moves the file and the PDF beside it to the Trash, and off Recent', trashed === 'trash /Users/sample/c.tex,trash /Users/sample/c.pdf' && !(await names()).includes('c.tex'), trashed);
    await asked(page);

    const sampleItems = (await menuOf('grover-sample.tex'))?.join('|');
    check('a sample’s menu: Open, Open in New Window and Remove from Recent', sampleItems === 'Open|Open in New Window|— Remove from Recent', sampleItems);
    await pick('Open in New Window');
    check('a sample opens in a window of its own', (await wanted(page)).join() === 'open sample:grover-sample.tex' && (await onHome(page)));
    await menuOf('grover-sample.tex');
    await pick('Remove from Recent');
    check('Remove from Recent takes a sample off the home screen', !(await names()).includes('grover-sample.tex') && (await names()).includes('homework-sample.tex'));
    const settings = await context.newPage();
    await settings.goto('http://localhost:1436/?window=settings');
    const tick = settings.getByRole('checkbox', { name: /Show the samples/ });
    await tick.waitFor();
    const before = await tick.isChecked();
    await tick.check();
    await page.waitForTimeout(200);
    check('Settings’ “Show the samples” is unticked while one is off, and brings it back', !before && (await names()).includes('grover-sample.tex'), String(await names()));
    await settings.close();
  }

  // ---- The window that shows a file renames it, or closes for the Trash ----------
  {
    await put(page, '/Users/sample/shown.tex', 'Shown');
    await inPage(page, (q) => q.open('/Users/sample/shown.tex'), null);
    await page.waitForSelector('.ProseMirror');
    await inPage(page, (q) => q.renameAsked('kept'), null);
    const files = await inPage(page, (q) => [q.fake.files.has('/Users/sample/kept.tex'), q.fake.files.has('/Users/sample/shown.tex')], null);
    check('asked by the home window, it renames its file and goes on under the new name', (await docName(page)).includes('kept.tex') && files.join() === 'true,false', `${await docName(page)} ${files}`);
    await page.locator('.ProseMirror > p').first().click();
    await page.keyboard.type(' More.');
    await page.waitForTimeout(1600);
    const saved = await inPage(page, (q) => [q.fake.files.get('/Users/sample/kept.tex')?.text.includes('More.'), q.fake.files.has('/Users/sample/shown.tex')], null);
    check('and autosaves to the new name only', saved.join() === 'true,false', String(saved));
    await inPage(page, (q) => q.setAutosave(false), null);
    await page.keyboard.type(' Unsaved.');
    await answer(page, 'cancel');
    await inPage(page, (q) => q.trashAsked(false), null);
    check('for the Trash it closes first, asking about unsaved changes; Cancel keeps it all', (await asked(page)).join() === 'Do you want to save the changes to kept.tex?' && (await page.locator('.ProseMirror').count()) === 1 && (await inPage(page, (q) => q.fake.actions.length, null)) === 0);
    await answer(page, 'dont-save');
    await inPage(page, (q) => q.trashAsked(false), null);
    await page.waitForSelector('.home');
    check('Don’t Save closes it and the file goes to the Trash', (await inPage(page, (q) => q.fake.actions.splice(0), null)).join() === 'trash /Users/sample/kept.tex' && (await onHome(page)));
    await inPage(page, (q) => q.setAutosave(true), null);
    await asked(page);
    await tilesDrawn(page);
  }

  // ---- With nothing in Recent and both samples off, the list says so ---------------
  {
    await inPage(page, (q) => void q.fake.recent.splice(0), null);
    const settings = await context.newPage();
    await settings.goto('http://localhost:1436/?window=settings');
    const tick = settings.getByRole('checkbox', { name: /Show the samples/ });
    await tick.waitFor();
    await tick.uncheck();
    await page.waitForTimeout(200);
    check('Settings can take both samples off; an empty list says what goes there', (await page.locator('.recent li').count()) === 0 && (await page.locator('.r-empty').innerText()).includes('documents you open'));
    await tick.check();
    await page.waitForTimeout(200);
    check('and bring them back', (await page.locator('.recent li').count()) === 2);
    await settings.close();
  }

  // ---- A new document from a template stays in this window ------------------------
  {
    await answer(page, '/Users/sample/new.tex');
    await page.locator('.tpl').first().click();
    await page.waitForSelector('.ProseMirror');
    check('a template turns the home window into the new document', (await docName(page)).includes('new.tex') && (await wanted(page)).length === 0);
  }
  // ---- A window reopened at start with a sample (QuTeX quit with it open) -----------
  {
    const again = await (await browser.newContext({ viewport: { width: 1470, height: 956 } })).newPage();
    again.on('pageerror', (e) => check('no page errors', false, e.message));
    await again.goto('http://localhost:1436/?sample=grover-sample.tex');
    await again.waitForSelector('.ProseMirror');
    check('a window reopened with a sample shows it', (await docName(again)).includes('grover-sample'));
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
