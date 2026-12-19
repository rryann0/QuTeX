// The files a document brings in with \input (v0.5 step 7, round 2) in
// Playwright's WebKit: shown in their places, numbered as one document,
// typed in and saved each to its own file, TeX given what isn't saved yet,
// errors and the PDF's spots on the right blocks, a file moved and taken out,
// and a change by another app taken in. Starts its own Vite server; needs TeX.
//
//   node scripts/input-check.ts [folder for pictures]

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';
import { unpack } from '../src/latex/inputs.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const folder = new URL('../tests/fixtures/files/', import.meta.url);
const files = new Map(readdirSync(folder, { recursive: true }).map(String).filter((p) => p.endsWith('.tex')).map((p) => [p, readFileSync(new URL(p, folder), 'utf8')]));
const PORT = Number(process.env.PORT ?? 1440);
const [, , shots] = process.argv;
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

type Hooks = { qutex: NonNullable<DevHooks['qutex']>; currentTex: () => string; qutexEditor: Editor };

try {
  const page = await (await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => check('no errors in the page', false, e.message));
  const picture = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, `${name}.png`) })));
  const onDisk = (path: string) => page.evaluate((p) => (window as unknown as Hooks).qutex.fake.files.get(`/Users/me/thesis/${p}`)?.text, path);
  const now = async () => unpack(await page.evaluate(() => (window as unknown as Hooks).currentTex()));
  const edges = () => page.locator('.ProseMirror > .b-file').evaluateAll((els) => els.map((e) => `${(e as HTMLElement).dataset.edge} ${(e as HTMLElement).dataset.path}`));
  const block = (words: string) => page.locator('.ProseMirror > .block').filter({ hasText: words }).first();
  const typeAfter = async (words: string, text: string) => {
    await block(words).click({ position: { x: 4, y: 10 } });
    await page.evaluate(() => {
      const e = (window as unknown as Hooks).qutexEditor;
      e.commands.setTextSelection(e.state.selection.$from.end());
    });
    await page.keyboard.type(text);
  };
  const compiled = () => page.waitForFunction(() => (window as unknown as Hooks).qutex.compiler().getStatus().upToDate, null, { timeout: 60_000 });

  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => 'qutex' in window);
  await page.evaluate((all) => {
    for (const [path, text] of all) (window as unknown as Hooks).qutex.fake.put(`/Users/me/thesis/${path}`, text);
  }, [...files]);
  await page.evaluate(() => (window as unknown as Hooks).qutex.open('/Users/me/thesis/paper.tex'));
  await page.waitForSelector('.b-file');
  check('each file stands in its place', (await edges()).join() === ['start sections/intro.tex', 'end sections/intro.tex', 'start sections/algorithm.tex', 'start sections/oracle.tex', 'end sections/oracle.tex', 'end sections/algorithm.tex', 'start sections/summary.tex', 'end sections/summary.tex'].join(), (await edges()).join());
  await compiled();
  await picture('files-top');
  check('the text it all came from is unchanged', (await now()).main === files.get('paper.tex') && (await now()).files.every((f) => f.text === files.get(f.path)));
  check('one document: sections, the lemma and the reference are numbered across files', /3\.1\s*The oracle/.test(await page.locator('.outline').innerText()) && (await page.locator('.outline').innerText()).includes('Lemma 1'), await page.locator('.outline').innerText());
  check('the commands of a file in the preamble are drawn', (await page.locator('.ProseMirror .katex-error, .ProseMirror .math code').count()) === 0 && (await page.locator('.ProseMirror .math .katex').count()) > 5);
  const lineOf = (edge: string, path: string) => page.locator(`.b-file[data-edge="${edge}"][data-path="${path}"]`);
  const said = async (edge: string) => [await lineOf(edge, 'sections/oracle.tex').getAttribute('data-in'), await lineOf(edge, 'sections/algorithm.tex').getAttribute('data-in')].join();
  check('a file inside another says which one it is in, where it starts and ends', (await said('start')) === 'sections/algorithm.tex,' && (await said('end')) === 'sections/algorithm.tex,', `${await said('start')} ${await said('end')}`);
  await page.locator('.b-file[data-edge="start"]').nth(1).evaluate((e) => e.scrollIntoView({ block: 'start' }));
  await picture('files-nested');

  await page.locator('.editor-scroll').evaluate((e) => (e.scrollTop = 0));
  const below = () => block('How many queries').evaluate((e) => e.getBoundingClientRect().top);
  const top = await below();
  await block('finds the marked item').click({ position: { x: 4, y: 10 } });
  check('selecting a file’s last block moves nothing below it', (await block('finds the marked item').getAttribute('class'))!.includes('selected') && (await below()) === top, `${top} to ${await below()}`);

  // Typing goes to the file the block is in, and is saved there alone.
  const stamps = () => page.evaluate(() => [...(window as unknown as Hooks).qutex.fake.files].map(([p, f]) => `${p.slice(17)} ${f.stamp}`));
  const before = await stamps();
  await typeAfter('nothing else changes', ' It is its own inverse.');
  await page.waitForFunction(() => (window as unknown as Hooks).qutex.fake.files.get('/Users/me/thesis/sections/oracle.tex')!.text.includes('inverse'));
  check('text typed in a file is saved in that file', (await onDisk('sections/oracle.tex')) === files.get('sections/oracle.tex')!.replace('changes.', 'changes. It is its own inverse.'), await onDisk('sections/oracle.tex'));
  const changed = (await stamps()).filter((x) => !before.includes(x)).map((x) => x.split(' ')[0]);
  check('and no other file is written', changed.join() === 'sections/oracle.tex', `${changed.join()}\n${await onDisk('paper.tex')}`);

  // TeX is given what isn't saved yet, and its errors land on the block.
  await page.evaluate(() => (window as unknown as Hooks).qutex.setAutosave(false));
  await typeAfter('The two reflections', ' ');
  await page.keyboard.press('Meta+Shift+L');
  await page.keyboard.type('\\oops');
  await page.waitForFunction(() => (window as unknown as Hooks).qutex.compiler().getStatus().errors.length > 0, null, { timeout: 60_000 });
  const note = page.locator('.block-error');
  const line = (await now()).files.find((f) => f.path === 'sections/algorithm.tex')!.text.split('\n').findIndex((l) => l.includes('\\oops')) + 1;
  check('an error is on its block, with the line in its file', (await note.innerText()).includes(`sections/algorithm.tex, line ${line}`), await note.innerText());
  check('from text not saved yet', !(await onDisk('sections/algorithm.tex'))!.includes('oops'));
  await note.scrollIntoViewIfNeeded();
  await picture('files-error');
  await page.keyboard.press('Escape');
  await block('oops').click({ button: 'right' });
  await page.evaluate(() => (window as unknown as Hooks).qutex.fake.menu!.pick('Delete Block'));
  await compiled();
  check('gone with the mistake', (await note.count()) === 0);
  await page.evaluate(() => (window as unknown as Hooks).qutex.setAutosave(true));

  // Between the PDF and the text.
  await page.evaluate(() => (window as unknown as Hooks).qutex.setLayout('panes'));
  await page.waitForSelector('.rightpane canvas.pdf-page[data-rendered="yes"]', { timeout: 30_000 });
  const pdfPath = await page.evaluate(() => (window as unknown as Hooks).qutex.compiler().getStatus().pdf!.path);
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await (await fetch(`http://localhost:${PORT}/__qutex/pdf?path=${encodeURIComponent(pdfPath)}`)).arrayBuffer()) }).promise;
  const first = await pdf.getPage(1);
  const vp = first.getViewport({ scale: 1 });
  const item = (await first.getTextContent()).items.find((it) => 'str' in it && it.str.includes('flips'));
  if (!item || !('str' in item)) throw new Error('no such words in the PDF');
  const [x, y] = vp.convertToViewportPoint(item.transform[4] + item.width / 2, item.transform[5] + 3);
  const sheet = page.locator('.pdf-sheet[data-page="1"]');
  const scale = await sheet.evaluate((el, w) => el.clientWidth / w, vp.width);
  await sheet.click({ position: { x: x * scale, y: y * scale } });
  await page.waitForFunction(() => (window as unknown as Hooks).qutexEditor.state.selection.$from.parent.textContent.includes('flips'), null, { timeout: 10_000 }).catch(() => {});
  check('a click on the PDF goes to the block in its file', await page.evaluate(() => (window as unknown as Hooks).qutexEditor.state.selection.$from.parent.textContent.includes('flips')));
  await picture('files-panes');
  await page.evaluate(() => (window as unknown as Hooks).qutex.setLayout('page'));

  // A selection that runs out of a file can't be deleted.
  const was = await now();
  await page.evaluate(() => {
    const e = (window as unknown as Hooks).qutexEditor;
    const at = (has: string) => {
      let found = 0;
      e.state.doc.forEach((n, pos) => void (n.textContent.includes(has) && !found && (found = pos)));
      return found + 4;
    };
    e.commands.setTextSelection({ from: at('Grover’s algorithm finds'), to: at('How many queries') });
    e.view.focus();
  });
  await page.keyboard.press('Backspace');
  check('a deletion across a file’s edge is refused, and said', JSON.stringify(await now()) === JSON.stringify(was) && (await page.locator('.notice').allInnerTexts()).join().includes('sections/intro.tex'), (await page.locator('.notice').allInnerTexts()).join());
  await picture('files-refused');

  // Arrows stop at a file's name; ⋯ has what a file can do.
  await block('Counting the reflections').click({ position: { x: 4, y: 10 } });
  await page.keyboard.press('ArrowDown');
  check('↓ reaches the file’s name', await page.evaluate(() => (window as unknown as Hooks).qutexEditor.state.selection.toJSON().type === 'node'));
  await picture('files-selected');
  const menu = (label: string) => page.evaluate((l) => (window as unknown as Hooks).qutex.fake.menu!.pick(l), label);
  const items = () => page.evaluate(() => (window as unknown as Hooks).qutex.fake.menu!.items);
  await page.locator('.block-tag button').click();
  check('its menu moves the file or takes it out', (await items()).join() === 'Take File Out of Document,— Move Up,Move Down,— Copy LaTeX', (await items()).join());
  await menu('Copy LaTeX');
  await page.waitForTimeout(600);
  check('Copy LaTeX gives its \\input line', (await page.evaluate(() => (window as unknown as Hooks).qutex.fake.copied.at(-1))) === '\\input{sections/algorithm} % the main part');
  await page.locator('.block-tag button').click();
  await menu('Move Down');
  check('moved past the next file, whole', (await now()).main.indexOf('sections/summary') < (await now()).main.indexOf('sections/algorithm') && (await edges()).at(-1) === 'end sections/algorithm.tex', (await edges()).join());
  await page.waitForTimeout(600); // past the time one step of undo takes in
  await page.locator('.block-tag button').click();
  await menu('Take File Out of Document');
  check('taken out: its line and blocks go, the file stays', !(await now()).main.includes('sections/algorithm') && (await page.locator('.ProseMirror > .b-file').count()) === 4 && !!(await onDisk('sections/algorithm.tex')));
  await page.keyboard.press('Meta+z');
  await page.keyboard.press('Meta+z');
  check('⌘Z puts it back where it was', (await now()).main === files.get('paper.tex'), (await now()).main.slice(-300));
  await page.waitForTimeout(1500);

  // Another app's change to one of the files.
  await page.evaluate(() => (window as unknown as Hooks).qutex.fake.put('/Users/me/thesis/sections/summary.tex', '\\section{Changed elsewhere}\n\nNew text.\n'));
  await page.locator('.ProseMirror h2').filter({ hasText: 'Changed elsewhere' }).waitFor({ timeout: 5000 });
  check('the notice names the file', (await page.locator('.notice').allInnerTexts()).join().includes('Reloaded: sections/summary.tex was changed'), (await page.locator('.notice').allInnerTexts()).join());
  check('a change by another app comes in, and nothing is asked', (await page.evaluate(() => (window as unknown as Hooks).qutex.fake.asked)).length === 0);

  // A narrow window.
  await page.setViewportSize({ width: 735, height: 900 });
  await page.waitForTimeout(400);
  await picture('files-narrow');
} finally {
  await browser.close();
  await server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
