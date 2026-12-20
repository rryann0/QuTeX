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

  // A line typed in the page shows its file once the keyboard leaves it.
  await page.evaluate(() => {
    (window as unknown as Hooks).qutex.fake.put('/Users/me/thesis/sections/extra.tex', '\\section{Extra}\n\nOne more   section.\n\n\\input{sections/deeper}\n');
    (window as unknown as Hooks).qutex.fake.put('/Users/me/thesis/sections/deeper.tex', 'Words of a file in it.\n');
  });
  const paper = (await now()).main;
  const count = (await edges()).length;
  const typeLine = async (after: string, line: string) => {
    await typeAfter(after, '');
    await page.keyboard.press('Meta+Shift+L');
    await page.waitForSelector('.cm-focused');
    await page.keyboard.type(line);
  };
  await typeLine('New text.', '\\input{sections/extra}');
  await page.waitForTimeout(1600); // saved meanwhile
  check('the line stays a line while it is typed', (await edges()).length === count);
  await page.keyboard.press('Escape');
  await block('One more').waitFor({ timeout: 5000 });
  check('left, it shows the file and the one in it', (await edges()).join().includes('start sections/extra.tex,start sections/deeper.tex,end sections/deeper.tex,end sections/extra.tex'), (await edges()).join());
  check('numbered with the rest', (await page.locator('.outline').innerText()).includes('Extra'));
  await page.waitForTimeout(1500);
  check('saved in the file it was typed in, the new files as they were', (await onDisk('sections/summary.tex'))!.includes('\\input{sections/extra}') && (await onDisk('sections/extra.tex'))!.includes('more   section'), await onDisk('sections/summary.tex'));
  await typeAfter('Words of a file', ' And more.');
  await page.waitForFunction(() => (window as unknown as Hooks).qutex.fake.files.get('/Users/me/thesis/sections/deeper.tex')!.text.includes('And more.'), null, { timeout: 5000 }).catch(() => {});
  check('typing in it is saved in it', (await onDisk('sections/deeper.tex')) === 'Words of a file in it. And more.\n', await onDisk('sections/deeper.tex'));
  await compiled();
  check('TeX takes it', (await page.locator('.block-error').count()) === 0);
  await picture('files-typed');
  check('nothing was asked, and nothing reloaded', (await page.evaluate(() => (window as unknown as Hooks).qutex.fake.asked)).length === 0 && !(await page.locator('.notice').allInnerTexts()).join().includes('extra'));
  for (let i = 0; i < 12 && (await edges()).length > count; i++) await page.keyboard.press('Meta+z');
  check('⌘Z gives the line back', (await edges()).length === count && (await page.evaluate(() => (window as unknown as Hooks).qutexEditor.state.doc.children.some((n) => n.type.name === 'raw' && n.attrs.latex === '\\input{sections/extra}'))), (await edges()).join());
  for (let i = 0; i < 12 && (await now()).files.find((f) => f.path === 'sections/summary.tex')!.text.includes('extra'); i++) await page.keyboard.press('Meta+z');
  check('and then the text before it', (await now()).main === paper && !(await onDisk('sections/extra.tex'))!.includes('undefined'));

  // One that isn't there yet: shown when it comes.
  await typeLine('New text.', '\\input{sections/later}');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => (window as unknown as Hooks).qutex.fake.files.get('/Users/me/thesis/sections/summary.tex')!.text.includes('later'), null, { timeout: 5000 });
  check('a file that isn’t there leaves the line, and says so', (await edges()).length === count && (await page.locator('.file-missing').innerText()).startsWith('sections/later.tex isn’t there yet.'), (await page.locator('.file-missing').allInnerTexts()).join());
  await page.evaluate(() => (window as unknown as Hooks).qutex.fake.put('/Users/me/thesis/sections/later.tex', 'It came later.\n'));
  await block('It came later').waitFor({ timeout: 5000 }).catch(() => {});
  check('and shows once it is', (await edges()).join().includes('start sections/later.tex'), (await edges()).join());

  // The same file again: a line that says so.
  await typeLine('It came later', '\\input{sections/intro}');
  await page.keyboard.press('Escape');
  await compiled();
  const again = page.locator('.b-raw[data-again]');
  await again.locator('.raw-quiet').waitFor({ timeout: 5000 }).catch(() => {});
  check('a file used twice is named where it comes again', (await again.locator('.raw-quiet').evaluate((e) => getComputedStyle(e, '::before').content).catch(() => '')).includes('sections/intro.tex'), await again.count().then(String));
  await again.scrollIntoViewIfNeeded().catch(() => {});
  await picture('files-again');

  // A new file, from the insert list: its name typed, then made by the button.
  await typeAfter('It came later', '');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/file');
  await page.locator('.slash [data-kind="file"]').click();
  await page.waitForSelector('.cm-focused');
  await page.keyboard.type('sections/made');
  await page.keyboard.press('Escape');
  const offer = page.locator('.file-missing');
  await offer.waitFor({ timeout: 5000 }).catch(() => {});
  check('“Another file” takes a name, and offers to make the file', (await offer.innerText()).startsWith('sections/made.tex isn’t there yet.'), (await offer.allInnerTexts()).join());
  await offer.scrollIntoViewIfNeeded();
  await picture('files-make');
  await offer.locator('button').click();
  await lineOf('start', 'sections/made.tex').waitFor({ timeout: 5000 }).catch(() => {});
  await page.keyboard.type('Typed in a new file.');
  await page.waitForFunction(() => (window as unknown as Hooks).qutex.fake.files.get('/Users/me/thesis/sections/made.tex')?.text.includes('Typed'), null, { timeout: 5000 }).catch(() => {});
  check('made, it is there to type in, and saved as its own file', (await onDisk('sections/made.tex')) === 'Typed in a new file.\n' && (await onDisk('sections/later.tex'))!.includes('\\input{sections/made}'), `${await onDisk('sections/made.tex')} ${await onDisk('sections/later.tex')}`);
  check('the offer goes with it', (await offer.count()) === 0);
  await picture('files-made');

  // Two lines in one block.
  await page.evaluate(() => {
    for (const n of ['one', 'two']) (window as unknown as Hooks).qutex.fake.put(`/Users/me/thesis/${n}.tex`, `File ${n}.\n`);
  });
  await typeLine('Typed in a new file', '\\input{one}\n\\input{two}');
  await page.keyboard.press('Escape');
  await block('File two.').waitFor({ timeout: 5000 }).catch(() => {});
  check('two lines in one block bring in both', (await edges()).join().includes('start one.tex,end one.tex,start two.tex,end two.tex'), (await edges()).join());
  await compiled();
  check('TeX takes them all', (await page.locator('.block-error').count()) === 0);

  // In Panes the same is a row of the insert list.
  await page.evaluate(() => (window as unknown as Hooks).qutex.setLayout('panes'));
  check('Panes lists it too', await page.locator('.insert [data-kind="file"]').waitFor({ timeout: 5000 }).then(() => true, () => false));
  await page.evaluate(() => (window as unknown as Hooks).qutex.setLayout('page'));

  // A chapter opened by itself, in the samples' own folder: its files are
  // found, and it compiles, from its document's.
  const real = fileURLToPath(folder);
  await page.evaluate(([at, all]) => {
    for (const [path, text] of all) (window as unknown as Hooks).qutex.fake.put(at + path, text);
  }, [real, [...files]] as const);
  await page.evaluate((p) => (window as unknown as Hooks).qutex.open(p), `${real}sections/algorithm.tex`);
  await page.waitForFunction(() => (window as unknown as Hooks).currentTex().includes('two reflections') && !(window as unknown as Hooks).currentTex().includes('documentclass'));
  const part = page.locator('.notice', { hasText: 'part of paper.tex' });
  await part.waitFor({ timeout: 5000 }).catch(() => {});
  check('a chapter by itself is drawn with its main file’s commands', (await page.locator('.ProseMirror .katex-error').count()) === 0 && (await page.locator('.ProseMirror .math .katex').count()) > 2 && (await page.locator('.ProseMirror > .b-thm').innerText()).startsWith('Lemma 1'), await page.locator('.ProseMirror').innerText());
  check('the files it brings in are found from that file’s folder', (await edges()).join() === 'start sections/oracle.tex,end sections/oracle.tex' && (await page.locator('.file-missing').count()) === 0, (await edges()).join());
  await compiled();
  const made = await page.evaluate(() => {
    const { errors, failure, pdf } = (window as unknown as Hooks).qutex.compiler().getStatus();
    return { errors: errors.map((e) => e.message), failure, pdf: !!pdf };
  });
  check('and it compiles to a PDF of its own pages', made.pdf && !made.failure && made.errors.length === 0, JSON.stringify(made));
  check('none of it written beside the chapter', !readdirSync(new URL('sections/', folder)).some((f) => f.endsWith('.pdf')));
  await picture('files-chapter');
  await part.getByRole('button', { name: 'Open paper.tex' }).click();
  check('its notice opens that file', (await page.evaluate(() => (window as unknown as Hooks).qutex.fake.windows)).includes(`open ${real}paper.tex`), (await page.evaluate(() => (window as unknown as Hooks).qutex.fake.windows)).join());

  // What a block typed there needs and the main file doesn't have: offered, and added there.
  const inReal = (path: string) => page.evaluate((p) => (window as unknown as Hooks).qutex.fake.files.get(p)!.text, real + path);
  const put = (path: string, text: string) => page.evaluate(([p, t]) => (window as unknown as Hooks).qutex.fake.put(p, t), [real + path, text] as const);
  await typeAfter('The two reflections', ' Then measure.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/table');
  await page.keyboard.press('Enter');
  const needs = page.locator('.notice', { hasText: 'doesn’t have' });
  await needs.waitFor({ timeout: 5000 }).catch(() => {});
  check('a package its main file lacks is offered', (await needs.innerText()).startsWith('This needs \\usepackage{booktabs}, which paper.tex doesn’t have.') && !(await inReal('paper.tex')).includes('booktabs'), await needs.innerText());
  await picture('files-needs');
  await needs.getByRole('button', { name: 'Add to paper.tex' }).click();
  await page.waitForFunction((p) => (window as unknown as Hooks).qutex.fake.files.get(p)!.text.includes('booktabs'), `${real}paper.tex`, { timeout: 5000 }).catch(() => {});
  check('and added there, its other lines as they were', (await inReal('paper.tex')) === files.get('paper.tex')!.replace('amsthm}\n', 'amsthm}\n\\usepackage{booktabs}\n'), await inReal('paper.tex'));
  await page.locator('.notice', { hasText: 'Added \\usepackage{booktabs} to paper.tex' }).waitFor({ timeout: 5000 }).catch(() => {});
  check('the notice says so, and the offer goes', (await page.locator('.notice', { hasText: 'Added \\usepackage{booktabs} to paper.tex' }).count()) === 1 && (await needs.count()) === 0, (await page.locator('.notice').allInnerTexts()).join(' | '));
  await compiled();
  const errorsNow = () => page.evaluate(() => (window as unknown as Hooks).qutex.compiler().getStatus().errors.map((e) => e.message));
  check('the chapter compiles with it', (await errorsNow()).length === 0, (await errorsNow()).join());

  // The main file's commands and kinds changed in another window: drawn so
  // here, the cursor and ⌘Z kept.
  const steps = () => page.evaluate(() => (window as unknown as Hooks).qutexEditor.can().undo());
  const serialNow = await page.evaluate(() => ((document.querySelector('.ProseMirror') as HTMLElement).dataset.same = 'yes'));
  await put('commands.tex', files.get('commands.tex')!.replace('{Lemma}', '{Hilfssatz}'));
  const heading = page.locator('.ProseMirror > .b-thm').first();
  await page.waitForFunction(() => document.querySelector('.ProseMirror > .b-thm')!.textContent!.includes('Hilfssatz'), null, { timeout: 8000 }).catch(() => {});
  check('a change to the main file’s preamble is drawn in the chapter', (await heading.innerText()).startsWith('Hilfssatz 1'), await heading.innerText());
  check('without making the page again, so ⌘Z still works', serialNow === (await page.locator('.ProseMirror').getAttribute('data-same')) && (await steps()));
  // One that changes how the text reads makes the blocks again.
  await put('sections/algorithm.tex', (await inReal('sections/algorithm.tex')) + '\n\\begin{hint}\nCount the turns.\n\\end{hint}\n');
  await page.waitForFunction(() => document.querySelector('.ProseMirror > .b-raw')?.textContent?.includes('hint'), null, { timeout: 8000 }).catch(() => {});
  check('an environment the main file doesn’t define is raw LaTeX', (await page.locator('.ProseMirror > .b-raw', { hasText: 'hint' }).count()) === 1);
  await put('commands.tex', files.get('commands.tex')! + '\\newtheorem{hint}{Hint}\n');
  await page.waitForFunction(() => document.querySelectorAll('.ProseMirror > .b-thm').length === 2, null, { timeout: 8000 }).catch(() => {});
  check('and a theorem once that file does', (await page.locator('.ProseMirror > .b-thm').nth(1).innerText().catch(() => '')).startsWith('Hint 1') && (await page.evaluate(() => (window as unknown as Hooks).currentTex())).includes('Then measure.'), await page.locator('.ProseMirror').innerText());

  // A chapter of the subfiles package: a document whose class names its main one.
  const subs = fileURLToPath(new URL('../tests/fixtures/subfiles/', import.meta.url));
  await page.evaluate((all) => {
    for (const [path, text] of all) (window as unknown as Hooks).qutex.fake.put(path, text);
  }, ['main.tex', 'sections/queries.tex', 'tables/gates.tex'].map((p) => [subs + p, readFileSync(subs + p, 'utf8')] as const));
  await page.evaluate((p) => (window as unknown as Hooks).qutex.open(p), `${subs}sections/queries.tex`);
  await page.waitForFunction(() => (window as unknown as Hooks).currentTex().includes('How many queries'));
  const ofMain = page.locator('.notice', { hasText: 'part of main.tex' });
  await ofMain.waitFor({ timeout: 5000 }).catch(() => {});
  check('a subfile is drawn with its main file’s kinds and commands and its own, and says whose it is', (await page.locator('.ProseMirror > .b-thm').innerText()).startsWith('Fact 1') && (await page.locator('.ProseMirror .katex-error').count()) === 0 && (await page.locator('.ProseMirror .math .katex').count()) === 2 && (await ofMain.count()) === 1, await page.locator('.ProseMirror').innerText());
  await compiled();
  const sub = await page.evaluate(() => {
    const { errors, failure, pdf } = (window as unknown as Hooks).qutex.compiler().getStatus();
    return { errors: errors.map((e) => e.message), failure, pdf: !!pdf };
  });
  check('and TeX reads it as it is', sub.pdf && !sub.failure && !sub.errors.length, JSON.stringify(sub));
  await picture('files-subfile');

  // That main document: the chapter shown in it, with a picture named from the
  // chapter's folder, and a table with its rows in a file.
  await page.evaluate((p) => (window as unknown as Hooks).qutex.open(p), `${subs}main.tex`);
  await page.waitForFunction(() => (window as unknown as Hooks).currentTex().includes('The gates'));
  await page.waitForSelector('.b-file');
  const subText = () => page.evaluate(() => (window as unknown as Hooks).currentTex()).then(unpack);
  check('\\subfile shows the chapter in its place', (await edges()).join() === 'start sections/queries.tex,end sections/queries.tex' && (await page.locator('.ProseMirror > .b-thm').innerText()).startsWith('Fact 1'), (await edges()).join());
  await page.locator('.b-image .fig-picture img').waitFor({ timeout: 5000 }).catch(() => {});
  check('a picture in it is found from its own folder', (await page.locator('.b-image .fig-picture img').count()) === 1, await page.locator('.b-image').innerText());
  check('a table’s rows come from their file, merged cells drawn', (await page.locator('.tbl td[rowspan="2"]').innerText()) === 'Gate' && (await page.locator('.tbl td[colspan="2"]').innerText()) === 'Qubits', await page.locator('.b-table').innerText());
  await compiled();
  const whole = await page.evaluate(() => {
    const { errors, failure, pdf } = (window as unknown as Hooks).qutex.compiler().getStatus();
    return { errors: errors.map((e) => e.message), failure, pdf: !!pdf };
  });
  check('and TeX reads them all', whole.pdf && !whole.failure && !whole.errors.length, JSON.stringify(whole));
  const asWas = await subText();
  await page.locator('.tbl td', { hasText: 'Toffoli' }).click();
  check('the toolbar says which file its rows are in', (await page.locator('.tbl-file').innerText()).includes('tables/gates.tex'), await page.locator('.tbl-tools').innerText());
  await page.evaluate(() => {
    const e = (window as unknown as Hooks).qutexEditor;
    e.commands.setTextSelection(e.state.selection.$from.end());
  });
  await page.keyboard.type(' gate');
  const typed = await subText();
  check('typed in, only that file is written', typed.main === asWas.main && typed.files.every((f) => f.path === 'tables/gates.tex' ? /^% The rows[^]*Toffoli gate +&[^]*\\end\{tabular\}\n$/.test(f.text) : f.text === asWas.files.find((w) => w.path === f.path)!.text), JSON.stringify(typed.files.find((f) => f.path === 'tables/gates.tex')));
  await page.locator('.b-table').scrollIntoViewIfNeeded();
  await picture('files-table');
  // \\input typed in the chapter: a file of its folder.
  await page.evaluate((p) => (window as unknown as Hooks).qutex.fake.put(p, 'Beside the chapter.\n'), `${subs}sections/beside.tex`);
  await page.evaluate(() => {
    const e = (window as unknown as Hooks).qutexEditor;
    let at = 0;
    e.state.doc.forEach((n, pos) => void (n.type.name === 'theorem' && (at = pos + n.nodeSize)));
    e.view.dispatch(e.state.tr.insert(at, e.schema.nodes.raw.create({ latex: '\\input{beside}' })));
  });
  await page.waitForFunction(() => document.querySelector('.b-file[data-path="sections/beside.tex"]'), null, { timeout: 5000 }).catch(() => {});
  check('a file an \\input in the chapter names is looked for in the chapter’s folder', (await page.locator('.b-file[data-path="sections/beside.tex"]').count()) === 2, (await edges()).join());

  await page.evaluate(() => (window as unknown as Hooks).qutex.open('/Users/me/thesis/paper.tex'));
  await page.waitForFunction(() => (window as unknown as Hooks).currentTex().includes('documentclass'));
  await page.waitForSelector('.b-file');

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
