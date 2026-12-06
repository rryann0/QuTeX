// Saving in the real editor, in Playwright's WebKit (the engine Tauri uses on
// a Mac), on the disk and dialogs the page holds in memory in a plain browser
// (src/file/fake.ts): autosave's timing, reloading when another app changes
// the file, the questions asked, recovery copies, failed saves and the
// sample. With his paper in assets-inbox/, it also times how long working out
// the file's text takes, which happens on every key. Starts its own Vite
// server.
//
//   node scripts/save-check.ts

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const load = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');
const paper = fileURLToPath(new URL('../assets-inbox/paper.tex', import.meta.url));

const server = await createServer({ root, logLevel: 'error', server: { port: 1424, strictPort: true } });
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
// Runs `fn` in the page with the app's hooks.
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;

const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
const onDisk = (page: Page, path: string) => inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? null, path);
const put = (page: Page, path: string, text: string) => inPage(page, (q, a: [string, string]) => q.fake.put(a[0], a[1]), [path, text]);
const answer = (page: Page, ...answers: string[]) => inPage(page, (q, a: string[]) => void q.fake.answers.push(...a), answers);
const asked = (page: Page) => inPage(page, (q) => q.fake.asked.splice(0), null);
// What the status bar says about saving (its first part; the rest is about
// compiling).
const statusText = (page: Page) => page.locator('.statusbar > [role="status"]').innerText();
// The notices at the bottom of the window, oldest first.
const notices = (page: Page) => page.locator('.notice .notice-text').allInnerTexts();

async function open(page: Page, file: string, text = load(file)) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 });
  await page.waitForTimeout(100);
  await asked(page); // forget questions from opening
  return `/sample/${file}`;
}

// Puts the cursor in the document just after `text`.
async function cursorAt(page: Page, text: string) {
  await page.evaluate((t) => {
    const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
    let pos = -1;
    ed.state.doc.descendants((node, p) => {
      if (pos >= 0 || !node.isText) return;
      const i = node.text!.indexOf(t);
      if (i >= 0) pos = p + i + t.length;
    });
    if (pos < 0) throw new Error(`text not found: ${t}`);
    ed.chain().focus().setTextSelection(pos).run();
  }, text);
  await page.waitForTimeout(50);
}

// Milliseconds until the file on disk holds `text`, checked every 25 ms.
async function untilSaved(page: Page, path: string, text: string, limit = 3000): Promise<number> {
  const start = Date.now();
  while (Date.now() - start < limit) {
    if ((await onDisk(page, path)) === text) return Date.now() - start;
    await page.waitForTimeout(25);
  }
  return Infinity;
}

