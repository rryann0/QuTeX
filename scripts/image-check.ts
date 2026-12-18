// v0.3 step 3 in the real editor, in Playwright's WebKit: image figures
// (docs/SPEC.md, "Figure"). The documents are held in memory (src/file/fake.ts)
// but under real folders, so their images are real files, read and copied by
// the dev server the way the app's back end does (scripts/dev-images.ts).
// The toolbar's Figure button with the Open dialog's answer queued; the file
// copied into figures/ under its tidied name, reused, numbered, used where
// it is, a HEIC made into a PNG; an SVG and a text file refused; a pasted
// image and dropped files, with the line showing where they go; Half, 80%,
// Full, the slider, Settings; ⌘Z; a missing file, Replace…, and the file
// coming back when the window comes forward; the test file (his paper's
// form, a caption above, own size, an image from TeX's tree, the raw ones)
// byte for byte, in two columns with Full width; Three panes; the sample
// asking to be saved first. What the app wrote is compiled with latexmk.
// Starts its own Vite server.
//
//   node scripts/image-check.ts

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Locator, Page } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const fixture = (f: string) => readFileSync(new URL(f, fixtures), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1433, strictPort: true } });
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

// ---- The folders: documents in their own, the images to put in elsewhere -----
const work = mkdtempSync(join(tmpdir(), 'qutex-image-'));
const from = join(work, 'from');
mkdirSync(join(from, 'other'), { recursive: true });
const PNG = readFileSync(new URL('figures/grover-success.png', fixtures));
const JPG = readFileSync(new URL('figures/grover-success.jpg', fixtures));
writeFileSync(join(from, 'Plot One.png'), PNG);
cpSync(new URL('figures/grover-success.pdf', fixtures), join(from, 'grover-success.pdf'));
// The same name once tidied, a different picture.
execFileSync('/usr/bin/sips', ['-s', 'format', 'png', fileURLToPath(new URL('figures/grover-success.jpg', fixtures)), '--out', join(from, 'other', 'plot one.png')], { stdio: 'pipe' });
execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', join(from, 'Plot One.png'), '--out', join(from, 'photo.heic')], { stdio: 'pipe' });
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>';
const folder = (name: string) => {
  const f = join(work, name);
  mkdirSync(f, { recursive: true });
  return f;
};
const figuresIn = (f: string) => (existsSync(join(f, 'figures')) ? readdirSync(join(f, 'figures')).filter((n) => !n.startsWith('.')).sort() : []);
const same = (a: string, b: Buffer) => existsSync(a) && readFileSync(a).equals(b);
const isPng = (p: string) => existsSync(p) && readFileSync(p).subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]));

// ---- The page ----------------------------------------------------------------------
type Q = Required<DevHooks>['qutex'];
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
const inEditor = <T, A>(page: Page, fn: (ed: Editor, arg: A) => T, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
      return (0, eval)(`(${source})`)(ed, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
const notes = (page: Page) => page.locator('.notice .notice-text').allInnerTexts();
const closeNotes = (page: Page) =>
  page.evaluate(() => document.querySelectorAll<HTMLElement>('.notice button[aria-label="Close notice"]').forEach((b) => b.click()));
const noted = async (page: Page, text: string, timeout = 5000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if ((await notes(page)).some((n) => n.includes(text))) return true;
    await page.waitForTimeout(50);
  }
  return false;
};

// A document at `path` on the real disk's folders, its text held in memory.
async function openAt(page: Page, path: string, text: string) {
  await inPage(page, (q, [p, t]: [string, string]) => {
    q.fake.put(p, t);
    return q.open(p);
  }, [path, text] as [string, string]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(150);
}
const queue = (page: Page, ...answers: string[]) => inPage(page, (q, a: string[]) => void q.fake.answers.push(...a), answers);
const asked = (page: Page) => inPage(page, (q) => [...q.fake.asked], null);

async function layout(page: Page, to: 'page' | 'panes') {
  await inPage(page, (q, l: 'page' | 'panes') => q.setLayout(l), to);
  await page.waitForTimeout(150);
}

// The image figures in the document, as their attributes and caption.
type I = { id: string; path: string; width: number | null; unit: string; label: string | null; placement: string | null; wide: boolean; captionAbove: boolean; caption: string };
const images = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: unknown[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'image' && all.push({ ...n.attrs, caption: n.textContent })));
      return all;
    },
    null,
  ) as Promise<I[]>;
