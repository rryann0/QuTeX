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
  await page.getByRole('button', { name: /^Open/ }).first().click();
  await page.waitForSelector('.ProseMirror');
  check('Open… on the home screen opens the file in that window', (await titleShown(page)) === 'Paper A' && (await wanted(page)).length === 0);

  // ---- From a document: other windows ----------------------------------------------
  {
    await page.getByRole('button', { name: 'Home' }).first().click();
    await page.waitForTimeout(150);
    check('the Home button asks for the home window; the document stays', (await wanted(page)).join() === 'home' && (await titleShown(page)) === 'Paper A');
    await inPage(page, (q) => q.homeWindow(), null);
    check('⌘N does the same', (await wanted(page)).join() === 'home' && (await titleShown(page)) === 'Paper A');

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
    await page.getByRole('button', { name: 'Home' }).first().click();
    await answer(page, '/Users/sample/b.tex');
    await inPage(page, (q) => q.openMenu(), null);
    await page.waitForTimeout(150);
    const questions = (await asked(page)).filter((a) => a.startsWith('Do you want to save'));
    const both = (await wanted(page)).join();
    check(
      'with unsaved changes, the Home button and Open… ask nothing and keep them',
      questions.length === 0 && both === 'home,open /Users/sample/b.tex' && (await page.locator('.ProseMirror').innerText()).includes('Unsaved.'),
      `${questions} | ${both}`,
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
    await page.getByRole('button', { name: /grover-sample\.tex/ }).click();
    await page.waitForTimeout(200);
    check('a sample shown in another window brings it forward too', (await wanted(page)).join() === 'front sample:grover-sample.tex' && (await onHome(page)));
    await answer(page, '/Users/sample/a.tex');
    await page.getByRole('button', { name: /^Open/ }).first().click();
    await page.waitForTimeout(200);
    check('so does Open… on the home screen', (await wanted(page)).join() === 'front /Users/sample/a.tex' && (await onHome(page)));
    await page.getByRole('button', { name: /homework-sample\.tex/ }).click();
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

  // ---- A new document from a template stays in this window ------------------------
  {
    await answer(page, '/Users/sample/new.tex');
    await page.locator('.tpl').first().click();
    await page.waitForSelector('.ProseMirror');
    check('a template turns the home window into the new document', (await docName(page)).includes('new.tex') && (await wanted(page)).length === 0);
  }
} finally {
  await browser.close();
  await server.close();
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