try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1424/');
  await page.waitForFunction(() => 'qutex' in window);
  await inPage(page, (q) => q.showSample(), null); // the app starts at the home screen (step 5)

  check('the sample says it is not saved', (await statusText(page)) === 'Sample, not saved: ⌘S saves a copy', await statusText(page));

  // Autosave waits for typing to stop.
  {
    const path = await open(page, 'grover-sample.tex');
    const before = await onDisk(page, path);
    check('a file opened says it is saved automatically', (await statusText(page)) === 'Saved automatically', await statusText(page));
    await cursorAt(page, 'One iteration');
    await page.keyboard.type(' of it, typed slowly', { delay: 120 });
    check('nothing is saved while typing', (await onDisk(page, path)) === before);
    const after = await untilSaved(page, path, await tex(page));
    check('typing is saved about a second after the last key', after > 700 && after < 1500, `${after} ms`);
    check('the saved file is the text as it would be saved', (await onDisk(page, path)) === (await tex(page)));
  }

  // Switching to another app saves at once.
  {
    const path = await open(page, 'homework-sample.tex');
    await cursorAt(page, 'Find the eigenvalues');
    await page.keyboard.type(' quickly');
    await page.evaluate(() => dispatchEvent(new Event('blur')));
    const after = await untilSaved(page, path, await tex(page), 500);
    check('leaving the window saves at once', after < 300, `${after} ms`);
  }

  // Another app changes the file: reloaded, scrolled where it was.
  {
    const path = await open(page, 'grover-sample.tex');
    // Once the circuit is drawn: until then the page is too short to scroll to 400.
    await page.waitForSelector('.b-circuit canvas[data-rendered="yes"]', { timeout: 30000 });
    await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop = 400));
    await page.waitForTimeout(100);
    const changed = load('grover-sample.tex').replace('One iteration', 'A single iteration');
    await put(page, path, changed);
    await page.waitForFunction((t) => (window as unknown as { currentTex: () => string }).currentTex() === t, changed, { timeout: 3000 }).catch(() => {});
    check('a change made in another app is reloaded', (await tex(page)) === changed);
    await page.waitForTimeout(300);
    const top = await page.evaluate(() => document.querySelector('.editor-scroll')!.scrollTop);
    check('the reload keeps the scroll position', Math.abs(top - 400) <= 2, `scrollTop ${top}`);
    check('the status bar says it was reloaded', (await statusText(page)) === 'Reloaded: grover-sample.tex was changed in another app', await statusText(page));
    check('and a note says so', (await notices(page)).includes('Reloaded: grover-sample.tex was changed in another app'), JSON.stringify(await notices(page)));
    check('no question was asked', (await asked(page)).length === 0);
  }

  // The cursor stays where it was across a reload.
  {
    const path = await open(page, 'grover-sample.tex');
    await cursorAt(page, 'one of which is marked');
    const changed = load('grover-sample.tex').replace('One iteration', 'A single iteration');
    await put(page, path, changed);
    await page.waitForFunction((t) => (window as unknown as { currentTex: () => string }).currentTex() === t, changed, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(200);
    await page.keyboard.type(' twice');
    check('the reload keeps the cursor where it was', (await tex(page)) === changed.replace('one of which is marked', 'one of which is marked twice'));
  }

  // A selected block stays selected across a reload.
  {
    const path = await open(page, 'grover-sample.tex');
    await page.evaluate(() => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let at = -1;
      ed.state.doc.forEach((node, offset) => {
        if (at < 0 && node.type.name === 'equation') at = offset;
      });
      ed.chain().focus().setNodeSelection(at).run();
    });
    const changed = load('grover-sample.tex').replace('One iteration', 'A single iteration');
    await put(page, path, changed);
    await page.waitForFunction((t) => (window as unknown as { currentTex: () => string }).currentTex() === t, changed, { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(200);
    const selected = await page.evaluate(() => {
      const sel = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection as unknown as { node?: { type: { name: string } } };
      return sel.node?.type.name ?? null;
    });
    check('a selected equation is still selected after a reload', selected === 'equation', String(selected));
  }

  // The same, with unsaved changes here (autosave off): asked which to keep.
  for (const choice of ['keep', 'reload'] as const) {
    const path = await open(page, 'run-in.tex');
    await inPage(page, (q) => q.setAutosave(false), null);
    await cursorAt(page, 'one of which is marked');
    await page.keyboard.type(' twice');
    const mine = await tex(page);
    check(`autosave off: the status bar says not saved (${choice})`, (await statusText(page)).startsWith('Not saved: ⌘S saves'), await statusText(page));
    check(`and a Save button shows in the toolbar (${choice})`, (await page.locator('.titlebar').getByRole('button', { name: 'Save', exact: true }).count()) === 1);
    const theirs = load('run-in.tex').replace('We are given', 'Suppose we are given');
    await answer(page, choice);
    await put(page, path, theirs);
    await page.waitForTimeout(1500);
    const q = await asked(page);
    check(`asked which version to keep (${choice})`, q.length === 1 && q[0] === 'run-in.tex was changed in another app', JSON.stringify(q));
    if (choice === 'keep') {
      check('Keep QuTeX’s Version leaves the edits here', (await tex(page)) === mine);
      await inPage(page, (q) => q.session().save(), null);
      check('then ⌘S saves them over the other version', (await onDisk(page, path)) === mine);
    } else {
      check('Open the Changed File shows the other version', (await tex(page)) === theirs);
    }
    await inPage(page, (q) => q.setAutosave(true), null);
  }

  // Autosave off: a recovery copy, offered back when the file is opened again.
  {
    const path = await open(page, 'run-in.tex');
    await inPage(page, (q) => q.setAutosave(false), null);
    await cursorAt(page, 'one of which is marked');
    await page.keyboard.type(' (recovered)');
    const mine = await tex(page);
    await page.waitForTimeout(2300);
    const copy = await inPage(page, (q, p: string) => q.fake.kept.get(p)?.text ?? null, path);
    check('autosave off keeps a recovery copy a moment after typing stops', copy === mine);
    check('and leaves the file alone', (await onDisk(page, path)) === load('run-in.tex'));
    // As if the app had stopped without closing the window.
    await inPage(page, (q) => q.session().dispose(), null);
    await answer(page, 'restore');
    await inPage(page, (q, p: string) => q.open(p), path);
    await page.waitForTimeout(300);
    const q = await asked(page);
    check('opening the file offers the changes back', q[0] === 'QuTeX has unsaved changes to run-in.tex', JSON.stringify(q));
    check('Restore Changes shows them, not saved yet', (await tex(page)) === mine && (await statusText(page)).startsWith('Not saved'));

    // Closing asks.
    await answer(page, 'cancel');
    check('closing with unsaved changes asks; Cancel keeps it open', (await inPage(page, (q) => q.session().close(), null)) === false);
    check('the question is the close question', (await asked(page))[0] === 'Do you want to save the changes to run-in.tex?');
    await answer(page, 'save');
    check('Save closes it', (await inPage(page, (q) => q.session().close(), null)) === true);
    check('after saving it', (await onDisk(page, path)) === mine);
    check('and its recovery copy is gone', (await inPage(page, (q, p: string) => q.fake.kept.has(p), path)) === false);
    await inPage(page, (q) => q.setAutosave(true), null);
  }

  // A save that fails.
  {
    const path = await open(page, 'hand-written.tex');
    await inPage(page, (q, p: string) => void q.fake.failing.add(p), path);
    await cursorAt(page, 'basis:');
    await page.keyboard.type(' too');
    await page.waitForTimeout(1300);
    const warn = page.locator('.statusbar > [role="status"].warn');
    check(
      'a failed save shows in the status bar in a few words, whole under the pointer',
      (await warn.count()) === 1 && (await warn.innerText()) === 'Couldn’t save' && ((await warn.getAttribute('title')) ?? '').startsWith('Couldn’t save hand-written.tex: '),
      `${await warn.innerText()} | ${await warn.getAttribute('title')}`,
    );
    check('in red', (await warn.evaluate((el) => getComputedStyle(el).color)) === 'rgb(185, 28, 28)');
    const problem = page.locator('.notice.problem[role="alert"]');
    check('and pops up as a notice at the bottom', (await problem.count()) === 1 && (await problem.innerText()).startsWith('Couldn’t save hand-written.tex'), await problem.innerText().catch(() => ''));
    const box = await problem.boundingBox();
    const caret = async () => inPage(page, () => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      return ed.view.coordsAtPos(ed.state.selection.head).bottom;
    }, null);
    check('the line being typed moves up out from under it', !!box && (await caret()) < box.y, `cursor bottom ${await caret()}, notice top ${box?.y}`);
    await page.keyboard.type(' and');
    await page.waitForTimeout(100);
    check('and stays above it while typing', !!box && (await caret()) < box.y, `cursor bottom ${await caret()}, notice top ${box?.y}`);
    await page.mouse.move(5, 5);
    await page.waitForTimeout(6300);
    check('it stays after six seconds, as a problem does', (await problem.count()) === 1);
    await problem.locator('.notice-close').click();
    check('its × closes it; the status bar still says so', (await problem.count()) === 0 && (await warn.count()) === 1);
    await page.keyboard.type(' so');
    await page.waitForTimeout(1300);
    check('it doesn’t come back while the same problem lasts', (await problem.count()) === 0 && (await warn.count()) === 1);
    await inPage(page, (q, p: string) => void q.fake.failing.delete(p), path);
    await inPage(page, (q) => q.session().save(), null);
    check('⌘S tries again', (await onDisk(page, path)) === (await tex(page)) && (await statusText(page)) === 'Saved automatically');
    await inPage(page, (q, p: string) => void q.fake.failing.add(p), path);
    await page.keyboard.type(' again');
    await page.waitForTimeout(1300);
    check('failing again after a save, it shows again', (await problem.count()) === 1);
    await inPage(page, (q, p: string) => void q.fake.failing.delete(p), path);
    await inPage(page, (q) => q.session().save(), null);
    check('and leaves once the save works', (await problem.count()) === 0 && (await statusText(page)) === 'Saved automatically');
  }

  // A file moved or deleted in another app.
  {
    const path = await open(page, 'template-paper.tex');
    await inPage(page, (q, p: string) => q.fake.remove(p), path);
    await page.waitForTimeout(1200);
    check('a file moved or deleted shows in the status bar', (await statusText(page)) === 'File moved or deleted', await statusText(page));
    check('and as a notice', JSON.stringify(await notices(page)) === '["template-paper.tex was moved or deleted. ⌘S saves it again where it was."]', JSON.stringify(await notices(page)));
    await cursorAt(page, 'Introduction');
    await page.keyboard.type(' and aims');
    await page.waitForTimeout(1300);
    check('autosave doesn’t put it back', (await onDisk(page, path)) === null);
    await inPage(page, (q) => q.session().save(), null);
    check('⌘S does', (await onDisk(page, path)) === (await tex(page)));
  }

  // The sample: ⌘S asks where to save it, then it is a file.
  {
    await inPage(page, (q) => q.showSample(), null);
    await page.waitForTimeout(300);
    await cursorAt(page, 'One iteration');
    await page.keyboard.type(' of it');
    await page.waitForTimeout(1300);
    check('the sample is not autosaved', (await inPage(page, (q) => [...q.fake.files.keys()].includes('/sample/my-grover.tex'), null)) === false);
    const saveButton = page.locator('.titlebar').getByRole('button', { name: /^Save/ });
    check('the toolbar has a Save… button for it', (await saveButton.count()) === 1 && (await saveButton.innerText()).trim() === 'Save…', await saveButton.innerText().catch(() => ''));
    await answer(page, '/sample/my-grover.tex');
    await saveButton.click();
    await page.waitForTimeout(200);
    check('Save… saves the sample where asked, as ⌘S does', (await onDisk(page, '/sample/my-grover.tex')) === (await tex(page)));
    check('the title bar then shows the new name and no Sample tag', (await page.locator('.docname').innerText()) === 'my-grover.tex');
    check('and no Save button, as autosave saves it now', (await saveButton.count()) === 0);
  }

  // His paper: how long working out the file's text takes (on every key).
  if (existsSync(paper)) {
    const path = await open(page, 'paper.tex', readFileSync(paper, 'utf8'));
    await cursorAt(page, 'the');
    await page.keyboard.type(' x');
    // WebKit rounds performance.now(), so time 200 in a row.
    const ms = await page.evaluate(() => {
      const f = (window as unknown as { currentTex: () => string }).currentTex;
      const t = performance.now();
      for (let i = 0; i < 200; i++) f();
      return (performance.now() - t) / 200;
    });
    console.log(`his paper: the file's text takes ${ms.toFixed(2)} ms to work out (mean of 200)`);
    check('working out the file’s text is quick enough for every key', ms < 8, `${ms} ms`);
    const after = await untilSaved(page, path, await tex(page));
    check('his paper is autosaved too', after < 1500, `${after} ms`);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`save checks: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