const kinds = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: string[] = [];
      ed.state.doc.forEach((n) => void all.push(n.type.name === 'paragraph' ? `p:${n.textContent.slice(0, 12)}` : n.type.name));
      return all;
    },
    null,
  );
async function until<T>(page: Page, get: () => Promise<T>, test: (v: T) => boolean, timeout = 10000): Promise<T> {
  const end = Date.now() + timeout;
  let v = await get();
  while (!test(v) && Date.now() < end) {
    await page.waitForTimeout(50);
    v = await get();
  }
  return v;
}
const imageCount = (page: Page, n: number) => until(page, () => images(page), (is) => is.length === n);

// The nth image figure as shown, drawn or not.
const figure = (page: Page, nth: number) => page.locator('.b-image').nth(nth);
async function drawn(where: Locator, timeout = 20000) {
  return where
    .locator('img[data-rendered="yes"], canvas[data-rendered="yes"]')
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
}
// The image's width as a share of the space it sits in.
const share = (where: Locator) =>
  where.evaluate((f) => {
    const box = f.querySelector('.fig-picture-in')!.getBoundingClientRect().width;
    const pic = f.querySelector('.fig-picture-in img, .fig-picture-in canvas')!.getBoundingClientRect().width;
    return Math.round((pic / box) * 100);
  });

async function cursorAfter(page: Page, text: string) {
  const ok = await inEditor(
    page,
    (ed, t: string) => {
      let pos = -1;
      ed.state.doc.descendants((node, p) => {
        if (pos >= 0 || !node.isText) return;
        const i = node.text!.indexOf(t);
        if (i >= 0) pos = p + i + t.length;
      });
      if (pos < 0) return false;
      ed.chain().focus().setTextSelection(pos).run();
      return true;
    },
    text,
  );
  await page.waitForTimeout(100);
  return ok;
}
// Figure ▾ Image… (the menu came with v0.3 step 4).
async function pickFigure(page: Page) {
  await page.locator('.titlebar, .toolrow').getByRole('button', { name: 'Figure', exact: true }).click();
  await page.getByRole('menu', { name: 'Insert a figure' }).getByRole('menuitem', { name: 'Image…' }).click();
}
const toolbar = (page: Page) => page.getByRole('toolbar', { name: 'Image block' });
async function select(page: Page, nth: number) {
  await figure(page, nth).locator('.fig-picture').click();
  await page.waitForTimeout(150);
}

// A paste or a drop of these files, as the page gets them.
type Dropped = { name: string; type: string; base64: string };
const file = (name: string, type: string, bytes: Buffer | string): Dropped => ({ name, type, base64: Buffer.from(bytes).toString('base64') });
async function paste(page: Page, files: Dropped[]) {
  await page.evaluate((fs) => {
    const dt = new DataTransfer();
    for (const f of fs) dt.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: dt });
    ed.view.dom.dispatchEvent(e);
  }, files);
}
// Drags the files over (x, y), then drops them there unless `only` says over.
async function drag(page: Page, files: Dropped[], x: number, y: number, only?: 'over') {
  await page.evaluate(
    ([fs, px, py, o]) => {
      const dt = new DataTransfer();
      for (const f of fs as Dropped[]) dt.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      const at = document.elementFromPoint(px as number, py as number) ?? document.querySelector('main')!;
      const send = (type: string) => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: px as number, clientY: py as number });
        Object.defineProperty(e, 'dataTransfer', { value: dt });
        at.dispatchEvent(e);
      };
      send('dragenter');
      send('dragover');
      if (o !== 'over') send('drop');
    },
    [files, x, y, only ?? null] as const,
  );
}

// What the app wrote, compiled as a reader would: in the document's folder.
function compiles(dir: string, name: string, text: string): string | null {
  writeFileSync(join(dir, name), text);
  try {
    execFileSync('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', name], { cwd: dir, stdio: 'pipe', timeout: 120000 });
    return existsSync(join(dir, name.replace(/\.tex$/, '.pdf'))) ? null : 'no PDF';
  } catch (e) {
    const log = join(dir, name.replace(/\.tex$/, '.log'));
    return existsSync(log) ? (readFileSync(log, 'utf8').match(/^!.*$/m)?.[0] ?? 'failed') : String(e);
  }
}

const START = '\\documentclass{article}\n\n\\begin{document}\nFirst paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n\\end{document}\n';

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no error on the page', false, String(e)));
  await page.goto('http://localhost:1433/');
  await page.waitForFunction(() => 'qutex' in window);
  await layout(page, 'page');

  // ---- The Figure button: an image copied in under its tidied name ----------------
  const paper = folder('paper');
  await openAt(page, join(paper, 'paper.tex'), START);
  check('the toolbar has a Figure button', (await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).count()) === 1);
  check(
    'its tooltip says what it does',
    (await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).getAttribute('title')) === 'Insert a figure: an image, or a Bloch sphere',
  );
  await cursorAfter(page, 'First paragraph.');
  await queue(page, join(from, 'Plot One.png'));
  await pickFigure(page);
  let is = await imageCount(page, 1);
  check('Figure asks for an image with the Open dialog', (await asked(page)).at(-1) === 'Pick an image', JSON.stringify(await asked(page)));
  check('and puts a figure in', is.length === 1, JSON.stringify(is));
  check('Plot One.png is copied into figures/ as plot-one.png, the same bytes', same(join(paper, 'figures', 'plot-one.png'), PNG), JSON.stringify(figuresIn(paper)));
  check('and nothing else is written there', JSON.stringify(figuresIn(paper)) === '["plot-one.png"]', JSON.stringify(figuresIn(paper)));
  check('a notice says so', await noted(page, 'Copied Plot One.png into figures/ as plot-one.png'), JSON.stringify(await notes(page)));
  check('the figure goes after the paragraph with the cursor', JSON.stringify(await kinds(page)) === '["p:First paragr","image","p:Second parag","p:Third paragr"]', JSON.stringify(await kinds(page)));
  check('80% of the text width, labelled from the file name', is[0]?.width === 0.8 && is[0]?.unit === 'linewidth' && is[0]?.label === 'fig:plot-one', JSON.stringify(is[0]));
  let t = await tex(page);
  check('graphicx goes into the preamble', t.includes('\\usepackage{graphicx}'), t);
  check(
    'the LaTeX it writes',
    t.includes('\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{figures/plot-one.png}\n  \\label{fig:plot-one}\n\\end{figure}'),
    t,
  );
  check('the image is drawn', await drawn(figure(page, 0)));
  check('at 80% of the text', Math.abs((await share(figure(page, 0))) - 80) <= 1, String(await share(figure(page, 0))));
  // LaTeX numbers a figure at its caption, so a new one has no number yet.
  const outline = page.getByRole('navigation', { name: 'Outline' });
  check('with a caption to type and no number until it has one, as in LaTeX', (await figure(page, 0).locator('.fig-caption[data-num]').count()) === 0 && (await figure(page, 0).locator('.caption-hint').count()) === 1);
  check('the Outline lists it as an image with no caption', (await outline.getByText('Image, no caption', { exact: true }).count()) === 1, await outline.innerText().catch(() => 'no outline'));
  await page.keyboard.type('The chance of success.');
  is = await images(page);
  check('the cursor waits in the caption', is[0]?.caption === 'The chance of success.', JSON.stringify(is[0]));
  check('with its caption it is Figure 1', (await figure(page, 0).locator('.fig-caption').getAttribute('data-num').catch(() => null)) === '1');
  check('in the Outline too', (await outline.getByText('Figure 1, image', { exact: true }).count()) === 1, await outline.innerText().catch(() => 'no outline'));
  check('the caption is written', (await tex(page)).includes('\\caption{The chance of success.}'));
  await closeNotes(page);

  // ---- The block's toolbar: Replace…, Half, 80%, Full, Settings ---------------------
  await select(page, 0);
  const bar = toolbar(page);
  check('selected, it has a toolbar', (await bar.count()) === 1);
  check('with Replace…, a Width choice and Settings', (await bar.getByRole('button', { name: 'Replace…' }).count()) === 1 && (await bar.getByRole('radiogroup', { name: 'Width' }).count()) === 1 && (await bar.getByRole('button', { name: 'Settings' }).count()) === 1);
  const radio = (name: string) => bar.getByRole('radio', { name, exact: true });
  check('80% is the one picked', (await radio('80%').getAttribute('aria-checked')) === 'true' && (await radio('Half').getAttribute('aria-checked')) === 'false');
  await radio('Half').click();
  await page.waitForTimeout(150);
  check('Half writes 0.5\\linewidth', (await tex(page)).includes('\\includegraphics[width=0.5\\linewidth]{figures/plot-one.png}'));
  check('and draws it at half the text', Math.abs((await share(figure(page, 0))) - 50) <= 1, String(await share(figure(page, 0))));
  await radio('Full').click();
  await page.waitForTimeout(150);
  check('Full writes \\linewidth', (await tex(page)).includes('\\includegraphics[width=\\linewidth]{figures/plot-one.png}'));
  check('and draws it across the text', Math.abs((await share(figure(page, 0))) - 100) <= 1);
  check('the block stays selected, its toolbar there', (await bar.count()) === 1);
  await bar.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('group', { name: 'Figure settings' });
  check('Settings opens Label, Placement, the slider and the file', (await settings.getByLabel('Label').count()) === 1 && (await settings.getByText('Placement').count()) === 1 && (await settings.locator('input[type="range"]').count()) === 1);
  const slider = settings.locator('input[type="range"]');
  check('the slider says the width in words', (await slider.getAttribute('aria-valuetext')) === '100% of the text width', String(await slider.getAttribute('aria-valuetext')));
  check('no Full width box in one column', (await settings.getByText('Full width').count()) === 0);
  await slider.fill('65');
  await page.waitForTimeout(150);
  check('the slider sets any width: 0.65\\linewidth', (await tex(page)).includes('\\includegraphics[width=0.65\\linewidth]{figures/plot-one.png}'));
  check('and none of Half, 80%, Full is picked then', (await bar.getByRole('radio', { checked: true }).count()) === 0);
  check('its words follow', (await settings.getByText('Width: 65% of the text width').count()) === 1);
  check('the file line says where the file is', (await settings.locator('.file-line').innerText()).replace(/\s+/g, ' ').trim() === 'File figures/plot-one.png in the document’s folder');
  await bar.getByRole('button', { name: 'Settings' }).click();
  await radio('80%').click();
  await page.waitForTimeout(100);

  // ---- ⌘Z takes a figure out again; its file stays ------------------------------------
  await cursorAfter(page, 'Third paragraph.');
  await queue(page, join(from, 'grover-success.pdf'));
  await pickFigure(page);
  is = await imageCount(page, 2);
  check('a PDF goes in as it is: figures/grover-success.pdf', is[1]?.path === 'figures/grover-success.pdf' && existsSync(join(paper, 'figures', 'grover-success.pdf')), JSON.stringify(is));
  check('a PDF is drawn (pdf.js)', await drawn(figure(page, 1)) && (await figure(page, 1).locator('canvas').count()) === 1);
  check('the notice for a name already tidy: no "as"', await noted(page, 'Copied grover-success.pdf into figures/'), JSON.stringify(await notes(page)));
  check('with no caption yet, no number', (await figure(page, 1).locator('.fig-caption[data-num]').count()) === 0);
  await page.keyboard.press('Meta+z');
  is = await imageCount(page, 1);
  check('⌘Z takes the figure out', is.length === 1 && is[0].path === 'figures/plot-one.png', JSON.stringify(is));
  check('and leaves its file in figures/', existsSync(join(paper, 'figures', 'grover-success.pdf')));
  check('the first figure keeps its caption', is[0]?.caption === 'The chance of success.');
  await closeNotes(page);

  // ---- Names: the same file reused, the same name numbered, a file inside the folder ----
  await cursorAfter(page, 'Second paragraph.');
  await queue(page, join(from, 'Plot One.png'));
  await pickFigure(page);
  is = await imageCount(page, 2);
  check('the same image again uses the copy there', is[1]?.path === 'figures/plot-one.png' && JSON.stringify(figuresIn(paper)) === '["grover-success.pdf","plot-one.png"]', `${JSON.stringify(is)} ${JSON.stringify(figuresIn(paper))}`);
  check('with the next free label', is[1]?.label === 'fig:plot-one-2', JSON.stringify(is[1]));
  check('a notice says it used the file already there', await noted(page, 'Used the existing figures/plot-one.png'), JSON.stringify(await notes(page)));
  check('and no notice about copying', !(await notes(page)).some((n) => n.startsWith('Copied')), JSON.stringify(await notes(page)));
  await queue(page, join(from, 'other', 'plot one.png'));
  await cursorAfter(page, 'Second paragraph.');
  await pickFigure(page);
  is = await imageCount(page, 3);
  check('a different image with the same name gets -2', is.some((i) => i.path === 'figures/plot-one-2.png') && existsSync(join(paper, 'figures', 'plot-one-2.png')), JSON.stringify(is.map((i) => i.path)));
  check('a notice says the new name', await noted(page, 'Copied plot one.png into figures/ as plot-one-2.png'), JSON.stringify(await notes(page)));
  const before = figuresIn(paper).length;
  await closeNotes(page);
  await queue(page, join(paper, 'figures', 'grover-success.pdf'));
  await cursorAfter(page, 'Second paragraph.');
  await pickFigure(page);
  is = await imageCount(page, 4);
  check('a file already in the document’s folder is used where it is', is.some((i) => i.path === 'figures/grover-success.pdf') && figuresIn(paper).length === before);
  await page.waitForTimeout(300);
  check('with no notice about copying', !(await notes(page)).some((n) => n.startsWith('Copied')), JSON.stringify(await notes(page)));

  // ---- A HEIC made into a PNG; an SVG and a text file refused --------------------------
  await queue(page, join(from, 'photo.heic'));
  await cursorAfter(page, 'Second paragraph.');
  await pickFigure(page);
  is = await imageCount(page, 5);
  check('a HEIC photo goes in as figures/photo.png', is.some((i) => i.path === 'figures/photo.png') && isPng(join(paper, 'figures', 'photo.png')), JSON.stringify(is.map((i) => i.path)));
  check('a notice says it was made into a PNG', await noted(page, 'Made photo.heic into a PNG: figures/photo.png'), JSON.stringify(await notes(page)));
  const heic = is.findIndex((i) => i.path === 'figures/photo.png');
  check('and it is drawn', await drawn(figure(page, heic)));
  await closeNotes(page);

  // ---- Paste ------------------------------------------------------------------------------
  await cursorAfter(page, 'Third paragraph.');
  await paste(page, [file('image.png', 'image/png', PNG)]);
  is = await imageCount(page, 6);
  check('a pasted image goes in as figures/pasted-1.png', is.at(-1)?.path === 'figures/pasted-1.png' && same(join(paper, 'figures', 'pasted-1.png'), PNG), JSON.stringify(is.map((i) => i.path)));
  check('labelled fig:pasted-1', is.at(-1)?.label === 'fig:pasted-1');
  check('a notice says where it was saved', await noted(page, 'Saved the pasted image as figures/pasted-1.png'), JSON.stringify(await notes(page)));
  check('the text of the paragraph stays', (await tex(page)).includes('Third paragraph.'));
  await cursorAfter(page, 'Third paragraph.');
  await paste(page, [file('image.png', 'image/png', PNG)]);
  is = await imageCount(page, 7);
  check('the same image pasted again uses pasted-1.png', is.filter((i) => i.path === 'figures/pasted-1.png').length === 2 && !existsSync(join(paper, 'figures', 'pasted-2.png')));
  check('and says so', await noted(page, 'Used the existing figures/pasted-1.png'), JSON.stringify(await notes(page)));
  await cursorAfter(page, 'Third paragraph.');
  await paste(page, [file('image.jpg', 'image/jpeg', JPG)]);
  is = await imageCount(page, 8);
  check('a pasted JPG keeps its kind: figures/pasted-1.jpg', is.some((i) => i.path === 'figures/pasted-1.jpg') && same(join(paper, 'figures', 'pasted-1.jpg'), JPG), JSON.stringify(is.map((i) => i.path)));
  await closeNotes(page);

  // ---- Drop -------------------------------------------------------------------------------
  // On the lower half of the first paragraph: the line shows under it.
  const firstP = page.locator('.ProseMirror > p').first();
  await firstP.scrollIntoViewIfNeeded();
  const pBox = (await firstP.boundingBox())!;
  await drag(page, [file('Drop Me.png', 'image/png', PNG)], pBox.x + 40, pBox.y + pBox.height - 3, 'over');
  await page.waitForTimeout(100);
  const line = await page.locator('.drop-line').boundingBox();
  check('dragging files over the page shows a line where they will go', !!line && line.width > 300, JSON.stringify(line));
  check('under the block the pointer is on', !!line && Math.abs(line.y - (pBox.y + pBox.height)) <= 16, `${JSON.stringify(line)} ${JSON.stringify(pBox)}`);
  await drag(page, [file('Drop Me.png', 'image/png', PNG)], pBox.x + 40, pBox.y + pBox.height - 3);
  is = await imageCount(page, 9);
  check('the drop puts the figure there', (await kinds(page))[1] === 'image' && is[0]?.path === 'figures/drop-me.png', `${JSON.stringify(await kinds(page))} ${JSON.stringify(is[0])}`);
  check('copied as figures/drop-me.png', same(join(paper, 'figures', 'drop-me.png'), PNG));
  check('a notice says so', await noted(page, 'Copied Drop Me.png into figures/ as drop-me.png'), JSON.stringify(await notes(page)));
  check('the line goes after the drop', (await page.locator('.drop-line').count()) === 0);
  await closeNotes(page);
  const lastP = page.locator('.ProseMirror > p').last();
  await lastP.scrollIntoViewIfNeeded();
  const lBox = (await lastP.boundingBox())!;
  await drag(page, [file('diagram.svg', 'image/svg+xml', SVG), file('notes.txt', 'text/plain', 'notes')], lBox.x + 40, lBox.y + 4);
  check('an SVG is refused with a note', await noted(page, 'diagram.svg is an SVG, which pdfLaTeX can’t put in a paper. Export it as PDF from the app that made it, then put that in.'), JSON.stringify(await notes(page)));
  check('a text file is refused with a note', await noted(page, 'notes.txt isn’t an image QuTeX can put in.'), JSON.stringify(await notes(page)));
  await page.waitForTimeout(300);
  check('and nothing goes in', (await images(page)).length === 9 && !existsSync(join(paper, 'figures', 'diagram.svg')) && !existsSync(join(paper, 'figures', 'notes.txt')));
  await closeNotes(page);
  const three = await drag(page, [file('diagram.svg', 'image/svg+xml', SVG), file('a.png', 'image/png', PNG), file('b.jpg', 'image/jpeg', JPG), file('c.png', 'image/png', PNG)], lBox.x + 40, lBox.y + lBox.height - 3).then(() => imageCount(page, 12));
  check('three images dropped at once go in in order', three.at(-3)?.path === 'figures/a.png' && three.at(-2)?.path === 'figures/b.jpg' && three.at(-1)?.path === 'figures/c.png', JSON.stringify(three.map((i) => i.path)));
  await noted(page, 'Copied c.png');
  const up = await notes(page);
  check('the SVG refused in the same drop stays up past their three notes', up.length === 3 && up[0].startsWith('diagram.svg is an SVG') && up.at(-1) === 'Copied c.png into figures/', JSON.stringify(up));
  await closeNotes(page);

  // In the grey margin beside the page, far from the text: placed by height.
  const thirdP = page.locator('.ProseMirror > p', { hasText: 'Third paragraph.' });
  await thirdP.scrollIntoViewIfNeeded();
  const tBox = (await thirdP.boundingBox())!;
  const scrollBox = (await page.locator('main.editor-scroll').boundingBox())!;
  const textBox = (await page.locator('.ProseMirror').boundingBox())!;
  await drag(page, [file('margin.png', 'image/png', PNG)], scrollBox.x + 20, tBox.y + tBox.height - 3);
  await imageCount(page, 13);
  const next = await inEditor(
    page,
    (ed) => {
      let after: string | null = null;
      let seen = false;
      ed.state.doc.forEach((n) => {
        if (seen && after === null) after = n.type.name === 'image' ? (n.attrs.path as string) : n.type.name;
        if (n.textContent === 'Third paragraph.') seen = true;
      });
      return after;
    },
    null,
  );
  check('a drop in the grey margin, far from the text, goes by its height', next === 'figures/margin.png' && textBox.x - (scrollBox.x + 20) > 100, `${next} ${textBox.x - scrollBox.x - 20}px from the text`);
  await closeNotes(page);

  // Every figure drawn, then the whole document through latexmk.
  const all = await page.locator('.b-image').count();
  let shown = 0;
  for (let i = 0; i < all; i++) if (await drawn(figure(page, i), 5000)) shown++;
  check('every figure is drawn', shown === all, `${shown} of ${all}`);
  const paperTex = await tex(page);
  const wrong = compiles(paper, 'paper.tex', paperTex);
  check('latexmk compiles what it wrote', wrong === null, String(wrong));

  // ---- A missing file; Replace…; the file coming back -----------------------------------
  const gone = folder('gone');
  const MISSING_TEX = '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\nText.\n\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.5\\textwidth]{figures/later.png}\n  \\caption{Comes later.}\n\\end{figure}\n\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.5\\textwidth]{figures/lost}\n  \\caption{Lost.}\n\\end{figure}\n\\end{document}\n';
  await openAt(page, join(gone, 'gone.tex'), MISSING_TEX);
  const note0 = figure(page, 0).locator('.fig-picture-in[data-state="missing"]');
  await note0.waitFor({ timeout: 5000 }).catch(() => {});
  check('a missing file says so, and how to fix it', (await note0.innerText().catch(() => '')).trim() === 'figures/later.png isn’t there. Use Replace… to pick it again.', await note0.innerText().catch(() => 'no note'));
  check('an extension left out is said as written', (await figure(page, 1).innerText()).includes('figures/lost isn’t there.'));
  mkdirSync(join(gone, 'figures'));
  writeFileSync(join(gone, 'figures', 'later.png'), PNG);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  check('the file there when the window comes forward: drawn', await drawn(figure(page, 0), 5000));
  await select(page, 1);
  await queue(page, join(from, 'Plot One.png'));
  await toolbar(page).getByRole('button', { name: 'Replace…' }).click();
  is = await until(page, () => images(page), (v) => v[1]?.path === 'figures/plot-one.png');
  check('Replace… puts the new file in its place', is[1]?.path === 'figures/plot-one.png', JSON.stringify(is[1]));
  check('the width and its unit stay', is[1]?.width === 0.5 && is[1]?.unit === 'textwidth');
  check('and the caption', is[1]?.caption === 'Lost.');
  check('it is drawn', await drawn(figure(page, 1)));
  const goneTex = await tex(page);
  check('the figure it replaced is written fresh, the other stays as it was', goneTex.includes('\\includegraphics[width=0.5\\textwidth]{figures/plot-one.png}') && goneTex.includes('\\includegraphics[width=0.5\\textwidth]{figures/later.png}'), goneTex);
  await closeNotes(page);

  // ---- The test file: every form read, byte for byte, two columns -------------------------
  const fixed = folder('fixture');
  cpSync(new URL('figures/', fixtures), join(fixed, 'figures'), { recursive: true });
  const IMAGES = fixture('images.tex');
  await openAt(page, join(fixed, 'images.tex'), IMAGES);
  is = await images(page);
  const raws = await inEditor(page, (ed) => { let n = 0; ed.state.doc.forEach((b) => void (b.type.name === 'raw' && String(b.attrs.latex ?? b.attrs.source ?? b.textContent).includes('includegraphics') && n++)); return n; }, null);
  check('the test file: six image figures and two left as raw LaTeX', is.length === 6 && raws === 2, `${is.length} images, ${raws} raw`);
  check('read as it is, written back byte for byte', (await tex(page)) === IMAGES);
  let drawnAll = 0;
  for (let i = 0; i < 6; i++) if (await drawn(figure(page, i))) drawnAll++;
  check('all six drawn: a PDF, a PNG, a JPG, one with no extension, one from TeX’s own tree, one with scale=', drawnAll === 6, `${drawnAll} of 6`);
  check('the one from TeX’s tree is its PDF (found by kpsewhich)', (await figure(page, 4).locator('canvas').count()) === 1);
  const third = await figure(page, 2).evaluate((f) => {
    const cap = f.querySelector('.fig-caption')!.getBoundingClientRect().top;
    const pic = f.querySelector('.fig-picture')!.getBoundingClientRect().top;
    return cap < pic;
  });
  check('a caption above its image is shown above it', third && is[2].captionAbove);
  const own = await figure(page, 3).locator('canvas').evaluate((c) => (c as HTMLElement).style.width);
  check('with no width, the image at its own size (in px, not a share)', own.endsWith('px') && is[3].width === null, own);
  check('the one from TeX’s tree has no caption: "Type a caption"', (await figure(page, 4).locator('.caption-hint').count()) === 1);
  await select(page, 0);
  await toolbar(page).getByRole('button', { name: 'Settings' }).click();
  let set = page.getByRole('group', { name: 'Figure settings' });
  check('two columns: the slider says the column', (await set.getByText('Width: 80% of the column’s width').count()) === 1);
  const wideBox = set.getByRole('checkbox', { name: 'Full width' });
  check('and Settings has Full width, off', (await wideBox.count()) === 1 && !(await wideBox.isChecked()));
  await wideBox.click();
  await page.waitForTimeout(150);
  t = await tex(page);
  check('Full width makes it figure*', t.includes('\\begin{figure*}[ht]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{figures/grover-success.pdf}'), t.slice(0, 600));
  check('and the slider then says the text width', (await set.getByText('Width: 80% of the text width').count()) === 1);
  check('the rest of the file stays as it was', t.slice(t.indexOf('A figure across both columns')) === IMAGES.slice(IMAGES.indexOf('A figure across both columns')));
  await select(page, 1);
  check('his paper’s form: 87% of the text width, none of the three picked', (await toolbar(page).getByRole('radio', { checked: true }).count()) === 0);
  await toolbar(page).getByRole('radio', { name: 'Half', exact: true }).click();
  await page.waitForTimeout(150);
  t = await tex(page);
  check('Half on it keeps \\textwidth', t.includes('\\begin{figure*}[t]\n  \\centering\n  \\includegraphics[width=0.5\\textwidth]{figures/grover-success.png}\n  \\caption{The same plot, as a PNG, across both columns.}\n  \\label{fig:wide}\n\\end{figure*}'), t);
  await select(page, 2);
  await toolbar(page).getByRole('button', { name: 'Settings' }).click();
  set = page.getByRole('group', { name: 'Figure settings' });
  check('a share of \\columnwidth: of the column’s width', (await set.getByText('Width: 50% of the column’s width').count()) === 1);
  await toolbar(page).getByRole('radio', { name: 'Full', exact: true }).click();
  await page.waitForTimeout(150);
  t = await tex(page);
  check('a caption above stays above when written fresh', t.includes('\\begin{figure}[htbp]\n  \\centering\n  \\caption{The plot as a JPG, with its caption above it.}\n  \\label{fig:above}\n  \\includegraphics[width=\\columnwidth]{figures/grover-success.jpg}\n\\end{figure}'), t);
  const fixedWrong = compiles(fixed, 'images.tex', t);
  check('latexmk compiles the test file as changed', fixedWrong === null, String(fixedWrong));

  // ---- Three panes ------------------------------------------------------------------------
  await layout(page, 'panes');
  await cursorAfter(page, 'The plot at the size');
  await page.getByRole('tab', { name: 'Selected block' }).click();
  await page.waitForTimeout(200);
  const pane = page.getByRole('region', { name: 'Selected block' });
  check('Three panes: the right pane shows the image figure', (await pane.locator('.pane-title[data-kind="Image"]').count()) === 1 && (await pane.locator('.insp-h .muted').innerText()) === 'Figure 4', await pane.innerText().catch(() => 'none'));
  check('with Replace…, the widths, Caption, Label, Placement, Full width, the slider and the file', (await pane.getByRole('button', { name: 'Replace…' }).count()) === 1 && (await pane.getByRole('radiogroup', { name: 'Width' }).count()) === 1 && (await pane.getByText('Placement').count()) === 1 && (await pane.getByRole('checkbox', { name: 'Full width' }).count()) === 1 && (await pane.locator('input[type="range"]').count()) === 1 && (await pane.locator('.file-line').count()) === 1);
  check('the slider for no width says the image’s own size', (await pane.getByText('Width: the image’s own size').count()) === 1);
  check('and the LaTeX it writes', (await pane.getByLabel('LaTeX the image figure writes').innerText()).includes('\\includegraphics{figures/grover-success}'));
  await pane.getByRole('radio', { name: 'Half', exact: true }).click();
  await page.waitForTimeout(150);
  check('Half there sets a width where there was none', (await tex(page)).includes('\\includegraphics[width=0.5\\linewidth]{figures/grover-success}'));
  check('and the LaTeX shown follows', (await pane.getByLabel('LaTeX the image figure writes').innerText()).includes('width=0.5\\linewidth'));
  await layout(page, 'page');

  // ---- The sample is saved first, as its images need a folder -----------------------------
  await inPage(page, (q) => q.showSample(), null);
  await page.waitForSelector('.b-title-view');
  await cursorAfter(page, 'Grover');
  const samples = (await images(page)).length;
  await queue(page, join(from, 'Plot One.png'));
  await pickFigure(page);
  await page.waitForTimeout(600);
  let said = await asked(page);
  check('with the sample, Figure asks to save it first', said.at(-2) === 'Pick an image' && !!said.at(-1)?.startsWith('Save '), JSON.stringify(said.slice(-3)));
  check('Cancel there puts nothing in', (await images(page)).length === samples);
  const saved = folder('saved');
  await queue(page, join(from, 'Plot One.png'), join(saved, 'grover.tex'));
  await pickFigure(page);
  is = await imageCount(page, samples + 1);
  said = await asked(page);
  check('saved, the image goes in beside it', is.length === samples + 1 && same(join(saved, 'figures', 'plot-one.png'), PNG), `${JSON.stringify(said.slice(-3))} ${JSON.stringify(figuresIn(saved))}`);
  check('the window now has the saved file', (await inPage(page, (q) => q.session().getStatus().path, null)) === join(saved, 'grover.tex'));
  const savedWrong = compiles(saved, 'grover.tex', await tex(page));
  check('latexmk compiles the sample with its figure', savedWrong === null, String(savedWrong));
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
