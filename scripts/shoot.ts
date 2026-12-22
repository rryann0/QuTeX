// Takes pictures of the app's window contents at Ryan's screen size
// (1470x956 points, @2x) in Playwright's WebKit, the engine Tauri uses on
// macOS, and writes a page that shows them all. Starts its own Vite server.
//
//   node scripts/shoot.ts <folder under screens/>      e.g. v0.1-step-2
//   node scripts/shoot.ts v0.1-step-4 compiling        step 4's pictures only
//   node scripts/shoot.ts v0.1-step-5 home             step 5's pictures only
//   node scripts/shoot.ts v0.2-step-2 circuits         v0.2 step 2's pictures only
//   node scripts/shoot.ts v0.2-step-3 editor           v0.2 step 3's: the circuit editor
//   node scripts/shoot.ts notices notices              the notices at the bottom of the window
//   node scripts/shoot.ts reach reach                  Home, Save and Inline math: every main feature in reach
//   node scripts/shoot.ts colour colour                the colours he picked: the blue band and the kinds' colours
//   node scripts/shoot.ts v0.2-step-4 notation         v0.2 step 4's: kets typed, the |ψ⟩ menu, its Settings switch
//   node scripts/shoot.ts narrow narrow                narrow windows: the second row, the page fitted, Three panes
//   node scripts/shoot.ts v0.3-step-2 histogram        v0.3 step 2: Run, the histogram block, out of date, the Outcomes column
//   node scripts/shoot.ts v0.3-step-3 image            v0.3 step 3: image figures: Figure, widths, drop and paste, the test file, Three panes
//   node scripts/shoot.ts v0.3-step-5 cite             v0.3 step 5: citations: chips, the References block and panel, the picker, Style, a written list
//   node scripts/shoot.ts v0.4-step-1 popup            v0.4 step 1: the cite chip's popup, Use natbib, natbib's other commands, REVTeX
//   node scripts/shoot.ts v0.4-step-2 tectonic         v0.4 step 2: QuTeX's own TeX: its first download, a later one, no internet, Settings
//   node scripts/shoot.ts v0.4-step-3-round-2 templates  v0.4 step 3, round 2: title blocks, headings and the Document panel by class
//   node scripts/shoot.ts v0.4-step-4-menu rowmenu  v0.4 step 4's follow-up: a Recent row's menu (the page around macOS's menu)
//   node scripts/shoot.ts settings-tabs settings-tabs  Settings in tabs (look A, his pick): each pane, and the no-Python note's Open Settings
//   node scripts/shoot.ts v0.5-step-2 theorems  v0.5 step 2: theorem blocks beside each setup's PDF, and changed in place
//   node scripts/shoot.ts v0.5-step-3-round-2 sync  v0.5 step 3: going between the PDF and the text (look B, his pick)
//   node scripts/shoot.ts v0.5-step-5 python  v0.5 step 5: QuTeX's own Python in Settings, a sphere's place, the Qiskit card and the paste note, each state real (a real download through the dev server)
//   node scripts/shoot.ts v0.5-step-6-round-1 git  v0.5 step 6, round 1: Git sync's screens in sample states (?git=<scene>)
//   node scripts/shoot.ts v0.5-step-6-part-a git-a  v0.5 step 6, part a: Git sync for real, against a Git server on this Mac
//   node scripts/shoot.ts v0.5-step-6-part-b git-b  v0.5 step 6, part b: clashes settled block by block, for real, on the same server
//   node scripts/shoot.ts v0.5-step-6-part-c git-c  v0.5 step 6, part c: GitHub's sign-in, the list and Put on GitHub, against a server on this Mac standing in for GitHub
//   node scripts/shoot.ts v0.5-bug-pass pass  the block menu's ⋯, adding at the end, the cursor at a block's start, and the bugs fixed in the pass
//   node scripts/shoot.ts v0.5-step-7 pieces  v0.5 step 7: LaTeX kept in a line of text (with round 1's look B: v0.5-step-7-round-1; lists and \input files: scripts/list-check.ts and input-check.ts take theirs)
//   node scripts/shoot.ts v0.5-raw-print-round-2 raw  raw LaTeX and restyled headings shown as printed, on the resume layout and test files
//   node scripts/shoot.ts v0.5-step-4 tables  v0.5 step 4: table blocks beside each class's PDF, their toolbar, and cells kept as LaTeX drawn as printed (round 1, with look B: v0.5-step-4-round-1)
//   node scripts/shoot.ts raw-tables around  after v0.5: tables with a center, space, \fontsize, \newcommand or a spaced box around their tabular, read as tables; then (2026-12-21) a note, two tabulars, a table in a list, a picture in a table float and a column type
//
// Step 4's pictures need TeX: the dev server runs it (scripts/dev-compile.ts).
//
// With his paper in assets-inbox/ (never in git), it also takes its title
// block, into screens/ only.

import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { BrowserContext, Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';
import { blockLatex } from '../src/latex/write.ts';
import { roundVector } from '../src/latex/bloch.ts';
import { blochFrom } from '../src/sim/bloch.ts';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const folder = process.argv[2] ?? 'latest';
const only = process.argv[3]; // 'compiling', 'home', 'circuits', 'editor', 'notices', 'reach', 'colour', 'notation', 'narrow', 'histogram', 'image', 'bloch', 'cite', 'popup', 'tectonic' or 'templates': one set of pictures alone
const out = fileURLToPath(new URL(`../screens/${folder}/`, import.meta.url));
mkdirSync(out, { recursive: true });
const paper = fileURLToPath(new URL('../assets-inbox/paper.tex', import.meta.url));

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
    ed.chain().focus().setTextSelection(pos).scrollIntoView().run();
  }, text);
  await page.waitForTimeout(150);
}

// Scrolls the page so `selector` sits a third of the way down the window.
async function bringUp(page: Page, selector: string, nth = 0) {
  await page.evaluate(
    ([s, n]) => {
      const el = document.querySelectorAll(s)[n as number] as HTMLElement;
      const scroller = document.querySelector('.editor-scroll')!;
      scroller.scrollTop += el.getBoundingClientRect().top - innerHeight / 3;
    },
    [selector, nth] as const,
  );
}

type Shot = {
  file: string; // '' for the sample the app starts with
  png: string;
  about: string;
  path?: string;
  scroll?: 'top' | 'bottom';
  act?: (page: Page) => Promise<void>;
};

type Q = Required<DevHooks>['qutex'];
// Runs `fn` in the page with the app's hooks (src/App.tsx).
const inPage = <A,>(page: Page, fn: (q: Q, arg: A) => unknown, arg: A) =>
  page.evaluate(
    ([source, a]) => (0, eval)(`(${source})`)((window as unknown as Required<DevHooks>).qutex, a),
    [fn.toString(), arg] as const,
  );
const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');

// Step 3: what the status bar says about saving.
const saving: Shot[] = [
  {
    file: 'grover-sample.tex',
    png: 'saved.png',
    about: 'A file opened and edited: saved a moment after typing stops. The status bar says so.',
    act: async (page) => {
      await cursorAt(page, 'queries.');
      await page.keyboard.type(' A sentence typed here.');
      await page.waitForTimeout(1300);
    },
  },
  { file: '', png: 'sample.png', about: 'The sample the app starts with: not a file, so not saved; ⌘S asks where to save a copy.' },
  {
    file: 'grover-sample.tex',
    png: 'autosave-off.png',
    about: 'File > Autosave unticked, after an edit: not saved until ⌘S. A recovery copy is kept meanwhile.',
    act: async (page) => {
      await inPage(page, (q) => q.setAutosave(false), null);
      await cursorAt(page, 'queries.');
      await page.keyboard.type(' A sentence not saved yet.');
      await page.waitForTimeout(200);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'reloaded.png',
    about: 'Another app changed the file (here, a heading renamed): reloaded where it was scrolled to. The note goes after 6 seconds or at the next key.',
    act: async (page) => {
      await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop = 520));
      const changed = fixture('grover-sample.tex').replace('{One iteration}', '{A single iteration}');
      await inPage(page, (q, t: string) => q.fake.put('/sample/grover-sample.tex', t), changed);
      await page.waitForTimeout(1600);
    },
  },
  {
    file: 'hand-written.tex',
    png: 'save-failed.png',
    about: 'A save that failed (here the file is write-protected). The changes stay, a recovery copy is kept, and closing asks.',
    act: async (page) => {
      await inPage(page, (q) => void q.fake.failing.add('/sample/hand-written.tex'), null);
      await cursorAt(page, 'basis:');
      await page.keyboard.type(' too');
      await page.waitForTimeout(1300);
    },
  },
  {
    file: 'template-paper.tex',
    png: 'moved.png',
    about: 'The file was moved or deleted in another app: autosave waits, and ⌘S saves it again where it was.',
    act: async (page) => {
      await inPage(page, (q) => q.fake.remove('/sample/template-paper.tex'), null);
      await page.waitForTimeout(1300);
    },
  },
  {
    file: 'template-homework.tex',
    png: 'unreadable.png',
    about: 'Another app saved the file as something other than UTF-8: autosave waits, and ⌘S saves this version over it.',
    act: async (page) => {
      await inPage(page, (q) => {
        q.fake.unreadable.add('/sample/template-homework.tex');
        q.fake.put('/sample/template-homework.tex', 'not UTF-8');
      }, null);
      await page.waitForTimeout(1300);
    },
  },
];


// Step 4: compiling, the PDF, errors on their blocks, Page and Three panes.
// Each picture starts from a fresh page (the sample, in Page).
type CompileShot = {
  png: string;
  about: string;
  url?: string; // after http://localhost:1421/
  width?: number;
  height?: number;
  // Returns the page to take, when that isn't the main window.
  run: (page: Page) => Promise<Page | void>;
  // Which TeX the page picks (Settings), and the dev server's Tectonic cache
  // and internet (v0.4 step 2).
  tex?: { choice?: string; fresh?: boolean; keep?: boolean; offline?: boolean };
  info?: object; // what /__qutex/info answers instead
  // The dev server's Python (v0.5 step 5): none of his own (`off`), Settings'
  // choice, and QuTeX's own not downloaded or ready, its next download
  // failing as with no internet or coming slowly.
  py?: PyState;
  caret?: boolean; // show the text cursor: Playwright hides the browser's, and CodeMirror's blinks
};
// `older`: the one downloaded as if from an older list; `started`: then
// QuTeX's start, which updates it.
type PyState = { off?: boolean; choice?: 'auto' | 'yours' | 'own'; own: 'absent' | 'ready'; offline?: boolean; slow?: boolean; older?: boolean; started?: boolean };

const compiledNow = (page: Page) =>
  page.waitForFunction(
    () => {
      const s = (window as unknown as Required<DevHooks>).qutex.compiler().getStatus();
      return s.upToDate && !s.running;
    },
    null,
    { timeout: 20000, polling: 50 },
  );
const pdfDrawn = (page: Page) => page.waitForSelector('canvas.pdf-page[data-rendered="yes"]', { timeout: 10000 });
async function showFile(page: Page, file: string, text = fixture(file)) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text);
  await compiledNow(page);
}
const toPanes = (page: Page) => page.getByRole('radio', { name: 'Panes' }).click();
const SMALL = fixture('grover-sample.tex');


const compiling: CompileShot[] = [
  {
    png: 'page.png',
    about: 'Page (the layout a document opens in): compiled when it opened. The toolbar says the PDF is up to date; Open PDF puts it in a window of its own. The status bar names TeX, the last compile’s time and the pages.',
    run: async (page) => {
      await compiledNow(page);
      await page.waitForFunction(() => /pages?/.test(document.querySelector('.statusbar')?.textContent ?? ''));
    },
  },
  {
    png: 'pdf-window.png',
    about: 'Open PDF in Page: the PDF in its own window (here 720×900), which can go on another screen. It follows the file shown and each new PDF.',
    run: async (page) => {
      await compiledNow(page);
      const win = await page.context().newPage();
      await win.setViewportSize({ width: 720, height: 900 });
      await win.goto('http://localhost:1421/?window=pdf');
      await pdfDrawn(win);
      await win.waitForTimeout(300);
      return win;
    },
  },
  {
    png: 'panes-pdf.png',
    about: 'Three panes: the outline and the insert list, the document, and the PDF (fit to the pane’s width, zoom at the top right). The toggle at the top right switches; each file remembers its layout.',
    run: async (page) => {
      await compiledNow(page);
      await toPanes(page);
      await pdfDrawn(page);
    },
  },
  {
    png: 'panes-block.png',
    about: 'Three panes, Selected block tab, the cursor in a paragraph: its kind and the LaTeX it writes (read-only here). The open question is what this tab holds in v0.1.',
    run: async (page) => {
      await compiledNow(page);
      await toPanes(page);
      await cursorAt(page, 'one of which is marked');
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await cursorAt(page, 'one of which is marked');
    },
  },
  {
    png: 'stale.png',
    about: 'Just after typing (Three panes): the PDF is out of date until the compile a second after typing stops. ⌘↩ or Compile starts one at once.',
    run: async (page) => {
      await compiledNow(page);
      await toPanes(page);
      await pdfDrawn(page);
      await cursorAt(page, 'queries.');
      await page.keyboard.type(' A sentence.');
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'errors.png',
    about: 'TeX’s errors on their blocks: a red outline round each block with an error, and TeX’s message under it (the command it didn’t know, and the line). The cursor is in the list.',
    run: async (page) => {
      await showFile(page, 'errors.tex');
      await cursorAt(page, 'The oracle marks');
      await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop = 120));
    },
  },
  {
    png: 'error-list.png',
    about: 'The toolbar’s error count pressed: every error with where it is. Picking one goes to its block; errors outside the blocks (the preamble, a file read with \\input) are listed here only.',
    run: async (page) => {
      await showFile(page, 'errors.tex');
      await page.locator('.titlebar .compile-state').click();
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'last-good.png',
    about: 'An error typed into a document that compiled (Three panes): the error goes on its block, and the last PDF made without errors stays.',
    run: async (page) => {
      await showFile(page, 'grover-sample.tex', SMALL);
      await toPanes(page);
      await pdfDrawn(page);
      await cursorAt(page, 'queries.');
      // As if typed: a command TeX doesn't know, in inline math.
      await page.evaluate(() =>
        (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor
          .chain()
          .insertContent([{ type: 'text', text: ' Each query costs ' }, { type: 'math', attrs: { latex: '\\Cost{1}' } }, { type: 'text', text: '.' }])
          .run(),
      );
      await page.waitForTimeout(1200);
      await compiledNow(page);
      await page.waitForSelector('.block-error');
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'errors-panes.png',
    about: 'A file with errors and no PDF yet (Three panes): the PDF pane says why.',
    run: async (page) => {
      await showFile(page, 'errors.tex');
      await toPanes(page);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'no-tex.png',
    about: 'No TeX on the Mac (Three panes): the toolbar and the PDF pane say so. Pressing either asks whether to open MacTeX’s page.',
    run: async (page) => {
      await toPanes(page);
      await page.waitForSelector('.pdf-note button');
    },
  },
  {
    png: 'toolbar-1280.png',
    width: 1280,
    about: 'A window 1280 wide (Page): the Text and Insert buttons drop their words to make room; below 1360 points only.',
    run: async (page) => {
      await compiledNow(page);
    },
  },
  {
    png: 'toolbar-1280-panes.png',
    width: 1280,
    about: 'The same width in Three panes.',
    run: async (page) => {
      await compiledNow(page);
      await toPanes(page);
      await pdfDrawn(page);
    },
  },
];

// Step 5: the home screen, new documents, the Document panel and Settings.
// Each picture starts from a fresh page (the home screen).
const tilesDrawn = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll('.home .tpl-canvas canvas[data-rendered="yes"]').length === 2, null, { timeout: 10000 });
const DAY = 24 * 60 * 60 * 1000;
const littleFile = (title: string) => `\\documentclass{article}\n\n\\title{${title}}\n\\author{A. Student}\n\\date{\\today}\n\n\\begin{document}\n\n\\maketitle\n\nThe phase is read from the eigenvalue.\n\n\\end{document}\n`;
async function openSample(page: Page) {
  await inPage(page, (q) => q.showSample(), null);
  await page.waitForSelector('.b-title-view');
  await compiledNow(page);
}
async function openPanel(page: Page) {
  await page.locator('.titlebar .docname').click();
  await page.waitForSelector('.doc-panel');
  await page.waitForTimeout(300);
}

const home: CompileShot[] = [
  {
    png: 'home.png',
    about: 'The home screen at first start (here no file opened yet): the two templates, each shown as its compiled first page; Open…; and Recent, which lists the two samples until files are opened. The gear at the top right opens Settings (also ⌘,).',
    run: async (page) => {
      await tilesDrawn(page);
    },
  },
  {
    png: 'home-recent.png',
    about: 'The home screen after a few files: Recent, newest first, with each file’s folder and when it was last changed. The samples stay at the end.',
    run: async (page) => {
      const files: [string, string, number][] = [
        ['~/Documents/Papers/phase-estimation.tex', 'Notes on phase estimation', 0],
        ['~/Documents/Courses/PHYS 470/hw3.tex', 'Homework 3', DAY],
        ['~/Documents/Papers/harmony.tex', 'Harmony from Grover’s search', 7 * DAY],
      ];
      // Opened oldest first, each shown before the next opens.
      for (const [path, title] of [...files].reverse()) {
        await inPage(page, (q, [p, t]: string[]) => {
          q.fake.put(p, `\\documentclass{article}\n\\title{${t}}\n\\begin{document}\nx\n\\end{document}\n`);
          return q.open(p);
        }, [path, title]);
        await page.waitForSelector(`.titlebar .docname:has-text("${path.slice(path.lastIndexOf('/') + 1)}")`);
      }
      await inPage(page, (q, f: [string, string, number][]) => {
        for (const [path, , ago] of f) q.fake.changed.set(path, Date.now() - ago);
        return q.home();
      }, files);
      await page.waitForSelector('.recent li:nth-child(5)');
      await tilesDrawn(page);
    },
  },
  {
    png: 'new-paper.png',
    about: 'Paper pressed, then a name and a place given in the Save dialog: the new file opens with the Document panel at Title, ready to type over [Title]. Here the title is typed; the title block redraws as it changes.',
    run: async (page) => {
      await tilesDrawn(page);
      await inPage(page, (q) => void q.fake.answers.push('~/Documents/Papers/harmony.tex'), null);
      await page.getByRole('button', { name: /^Paper/ }).click();
      await page.waitForSelector('.doc-panel');
      await page.waitForTimeout(300);
      await page.keyboard.type('Harmony from Grover’s search');
      await compiledNow(page);
    },
  },
  {
    png: 'panel-side.png',
    about: 'The Document panel (look B, his pick): a column on the window’s right, opened from the file name (or Enter or a double click on the title block). Title, Author and Date as fields; the class and packages in a code box below. The page moves left to make room. Settings sits at the foot of the sidebar.',
    run: async (page) => {
      await openSample(page);
      await openPanel(page);
    },
  },
  {
    png: 'panel-panes.png',
    about: 'The panel in Three panes: it takes the right pane’s place while it is open; the PDF comes back when it closes.',
    run: async (page) => {
      await openSample(page);
      await toPanes(page);
      await pdfDrawn(page);
      await openPanel(page);
    },
  },
  {
    png: 'field-problem.png',
    about: 'A % typed in a field: it would start a comment, so the text stays in the field, unsaved, until it says \\%. The same for braces that don’t match.',
    run: async (page) => {
      await openSample(page);
      await openPanel(page);
      await page.getByRole('textbox', { name: 'Author' }).fill('A. Student, 100% sure');
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'package-added.png',
    about: 'An equation with \\ket put into a file that had neither amsmath nor braket: QuTeX adds both \\usepackage lines after \\documentclass and says so in a notice at the bottom for 6 seconds. Undo doesn’t add them again.',
    run: async (page) => {
      await showFile(page, 'phase-estimation.tex', littleFile('Notes on phase estimation'));
      await page.evaluate(() => {
        const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
        ed.chain()
          .insertContentAt(ed.state.doc.content.size, { type: 'equation', attrs: { latex: 'U\\ket{u} = e^{2\\pi i\\varphi}\\ket{u}' } })
          .run();
      });
      await page.waitForSelector('.notice');
      await openPanel(page);
      await page.locator('.doc-panel .cm-content').click({ position: { x: 300, y: 30 } });
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'settings.png',
    width: 460,
    height: 460,
    url: '?window=settings',
    about: 'QuTeX > Settings… (⌘,): its own small window (460×460). Layout for documents: by document (the toggle’s last choice for each file), always Page, or always Three panes. Autosave, the same switch as File > Autosave. The |ψ⟩ menu’s “Put in the symbol alone” (v0.2 step 4).',
    run: async (page) => {
      await page.waitForSelector('.settings-window input:checked');
    },
  },
];

const shots: Shot[] = [
  ...saving,
  { file: 'grover-sample.tex', png: 'paper-top.png', about: 'The paper sample as the app opens it, nothing selected.' },
  {
    file: 'grover-sample.tex',
    png: 'paragraph.png',
    about: 'The cursor in a paragraph: the block’s outline and its kind in the margin; the style menu says Paragraph; the outline on the left follows.',
    act: (page) => cursorAt(page, 'one of which is marked'),
  },
  {
    file: 'grover-sample.tex',
    png: 'slash-menu.png',
    about: 'A new line after a paragraph, with / typed: the insert menu (h narrows it to the headings).',
    act: async (page) => {
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await page.waitForTimeout(150);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'equation-mathlive.png',
    about: 'An equation clicked: typed in MathLive, with its toolbar (LaTeX, Numbered). Esc goes back to the page.',
    act: async (page) => {
      await bringUp(page, '.b-eq-view');
      await page.locator('.b-eq-view').first().click();
      await page.waitForTimeout(400);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'equation-latex.png',
    about: 'The same with LaTeX pressed: the source in CodeMirror, and below it the equation as it will look.',
    act: async (page) => {
      await bringUp(page, '.b-eq-view', 1);
      await page.locator('.b-eq-view').nth(1).click();
      await page.waitForTimeout(300);
      await page.getByRole('button', { name: 'LaTeX', exact: true }).click();
      await page.waitForTimeout(300);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'inline-math.png',
    about: 'Inline math clicked (or started with $): typed in MathLive in the line; $ or Esc closes it.',
    act: async (page) => {
      await page.locator('.m-inline').nth(1).click();
      await page.waitForTimeout(400);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'list.png',
    about: 'The cursor in a list: the list toolbar (bullets, numbers, letters, indent, outdent).',
    act: async (page) => {
      await cursorAt(page, 'prepare ');
      await bringUp(page, '.b-list');
      await page.waitForTimeout(150);
    },
  },
  {
    file: 'grover-sample.tex',
    png: 'raw-block.png',
    about: 'A raw LaTeX block clicked: typed in CodeMirror, written exactly as typed (circuits are read in v0.2).',
    act: async (page) => {
      await bringUp(page, '.b-raw');
      await page.locator('.b-raw .cm-content').click({ position: { x: 300, y: 10 } });
      await page.waitForTimeout(200);
    },
  },
  { file: 'title-block.tex', png: 'title-block.png', about: 'A title block with \\thanks (footnote marks), \\\\, \\texttt and a date in \\small.' },
  { file: 'run-in.tex', png: 'run-in.png', about: '\\paragraph{…} titles read into paragraphs, bold at the start; the others stay raw LaTeX.' },
  { file: 'homework-sample.tex', png: 'homework.png', about: 'The homework sample: unnumbered headings, a lettered list, a table kept as raw LaTeX.' },
  { file: 'inline-markup.tex', png: 'all-markup.png', about: 'Every block and inline markup v0.1 reads.', scroll: 'bottom' },
];
// v0.2 step 2: the circuit block in the editor. Each picture starts from a
// fresh page; the circuits' pictures are compiled by TeX on the dev server.
const figuresDrawn = (page: Page, n = 1) =>
  page.waitForFunction((count) => document.querySelectorAll('.b-circuit canvas[data-rendered="yes"]').length >= count, n, { timeout: 60000 });
async function selectFigure(page: Page, nth = 0) {
  await bringUp(page, '.b-circuit', nth);
  await page.locator('.b-circuit .fig-picture').nth(nth).click();
  await page.waitForTimeout(150);
}
const circuitSettings = (page: Page) => page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
async function pasteText(page: Page, text: string) {
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

const circuits: CompileShot[] = [
  {
    png: 'page-selected.png',
    about: 'Page: the sample’s circuit, drawn by TeX on its own, with "Figure 1:" and its caption under it. Clicked, the figure is selected and its toolbar shows: Copy as quantikz, Save as .tex figure, Settings.',
    run: async (page) => {
      await openSample(page);
      await figuresDrawn(page);
      await selectFigure(page);
    },
  },
  {
    png: 'page-settings.png',
    about: 'Settings opened from the toolbar: Label and Placement. Full width shows only in a two-column document. The caption is typed under the picture, like a paragraph.',
    run: async (page) => {
      await openSample(page);
      await figuresDrawn(page);
      await selectFigure(page);
      await circuitSettings(page);
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'panes-selected.png',
    about: 'Three panes, the figure selected, the Selected block tab: Copy and Save, Caption as LaTeX, Label, Placement, the circuit as OpenQASM 2 (editable) and the quantikz it writes.',
    run: async (page) => {
      await openSample(page);
      await toPanes(page);
      await figuresDrawn(page);
      await selectFigure(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'qasm-problem.png',
    about: 'A line typed in the OpenQASM field that doesn’t read: the reason shows under the field, and the figure keeps the last circuit that read (here with the X gate typed before it).',
    run: async (page) => {
      await openSample(page);
      await toPanes(page);
      await figuresDrawn(page);
      await selectFigure(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await page.getByRole('textbox', { name: 'Circuit as OpenQASM 2' }).click();
      await page.keyboard.press('Meta+ArrowDown');
      await page.keyboard.type('\nx q[1];');
      await page.waitForTimeout(800);
      await figuresDrawn(page);
      await page.waitForFunction(() => document.querySelector('.fig-picture-in')?.getAttribute('data-state') === 'drawn', null, { timeout: 30000 });
      await compiledNow(page);
      await page.keyboard.type('\nrz(pi/2 q[0];');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'new-circuit.png',
    about: 'Circuit from the toolbar in a paper without TikZ: an empty two-qubit circuit, labeled fig:circuit-1, the cursor in its caption. The three lines it needs are added to the preamble, and the status bar says so.',
    run: async (page) => {
      await showFile(page, 'paper.tex', fixture('template-paper.tex'));
      await cursorAt(page, 'Introduction');
      await page.getByRole('toolbar', { name: 'Insert' }).getByRole('button', { name: 'Circuit', exact: true }).click();
      await figuresDrawn(page);
      await bringUp(page, '.b-circuit');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'pasted.png',
    about: 'QSound’s whole OpenQASM download pasted on an empty line: a figure for each circuit of up to 16 qubits (its harmony walks, labeled from their names), shrunk to the text width as in the PDF; the status bar names the four left out, then (after 6 seconds) the preamble lines added.',
    run: async (page) => {
      await showFile(page, 'paper.tex', fixture('template-paper.tex'));
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await pasteText(page, fixture('qsound/piece.qasm'));
      await figuresDrawn(page, 6);
      await bringUp(page, '.b-circuit', 0);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'hand-edited.png',
    about: 'A figure whose LaTeX was changed by hand (one gate edited in its quantikz): shown as raw LaTeX, read-only until he picks Keep my LaTeX or Rewrite from the circuit.',
    run: async (page) => {
      await showFile(page, 'circuits.tex');
      await figuresDrawn(page, 4);
      await bringUp(page, '.hand-edit');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'two-columns.png',
    about: 'A two-column document: the Bell pair figure’s Settings, with Full width ticked (written as figure*, across both columns).',
    run: async (page) => {
      await showFile(page, 'circuits.tex');
      await figuresDrawn(page, 4);
      await selectFigure(page, 1);
      await circuitSettings(page);
      await page.getByRole('checkbox', { name: /Full width/ }).check();
      await page.waitForTimeout(300);
    },
  },
];

// v0.2 step 3: the circuit editor, docked at the window's foot (look C of
// screens/v0.2-circuit-1/).
const ceDock = (page: Page) => page.getByRole('region', { name: 'Circuit editor' });
async function editFigure(page: Page, nth = 0) {
  await figuresDrawn(page, nth + 1);
  await selectFigure(page, nth);
  await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
  await ceDock(page).waitFor();
  await page.waitForTimeout(300);
}
// Until the bar says where the picture came from.
const pictureSaid = (page: Page) =>
  page.waitForFunction(() => /^Picture /.test(document.querySelector('.ce-note')?.textContent ?? ''), null, { timeout: 60000 });
const editor: CompileShot[] = [
  {
    png: 'page.png',
    about:
      'Page: Edit circuit on the sample’s figure. The editor takes the window’s foot, 364 points high; the figure shows above it, its button saying Editing below. Gates at the left, grouped; the grid with the cursor (dashed) on the first gate; the bar: Figure 1, Qubits − 2 + (− off while the last wire has gates), undo and redo, where the picture came from, Done.',
    run: async (page) => {
      await openSample(page);
      await editFigure(page);
      await pictureSaid(page);
    },
  },
  {
    png: 'angle.png',
    about:
      'Ry put at the cursor (clicked in the list, then the cursor moved back onto it): selected in blue, its settings at the right, Qubit and Angle. Here the angle 3*pi/4 was typed and written; the block above was compiled again by TeX and the bar says how long it took.',
    run: async (page) => {
      await openSample(page);
      await editFigure(page);
      for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      await ceDock(page).locator('.ce-chip[data-gate=ry]').click();
      await page.locator('.ce-grid').focus();
      await page.keyboard.press('ArrowLeft');
      const angle = ceDock(page).getByRole('textbox', { name: 'Angle' });
      await angle.fill('3*pi/4');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => /compiled by TeX in/.test(document.querySelector('.ce-note')?.textContent ?? ''), null, { timeout: 60000 }).catch(() => {});
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'angle-problem.png',
    about: 'An angle that doesn’t read (pi/ typed): the reason under the field, nothing written until it reads. Esc puts it back.',
    run: async (page) => {
      await openSample(page);
      await editFigure(page);
      for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      await ceDock(page).locator('.ce-chip[data-gate=rz]').click();
      await page.locator('.ce-grid').focus();
      await page.keyboard.press('ArrowLeft');
      await ceDock(page).getByRole('textbox', { name: 'Angle' }).fill('pi/');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'dragging.png',
    about:
      'Toffoli dragged from the list over Grover on three qubits: the grid shows where it would go (pale), sliding left as far as its wires are free; nothing is written until it is let go. Esc drops nothing.',
    run: async (page) => {
      await showFile(page, 'circuits.tex');
      await editFigure(page);
      const chip = (await ceDock(page).locator('.ce-chip[data-gate=ccx]').boundingBox())!;
      const wire = (await ceDock(page).locator('.ce-wire').nth(1).boundingBox())!;
      const op = (await ceDock(page).locator('.ce-op').nth(4).boundingBox())!;
      await page.mouse.move(chip.x + chip.width / 2, chip.y + chip.height / 2);
      await page.mouse.down();
      await page.mouse.move(op.x + op.width / 2, wire.y, { steps: 14 });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'qsound.png',
    about:
      'QSound’s harmony walk, from its OpenQASM download: its mcx gates (three controls over an X) shown and edited like the others, named X with several controls; the settings say it is defined in the circuit’s OpenQASM. The grid scrolls sideways.',
    run: async (page) => {
      await showFile(page, 'circuits.tex');
      await editFigure(page, 2);
      await ceDock(page).locator('.ce-op[data-op=mcx] .ce-box').first().click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'new.png',
    about:
      'Circuit from the toolbar in a paper: the new figure opens the editor at once, the keys in its grid (his pick). Here H, C and M typed: a Hadamard, a CNOT, a measure. Done puts the cursor in the empty caption.',
    run: async (page) => {
      await showFile(page, 'paper.tex', fixture('template-paper.tex'));
      await cursorAt(page, 'Introduction');
      await page.getByRole('toolbar', { name: 'Insert' }).getByRole('button', { name: 'Circuit', exact: true }).click();
      await ceDock(page).waitFor();
      await page.waitForTimeout(300);
      for (const k of ['h', 'c', 'm']) await page.keyboard.press(k);
      await figuresDrawn(page);
      await pictureSaid(page);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'panes.png',
    about:
      'Three panes: Edit circuit in the Selected block (now Editing below). The editor spans the whole window; the OpenQASM and LaTeX boxes above follow each change (here a Y typed at the end).',
    run: async (page) => {
      await openSample(page);
      await toPanes(page);
      await figuresDrawn(page);
      await selectFigure(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await page.getByRole('region', { name: 'Selected block' }).getByRole('button', { name: 'Edit circuit' }).click();
      await ceDock(page).waitFor();
      for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.press('y');
      await pictureSaid(page);
      await page.waitForTimeout(400);
    },
  },
];

// Notices at the bottom of the window, as he picked them (look B of
// screens/notices-2/): two notes from one paste, a problem, and Three panes
// with the keyboard on a ×.
const notices: CompileShot[] = [
  {
    png: 'paste.png',
    about: 'QSound’s download pasted into a paper without TikZ: one note names the circuits left out, the other the preamble lines added. Notes leave after 6 seconds (later while the pointer rests on one); × closes one.',
    run: async (page: Page) => {
      await showFile(page, 'paper.tex', fixture('template-paper.tex'));
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await pasteText(page, fixture('qsound/piece.qasm'));
      await figuresDrawn(page, 6).catch(() => {});
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'problem.png',
    about: 'A problem: the file couldn’t be saved (here it is write-protected). It is red and stays until the file saves or it is closed; the line just typed moved up out from under it. The status bar says it short in red, and in full under the pointer.',
    run: async (page: Page) => {
      await showFile(page, 'hand-written.tex');
      await inPage(page, (q) => void q.fake.failing.add('/sample/hand-written.tex'), null);
      await cursorAt(page, 'basis:');
      await page.keyboard.type(' too');
      await page.waitForFunction(() => document.querySelector('.notice.problem'), null, { timeout: 5000 });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'panes.png',
    about: 'The same paste in Three panes, with the keyboard on the first note’s × (Tab reaches it).',
    run: async (page: Page) => {
      await showFile(page, 'paper.tex', fixture('template-paper.tex'));
      await toPanes(page);
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await pasteText(page, fixture('qsound/piece.qasm'));
      await figuresDrawn(page, 6).catch(() => {});
      await page.locator('.notice-close').first().focus();
      await page.waitForTimeout(300);
    },
  },
];

// Every main feature in reach (his rule, 2026-12-05): Home in the title bar
// (his pick of round 1, screens/home-1/), Save when there's something to
// save, Inline math beside Bold and Italic.
const reach: CompileShot[] = [
  {
    png: 'home-page.png',
    about: 'Home at the left of the title bar, by the sidebar button. The sample in Page: it is saved nowhere, so Save… shows at the right (it asks where), and the insert buttons show their icons only, as the toolbar wouldn’t fit with their labels.',
    run: async (page: Page) => {
      await inPage(page, (q) => q.showSample(), null);
      await page.waitForSelector('.blocks');
      await page.waitForTimeout(800);
    },
  },
  {
    png: 'home-panes.png',
    about: 'A file in Three panes, saved, so no Save button; the insert buttons keep their labels.',
    run: async (page: Page) => {
      await showFile(page, 'hand-written.tex');
      await toPanes(page);
      await page.waitForTimeout(800);
    },
  },
  {
    png: 'save-autosave-off.png',
    about: 'Autosave off and a word typed: Save shows at the right of the toolbar until the file is saved (⌘S does the same). With autosave on it doesn’t show.',
    run: async (page: Page) => {
      await showFile(page, 'hand-written.tex');
      await inPage(page, (q) => q.setAutosave(false), null);
      await cursorAt(page, 'basis:');
      await page.keyboard.type(' too');
      await page.waitForTimeout(600);
    },
  },
  {
    png: 'inline-math.png',
    about: 'Inline math (√ beside Bold and Italic) pressed with the cursor after "basis:": the math field opens in the line, as typing $ does.',
    run: async (page: Page) => {
      await showFile(page, 'hand-written.tex');
      await cursorAt(page, 'basis:');
      await page.keyboard.type(' ');
      await page.getByRole('button', { name: 'Inline math' }).click();
      await page.waitForTimeout(500);
      await page.keyboard.type('H^2=I');
      await page.waitForTimeout(400);
    },
  },
];

// Colour, as he picked it (looks A and B of screens/colour-1/): the blue band
// and the kinds' colours, in five places.
// Selects the first block of a kind, as a click on its edge would.
async function selectFirst(page: Page, type: string) {
  await page.evaluate((t) => {
    const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
    let pos = -1;
    ed.state.doc.descendants((node, p) => {
      if (pos < 0 && node.type.name === t) pos = p;
      return pos < 0;
    });
    ed.chain().focus().setNodeSelection(pos).scrollIntoView().run();
  }, type);
  await page.waitForTimeout(300);
}
const colour: CompileShot[] = [
  {
    png: 'page.png',
    about: 'Page, on the sample: the title bar in the icon’s blue, white on it. The first equation selected: its outline and its name in violet, as its dot in the outline.',
    run: async (page: Page) => {
      await openSample(page);
      await selectFirst(page, 'equation');
      await page.waitForTimeout(400);
    },
  },
  {
    png: 'editor.png',
    about: 'The circuit editor open on the sample’s figure: Circuit in its bar in the circuits’ blue.',
    run: async (page: Page) => {
      await openSample(page);
      await editFigure(page);
      await pictureSaid(page);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes: the insert list and the / menu with each kind’s colour (equation violet, list teal, raw LaTeX amber, circuit blue); text and headings stay ink.',
    run: async (page: Page) => {
      await openSample(page);
      await toPanes(page);
      await pdfDrawn(page).catch(() => {});
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/');
      await page.waitForTimeout(500);
    },
  },
  {
    png: 'home.png',
    about: 'The home screen: the band with the wordmark in white.',
    run: async (page: Page) => {
      await tilesDrawn(page);
    },
  },
  {
    png: 'error-list.png',
    about: 'A file with errors: the error count on the band is a pale red tag; pressed, the error list opens as a white card. A raw LaTeX block with an error keeps its red outline.',
    run: async (page: Page) => {
      await showFile(page, 'errors.tex');
      await page.locator('.titlebar .compile-state').click();
      await page.waitForTimeout(150);
    },
  },
];

// v0.2 step 4: the notation helpers.
const ketMenu = async (page: Page, point?: string) => {
  await page.getByRole('button', { name: 'Kets, states and gates' }).click();
  await page.waitForSelector('.ket-menu');
  if (point) await page.getByRole('menuitem', { name: point }).hover();
  await page.waitForTimeout(200);
};
const typeIn = async (page: Page, text: string) => {
  for (const ch of text) {
    if (ch === '|' && (await page.evaluate(() => document.activeElement?.tagName === 'MATH-FIELD'))) await page.keyboard.press('Shift+Backslash');
    else await page.keyboard.type(ch);
  }
  await page.waitForTimeout(300);
};
const notation: CompileShot[] = [
  {
    png: 'menu.png',
    about: 'The toolbar’s |ψ⟩ button opens its menu (opened with the pointer, so the cursor stays in the text). Ket and Bra, each with what to type for it; the eight states; the five gates. Pointing at the Bell state |Φ⁺⟩ shows at the foot what it puts in: its definition.',
    run: async (page) => {
      await openSample(page);
      await cursorAt(page, 'queries.');
      await ketMenu(page, 'Bell state Phi plus');
    },
  },
  {
    png: 'menu-cnot.png',
    about: 'The same menu pointing at CNOT: its matrix with its name. The foot keeps one height, so the menu doesn’t jump while pointing.',
    run: async (page) => {
      await openSample(page);
      await cursorAt(page, 'queries.');
      await ketMenu(page, 'CNOT gate');
    },
  },
  {
    png: 'menu-alone.png',
    about: 'With Settings’ “Put in the symbol alone” ticked: pointing at |+⟩ shows the symbol alone, and the foot says so, with Settings… to change it.',
    run: async (page) => {
      await page.evaluate(() => localStorage.setItem('qutex-ket-symbols', 'on'));
      await openSample(page);
      await cursorAt(page, 'queries.');
      await ketMenu(page, 'Plus state');
      await page.evaluate(() => localStorage.removeItem('qutex-ket-symbols'));
    },
  },
  {
    png: 'typed.png',
    about: 'Typed into the Homework template as plain keys: “Show that |Phi+> is entangled, and find <Phi+|Psi->. Start from |0> and |1>.” Each ket, the bra and the braket turned into math as its closing character was typed; ⌘Z right after one gives back what was typed. The template had no braket package, so the app added the line and says so.',
    run: async (page) => {
      await showFile(page, 'template-homework.tex');
      await cursorAt(page, 'Problem 1');
      await page.keyboard.press('Enter');
      await typeIn(page, 'Show that |Phi+> is entangled, and find <Phi+|Psi->. Start from |0> and |1>.');
    },
  },
  {
    png: 'definition.png',
    about: 'Then |Φ⁺⟩ picked from the menu: its definition goes in as a new equation under the paragraph, open for typing.',
    run: async (page) => {
      await showFile(page, 'template-homework.tex');
      await cursorAt(page, 'Problem 1');
      await page.keyboard.press('Enter');
      await typeIn(page, 'Show that |Phi+> is entangled.');
      await ketMenu(page);
      await page.getByRole('menuitem', { name: 'Bell state Phi plus' }).click();
      await page.waitForTimeout(500);
    },
  },
  {
    png: 'empty-ket.png',
    about: 'Ket picked from the menu with the cursor in text: an empty ket in inline math, the caret in it for its name. (A typed Greek name becomes the letter once the ket is closed.)',
    run: async (page) => {
      await showFile(page, 'template-homework.tex');
      await cursorAt(page, 'Problem 1');
      await page.keyboard.press('Enter');
      await typeIn(page, 'Let ');
      await ketMenu(page);
      await page.getByRole('menuitem', { name: /^Ket:/ }).click();
      await page.waitForTimeout(500);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes, the menu open from the toolbar over the column.',
    run: async (page) => {
      await openSample(page);
      await toPanes(page);
      await pdfDrawn(page).catch(() => {});
      await cursorAt(page, 'queries.');
      await ketMenu(page, 'Hadamard gate');
    },
  },
  {
    png: 'menu-1280.png',
    width: 1280,
    height: 821,
    about: 'At the real window’s size (1280×821), with the sample (its Sample tag and Save…). The toolbar didn’t fit here even before the |ψ⟩ button: the Page/Panes toggle ran past the window’s edge. Now it makes room in a second step: the buttons on the right show their icons only, each with its tooltip (VoiceOver still reads their words).',
    run: async (page) => {
      await openSample(page);
      await cursorAt(page, 'queries.');
      await ketMenu(page, 'Bell state Psi minus');
    },
  },
  {
    png: 'toolbar-1000.png',
    width: 1000,
    height: 640,
    about: 'A 1000-wide window with a long file name: in the second step the name is cut short (…) by as much as the toolbar needs, and grows back as the window widens. Below about 890 wide (990 with the sample) the toggle still runs past the edge; the window can be made as narrow as 720.',
    run: async (page) => {
      await showFile(page, 'homework-3-entanglement-and-bell-states.tex', fixture('notation.tex'));
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'settings.png',
    width: 460,
    height: 460,
    url: '?window=settings',
    about: 'The Settings window, now 460×460: “The |ψ⟩ menu”, with “Put in the symbol alone” (off by default).',
    run: async (page) => {
      await page.waitForSelector('.settings-window input:checked');
    },
  },
];

// Narrow windows as built (his picks of 2026-12-06; round 1's looks were in
// screens/narrow-1/): half his screen is 735 wide, and the window can be
// made 720. The toolbar takes a second row, the page narrows to fit, and
// Three panes starts with the sidebar hidden.
const hideSidebar = (page: Page) => page.getByRole('button', { name: 'Hide sidebar' }).click();
async function narrowSample(page: Page) {
  await openSample(page);
  await page.waitForTimeout(300);
  await bringUp(page, '.b-eq-view');
}
const HALF = { width: 735, height: 956 };

const narrow: CompileShot[] = [
  {
    png: '735.png',
    ...HALF,
    about: 'At 735 wide (half your screen), with the sample: the text and insert buttons are in the light row under the blue band, with their words; the file name shows whole. The page narrows to fit beside the sidebar, at the same type size, its equation numbers in view.',
    run: narrowSample,
  },
  {
    png: '720.png',
    width: 720,
    height: 956,
    about: 'At 720, the narrowest the window goes: the same, with 94px to spare in the band and 52px in the second row.',
    run: narrowSample,
  },
  {
    png: '735-kets.png',
    ...HALF,
    about: 'The |ψ⟩ menu from the second row, moved left to stay inside the window.',
    run: async (page) => {
      await narrowSample(page);
      await cursorAt(page, 'queries.');
      await page.locator('.toolrow .text-btn.ket').click();
      await page.getByRole('menuitem', { name: 'Bell state Phi plus' }).hover();
    },
  },
  {
    png: '735-selected.png',
    ...HALF,
    about: 'A paragraph selected: the margin is too narrow for the block’s name, so it sits on the outline’s top edge.',
    run: async (page) => {
      await narrowSample(page);
      await cursorAt(page, 'diffusion operator');
    },
  },
  {
    png: '735-nosidebar.png',
    ...HALF,
    about: 'The sidebar hidden with its button: the page takes the room, its lines longer, the type the same size.',
    run: async (page) => {
      await narrowSample(page);
      await hideSidebar(page);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'panes-735.png',
    ...HALF,
    about: 'Three panes at 735: the sidebar starts hidden (its button at the top brings it back), and the column’s margins narrow as the page’s do. Made 1000 wide or more, or back in Page, the sidebar comes back.',
    run: async (page) => {
      await narrowSample(page);
      await toPanes(page);
      await compiledNow(page);
      await pdfDrawn(page);
      await cursorAt(page, 'queries.');
      await page.waitForTimeout(300);
    },
  },
  {
    png: '1000.png',
    width: 1000,
    height: 956,
    about: 'At 1000 with the sample: still two rows. With its Sample tag and Save… the sample needs about 1070 for one row; a saved file about 970. Before the second row, the file name may be cut short, but to no less than 120px.',
    run: narrowSample,
  },
  {
    png: '1280.png',
    width: 1280,
    height: 821,
    about: 'At 1280, the size the window opens at: one row, as before this step (the buttons on the right as icons). The page has its full width.',
    run: narrowSample,
  },
  {
    png: 'punct-before.png',
    ...HALF,
    about: 'Before (src/editor/hang.ts turned off for this picture), at 735 with the sidebar hidden and the text narrowed by script to 372px: |s⟩ ends the second line, and the “).” after it starts the third.',
    run: (page) => punctuation(page, false),
  },
  {
    png: 'punct.png',
    ...HALF,
    about: 'As built, the same width: “).” stays beside |s⟩ and hangs past the text’s edge into the margin, as a comma or full stop does. The file is the same either way.',
    run: (page) => punctuation(page, true),
  },
];

// A paragraph narrowed to the width, between 300 and 600px, where the most
// runs of punctuation after math hang (narrow-check.ts sweeps every width);
// `on` false takes the plugin out at that width, to show what it fixes.
const PUNCT =
  '\\documentclass{article}\n\\usepackage{braket}\n\\begin{document}\n\nEach iteration applies the oracle $O$; then the diffusion step reflects about the start (the state $\\ket{s}$). Is the result $\\ket{w}$? After one step, yes: for two qubits the state is $\\ket{11}$! The chance is $\\sin^2(3\\theta)$, which is $1$.\n\n\\end{document}\n';
async function punctuation(page: Page, on: boolean) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), ['punctuation.tex', PUNCT]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, PUNCT);
  await hideSidebar(page);
  await page.waitForTimeout(300);
  const found = await page.evaluate(async (on) => {
    const view = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.view;
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(r))));
    let best = { w: 0, n: 0 };
    for (let w = 300; w <= 600; w++) {
      view.dom.style.width = `${w}px`;
      await frame();
      const n = view.dom.querySelectorAll('.hang').length;
      if (n > best.n) best = { w, n };
    }
    if (!best.n) return 0;
    view.dom.style.width = `${best.w}px`;
    await frame();
    if (!on) {
      view.updateState(view.state.reconfigure({ plugins: view.state.plugins.filter((p) => !(p as unknown as { key: string }).key.startsWith('hangAfterMath')) }));
      await frame();
    }
    return best.w;
  }, on);
  if (!found) throw new Error('no width where punctuation after math hangs');
  console.log(`punctuation picture: the text ${found}px wide`);
}

// v0.3 step 2: Run and the histogram block (look A of screens/v0.3-round-1/),
// the circuit editor's Outcomes column (look B). Pictures drawn by TeX.
const histogramsDrawn = (page: Page, n = 1) =>
  page.waitForFunction((count) => document.querySelectorAll('.b-histogram canvas[data-rendered="yes"]').length >= count, n, { timeout: 60000 });
async function runFigure(page: Page, nth = 0) {
  await figuresDrawn(page, nth + 1);
  await selectFigure(page, nth);
  await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Run', exact: true }).click();
  await histogramsDrawn(page);
  await page.waitForTimeout(800);
}
async function selectHistogram(page: Page, nth = 0) {
  await histogramsDrawn(page, nth + 1);
  await bringUp(page, '.b-histogram', nth);
  await page.locator('.b-histogram .fig-picture').nth(nth).click();
  await page.waitForTimeout(200);
}
const closeNotices = async (page: Page) => {
  for (const b of await page.locator('.notice button[aria-label="Close notice"]').all()) await b.click().catch(() => {});
};
const histogram: CompileShot[] = [
  {
    png: 'run.png',
    about:
      'Run on the selected circuit’s toolbar (beside Edit circuit): the counts go right under the circuit as a histogram, drawn by TeX with pgfplots, labelled fig:grover-2q-counts, with its caption; the cursor waits at the caption’s end. pgfplots went into the preamble, and a notice says so.',
    run: async (page) => {
      await openSample(page);
      await runFigure(page);
    },
  },
  {
    png: 'settings.png',
    about:
      'The histogram selected, its toolbar (Run again, Copy as pgfplots, Save as .tex figure, Settings) and Settings open, with Bars show set to Chances: Decimals on the bars shows, and the caption, still the app’s, now says probabilities. Shots and Seed take effect on Return or on leaving the box, since each is a run.',
    run: async (page) => {
      await openSample(page);
      await runFigure(page);
      await closeNotices(page);
      await selectHistogram(page);
      await page.getByRole('toolbar', { name: 'Histogram block' }).getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('group', { name: 'Figure settings' }).locator('select[name=bars]').selectOption('chances');
      await page.waitForTimeout(1500);
      await bringUp(page, '.b-histogram');
    },
  },
  {
    png: 'stale.png',
    about:
      'The first H taken out in the circuit editor: the Outcomes column at the right works out the new chances (half 01, half 11), and the histogram above fades with a note: Figure 1 changed after this run, so these counts are out of date, with Run again. The file keeps the old counts until then.',
    run: async (page) => {
      await openSample(page);
      await runFigure(page);
      await closeNotices(page);
      await editFigure(page);
      await ceDock(page).locator('.ce-grid .ce-op').first().locator('.ce-box').click();
      await page.keyboard.press('Delete');
      await page.waitForSelector('.stale-note', { timeout: 10000 });
      await page.waitForTimeout(400);
      await bringUp(page, '.stale-note');
      await page.evaluate(() => {
        const el = document.querySelector('.editor-scroll')!;
        el.scrollTop += 120;
      });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'no-measure.png',
    about:
      'The circuit editor on a circuit whose two measurements were taken out (⌫ on each M): the Outcomes column says to add a measurement (M), and its Run into a histogram is greyed.',
    run: async (page) => {
      await openSample(page);
      await editFigure(page);
      for (let i = 0; i < 2; i++) {
        await ceDock(page).locator('.ce-grid .ce-op[data-op="measure"]').first().locator('.ce-box').click();
        await page.keyboard.press('Backspace');
        await page.waitForTimeout(200);
      }
      await page.waitForTimeout(400);
    },
  },
  {
    png: 'narrow-tabs.png',
    width: 1000,
    about:
      'At 1000 wide (under 1100), the selected gate and the outcomes share one column with two tabs, Gate and Outcomes; here Outcomes, after a run, so its button runs into Figure 2. Selecting a gate shows Gate.',
    run: async (page) => {
      await openSample(page);
      await runFigure(page);
      await closeNotices(page);
      await editFigure(page);
      await ceDock(page).getByRole('tab', { name: 'Outcomes' }).click();
      await page.waitForTimeout(400);
    },
  },
  {
    png: 'panes.png',
    about:
      'Three panes on the histograms test file, Figure 4 selected: Selected block shows Run again, Copy as pgfplots and Save as .tex figure; Counts of, Shots and Seed; the counts as a table with each one’s share; then Caption, Label, Placement, Bars show, Outcomes written, Full width (a two-column document) and the LaTeX it writes.',
    run: async (page) => {
      await showFile(page, 'histograms.tex');
      await toPanes(page);
      await page.waitForTimeout(300);
      await selectHistogram(page, 1);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'opened-changed.png',
    about:
      'The histograms test file with one count changed by hand in the app’s own form (01 given 12 of the 1000): on opening, the app runs it again with its shots and seed off the typing thread, and says These counts aren’t what Figure 1 gives with 1000 shots and seed 1, with Run again.',
    run: async (page) => {
      await showFile(page, 'histograms.tex', fixture('histograms.tex').replace('(00,0) (01,0) (10,0) (11,1000)}', '(00,0) (01,12) (10,0) (11,988)}'));
      await page.waitForSelector('.stale-note', { timeout: 10000 });
      await histogramsDrawn(page);
      await bringUp(page, '.stale-note');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'hand-edited.png',
    about:
      'A histogram whose LaTeX was changed by hand (its height made 7cm) opens as raw LaTeX marked Histogram, edited by hand, with Keep my LaTeX and Rewrite from the counts. Run on its circuit would say to pick one first.',
    run: async (page) => {
      await showFile(page, 'histograms.tex');
      await bringUp(page, '.hand-edit');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'wide.png',
    about:
      'Run in a two-column document on a circuit that measures 5 bits (the circuits test file’s every-gate figure): 32 bars, so the app ticks Full width (figure*), as he picked. Its Settings show the Full width box.',
    run: async (page) => {
      await showFile(page, 'circuits.tex');
      await runFigure(page, 3);
      await closeNotices(page);
      await selectHistogram(page);
      await page.getByRole('toolbar', { name: 'Histogram block' }).getByRole('button', { name: 'Settings' }).click();
      await page.waitForTimeout(300);
      await bringUp(page, '.b-histogram');
    },
  },
];

// v0.3 step 3: image figures (docs/SPEC.md, "Figure"). The documents are
// opened under real folders (their text held in memory), so their images
// are real files and they compile beside them.
const imagesDrawn = (page: Page, n = 1) =>
  page.waitForFunction((count) => document.querySelectorAll('.b-image [data-rendered="yes"]').length >= count, n, { timeout: 60000 });
let imageWork: string | null = null;
// A fresh folder for one picture, and the images to put in, outside it.
function imageFolder(name: string): { dir: string; from: string } {
  imageWork ??= mkdtempSync(join(tmpdir(), 'qutex-shoot-image-'));
  const from = join(imageWork, 'from');
  if (!existsSync(from)) {
    mkdirSync(from, { recursive: true });
    cpSync(new URL('../tests/fixtures/figures/grover-success.png', import.meta.url), join(from, 'Grover Success.png'));
    execFileSync('/usr/bin/sips', ['-s', 'format', 'heic', join(from, 'Grover Success.png'), '--out', join(from, 'photo.heic')], { stdio: 'pipe' });
  }
  const dir = join(imageWork, name);
  mkdirSync(dir, { recursive: true });
  return { dir, from };
}
async function openReal(page: Page, path: string, text: string) {
  await inPage(page, (q, [p, t]: [string, string]) => {
    q.fake.put(p, t);
    return q.open(p);
  }, [path, text] as [string, string]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text);
  await compiledNow(page);
}
// The test file where it is: its images beside it in tests/fixtures/figures/.
const IMAGES_AT = fileURLToPath(new URL('../tests/fixtures/images.tex', import.meta.url));
async function openImages(page: Page, text = fixture('images.tex')) {
  await openReal(page, IMAGES_AT, text);
  await imagesDrawn(page, 5);
  await page.waitForTimeout(300);
}
async function selectImage(page: Page, nth = 0) {
  await bringUp(page, '.b-image', nth);
  await page.locator('.b-image .fig-picture').nth(nth).click();
  await page.waitForTimeout(200);
}
// The sample as a saved file, with Figure picked and an image put in after
// the first section's paragraph.
async function figureIn(page: Page, name: string) {
  const { dir, from } = imageFolder(name);
  await openReal(page, join(dir, 'grover.tex'), SMALL);
  await cursorAt(page, 'queries.');
  await inPage(page, (q, p: string) => void q.fake.answers.push(p), join(from, 'Grover Success.png'));
  await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).click();
  await page.getByRole('menu', { name: 'Insert a figure' }).getByRole('menuitem', { name: 'Image…' }).click();
  await imagesDrawn(page);
  await page.keyboard.type('The chance of finding the marked item after k iterations.');
  await page.waitForTimeout(300);
  return { dir, from };
}
// Files dragged over the page at (x, y), dropped unless `over` alone.
async function dragFiles(page: Page, files: { name: string; type: string; base64: string }[], x: number, y: number, over = false) {
  await page.evaluate(
    ([fs, px, py, o]) => {
      const dt = new DataTransfer();
      for (const f of fs as { name: string; type: string; base64: string }[])
        dt.items.add(new File([Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      const at = document.elementFromPoint(px as number, py as number) ?? document.querySelector('main')!;
      for (const type of o ? ['dragenter', 'dragover'] : ['dragenter', 'dragover', 'drop']) {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: px as number, clientY: py as number });
        Object.defineProperty(e, 'dataTransfer', { value: dt });
        at.dispatchEvent(e);
      }
    },
    [files, x, y, over] as const,
  );
}
const asFile = (name: string, type: string, bytes: Buffer | string) => ({ name, type, base64: Buffer.from(bytes).toString('base64') });
const image: CompileShot[] = [
  {
    png: 'figure-button.png',
    about:
      'Figure in the toolbar (an image icon, beside Circuit) opens macOS’s Open dialog for a PDF, PNG or JPG (or a photo: HEIC, TIFF, GIF, BMP, WebP). “Grover Success.png” picked: copied into figures/ beside the file as grover-success.png, put in after the paragraph with the cursor at 80% of the text width, labelled fig:grover-success, and the caption typed. graphicx went into the preamble. Notices say both.',
    run: async (page) => {
      await figureIn(page, 'button');
      await bringUp(page, '.b-image');
    },
  },
  {
    png: 'settings.png',
    about:
      'The figure selected: its toolbar has Replace…, Width (Half, 80%, Full) and Settings. Half picked, Settings open: Label and Placement as for circuits, the slider for any width from 10% to 100% (its words say of what), and where the file is.',
    run: async (page) => {
      await figureIn(page, 'settings');
      await page.locator('.b-image .fig-picture').click();
      const bar = page.getByRole('toolbar', { name: 'Image block' });
      await bar.getByRole('radio', { name: 'Half', exact: true }).click();
      await bar.getByRole('button', { name: 'Settings' }).click();
      await closeNotices(page);
      await bringUp(page, '.b-image');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'drop.png',
    about: 'An image dragged from Finder over the page: a blue line shows the gap between blocks where it will go (here under the first section’s paragraph). Dropped, it is copied into figures/ and goes there.',
    run: async (page) => {
      const { dir } = imageFolder('drop');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      const p = (await page.locator('.ProseMirror > p').first().boundingBox())!;
      await dragFiles(page, [asFile('plot.png', 'image/png', readFileSync(new URL('../tests/fixtures/figures/grover-success.png', import.meta.url)))], p.x + 200, p.y + p.height - 4, true);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'notices.png',
    about:
      'A HEIC photo and an SVG dropped together, then an image pasted. The SVG is refused in red with what to do instead, and stays until closed; three notices show at once, so the oldest blue one (Made photo.heic into a PNG: figures/photo.png) gave way to it. The HEIC is Figure 2, the pasted image (pasted-1.png) Figure 1.',
    run: async (page) => {
      const { dir, from } = imageFolder('notices');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      const p = (await page.locator('.ProseMirror > p').first().boundingBox())!;
      await dragFiles(page, [asFile('photo.heic', 'image/heic', readFileSync(join(from, 'photo.heic'))), asFile('diagram.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>')], p.x + 200, p.y + p.height - 4);
      await imagesDrawn(page);
      await cursorAt(page, 'queries.');
      await page.evaluate((b64) => {
        const dt = new DataTransfer();
        dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
        const e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: dt });
        (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.view.dom.dispatchEvent(e);
      }, readFileSync(new URL('../tests/fixtures/figures/grover-success.png', import.meta.url)).toString('base64'));
      await imagesDrawn(page, 2);
      await bringUp(page, '.b-image');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'two-columns.png',
    about:
      'The image figures test file (two columns): the first as QuTeX writes it (a PDF, drawn by pdf.js), then his paper’s form, figure*[t] with 0.87\\textwidth and a PNG. Read as image figures and written back byte for byte. Page shows one column; the PDF has two.',
    run: async (page) => {
      await openImages(page);
    },
  },
  {
    png: 'caption-above.png',
    about: 'A caption above its image (as some papers have it) is shown above it, and written above it again. A JPG at half the column (.5\\columnwidth). Below it, a figure with no width: the image at its own size, as pdfLaTeX sets it.',
    run: async (page) => {
      await openImages(page);
      await bringUp(page, '.b-image', 2);
    },
  },
  {
    png: 'tex-tree-and-raw.png',
    about:
      'An image found in TeX’s own tree (example-image-a, by kpsewhich), with a label and no caption, so no number, as in LaTeX. Below, the three figures QuTeX leaves as raw LaTeX: two images in one, scale=0.5, and a label before its caption.',
    run: async (page) => {
      await openImages(page);
      await bringUp(page, '.b-image', 4);
    },
  },
  {
    png: 'full-width.png',
    about: 'In two columns the first figure selected, Settings open: its width is a share of the column, and Full width (figure*) is there to tick.',
    run: async (page) => {
      await openImages(page);
      await selectImage(page, 0);
      await page.getByRole('toolbar', { name: 'Image block' }).getByRole('button', { name: 'Settings' }).click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'missing.png',
    about: 'A figure whose file isn’t there (a file moved away): it says so and how to fix it, with Replace… on its toolbar. When the file comes back, the window coming forward draws it.',
    run: async (page) => {
      const { dir } = imageFolder('missing');
      await openReal(page, join(dir, 'grover.tex'), SMALL.replace('\\section{One iteration}', '\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.8\\linewidth]{figures/old-plot.pdf}\n  \\caption{A plot whose file was moved.}\n  \\label{fig:old}\n\\end{figure}\n\n\\section{One iteration}'));
      await page.waitForSelector('.b-image [data-state="missing"]');
      await selectImage(page, 0);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes, an image figure selected: Replace… and the width at the top, then Caption, Label, Placement, Full width (two columns), the slider, the file, and the LaTeX it writes.',
    run: async (page) => {
      await openImages(page);
      await toPanes(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await selectImage(page, 1);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'toolbar-1470.png',
    about: 'The toolbar at 1470 wide with a saved file and the Figure button: as before this step, the insert buttons show their icons only here (a saved file needed that before Figure too); the step changes 30px later than before, the button’s width.',
    run: async (page) => {
      const { dir } = imageFolder('toolbar');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
    },
  },
  {
    png: 'narrow-720.png',
    width: 720,
    about: 'The window at its narrowest, 720: the second row holds the text and insert buttons, Figure among them, with their words. The buttons sit a little closer here than at 1000 so the row fits.',
    run: async (page) => {
      const { dir } = imageFolder('narrow');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
    },
  },
];

// v0.3 step 4: Bloch spheres (docs/SPEC.md, "Bloch sphere") and circuits from
// Qiskit code. The documents are opened under real folders, so the dev
// server's Python with Qiskit draws each sphere into a real PDF beside them.
const blochDrawn = (page: Page, n = 1) =>
  page.waitForFunction((count) => document.querySelectorAll('.b-bloch canvas[data-rendered="yes"]').length >= count, n, { timeout: 90000 });
const PARTIAL_QASM = 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\nh q[0];\nry(pi/3) q[1];\ncry(pi/2) q[0],q[1];\ns q[1];\nmeasure q[0] -> c[0];\nmeasure q[1] -> c[1];';
function blochDoc(qasm = PARTIAL_QASM): string {
  const got = blochFrom(PARTIAL_QASM, 1, 3);
  const v = 'vector' in got ? roundVector(got.vector) : [0, 0, 1];
  const circuit = blockLatex(
    { id: 'c', before: 'paragraph', kind: 'circuit', marker: 'fig:partial', qasm, caption: [{ type: 'text', text: 'A controlled rotation leaves the two qubits partly entangled.', marks: [] }], label: 'fig:partial', placement: 'ht', wide: false } as never,
    '\n',
  );
  const typed = '% begin bloch fig:bloch vector=0.707107,0.707107,0\n% state (|0> + e^(i pi/4)|1>)/sqrt(2)\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.45\\linewidth]{figures/bloch.pdf}\n  \\caption{The state $(\\ket{0} + e^{i\\pi/4}\\ket{1})/\\sqrt{2}$, on the equator.}\n  \\label{fig:bloch}\n\\end{figure}\n% end bloch fig:bloch';
  const from = `% begin bloch fig:q1 from fig:partial qubit=1 after=3 vector=${v.join(',')}\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.45\\linewidth]{figures/bloch-q1.pdf}\n  \\caption{Qubit $q_1$ of Figure~\\ref{fig:partial} after the controlled rotation: inside the sphere.}\n  \\label{fig:q1}\n\\end{figure}\n% end bloch fig:q1`;
  return SMALL.replace('\\section{One iteration}', `${typed}\n\n${circuit}\n\n${from}\n\n\\section{One iteration}`).replace('\\usepackage{braket}', '\\usepackage{braket}\n\\usepackage{graphicx}\n\\usepackage{adjustbox}');
}
async function openBloch(page: Page, name: string, text = blochDoc()) {
  const { dir } = imageFolder(name);
  await openReal(page, join(dir, 'grover.tex'), text);
  await blochDrawn(page, 2);
  // The spheres drawn, the document compiles again with them.
  await page.waitForTimeout(500);
  await compiledNow(page);
  return dir;
}
async function selectSphere(page: Page, nth = 0) {
  await bringUp(page, '.b-bloch', nth);
  await page.locator('.b-bloch .fig-picture').nth(nth).click();
  await page.waitForTimeout(200);
}
async function openState(page: Page, nth = 0) {
  await selectSphere(page, nth);
  await page.getByRole('toolbar', { name: 'Bloch sphere block' }).getByRole('button', { name: 'State' }).click();
  await page.waitForTimeout(300);
  await bringUp(page, '.b-bloch', nth);
}
const QISKIT_CODE = 'from qiskit import QuantumCircuit\n\nqc = QuantumCircuit(2, 2)\nqc.h(0)\nqc.cx(0, 1)\nqc.measure([0, 1], [0, 1])\n\nghz = QuantumCircuit(3)\nghz.h(0)\nghz.cx(0, 1)\nghz.cx(1, 2)\n';
async function qiskitCard(page: Page, which = 'From Qiskit code…') {
  await page.locator('.titlebar').getByRole('button', { name: 'More ways to put in a circuit' }).click();
  await page.getByRole('menuitem', { name: which }).click();
  await page.waitForTimeout(200);
}
const setPythonOff = (page: Page, on: boolean) =>
  page.evaluate((o) => fetch('/__qutex/python-off', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: o }) }), on);

const bloch: CompileShot[] = [
  {
    png: 'figure-menu.png',
    about: 'The toolbar’s Figure button now opens a menu (his pick of round 1): Image… as before, and Bloch sphere.',
    run: async (page) => {
      const { dir } = imageFolder('menu');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'new.png',
    about:
      'Figure ▾ Bloch sphere picked with the cursor after the first paragraph: a sphere of |0⟩, drawn by Qiskit’s plot_bloch_vector into figures/bloch.pdf beside the file, its State panel open with the state’s box ready to type in. The line at the foot says which Qiskit and Python drew it.',
    run: async (page) => {
      const { dir } = imageFolder('new');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Bloch sphere' }).click();
      await blochDrawn(page);
      await bringUp(page, '.b-bloch');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'typed.png',
    about:
      'A typed state, (|0> + e^(i pi/4)|1>)/sqrt(2), with its State panel open (look A): the state as math, θ = π/2 and φ = π/4, its Bloch vector, and the six common states as buttons. The sphere above is Qiskit’s, for the vector in the file’s marker line.',
    run: async (page) => {
      await openBloch(page, 'typed');
      await openState(page, 0);
    },
  },
  {
    png: 'from-circuit.png',
    about:
      'A sphere taken from a circuit: q1 of Figure 2 after its third gate, the controlled rotation. The slider and the gates’ chips pick the gate; q1 is partly entangled with q0, so its vector is inside the sphere (length 0.71), and the panel says so.',
    run: async (page) => {
      await openBloch(page, 'from');
      await openState(page, 1);
    },
  },
  {
    png: 'changed.png',
    about:
      'Its circuit changed after the sphere was drawn (here the H became an X): a note says so, the sphere fades, and Draw again takes the vector the circuit gives now (his pick: it isn’t drawn again by itself).',
    run: async (page) => {
      await openBloch(page, 'changed');
      await page.evaluate(() => {
        const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
        ed.state.doc.forEach((n, pos) => {
          if (n.type.name === 'circuit' && n.attrs.marker === 'fig:partial') ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, qasm: String(n.attrs.qasm).replace('h q[0];', 'x q[0];') }));
        });
      });
      await page.waitForTimeout(300);
      await bringUp(page, '.b-bloch', 1);
    },
  },
  {
    png: 'bloch-settings.png',
    about: 'A sphere’s Settings: Label and Placement, the width (45% of the text width for a new one), and its file in figures/.',
    run: async (page) => {
      await openBloch(page, 'settings');
      await selectSphere(page, 0);
      await page.getByRole('toolbar', { name: 'Bloch sphere block' }).getByRole('button', { name: 'Settings' }).click();
      await page.waitForTimeout(300);
      await bringUp(page, '.b-bloch', 0);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes, the sphere taken from the circuit selected: where its state comes from, then Caption, Label, Placement, the width, the file and the LaTeX it writes, marker lines and all.',
    run: async (page) => {
      await openBloch(page, 'panes');
      await toPanes(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await selectSphere(page, 1);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'no-python.png',
    about:
      'No Python with Qiskit found (the dev server told to act as a Mac without one): the new sphere still goes in, its state in the file, and its place says what to do: Choose Python… or How to install Qiskit (Qiskit’s install guide in the browser).',
    run: async (page) => {
      const { dir } = imageFolder('nopython');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await setPythonOff(page, true);
      try {
        await page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.refreshPython(true));
        await cursorAt(page, 'queries.');
        await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Bloch sphere' }).click();
        await page.waitForSelector('.bloch-nopython');
        await bringUp(page, '.b-bloch');
        await page.waitForTimeout(300);
      } finally {
        await setPythonOff(page, false);
      }
    },
  },
  {
    png: 'circuit-menu.png',
    about: 'The chevron beside Circuit (his pick): From Qiskit code… and From OpenQASM…. Circuit itself still puts in an empty circuit at once.',
    run: async (page) => {
      const { dir } = imageFolder('circuitmenu');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.locator('.titlebar').getByRole('button', { name: 'More ways to put in a circuit' }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'qiskit-card.png',
    about: 'From Qiskit code…: a card to paste or type the code into, saying what happens and which Qiskit and Python run it. ⌘↩ or Run.',
    run: async (page) => {
      const { dir } = imageFolder('card');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await qiskitCard(page);
      await page.locator('.code-card textarea').fill(QISKIT_CODE);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'qiskit-error.png',
    about: 'Code that stops: the card stays, with why and on which line (here qc.h(5) on a circuit of two qubits).',
    run: async (page) => {
      const { dir } = imageFolder('cardError');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await qiskitCard(page);
      await page.locator('.code-card textarea').fill('from qiskit import QuantumCircuit\n\nqc = QuantumCircuit(2)\nqc.h(5)\n');
      await page.getByRole('button', { name: 'Run' }).click();
      await page.waitForSelector('.code-card .field-problem', { timeout: 60000 });
    },
  },
  {
    png: 'qiskit-circuits.png',
    about: 'Run: each QuantumCircuit the code left in a variable became a circuit block after the paragraph, labelled from its name (fig:qc, fig:ghz; the second’s Settings open), its picture compiled by TeX as any circuit’s.',
    run: async (page) => {
      const { dir } = imageFolder('cardRun');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await qiskitCard(page);
      await page.locator('.code-card textarea').fill(QISKIT_CODE);
      await page.getByRole('button', { name: 'Run' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.b-circuit canvas[data-rendered="yes"]').length >= 3, null, { timeout: 90000 });
      await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
      await page.waitForTimeout(300);
      await bringUp(page, '.b-circuit', 0);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'paste-ask.png',
    about: '⌘V of Qiskit code (anything that imports qiskit) asks first (his pick): Run puts in its circuits where it was pasted; Paste as text pastes the code as text.',
    run: async (page) => {
      const { dir } = imageFolder('paste');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.evaluate((t) => {
        const dt = new DataTransfer();
        dt.setData('text/plain', t);
        const e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: dt });
        (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.view.dom.dispatchEvent(e);
      }, QISKIT_CODE);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'settings-window.png',
    width: 460,
    height: 620,
    url: '?window=settings',
    about: 'The Settings window, now 620 tall, not 460: a new last group, the Python that draws Bloch spheres and runs Qiskit code, with Choose Python… and Look again (Use the one QuTeX finds, once one is picked here).',
    run: async (page) => {
      await page.waitForSelector('.settings-window input:checked');
      await page.waitForFunction(() => document.querySelector('.python-line')?.textContent?.startsWith('Qiskit'), null, { timeout: 30000 });
    },
  },
  {
    png: 'test-file.png',
    about:
      'The Bloch sphere test file where it is (tests/fixtures/bloch.tex): its PDFs, drawn by Qiskit, are in step with their marker lines, so nothing is drawn again. Read as Bloch sphere blocks and written back byte for byte.',
    run: async (page) => {
      await openReal(page, fileURLToPath(new URL('../tests/fixtures/bloch.tex', import.meta.url)), fixture('bloch.tex'));
      await blochDrawn(page, 2);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'toolbar-1470.png',
    about: 'The toolbar at 1470 wide with a saved file: Circuit with its chevron, Figure with its own; the insert buttons show their icons only here, as before this step.',
    run: async (page) => {
      const { dir } = imageFolder('toolbar');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
    },
  },
  {
    png: 'narrow-720.png',
    width: 720,
    about: 'The window at its narrowest, 720: the second row holds the insert buttons with their words, the chevrons with them.',
    run: async (page) => {
      const { dir } = imageFolder('narrow');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
    },
  },
];

// v0.3 step 5: citations (docs/SPEC.md, "Citations"; look A of round 1). Each
// document is opened in its own real folder with its .bib beside it, and
// latexmk runs BibTeX there, so the numbers are the PDF's.
async function openCited(page: Page, name: string, file = 'citations.tex', text = fixture(file), bibs = file === 'citations.tex' ? ['citations.bib'] : []) {
  const { dir } = imageFolder(name);
  for (const bib of bibs) cpSync(new URL(`../tests/fixtures/${bib}`, import.meta.url), join(dir, bib));
  await openReal(page, join(dir, file), text);
  await page.waitForFunction(() => [...document.querySelectorAll('.ref[data-command^="cite"]')].every((r) => !r.hasAttribute('data-unknown')), null, { timeout: 60000 });
  return dir;
}
const refsPanel = (page: Page) => page.getByRole('complementary', { name: 'References' });
async function selectRefs(page: Page) {
  await page.locator('.b-refs .refs-h').click();
  await page.waitForTimeout(200);
}
async function openRefsPanel(page: Page) {
  await selectRefs(page);
  await page.getByRole('toolbar', { name: 'References block' }).getByRole('button', { name: 'Edit references' }).click();
  await page.waitForTimeout(200);
}
const THEOREMS = `\\documentclass{article}
\\usepackage{amsmath}
\\newtheorem{theorem}{Theorem}
\\newtheorem{lemma}[theorem]{Lemma}
\\newtheorem{proposition}{Proposition}[section]
\\begin{document}

\\section{Search}

\\begin{theorem}\\label{thm:speedup}
Grover's algorithm finds a marked item in $O(\\sqrt{N})$ queries.
\\end{theorem}

\\begin{lemma}\\label{lem:rotation}
Each iteration rotates the state by $2\\theta$.
\\end{lemma}

\\begin{proposition}\\label{prop:optimal}
No algorithm does it in fewer queries.
\\end{proposition}

\\begin{equation}\\label{eq:angle}
\\sin\\theta = \\frac{1}{\\sqrt{N}}
\\end{equation}

By Theorem~\\ref{thm:speedup}, Lemma~\\ref{lem:rotation} and Proposition~\\ref{prop:optimal}, the angle in \\eqref{eq:angle} sets the number of iterations.

\\end{document}
`;
// His answers of 2026-12-07: natbib's \citep and \citet, read as natbib
// prints them (natbib.bib is the test file's, keys short).
const NATBIB = `\\documentclass{article}
\\usepackage{natbib}
\\begin{document}

\\section{Search}

\\citet{grover96} showed that a list of $N$ items can be searched with about $\\sqrt{N}$ queries, and later told it for physicists \\citep{grover97}. \\citet{bbbv} proved that nothing does better, so the speedup is optimal \\citep[see][Thm.~3]{bbbv}.

Shor's factoring \\citep{shor94a} and Grover's search \\citep{grover96,grover97} are where most textbooks start \\citep[ch.~6]{nc}.

\\bibliographystyle{plainnat}
\\bibliography{natbib}

\\end{document}
`;
const cite: CompileShot[] = [
  {
    png: 'chips.png',
    about:
      'A document with its references in citations.bib beside it, compiled: each \\cite shows the number the PDF prints, [3], and \\cite{bennett1997,boyer1998} is one chip, [1, 2] (his pick); the key shows under the pointer. At the end the References block, selected: the list as BibTeX’s plain style prints it, and its toolbar with Edit references, the Style menu and where the references are.',
    run: async (page) => {
      await openCited(page, 'chips');
      await selectRefs(page);
      await page.locator('.ref[data-command="cite"]').nth(1).hover();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'panel.png',
    about:
      'Edit references opens the References panel on the right, as Document does (look A). The list goes in the order the PDF numbers it; each reference has its authors, year, number, title, key and how often the document cites it. Opened, grover1996’s BibTeX is there to edit, with its own undo: each change is written to citations.bib at once (his pick), and the next compile uses it. Cite here puts \\cite at the cursor in the text; Remove takes it out.',
    run: async (page) => {
      await openCited(page, 'panel');
      await openRefsPanel(page);
      await refsPanel(page).locator('.refs-rows > li', { hasText: 'grover1996' }).locator('> button').click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'picker.png',
    about: 'Typing [@ in the text (or Cite, the “ button beside √) opens the references at the cursor; letters narrow the list by author, title, year or key. “boy” finds Boyer and others; ↩ puts in \\cite{boyer1998}, joined to a cite just before it.',
    run: async (page) => {
      await openCited(page, 'picker');
      await cursorAt(page, 'queries');
      await page.keyboard.type(' (tight bounds in [@boy');
      await page.waitForSelector('.cite-picker');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'search.png',
    about: 'The panel’s search: “1998” finds the one reference from that year.',
    run: async (page) => {
      await openCited(page, 'search');
      await openRefsPanel(page);
      await refsPanel(page).getByLabel('Find a reference').fill('1998');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'paste.png',
    about:
      'Paste BibTeX opens a box to ⌘V into (macOS asks before an app reads the pasteboard by itself, so the paste is yours). BibTeX that reads goes into citations.bib at once; here the braces don’t match, so it stays in the box with the reason, to fix and Add.',
    run: async (page) => {
      await openCited(page, 'paste');
      await openRefsPanel(page);
      await refsPanel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData('text/plain', '@article{shor1997,\n  author = {Peter W. Shor},\n  title = {Polynomial-Time Algorithms for Prime Factorization},\n  year = {1997}\n');
        const e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: dt });
        document.activeElement!.dispatchEvent(e);
      });
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'added.png',
    about: 'A paste that reads: shor1997 is added at the end of citations.bib, a notice says so, and it waits at the foot of the list, not cited yet.',
    run: async (page) => {
      await openCited(page, 'added');
      await openRefsPanel(page);
      await refsPanel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
      await page.evaluate(() => {
        const dt = new DataTransfer();
        dt.setData('text/plain', '@article{shor1997,\n  author = {Peter W. Shor},\n  title = {Polynomial-Time Algorithms for Prime Factorization and Discrete Logarithms on a Quantum Computer},\n  journal = {SIAM Journal on Computing},\n  year = {1997}\n}');
        const e = new Event('paste', { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'clipboardData', { value: dt });
        document.activeElement!.dispatchEvent(e);
      });
      await page.waitForSelector('.notice');
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'remove-ask.png',
    about: 'Remove on a reference the document still cites asks first, in place (his pick): “Cited once. Remove it anyway?” with Remove and Keep. One not cited goes at once.',
    run: async (page) => {
      await openCited(page, 'remove');
      await openRefsPanel(page);
      const row = refsPanel(page).locator('.refs-rows > li', { hasText: 'kay2018' });
      await row.locator('> button').click();
      await row.getByRole('button', { name: 'Remove' }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'unsrt.png',
    about: 'Style unsrt picked on the block’s toolbar: the line becomes \\bibliographystyle{unsrt}, and once compiled the numbers go in the order first cited, so Grover is [1] and the pair [2, 3].',
    run: async (page) => {
      await openCited(page, 'unsrt');
      await selectRefs(page);
      await page.getByRole('toolbar', { name: 'References block' }).getByRole('radio', { name: 'unsrt' }).click();
      await page.waitForFunction(() => document.querySelector('.ref[data-command="cite"]')?.getAttribute('data-num') === '[1]', null, { timeout: 60000 });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'written-list.png',
    about:
      'A thebibliography written in the file, as his paper has it, inside {\\small …}: the same block, its items numbered in order (a labelled one keeps its label, [G96]), with no compile needed. The panel has Add a reference in place of Paste BibTeX, and an opened item is its key and its text in LaTeX; changes are the document’s, so ⌘Z takes them back.',
    run: async (page) => {
      await openCited(page, 'list', 'references-list.tex');
      await openRefsPanel(page);
      await refsPanel(page).locator('.refs-rows > li', { hasText: 'grover1996' }).locator('> button').click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes, the References block selected: the right pane’s Selected block tab has Edit references, the Style menu and the LaTeX the block writes.',
    run: async (page) => {
      await openCited(page, 'panes');
      await toPanes(page);
      await page.waitForTimeout(300);
      await selectRefs(page);
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'no-references.png',
    about: 'A document with no references yet: [@ says so, with Open References, which takes the [@ away and opens the panel.',
    run: async (page) => {
      const { dir } = imageFolder('none');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.keyboard.type(' [@');
      await page.waitForSelector('.cite-picker');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'new-block.png',
    about:
      'References from the / menu (“/bib” finds it): an empty grover.bib is made beside the document and the References block goes at the end with \\bibliographystyle{plain}; the panel opens to add the first reference. Nothing is cited yet, so the block says the PDF lists nothing.',
    run: async (page) => {
      const { dir } = imageFolder('new');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/bib');
      await page.keyboard.press('Enter');
      await page.waitForSelector('.b-refs');
      await compiledNow(page);
      await bringUp(page, '.b-refs');
      await page.waitForTimeout(400);
    },
  },
  {
    png: 'natbib.png',
    about:
      'His answer of 2026-12-07, natbib: a document with \\usepackage{natbib} and plainnat shows each \\citet and \\citep as natbib prints it with plainnat’s square brackets, Grover [1996], [Grover, 1997], [see Bennett et al., 1997, Thm. 3], and one author’s years together, [Grover, 1996, 1997], the same text as the PDF. The References block lists the references by author, as plainnat does, with no numbers.',
    run: async (page) => {
      await openCited(page, 'natbib', 'search.tex', NATBIB, ['natbib.bib']);
      await page.waitForFunction(() => document.querySelector('.ref[data-command="citet"]')?.getAttribute('data-num') === 'Grover [1996]', null, { timeout: 60000 });
      await selectRefs(page);
      await page.locator('.ref[data-command="citep"]').nth(1).hover();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'two-files.png',
    about:
      'His answer of 2026-12-07, the rest of the cites: a note, \\cite[p.~212]{grover1996}, shows in the chip as the PDF prints it, [1, p. 212]; \\nocite puts references in the list without a mark in the text, so its tag is quiet and dashed, “listed: deutsch”; and \\bibliography{citations,natbib} reads both files. The panel says where each reference is, and the listed ones say “Listed, not cited”.',
    run: async (page) => {
      await openCited(page, 'two', 'cite-notes.tex', fixture('cite-notes.tex'), ['citations.bib', 'natbib.bib']);
      await page.waitForFunction(() => document.querySelector('.ref[data-command="cite"]')?.getAttribute('data-num') === '[1, p. 212]', null, { timeout: 60000 });
      await openRefsPanel(page);
      await refsPanel(page).locator('.refs-rows > li', { hasText: 'shor94b' }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'paste-into.png',
    about: 'With two files, Paste BibTeX asks which one the reference goes into: Into citations.bib or natbib.bib.',
    run: async (page) => {
      await openCited(page, 'into', 'cite-notes.tex', fixture('cite-notes.tex'), ['citations.bib', 'natbib.bib']);
      await openRefsPanel(page);
      await refsPanel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
      await refsPanel(page).getByLabel('Into').selectOption({ label: 'natbib.bib' });
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'rename.png',
    about:
      'His answer of 2026-12-07: a key changed in the BibTeX box renames the document’s cites in the same edit. grover1996 made grover96 here: citations.bib is written, the cite in the text follows (still [3]), and a note says “Renamed grover1996 to grover96 in 1 cite”. Typing on follows the same cites; the box’s undo puts them back.',
    run: async (page) => {
      await openCited(page, 'rename');
      await openRefsPanel(page);
      await refsPanel(page).locator('.refs-rows > li', { hasText: 'grover1996' }).locator('> button').click();
      await refsPanel(page).getByLabel('BibTeX for grover1996').click();
      await page.keyboard.press('Meta+ArrowUp');
      await page.keyboard.press('End');
      await page.keyboard.press('ArrowLeft');
      for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
      await page.keyboard.type('96');
      await page.waitForSelector('.notice:has-text("Renamed grover1996")');
      await page.waitForFunction(() => document.querySelector('.ref[data-command="cite"]')?.getAttribute('data-num') === '[3]', null, { timeout: 60000 });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'theorems.png',
    about:
      'Numbers as LaTeX gives them, fixed with this step: \\ref to a theorem, a lemma that shares its counter, and a proposition numbered within its section ([section] in \\newtheorem) show 1, 2 and 1.1, as pdfLaTeX’s .aux has them, before any compile.',
    run: async (page) => {
      const { dir } = imageFolder('theorems');
      await openReal(page, join(dir, 'theorems.tex'), THEOREMS);
      await cursorAt(page, 'sets the number of iterations.');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'toolbar-1470.png',
    about: 'The toolbar at 1470 with the sample (its tag and Save… make it widest): Cite sits beside √, and the toolbar still takes one row, as before (with icons only, its buttons are 26px wide, not 28 and 30).',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await page.waitForSelector('.b-title-view');
      await cursorAt(page, 'Grover');
      await page.locator('.titlebar').getByRole('button', { name: 'Cite', exact: true }).hover();
      await page.waitForTimeout(900);
    },
  },
  {
    png: 'narrow-720.png',
    width: 720,
    about: 'The window at its narrowest, 720: the second row holds Cite too, and the insert buttons keep their words.',
    run: async (page) => {
      const { dir } = imageFolder('narrow');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
    },
  },
];

// v0.4 step 1: the cite chip's popup (the card, his pick of 2026-12-07),
// Use natbib and REVTeX, on documents compiled with BibTeX in real folders,
// so each form shows what the PDF would print. Round 1's pictures of both
// looks stay in screens/v0.4-round-1/ (taken with ?v04=a and ?v04=b, now gone).
async function selectChip(page: Page, text: string) {
  const chip = page.locator(`.ref[data-num="${text}"]`).first();
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  await page.waitForSelector('.cite-pop');
  await page.waitForTimeout(250);
}
const popNatbib = (page: Page, name: string) => openCited(page, name, 'search.tex', NATBIB, ['natbib.bib']);
// natbib's other commands and REVTeX, read in v0.4 step 1 (src/latex/cites.ts).
const COMMANDS = `\\documentclass{article}
\\usepackage{natbib}
\\begin{document}

\\citeauthor{grover96} showed in \\citeyear{grover96} that a list of $N$ items can be searched with about $\\sqrt{N}$ queries \\citep[see also][]{grover97}. \\citet*{bbbv} proved that nothing does better (as told in \\citealt{nc}, ch.~6), and \\citeauthor{bbbv} gave the bound its name \\citeyearpar{bbbv}. \\Citet{vandam98} asked how few queries it takes to read a whole list.

\\bibliographystyle{plainnat}
\\bibliography{natbib}

\\end{document}
`;
const REVTEX = (opts: string) => `\\documentclass[${opts}]{revtex4-2}
\\begin{document}

Grover's algorithm~\\cite{grover96,grover97} finds a marked item among $N$ in about $\\sqrt{N}$ queries, and no algorithm does better~\\cite{bbbv,nc,shor94a}. \\citet{bbbv} proved it; Ref.~\\citenum{nc} tells it at length~\\cite[ch.~6]{nc}.

\\bibliography{natbib}

\\end{document}
`;
const popup: CompileShot[] = [
  {
    png: 'natbib.png',
    about:
      'A natbib document (plainnat); a click on “[see Bennett et al., 1997, Thm. 3]” selects the chip (a soft blue band) and opens its card. Form: each choice shows what the PDF would print, in the paper’s type, with its command at the right. Before and After are its notes. Under them the reference it cites, with Open in References, then Add a reference; the bin at the top takes the whole citation out. The foot says what the file gets.',
    run: async (page) => {
      await popNatbib(page, 'pop-natbib');
      await selectChip(page, '[see Bennett et al., 1997, Thm. 3]');
    },
  },
  {
    png: 'more.png',
    about:
      'On “Bennett et al. [1997]” (\\citet), More forms opened: natbib’s other commands, each as the PDF would print it (the starred ones with all four authors). Forms that would print the same as one above are left out. Too tall for the room under the chip, the card scrolls inside.',
    run: async (page) => {
      await popNatbib(page, 'pop-more');
      await selectChip(page, 'Bennett et al. [1997]');
      await page.getByRole('button', { name: 'More forms' }).click();
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'two.png',
    about: 'A citation of two references, “[Grover, 1996, 1997]”: each has a row, with × to take it out of this citation.',
    run: async (page) => {
      await popNatbib(page, 'pop-two');
      await selectChip(page, '[Grover, 1996, 1997]');
    },
  },
  {
    png: 'typing.png',
    about: '↩ on the selected chip moved into the card, Tab to After, and “p. 5” typed over “Thm. 3”. The chip in the text follows at each key, and the foot shows p.~5 (a full stop, a space and a number get LaTeX’s tie, so the line can’t break there).',
    run: async (page) => {
      await popNatbib(page, 'pop-typing');
      await selectChip(page, '[see Bennett et al., 1997, Thm. 3]');
      await page.keyboard.press('Enter');
      const after = page.locator('.cite-pop .cp-note input').nth(1);
      await after.focus();
      await after.fill('');
      await after.pressSequentially('p. 5', { delay: 30 });
      await page.waitForTimeout(250);
    },
  },
  {
    png: 'plain.png',
    about:
      'Without natbib (LaTeX’s own \\cite, unsrt): the one form LaTeX has, one Note, and a line saying author forms need natbib, with Use natbib, offered as unsrt has natbib’s version, unsrtnat. The citation “[2, 3, Thm. 3]” has two references.',
    run: async (page) => {
      await openCited(page, 'pop-plain', 'cite-notes.tex', fixture('cite-notes.tex'), ['citations.bib', 'natbib.bib']);
      await selectChip(page, '[2, 3, Thm. 3]');
    },
  },
  {
    png: 'natbib-added.png',
    about:
      'After Use natbib on the same chip: \\usepackage[numbers]{natbib} in the preamble and the list’s style made unsrtnat, said in a notice. The numbers stay as they were, and once compiled the card has natbib’s forms: “Bennett et al. [2], Boyer et al. [3]” in the sentence, and More forms.',
    run: async (page) => {
      await openCited(page, 'pop-natbib-added', 'cite-notes.tex', fixture('cite-notes.tex'), ['citations.bib', 'natbib.bib']);
      await selectChip(page, '[2, 3, Thm. 3]');
      await page.getByRole('button', { name: 'Use natbib' }).click();
      await page.waitForFunction(() => document.querySelectorAll('.cite-pop [role="radio"]').length >= 2, null, { timeout: 20000 });
      await compiledNow(page);
      await page.waitForFunction(() => [...document.querySelectorAll('.cite-pop [role="radio"]')].some((r) => r.textContent?.includes('Bennett et al.')), null, { timeout: 30000 });
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'panes.png',
    about: 'In Three panes: the card sits in the middle column under the chip, as in Page.',
    run: async (page) => {
      await popNatbib(page, 'pop-panes');
      await toPanes(page);
      await page.waitForTimeout(400);
      await selectChip(page, '[Nielsen and Chuang, 2010, ch. 6]');
    },
  },
  {
    png: 'narrow.png',
    width: 735,
    about: 'In a window half his screen wide (735): a chip near the right edge, and the card moved left to stay inside the editor’s view.',
    run: async (page) => {
      await popNatbib(page, 'pop-narrow');
      await selectChip(page, '[Grover, 1997]');
    },
  },
  {
    png: 'commands.png',
    about:
      'Read now, not raw LaTeX: natbib’s other commands, with plainnat. \\citeauthor “Grover”, \\citeyear “1996”, \\citep with a note before, \\citet* with every author, \\citealt with no brackets, \\citeyearpar “[1997]”, and \\Citet, which writes “van Dam” with a capital at a sentence’s start. Each is what the PDF prints (npm run test:tex finds each in the PDF’s text).',
    run: async (page) => {
      await openCited(page, 'commands', 'commands.tex', COMMANDS, ['natbib.bib']);
      await page.waitForFunction(() => document.querySelector('.ref[data-command="Citet"]')?.getAttribute('data-num') === 'Van Dam [1998]', null, { timeout: 60000 });
    },
  },
  {
    png: 'revtex.png',
    about:
      'Read now: a REVTeX 4.2 paper for Physical Review A, which loads natbib itself. Numbers in brackets, sorted and compressed as the class does ([3–5]), \\citet as “Bennett et al. [3]”, \\citenum bare, and the list from apsrev4-2’s .bbl without its macros. No heading over the list, only a short rule across the middle, as the PDF prints it (his pick).',
    run: async (page) => {
      await openCited(page, 'revtex', 'prl.tex', REVTEX('aps,pra'), ['natbib.bib']);
    },
  },
  {
    png: 'revtex-aip.png',
    about: 'The same text for an AIP journal (revtex4-2 with aip,jcp): the numbers raised, and a heading over the list, as the PDF prints them.',
    run: async (page) => {
      await openCited(page, 'revtex-aip', 'jcp.tex', REVTEX('aip,jcp'), ['natbib.bib']);
    },
  },
];

// v0.4 step 2: QuTeX's own TeX, Tectonic. The dev server runs it on a fresh
// cache, as a new user's first compile, kept between the shots that say
// keep; the internet is taken away with offline (scripts/dev-compile.ts).
type Status = ReturnType<ReturnType<Q['compiler']>['getStatus']>;
const statusIs = (page: Page, test: (s: Status) => boolean, timeout = 60000) =>
  page.waitForFunction(
    (source) => (0, eval)(`(${source})`)((window as unknown as Required<DevHooks>).qutex.compiler().getStatus()),
    test.toString(),
    { timeout, polling: 50 },
  );
const withPackages = (text: string, ...packages: string[]) => text.replace(/^(\\documentclass[^\n]*\n)/, `$1${packages.map((p) => `\\usepackage{${p}}\n`).join('')}`);
async function showText(page: Page, name: string, text: string) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text);
}
// What the dev server says when QuTeX's own TeX is the only one.
const OWN_ONLY = { found: true, distribution: 'Tectonic 0.17.0', engine: 'tectonic', ready: true, installed: null, choice: 'auto' };
// What the smaller download says on a Mac with no TeX.
const SMALL_COPY = { found: false, distribution: null, engine: null, ready: false, installed: null, choice: 'auto', own: false };
const smallSettingsShown = async (page: Page) => {
  await page.waitForSelector('.settings-window .tex-line');
  await page.waitForFunction(() => document.querySelector('.python-line')?.textContent?.startsWith('Qiskit'), null, { timeout: 30000 });
};
const settingsShown = async (page: Page) => {
  await page.waitForSelector('.settings-window input[name="tex"]:checked');
  await page.waitForFunction(() => document.querySelector('.python-line')?.textContent?.startsWith('Qiskit'), null, { timeout: 30000 });
};

const tectonic: CompileShot[] = [
  {
    png: 'first-fetch.png',
    tex: { choice: 'tectonic', fresh: true },
    about:
      'The first compile with QuTeX’s own TeX (Page), as on a Mac without TeX: the toolbar says “Downloading…” while Tectonic fetches what it needs, about 23 MB, and the note at the bottom right says why, once. It stays until the PDF is there.',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await statusIs(page, (s) => s.running && (s.fetching ?? 0) > 0);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'first-fetch-panes.png',
    tex: { choice: 'tectonic', keep: true },
    about: 'The same first compile in Three panes: the PDF pane says the first PDF takes longer, and that after it QuTeX compiles without the internet.',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await toPanes(page);
      await statusIs(page, (s) => s.running && s.firstFetch);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'first-done.png',
    tex: { choice: 'tectonic', keep: true },
    about:
      'Its files fetched: PDF up to date, and the note gone. The status bar names the TeX, XeLaTeX from Tectonic 0.17.0, inside QuTeX. The circuit is drawn with quantikz2, which ships with QuTeX, as Tectonic’s TeX files are from 2022 and have only the first quantikz.',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await statusIs(page, (s) => s.upToDate && !s.running && s.pdf !== null, 180000);
      await page.waitForFunction(() => /Tectonic/.test(document.querySelector('.statusbar')?.textContent ?? ''));
    },
  },
  {
    png: 'later-fetch.png',
    tex: { choice: 'tectonic', keep: true },
    about:
      'Later, a document that uses packages no document has used before (here tcolorbox and listings): “Downloading…” again while Tectonic fetches them, without the note, which comes only the first time.',
    run: async (page) => {
      await showText(page, 'boxes.tex', withPackages(SMALL, 'tcolorbox', 'listings'));
      await statusIs(page, (s) => s.running && (s.fetching ?? 0) > 0 && !s.firstFetch);
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'later-offline.png',
    tex: { choice: 'tectonic', keep: true, offline: true },
    about:
      'A new package with no internet (here siunitx; Three panes): “Couldn’t get TeX files”, and the note names the file and says what to do. No TeX errors are listed, as they are only what the missing package left undefined.',
    run: async (page) => {
      await showText(page, 'units.tex', withPackages(SMALL, 'siunitx'));
      await toPanes(page);
      await statusIs(page, (s) => !s.running && s.notFetched !== null, 120000);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'offline-first.png',
    tex: { choice: 'tectonic', fresh: true, offline: true },
    about: 'The first compile with no internet (Three panes): it can’t start without its TeX files, and says so.',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await toPanes(page);
      await statusIs(page, (s) => !s.running && s.notFetched !== null, 120000);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'settings-tex.png',
    width: 460,
    height: 800,
    url: '?window=settings',
    tex: {},
    about: 'The Settings window, now 800 tall, on a Mac with TeX installed: a new group before Python, the TeX for the PDF. Automatic uses the installed one, and QuTeX’s own when there is none.',
    run: settingsShown,
  },
  {
    png: 'settings-no-tex.png',
    width: 460,
    height: 800,
    url: '?window=settings',
    tex: {},
    info: OWN_ONLY,
    about: 'The same on a Mac with no TeX: Automatic says it uses QuTeX’s own, and The installed TeX says none is there.',
    run: settingsShown,
  },
  {
    png: 'small-settings.png',
    width: 460,
    height: 800,
    url: '?window=settings',
    tex: {},
    info: { ...SMALL_COPY, found: true, distribution: 'TeX Live 2026', engine: 'pdflatex', ready: true, installed: 'TeX Live 2026' },
    about: 'The smaller download, without QuTeX’s own TeX, on a Mac with TeX: nothing to choose, so the group only says which TeX compiles.',
    run: smallSettingsShown,
  },
  {
    png: 'small-settings-no-tex.png',
    width: 460,
    height: 800,
    url: '?window=settings',
    tex: {},
    info: SMALL_COPY,
    about: 'The smaller download on a Mac with no TeX: documents don’t compile until one is installed; MacTeX, or the larger download of QuTeX.',
    run: smallSettingsShown,
  },
  {
    png: 'small-no-tex.png',
    tex: {},
    info: SMALL_COPY,
    about: 'The smaller download on a Mac with no TeX (Three panes): the toolbar and the PDF pane say so, as before this step, and offer MacTeX’s page. They don’t mention the larger download yet (a question for him).',
    run: async (page) => {
      await inPage(page, (q) => q.showSample(), null);
      await toPanes(page);
      await page.waitForSelector('.pdf-note button');
    },
  },
];

// v0.4 step 3: the title block, headings and \ref numbers as each class
// prints them, and the Document panel's Layout and Authors. Round 3 (his
// picks of 2026-12-08): IEEE's journal form, one author as one field, and the
// "no number" tag for a \ref that prints nothing.
const allTiles = (page: Page) =>
  page.waitForFunction(() => document.querySelectorAll('.home .tpl-canvas canvas[data-rendered="yes"]').length === 5, null, { timeout: 10000 });
async function fillRecent(page: Page) {
  const files: [string, string, number][] = [
    ['~/Documents/Papers/phase-estimation.tex', 'Notes on phase estimation', 0],
    ['~/Documents/Courses/PHYS 470/hw3.tex', 'Homework 3', DAY],
    ['~/Documents/Papers/harmony.tex', 'Harmony from Grover’s search', 7 * DAY],
  ];
  for (const [path, title] of [...files].reverse()) {
    await inPage(page, (q, [p, t]: string[]) => {
      q.fake.put(p, `\\documentclass{article}\n\\title{${t}}\n\\begin{document}\nx\n\\end{document}\n`);
      return q.open(p);
    }, [path, title]);
    await page.waitForSelector(`.titlebar .docname:has-text("${path.slice(path.lastIndexOf('/') + 1)}")`);
  }
  await inPage(page, (q, f: [string, string, number][]) => {
    for (const [path, , ago] of f) q.fake.changed.set(path, Date.now() - ago);
    return q.home();
  }, files);
  await page.waitForSelector('.recent li:nth-child(5)');
  await allTiles(page);
}
// A template's tile pressed and the Save dialog answered: the new document.
async function fromTile(page: Page, name: string, path: string) {
  await allTiles(page);
  await inPage(page, (q, p: string) => void q.fake.answers.push(p), path);
  await page.getByRole('button', { name: new RegExp(`^${name}:`) }).click();
  await page.waitForSelector(`.titlebar .docname:has-text("${path.slice(path.lastIndexOf('/') + 1)}")`);
  await compiledNow(page);
}
async function openIn(page: Page, path: string, text: string) {
  await inPage(page, (q, [p, t]: string[]) => {
    q.fake.put(p, t);
    return q.open(p);
  }, [path, text]);
  await page.waitForSelector(`.titlebar .docname:has-text("${path.slice(path.lastIndexOf('/') + 1)}")`);
  await compiledNow(page);
}
// Sample pages on a public topic, marked as samples; unknown names in brackets.
const SAMPLE_BODY = String.raw`\section{Introduction}\label{sec:intro}
Grover's search finds one marked item among $N$ in about $\frac{\pi}{4}\sqrt{N}$ queries. Section~\ref{sec:circuit} builds the circuit for two qubits, and Section~\ref{sec:oracle} its oracle.

\section{The circuit}\label{sec:circuit}

\subsection{Two qubits}\label{sec:two}
With $N = 4$ one query finds the marked state.

\subsubsection{The oracle}\label{sec:oracle}
The oracle flips the sign of the marked state.

\end{document}
`;
const SAMPLE_ABSTRACT = String.raw`\begin{abstract}
A sample page: Grover's search on two qubits, which finds the marked state with one query.
\end{abstract}`;
const IEEE_SAMPLE = String.raw`\documentclass[conference]{IEEEtran}
\usepackage{amsmath}

\begin{document}

\title{Grover's search on two qubits [sample]}
\author{\IEEEauthorblockN{[Author 1]}
\IEEEauthorblockA{[Affiliation 1]\\
{[City, Country]}\\
{[Email]}}
\and
\IEEEauthorblockN{[Author 2]}
\IEEEauthorblockA{[Affiliation 2]\\
{[Email]}}}

\maketitle

${SAMPLE_ABSTRACT}

\begin{IEEEkeywords}
quantum search, amplitude amplification
\end{IEEEkeywords}

${SAMPLE_BODY}`;
const APS_SAMPLE = String.raw`\documentclass[aps,pra,reprint,amsmath,amssymb]{revtex4-2}

\begin{document}

\title{Grover's search on two qubits [sample]}
\author{[Author 1]}
\email{[Email]}
\author{[Author 2]}
\affiliation{[Affiliation 1]}
\author{[Author 3]}
\affiliation{[Affiliation 2]}
\date{\today}

${SAMPLE_ABSTRACT}

\maketitle

${SAMPLE_BODY}`;
const ARXIV_SAMPLE = String.raw`\documentclass[11pt]{article}
\usepackage{amsmath}
\usepackage{amssymb}
\usepackage[margin=1in]{geometry}
\usepackage{authblk}
\usepackage{hyperref}

\title{Grover's search on two qubits [sample]}
\author[1]{[Author 1]}
\author[1,2]{[Author 2]}
\affil[1]{[Affiliation 1]}
\affil[2]{[Affiliation 2]}
\date{\today}

\begin{document}

\maketitle

${SAMPLE_ABSTRACT}

${SAMPLE_BODY}`;
const inPanesWithPdf = (path: string, text: string) => async (page: Page) => {
  await openIn(page, path, text);
  await toPanes(page);
  await pdfDrawn(page);
};
const withPanel = (path: string, text: string) => async (page: Page) => {
  await openIn(page, path, text);
  await page.locator('.titlebar .docname').click();
  await page.waitForSelector('.doc-panel .dp-authors');
};
// The IEEE sample, and Journal picked in the panel's Layout.
async function toJournal(page: Page) {
  await withPanel('~/Documents/Papers/ieee/sample.tex', IEEE_SAMPLE)(page);
  await page.locator('.doc-panel').getByRole('radio', { name: 'Journal' }).click();
  await page.waitForFunction(() => (window as unknown as { currentTex: () => string }).currentTex().includes('\\thanks'));
  await page.waitForTimeout(200);
}
const templates: CompileShot[] = [
  {
    png: 'new-ieee.png',
    about: 'IEEE pressed and saved: the title block draws the author block as IEEE prints it (name, affiliation, email; no date), “Abstract—” and “Index Terms—” run in, and “I. Introduction” in small capitals. The Document panel opens at Title, with Layout (Conference or Journal) above it and the Authors list under it.',
    run: (page) => fromTile(page, 'IEEE', '~/Documents/Papers/ieee/paper.tex'),
  },
  {
    png: 'new-aps.png',
    about: 'APS pressed: REVTeX’s look, the title bold, the affiliation in italics, “(Dated: …)” and the email as a ∗ footnote; no “Abstract” heading in reprint, and no section number, as PRL prints none. The panel has Layout (Reprint or Preprint) and Journal, then Title, Authors with Email, and Date.',
    run: (page) => fromTile(page, 'APS', '~/Documents/Papers/aps/paper.tex'),
  },
  {
    png: 'new-arxiv.png',
    about: 'arXiv pressed: the affiliation (authblk’s \\affil) now shows under the author. No Layout row: one layout. Authors has no Email field, as authblk has no email command.',
    run: (page) => fromTile(page, 'arXiv', '~/Documents/Papers/arxiv/paper.tex'),
  },
  {
    png: 'authors-ieee.png',
    about: 'The Authors list with two authors (look A, his pick): each open, one under the other, with Name, Affiliation (a line per line under the name) and Email, Remove on the right, and Add author at the foot. Sample: an IEEE conference page.',
    run: withPanel('~/Documents/Papers/ieee/sample.tex', IEEE_SAMPLE),
  },
  {
    png: 'ieee-journal-panel.png',
    about: 'The same page with Journal picked in Layout: the authors are rewritten in IEEE’s journal form, \\author{[Author 1]\\thanks{[Affiliation 1], [City, Country] (e-mail: [Email]).} and [Author 2]\\thanks{…}}. Affiliation is one line per author now, as it becomes one footnote, and the hint under the list says so. The title block shows the names in a line and the footnotes without marks.',
    run: toJournal,
  },
  {
    png: 'ieee-journal-panes.png',
    about: 'That page beside its PDF, compiled by pdfLaTeX: “[Author 1] and [Author 2]” under the title, and each affiliation and email a footnote at the foot of the first column, unmarked, as IEEEtran prints them. Picking Conference writes the author blocks back (the affiliation stays one line).',
    run: async (page) => {
      await toJournal(page);
      const text = await page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
      await page.keyboard.press('Escape');
      await inPanesWithPdf('~/Documents/Papers/ieee/journal.tex', text)(page);
    },
  },
  {
    png: 'ieee-panes.png',
    about: 'The IEEE sample beside its PDF: two author blocks side by side; headings “I. Introduction”, “A. Two qubits” in italics, “1) The oracle:”; Section~\\ref shows I, II and II-A1 as the PDF does. The editor keeps one column.',
    run: inPanesWithPdf('~/Documents/Papers/ieee/sample.tex', IEEE_SAMPLE),
  },
  {
    png: 'aps-pra-panes.png',
    about: 'An APS sample in Physical Review A, reprint, beside its PDF: authors with the same affiliation joined (“[Author 1] and [Author 2]”) over it, the email a ∗ footnote; headings “I. INTRODUCTION” centred in bold capitals, “A. Two qubits”, “1. The oracle” in italics; \\ref gives I, II and II A 1.',
    run: inPanesWithPdf('~/Documents/Papers/aps/pra.tex', APS_SAMPLE),
  },
  {
    png: 'prl-no-number.png',
    about: 'The APS sample in Physical Review Letters (reprint), beside its PDF. PRL numbers no sections, so Section~\\ref prints nothing in the PDF (“Section builds the circuit”); the editor shows a faint “no number” tag in its place, which the PDF doesn’t have. Pointed at, it says why.',
    run: inPanesWithPdf('~/Documents/Papers/aps/prl.tex', APS_SAMPLE.replace('aps,pra,reprint', 'aps,prl,reprint')),
  },
  {
    png: 'arxiv-panes.png',
    about: 'An arXiv sample with two authors at different places beside its PDF: authblk numbers the affiliations, and the editor does too.',
    run: inPanesWithPdf('~/Documents/Papers/arxiv/sample.tex', ARXIV_SAMPLE),
  },
  {
    png: 'new-paper.png',
    about: 'Paper pressed: one author with no affiliation or email, so the panel shows one Author field (as before this step), with Add author and Affiliation and email under it.',
    run: (page) => fromTile(page, 'Paper', '~/Documents/Papers/harmony.tex'),
  },
  {
    png: 'paper-affiliation.png',
    about: 'Affiliation and email pressed: the full list opens for the one author, at Affiliation. It stays open from then on, even if the fields are emptied again.',
    run: async (page) => {
      await fromTile(page, 'Paper', '~/Documents/Papers/harmony.tex');
      await page.getByRole('button', { name: 'Affiliation and email' }).click();
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'new-homework.png',
    about: 'Homework pressed: \\author{[Your name]} is one Author field too, with the same two buttons.',
    run: (page) => fromTile(page, 'Homework', '~/Documents/Courses/hw4/homework.tex'),
  },
  {
    png: 'home.png',
    about: 'Home: the five tiles in one row, each one click, with no layout choice under IEEE or APS (his pick: the choice is in the Document panel only).',
    run: fillRecent,
  },
];

// v0.4 step 4's follow-up (his ask and picks of 2026-12-08): a Recent row's
// menu, from its ⋯ button (shown while the pointer is on the row) or a
// right-click. The menu is macOS's own, pictured in the real app; here the
// page around it, with the menu the page would show picked from `fake.menu`.
const rowOf = (page: Page, name: string) => page.locator('.recent li', { hasText: name });
const pickInMenu = (page: Page, label: string) =>
  inPage(page, (q, l: string) => {
    if (!q.fake.menu) throw new Error('no menu');
    q.fake.menu.pick(l);
  }, label);
const rowMenu: CompileShot[] = [
  {
    png: 'row-hover.png',
    about: 'The pointer on a Recent row: its ⋯ button shows at the row’s right end, in room kept for it, so the date doesn’t move. Tab reaches the button too. The home screen’s words can’t be selected, as in a Mac app’s window.',
    run: async (page) => {
      await fillRecent(page);
      await rowOf(page, 'hw3.tex').hover();
    },
  },
  {
    png: 'row-rename.png',
    about: 'Rename… picked: the name becomes a field with the part before .tex selected, as in Finder. Return renames the file, and the PDF beside it; Esc or a click elsewhere keeps the old name. A name in use is refused, with why.',
    run: async (page) => {
      await fillRecent(page);
      await rowOf(page, 'hw3.tex').click({ button: 'right', position: { x: 420, y: 22 } });
      await pickInMenu(page, 'Rename…');
      await page.mouse.move(1400, 600);
    },
  },
  {
    png: 'recent-empty.png',
    about: 'Both samples taken off with Remove from Recent, and nothing opened yet: one line says what will show there. Settings brings the samples back.',
    run: async (page) => {
      for (const name of ['grover-sample.tex', 'homework-sample.tex']) {
        await rowOf(page, name).click({ button: 'right', position: { x: 420, y: 22 } });
        await pickInMenu(page, 'Remove from Recent');
        await page.waitForTimeout(100);
      }
      await page.waitForSelector('.r-empty');
      await allTiles(page);
    },
  },
  {
    png: 'settings-home-screen.png',
    width: 460,
    height: 800,
    url: '?window=settings',
    about: 'The Settings window (460×800, as before): a new group, Home screen, with Show the samples. Off once both samples are removed; ticked, both come back under Recent.',
    run: async (page) => {
      await page.waitForSelector('.settings-window input:checked');
      await page.getByText('Show the samples').scrollIntoViewIfNeeded();
    },
  },
];

// Settings in tabs (his yes of 2026-12-08; look A of screens/settings-tabs-1/,
// his pick): each pane at the height the window takes for it (the real
// window adds its title bar).
const settingsPane = (pane: 'general' | 'tex' | 'python', png: string, about: string, keys?: string[]): CompileShot => ({
  png,
  about,
  width: 460,
  height: 900,
  url: `?window=settings&pane=${pane}`,
  run: async (page) => {
    await page.waitForSelector('.settings-tab[aria-selected="true"]');
    if (pane === 'general') await page.waitForSelector('.settings-window input:checked');
    if (pane === 'tex') await page.waitForSelector('.settings-window input[name="tex"]:checked, .settings-window .tex-line');
    if (pane === 'python') await page.waitForFunction(() => !document.querySelector('.python-line')?.textContent?.startsWith('Looking'), null, { timeout: 30000 });
    for (const k of keys ?? []) await page.keyboard.press(k);
    const need = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>('.settings-pane')!;
      return Math.ceil(box.lastElementChild!.getBoundingClientRect().bottom + box.scrollTop + parseFloat(getComputedStyle(box).paddingBottom));
    });
    await page.setViewportSize({ width: 460, height: need });
    console.log(png, 'page height', need);
  },
});
const settingsTabs: CompileShot[] = [
  settingsPane('general', 'general.png', 'General: the layout for documents, Autosave, the samples on the home screen and the |ψ⟩ menu.'),
  settingsPane('tex', 'tex.png', 'TeX: which TeX makes the PDF.'),
  settingsPane('python', 'python.png', 'Python: the Python that draws Bloch spheres and runs Qiskit code.'),
  settingsPane('general', 'keys.png', 'From the keyboard: Tab reaches the tab of the pane shown, → goes to the next tab and shows its pane, Tab goes on into the pane.', ['Tab', 'ArrowRight']),
  {
    png: 'no-python-note.png',
    about: 'Qiskit code pasted with ⌘V and Run pressed, with no Python with Qiskit found: the note now has Open Settings, which opens Settings at Python, where Choose Python… is.',
    run: async (page) => {
      await setPythonOff(page, true);
      await inPage(page, (q) => q.refreshPython(true), null);
      await inPage(page, (q) => q.showSample(), null);
      await page.waitForSelector('.b-title-view');
      await page.locator('.ProseMirror p').first().click();
      await page.keyboard.press('End');
      await pasteText(page, 'from qiskit import QuantumCircuit\nbell = QuantumCircuit(2)\nbell.h(0)\nbell.cx(0, 1)\n');
      await page.locator('.notice').filter({ hasText: 'This is Qiskit code.' }).getByRole('button', { name: 'Run' }).click();
      await page.locator('.notice').filter({ hasText: 'QuTeX found none' }).waitFor();
      await setPythonOff(page, false);
    },
  },
];

// v0.5 step 5: QuTeX's own Python in each of its states, all real: the dev
// server downloads it (from its kept files after the first time), sets it
// up and draws with it (scripts/dev-own-python.ts).
const pySettings = (png: string, about: string, py: PyState, act?: (page: Page) => Promise<void>): CompileShot => {
  const pane = settingsPane('python', png, about);
  return { ...pane, py, run: async (page) => (act && (await act(page)), pane.run(page)) };
};
const newSphere = async (page: Page, name: string, ready = '.bloch-nopython') => {
  const { dir } = imageFolder(name);
  await openReal(page, join(dir, 'grover.tex'), SMALL);
  await cursorAt(page, 'queries.');
  await page.locator('.titlebar').getByRole('button', { name: 'Figure', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Bloch sphere' }).click();
  await page.waitForSelector(ready, { timeout: 60000 });
  await bringUp(page, '.b-bloch');
  await page.waitForTimeout(300);
};
const pressInBox = (page: Page, name: string) => page.locator('.bloch-nopython').getByRole('button', { name }).click();
const textIn = (page: Page, selector: string, test: RegExp, timeout = 60000) =>
  page.waitForFunction(([sel, src]) => new RegExp(src).test(document.querySelector(sel)?.textContent ?? ''), [selector, test.source] as const, { timeout });
const pasteAndRun = async (page: Page, name: string) => {
  const { dir } = imageFolder(name);
  await openReal(page, join(dir, 'grover.tex'), SMALL);
  await cursorAt(page, 'queries.');
  await pasteText(page, 'from qiskit import QuantumCircuit\nbell = QuantumCircuit(2)\nbell.h(0)\nbell.cx(0, 1)\n');
  await page.locator('.notice').filter({ hasText: 'This is Qiskit code.' }).getByRole('button', { name: 'Run' }).click();
  await page.locator('.notice').filter({ hasText: 'It can download its own' }).waitFor();
};
const MB20 = /(?:[2-7]\d) of 82 MB/; // part way down
const pyShots: CompileShot[] = [
  // Nothing downloaded yet.
  pySettings('settings-found.png', 'Settings ▸ Python on his Mac: Automatic uses his own Python, found by QuTeX; QuTeX’s own is not downloaded, with its sizes and Download now.', { own: 'absent' }),
  pySettings('settings-none.png', 'The same on a Mac with no Python with Qiskit: Automatic means QuTeX’s own.', { off: true, own: 'absent' }),
  {
    png: 'sphere-ask.png',
    py: { off: true, own: 'absent' },
    about: 'A new Bloch sphere on a Mac with no Python with Qiskit: its place offers QuTeX’s own Python first, with its size. Nothing is downloaded before Download Python is pressed.',
    run: (page) => newSphere(page, 'py-ask'),
  },
  {
    png: 'sphere-own-picked.png',
    py: { choice: 'own', own: 'absent' },
    about: 'Settings set to QuTeX’s own Python before it is downloaded (here with his own Python found too): the box says Settings picked it.',
    run: (page) => newSphere(page, 'py-picked'),
  },
  {
    png: 'qiskit-card.png',
    py: { off: true, own: 'absent' },
    about: 'From Qiskit code… with no Python: the card offers QuTeX’s own Python too. Run waits for a Python.',
    run: async (page) => {
      const { dir } = imageFolder('py-card');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await qiskitCard(page);
      await page.locator('.code-card textarea').fill(QISKIT_CODE);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'paste-note.png',
    py: { off: true, own: 'absent' },
    about: 'Qiskit code pasted with ⌘V, then Run, with no Python: the note offers Download Python beside Open Settings.',
    run: (page) => pasteAndRun(page, 'py-paste'),
  },
  // Its download failing, as with no internet.
  {
    png: 'sphere-failed.png',
    py: { off: true, own: 'absent', offline: true },
    about: 'Download Python pressed with no internet: the box says why, with Download again.',
    run: async (page) => {
      await newSphere(page, 'py-failed');
      await pressInBox(page, 'Download Python');
      await textIn(page, '.bloch-nopython', /Couldn’t download/);
      await page.waitForTimeout(200);
    },
  },
  pySettings('settings-failed.png', 'Download now pressed in Settings with no internet.', { off: true, own: 'absent', offline: true }, async (page) => {
    await page.getByRole('button', { name: 'Download now' }).click();
    await textIn(page, '.settings-pane', /Couldn’t download it/);
  }),
  // On its way (slowed down, so it can be seen).
  {
    png: 'sphere-downloading.png',
    py: { off: true, own: 'absent', slow: true },
    about: 'After Download Python: the download in the sphere’s place, with Stop, and in the State panel’s last line. Every sphere in the document waits for it, and Qiskit code too.',
    run: async (page) => {
      await newSphere(page, 'py-down');
      await pressInBox(page, 'Download Python');
      await textIn(page, '.bloch-nopython', MB20);
    },
  },
  pySettings('settings-downloading.png', 'Download now pressed in Settings: the download, with Stop.', { off: true, own: 'absent', slow: true }, async (page) => {
    await page.getByRole('button', { name: 'Download now' }).click();
    await textIn(page, '.settings-pane', MB20);
  }),
  {
    png: 'paste-coming.png',
    py: { off: true, own: 'absent', slow: true },
    about: 'Download Python pressed on the paste note: a note shows it coming.',
    run: async (page) => {
      await pasteAndRun(page, 'py-coming');
      await page.locator('.notice').getByRole('button', { name: 'Download Python' }).click();
      await textIn(page, '.notices', MB20);
    },
  },
  {
    png: 'sphere-setting-up.png',
    py: { off: true, own: 'absent' },
    about: 'Downloaded, then set up once (16 to 18 seconds measured here: matplotlib lists the Mac’s fonts, Python compiles Qiskit), so each sphere after takes about half a second.',
    run: async (page) => {
      await newSphere(page, 'py-setup');
      await pressInBox(page, 'Download Python');
      await textIn(page, '.bloch-nopython', /Setting up/, 120000);
    },
  },
  // Downloaded and set up.
  {
    png: 'sphere-drawn.png',
    py: { off: true, own: 'ready' },
    about: 'A new sphere once QuTeX’s own Python is there: drawn by it, as the State panel’s last line says.',
    run: (page) => newSphere(page, 'py-drawn', '.b-bloch canvas[data-rendered="yes"]'),
  },
  pySettings('settings-ready.png', 'QuTeX’s own Python downloaded, its size on this Mac as measured, with Remove to take it off. With no Python of his own, Automatic uses it.', { off: true, own: 'ready' }),
  {
    png: 'qiskit-card-own.png',
    py: { off: true, own: 'ready' },
    about: 'From Qiskit code… then: the card says the code runs in QuTeX’s own Python.',
    run: async (page) => {
      const { dir } = imageFolder('py-card-own');
      await openReal(page, join(dir, 'grover.tex'), SMALL);
      await cursorAt(page, 'queries.');
      await qiskitCard(page);
      await page.locator('.code-card textarea').fill(QISKIT_CODE);
      await textIn(page, '.code-card-note', /QuTeX’s own Python/);
    },
  },
  {
    png: 'paste-ready.png',
    py: { off: true, own: 'absent' },
    about: 'Download Python pressed on the paste note, then its download and setting up: the note that it’s ready.',
    run: async (page) => {
      await pasteAndRun(page, 'py-ready');
      await page.locator('.notice').getByRole('button', { name: 'Download Python' }).click();
      await textIn(page, '.notices', /is ready/, 180000);
    },
  },
];

// Its update (his answer of 2026-12-10): the one downloaded made as if from
// an older list, then QuTeX's start.
const pyUpdate: CompileShot[] = [
  pySettings('settings-updating.png', 'At QuTeX’s start, when this QuTeX lists other versions than the ones downloaded: the update comes by itself, with Stop. The one downloaded before is used meanwhile.', { off: true, own: 'ready', older: true, slow: true, started: true }, async (page) => {
    await textIn(page, '.settings-pane', MB20);
  }),
  pySettings('settings-update-waiting.png', 'Stop pressed during the update: the one before stays in use, the update comes at the next start, or with Update now.', { off: true, own: 'ready', older: true, slow: true, started: true }, async (page) => {
    await textIn(page, '.settings-pane', /Updating: [1-9]/);
    await page.getByRole('button', { name: 'Stop' }).click();
    await textIn(page, '.settings-pane', /An update came/);
  }),
  pySettings('settings-update-failed.png', 'The update at the start with no internet: Settings says why; the one before stays in use.', { off: true, own: 'ready', older: true, offline: true, started: true }, async (page) => {
    await textIn(page, '.settings-pane', /Couldn’t update it/);
  }),
  {
    png: 'sphere-update-setup.png',
    py: { off: true, own: 'ready', older: true, started: true },
    about: 'A new sphere during the update’s setup, the only time the one before can’t be used (16 to 18 seconds measured here): the box says so, and the sphere is drawn after.',
    run: async (page) => {
      await until(async () => (await pyNow()).own.state === 'setting-up', 120000);
      await newSphere(page, 'py-update');
      await textIn(page, '.bloch-nopython', /Setting up the update/);
    },
  },
];

if (existsSync(paper)) shots.push({ file: 'paper.tex', path: paper, png: 'his-paper.png', about: 'His paper as it opens (title block and first run-in paragraphs).' });
if (only) shots.length = 0;
// v0.5 step 1: REVTeX's headings and the heading over the list, as each
// society's PDF prints them, and IEEE's list heading.
const HEADS = (cls: string, opts: string, style = '') => `\\documentclass[${opts}]{${cls}}
\\begin{document}

\\section{Introduction with $x^2$ and $\\psi$}

Grover's algorithm~\\cite{grover96} finds a marked item among $N$ in about $\\sqrt{N}$ queries.

\\subsection{A setup}

Text.

\\subsubsection{A detail}

Text.
${style}
\\bibliography{natbib}

\\end{document}
`;
const heads = (png: string, about: string, file: string, cls: string, opts: string, style = ''): CompileShot => ({
  png,
  about,
  run: async (page) => {
    await openCited(page, png.replace('.png', ''), file, HEADS(cls, opts, style), ['natbib.bib']);
    await page.locator('.b-refs').scrollIntoViewIfNeeded();
    await page.locator('.b-h1').first().scrollIntoViewIfNeeded();
  },
});
const revtexHeads: CompileShot[] = [
  heads('rmp-reprint.png', 'Reviews of Modern Physics, reprint (aps,rmp,reprint): headings at the left in bold sans-serif, the section in capitals with its math as it is, the third level plain; REFERENCES over the list in bold sans-serif. As its PDF.', 'rmp.tex', 'revtex4-2', 'aps,rmp,reprint'),
  heads('aip-reprint.png', 'An AIP journal, reprint (aip,jcp,reprint): headings at the left in bold sans-serif, the third level bold too; no heading over the list, and the list’s number raised (¹L. K. Grover), as is the cite, with the space before it taken away (algorithm¹). As its PDF.', 'jcp.tex', 'revtex4-2', 'aip,jcp,reprint'),
  heads('aip-preprint.png', 'An AIP journal with no layout named (aip,jcp), which prints as a preprint: headings at the left in bold serif, the third level bold italic; REFERENCES over the list. As its PDF.', 'jcp.tex', 'revtex4-2', 'aip,jcp'),
  heads('pra-reprint.png', 'Physical Review A, reprint, as before (centred headings, a short rule over the list), with the math in the section heading now in its own case.', 'pra.tex', 'revtex4-2', 'aps,pra,reprint'),
  heads('ieee.png', 'IEEE conference: the heading over the list centred in small capitals, as IEEE sets its sections (it was bold at the left).', 'ieee.tex', 'IEEEtran', 'conference', '\n\\bibliographystyle{IEEEtran}'),
];

// v0.5 step 2: theorem blocks (docs/SPEC.md, "Theorem"), beside each setup's
// PDF, and changed in place (round 1's look B, his pick). The test files are
// sample content.
const THM = { amsthm: fixture('theorems-amsthm.tex'), revtex: fixture('theorems-revtex.tex'), ieee: fixture('theorems-ieee.tex') };
const openThm = (page: Page, which: keyof typeof THM) => openIn(page, `~/Documents/Papers/theorems/${which}.tex`, THM[which]);
const thmBeside = (which: keyof typeof THM, nth: number) => async (page: Page) => {
  await openThm(page, which);
  await toPanes(page);
  await pdfDrawn(page);
  await bringUp(page, '.b-thm', nth);
  await page.waitForTimeout(300);
};
// A theorem put in from the / menu, under the paragraph holding `after`.
async function slashIn(page: Page, after: string, typed: string) {
  await cursorAt(page, after);
  await page.keyboard.press('Enter');
  await page.keyboard.type(typed);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
}
const inLemma = async (page: Page) => {
  await openThm(page, 'amsthm');
  await cursorAt(page, 'in the plane of');
  await bringUp(page, '.b-thm', 2);
};
// An empty line under the first paragraph, for a new theorem.
const emptyLine = async (page: Page) => {
  await openThm(page, 'amsthm');
  await cursorAt(page, 'recognises it.');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
};
const theorems: CompileShot[] = [
  {
    png: 'amsthm-pdf.png',
    about: 'The amsthm test file (article) beside its PDF, nothing selected: “Definition 1 (Oracle).” upright (definition style), “Theorem 1.1 (Grover).” with its body in italics, “Lemma 2.1” sharing the theorem’s counter within the section and holding a numbered equation, “Proof.” ending in □, and a proof with its own title, “Proof of Corollary 2.2.”, its \\ref drawn as its number.',
    run: thmBeside('amsthm', 0),
  },
  {
    png: 'amsthm-pdf-2.png',
    about: 'The same file further down: “Remark 1.” in italics with an upright body (remark style), and “Claim.” with no number (\\newtheorem*).',
    run: thmBeside('amsthm', 5),
  },
  {
    png: 'revtex-pdf.png',
    about: 'REVTeX (aps, pra, preprint) without amsthm: plain LaTeX’s heading, “Theorem 1 (Grover)” all in bold with no full stop, and every body in italics, Definition’s too, as the PDF prints them. Each kind here has its own counter.',
    run: thmBeside('revtex', 0),
  },
  {
    png: 'ieee-pdf.png',
    about: 'IEEEtran (conference) without amsthm: “Theorem 1 (Grover):” in italics, indented, with an upright body; IEEEproof is “Proof:” indented further and ends in ■, as the PDF prints them.',
    run: thmBeside('ieee', 0),
  },
  {
    png: 'in-place.png',
    about: 'The cursor in the theorem: its heading becomes the controls (round 1’s look B, his pick), each in the heading’s own type: the kind’s name is a menu, the note is typed in its brackets and the label follows the heading, where \\label sits in the source. Nothing moves down while the heading fits its line; the words after it flow along the lines. The Text style menu at the top left reads Theorem; its list (macOS draws it) has the text styles, then under “Theorem” Theorem, Lemma, Proposition, Corollary, Definition, Example, Remark, the file’s own Claim, and Proof.',
    run: async (page) => {
      await openThm(page, 'amsthm');
      await cursorAt(page, 'iterations the marked item');
      await bringUp(page, '.b-thm', 1);
    },
  },
  {
    png: 'proof-title.png',
    about: 'The proof with its own title: Proof ▾, then the title’s LaTeX in its brackets, Proof of Corollary~\\ref{cor:queries}. The PDF prints the title in place of “Proof”; emptied, the heading is “Proof.” again.',
    run: async (page) => {
      await openThm(page, 'amsthm');
      await cursorAt(page, 'iterations turn the state');
      await bringUp(page, '.b-thm', 4);
    },
  },
  {
    png: 'note.png',
    about: 'Typing a note: it goes in its brackets, Lemma 2.1 (Rotation), and is written when ↩ or a click leaves the field; Esc puts the old one back.',
    run: async (page) => {
      await inLemma(page);
      await page.locator('.thm-note-in').click();
      await page.keyboard.type('Rotation');
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'new.png',
    about: 'Proposition picked in the Text style menu on an empty line: an empty Proposition 1.1, numbered with the theorems as the file’s other kinds are (so Theorem 1.1 is now 1.2), and \\newtheorem{proposition}[theorem]{Proposition} added to the preamble, said in a notice. Picked in a paragraph with text, the paragraph becomes the kind.',
    run: async (page) => {
      await emptyLine(page);
      await page.getByRole('combobox', { name: 'Text style' }).selectOption('thm:proposition');
      await page.locator('.notice').first().waitFor();
      await bringUp(page, '.b-thm', 1);
    },
  },
  {
    png: 'narrow.png',
    about: 'A window 735 wide: the heading’s fields don’t fit on one line, so the label goes to a second and the text starts on the third.',
    width: 735,
    run: inLemma,
  },
  {
    png: 'ieee-in-place.png',
    about: 'IEEEtran (conference, no amsthm), the cursor in the theorem: the heading keeps IEEE’s type, Theorem ▾ in italics, its number, the note in brackets and the colon.',
    run: async (page) => {
      await openThm(page, 'ieee');
      await cursorAt(page, 'iterations the marked item');
      await bringUp(page, '.b-thm', 1);
    },
  },
  {
    png: 'slash-lem.png',
    about: 'Both looks: “/lem” typed in an empty line finds Lemma. The / menu has Theorem, Lemma, Proposition, Corollary, Definition, Example, Remark and Proof; the insert list in Three panes has Theorem and Proof.',
    run: async (page) => {
      await openThm(page, 'amsthm');
      await cursorAt(page, 'recognises it.');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/lem');
      await page.waitForTimeout(250);
    },
  },
  {
    png: 'notice.png',
    about: 'The sample, which has no theorems, and “/theorem” ↩ under its first paragraph: an empty Theorem 1 at the cursor, and \\usepackage{amsthm} and \\newtheorem{theorem}{Theorem} added to the preamble, said in a notice.',
    run: async (page) => {
      await openIn(page, '~/Documents/Papers/theorems/sample.tex', SMALL);
      await slashIn(page, 'queries.', '/theorem');
      await page.keyboard.type('Grover’s search needs about ');
      await page.locator('.notice').first().waitFor();
    },
  },
  {
    png: 'revtex-proof.png',
    about: 'A proof put in the REVTeX file, which has no amsthm: \\usepackage{amsthm} is added for it, and with amsthm the whole file’s theorems take amsthm’s look, as the PDF will: “Theorem 1 (Grover).” with a full stop and the note upright. Definition stays italic: its \\newtheorem line has no \\theoremstyle, so amsthm makes it plain. The empty proof’s □ is at the right of its line.',
    run: async (page) => {
      await openThm(page, 'revtex');
      await slashIn(page, 'follows.', '/proof');
      await page.locator('.notice').first().waitFor();
      await bringUp(page, '.b-thm', 1);
    },
  },
  {
    png: 'panes-inspector.png',
    about: 'Three panes, Selected block tab, the cursor in the lemma: its heading, the Kind menu, Note and Label, and the LaTeX it writes, beside the same fields in the heading. The outline lists Definition 1, Theorem 1.1, Lemma 2.1 (and its equation), Corollary 2.2, Remark 1 and the claim, not the proofs.',
    run: async (page) => {
      await openThm(page, 'amsthm');
      await toPanes(page);
      await cursorAt(page, 'in the plane of');
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await cursorAt(page, 'in the plane of');
    },
  },
];

// v0.5 step 3: going between the PDF and the text (docs/SPEC.md): a click
// in the PDF goes to the text, a bar beside the cursor's block, Follow
// cursor (look B, his pick; round 1's pictures have look A too). Words are
// found in the PDF by pdf.js here, so the clicks land on them.
type PdfWord = { text: string; page: number; x: number; y: number; width: number };
async function pdfWordsOf(page: Page): Promise<PdfWord[]> {
  const path = (await inPage(page, (q) => q.compiler().getStatus().pdf!.path, null)) as string;
  const res = await fetch(`http://localhost:1421/__qutex/pdf?path=${encodeURIComponent(path)}`);
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }).promise;
  const words: PdfWord[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const p = await pdf.getPage(n);
    const vp = p.getViewport({ scale: 1 });
    for (const it of (await p.getTextContent()).items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const [x, base] = vp.convertToViewportPoint(it.transform[4], it.transform[5]);
      const size = Math.hypot(it.transform[2], it.transform[3]);
      for (const m of it.str.matchAll(/\S+/g)) words.push({ text: m[0], page: n, x: x + ((m.index + m[0].length / 2) / it.str.length) * it.width, y: base - size * 0.35, width: vp.width });
    }
  }
  return words;
}
// Clicks or points at the `nth` word `text` in the PDF of `on` (`right`
// points right of it), scrolled to sit `top` pixels below the pane's top;
// words read from `from`.
async function atWord(on: Page, text: string, how: 'click' | 'hover', o: { nth?: number; from?: Page; top?: number; right?: number } = {}) {
  const w = (await pdfWordsOf(o.from ?? on)).filter((x) => x.text === text || x.text.replace(/[.,:;]+$/, '') === text)[o.nth ?? 0];
  const sheet = on.locator(`.pdf-sheet[data-page="${w.page}"]`);
  await sheet.scrollIntoViewIfNeeded();
  const scale = await sheet.evaluate((el, pw) => el.clientWidth / pw, w.width);
  const at = { x: (w.x + (o.right ?? 0)) * scale + 1, y: w.y * scale + 1 };
  await sheet.evaluate((el, [y, top]) => {
    const pane = el.closest('.pdf-scroll')!;
    pane.scrollBy(0, el.getBoundingClientRect().top + el.clientTop + y - pane.getBoundingClientRect().top - top);
  }, [at.y, o.top ?? 260] as const);
  await on.waitForTimeout(150);
  await sheet[how]({ position: at });
  await on.waitForTimeout(how === 'hover' ? 400 : 250);
}
const syncPanes = async (page: Page, file: string, path = `~/Documents/Papers/${file}`) => {
  await openIn(page, path, fixture(file));
  await toPanes(page);
  await pdfDrawn(page);
  await page.waitForTimeout(300);
};
const syncWindow = async (page: Page, first?: () => Promise<void>) => {
  await openIn(page, '~/Documents/Papers/grover-sample.tex', SMALL);
  if (first) await first();
  const win = await page.context().newPage();
  await win.setViewportSize({ width: 720, height: 900 });
  await win.goto(`http://localhost:1421/?window=pdf&${page.url().split('?')[1] ?? ''}`);
  await pdfDrawn(win);
  await win.waitForTimeout(300);
  return win;
};
const sync: CompileShot[] = [
  {
    png: 'click.png',
    about: 'Three panes, “uniform” clicked once in the PDF: the cursor goes to that word in the text (the paragraph is tinted pale yellow for a moment), and a bar in the PDF’s margin, in the block’s kind colour, marks the block the cursor is in. The pointer is a hand over the pages. Follow cursor, pressed, is in the PDF’s header.',
    run: async (page) => {
      await syncPanes(page, 'grover-sample.tex');
      await atWord(page, 'uniform', 'click');
    },
  },
  {
    png: 'hover.png',
    about: 'The pointer over the equation in the PDF (not drawn by the screenshot) tints the block under it, in its kind’s colour (violet for an equation), so a click’s target shows before the click. The bar stays on the cursor’s paragraph.',
    run: async (page) => {
      await syncPanes(page, 'grover-sample.tex');
      await atWord(page, 'uniform', 'click');
      await atWord(page, '(1)', 'hover');
    },
  },
  {
    png: 'follow.png',
    about: 'The cursor put in the paragraph about the oracle and diffusion: the bar moves beside its two lines. The PDF scrolls only when the block is out of view; here it was in view, so the pages stayed put.',
    run: async (page) => {
      await syncPanes(page, 'grover-sample.tex');
      await cursorAt(page, 'Each iteration applies');
      await page.waitForTimeout(600);
    },
  },
  {
    png: 'follow-off.png',
    about: 'Follow cursor turned off (the button no longer pressed): no bar, and the PDF stays where it is as the cursor moves. A click in the PDF still goes to the text, and the tint under the pointer still shows. It stays off for every document, in every window, until turned on again, and QuTeX keeps it when it quits.',
    run: async (page) => {
      await syncPanes(page, 'grover-sample.tex');
      await cursorAt(page, 'Each iteration applies');
      await page.waitForTimeout(400);
      await page.locator('.sync-follow').click();
      await page.mouse.move(700, 600);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'theorem.png',
    about: 'The amsthm test file: “turns” clicked in the lemma. The cursor goes into the lemma’s own paragraph, on that word; the bar marks that paragraph, not the whole lemma.',
    run: async (page) => {
      await syncPanes(page, 'theorems-amsthm.tex', '~/Documents/Papers/theorems/amsthm.tex');
      await atWord(page, 'turns', 'click');
    },
  },
  {
    png: 'ieee.png',
    about: 'IEEE’s two columns: the spot 80 points right of “where”, alone on the line before the lemma’s equation, clicked. SyncTeX gives that line to the equation (TeX finished the paragraph while reading the equation’s first line); the PDF’s text on it ends the paragraph before, so the click goes there, with the cursor at its end. The bar beside the paragraph now takes in that last line, and the tint under the pointer is the paragraph’s.',
    run: async (page) => {
      await syncPanes(page, 'theorems-ieee.tex', '~/Documents/Papers/theorems/ieee.tex');
      await atWord(page, 'where', 'click', { right: 80 });
    },
  },
  {
    png: 'ieee-equation.png',
    about: 'The same page, the lemma’s equation clicked: it is selected whole, and its bar leaves “where” to the paragraph, though SyncTeX gives that line to the equation.',
    run: async (page) => {
      await syncPanes(page, 'theorems-ieee.tex', '~/Documents/Papers/theorems/ieee.tex');
      await atWord(page, '(1)', 'click');
    },
  },
  {
    png: 'circuit.png',
    about: 'The circuits test file (two columns): the caption of Figure 1, a circuit shrunk to fit its column, clicked in the PDF. The figure is selected whole; the bar and the tint run beside the figure as printed. SyncTeX records the circuit at its size before shrinking, three times as wide and tall, over the paragraph above it; the reader leaves such boxes out, so a click on that paragraph still reaches it.',
    run: async (page) => {
      await syncPanes(page, 'circuits.tex');
      await atWord(page, 'Grover’s', 'click', { nth: 1, top: 400 });
    },
  },
  {
    png: 'window.png',
    width: 720,
    height: 900,
    about: 'Page’s PDF window (720×900): the same header with Follow cursor, and the bar beside the paragraph the cursor is in, in the main window. Clicks here go to the main window’s text and bring it forward.',
    run: async (page) => {
      const win = await syncWindow(page);
      await cursorAt(page, 'Each iteration applies');
      await win.waitForTimeout(700);
      return win;
    },
  },
  {
    png: 'window-main.png',
    about: 'The main window (Page) after “uniform” was clicked in the PDF window: the cursor on that word, the paragraph flashing.',
    run: async (page) => {
      const win = await syncWindow(page);
      await atWord(win, 'uniform', 'click', { from: page });
      await page.waitForTimeout(100);
    },
  },
  {
    png: '735.png',
    width: 735,
    about: 'Three panes at 735 wide: in a PDF pane this narrow Follow cursor shows its icon alone (its name is its tooltip), and the PDF’s name gives way so the page count, the button and the zoom keep their room; the title bar names the file.',
    run: async (page) => {
      await syncPanes(page, 'grover-sample.tex');
      await cursorAt(page, 'Each iteration applies');
      await page.waitForTimeout(500);
    },
  },
];

// v0.5 step 4: table blocks (docs/SPEC.md, "Table"), beside each class's
// PDF, their toolbar (round 1's look A, his pick), and cells kept as LaTeX
// drawn as printed (his ask). The test files are sample content.
const TBL = { article: fixture('tables.tex'), ieee: fixture('tables-ieee.tex'), revtex: fixture('tables-revtex.tex'), latex: fixture('tables-latex.tex') };
const openTbl = (page: Page, which: keyof typeof TBL) => openIn(page, `~/Documents/Papers/tables/${which}.tex`, TBL[which]);
const tblBeside = (which: keyof typeof TBL, nth: number) => async (page: Page) => {
  await openTbl(page, which);
  await toPanes(page);
  await pdfDrawn(page);
  await bringUp(page, '.b-table', nth);
  await page.waitForTimeout(300);
};
// The cursor in the first table's "Qubits" header cell, in Page.
const inGates = async (page: Page) => {
  await openTbl(page, 'article');
  await cursorAt(page, 'Qubits');
  await bringUp(page, '.b-table', 0);
  await page.waitForTimeout(200);
};
// After v0.5: tables with what papers put around their tabular, read as
// tables (docs/SPEC.md, "Table"). The test file is sample content.
const AROUND = fixture('tables-around.tex');
// Opened where it is, so its picture is read from tests/fixtures/figures/.
const openAround = (page: Page) => openReal(page, fileURLToPath(new URL('../tests/fixtures/tables-around.tex', import.meta.url)), AROUND);
const aroundBeside = (nth: number) => async (page: Page) => {
  await openAround(page);
  await toPanes(page);
  await pdfDrawn(page);
  await bringUp(page, '.b-table', nth);
  await page.waitForTimeout(300);
};
const around: CompileShot[] = [
  {
    png: 'center-and-space.png',
    about: 'A table inside \\begin{center} … \\end{center}, and one with \\vspace*{-2mm} after its \\end{table}: both table blocks now (raw LaTeX before), drawn as before. The center and the space are kept in the file and not shown on the page.',
    run: aroundBeside(0),
  },
  {
    png: 'fontsize-box.png',
    about: '{\\fontsize{8}{10}\\selectfont …} around a \\resizebox as wide as the column: a table block, scaled to the column as the PDF has it. The line end after \\end{tabular} inside the box is a space TeX scales with the table; it is kept, so the table prints the same written fresh.',
    run: aroundBeside(2),
  },
  {
    png: 'newcommand.png',
    about: 'A table that defines \\step for its cells, sets \\arrayrulecolor{black!60}, has \\renewcommand{\\arraystretch}{1.3} inside its \\resizebox and rows ended by \\\\*: a table block. The cells using \\step keep their LaTeX and are drawn as printed with the table’s own \\step (sans serif). Its rules are drawn grey, as \\arrayrulecolor prints them (2026-12-21; black before). The cursor is in the table, so the PDF follows it.',
    run: async (page) => {
      await openAround(page);
      await toPanes(page);
      await pdfDrawn(page);
      await cursorAt(page, 'flips the phase');
      await bringUp(page, '.b-table', 3);
      await page.waitForTimeout(800);
    },
  },
  {
    png: 'note-two-tabulars.png',
    about: 'A note under the tabular (“Note: …” after \\par\\vspace{3pt}\\footnotesize\\raggedright): a table block with the note as a line of text under its grid, small as printed. Selected block, with the cursor in the note, has Note: Under it, with None to take it away. Below, a table holding two tabulars, the first in a \\resizebox as wide as the column: one table block with two grids; Tab and ↩ go from one to the next. Both were raw LaTeX before.',
    run: async (page) => {
      await openAround(page);
      await toPanes(page);
      await pdfDrawn(page);
      await cursorAt(page, 'Note: the iterations');
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await bringUp(page, '.b-table', 4);
      await page.waitForTimeout(800);
    },
  },
  {
    png: 'list-and-picture.png',
    about: 'A table inside a list’s item, its label with braces (tab_{small}_search): a table block in the item, the cursor in its caption. The Outline lists it (Table 7) and Selected block has its settings, as for a table at the top level. Then a picture in a table float: an image block numbered and named as a table (Table 8), as the PDF has it. Both were raw LaTeX before.',
    run: async (page) => {
      await openAround(page);
      await toPanes(page);
      await pdfDrawn(page);
      await cursorAt(page, 'The smallest search');
      await page.getByRole('tab', { name: 'Selected block' }).click();
      await bringUp(page, '.b-table', 6);
      await page.waitForTimeout(800);
    },
  },
  {
    png: 'column-type.png',
    about: 'A table* whose tabularx sits in the paper’s own box (\\fitwidth{…}) and uses a column type the preamble makes (\\newcolumntype{C}{>{\\centering\\arraybackslash}X}): a table block, its C columns centred and kept as C when written. Raw LaTeX before.',
    run: async (page) => {
      await openAround(page);
      await toPanes(page);
      await pdfDrawn(page);
      // Its cells' words come earlier too: the cursor goes in its last cell by position.
      await page.evaluate(() => {
        const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
        let pos = -1;
        ed.state.doc.descendants((node, p) => {
          if (node.type.name === 'table') node.descendants((t, q) => void (t.isText && (pos = p + 1 + q + t.nodeSize)));
        });
        ed.chain().focus().setTextSelection(pos).run();
      });
      await page.waitForTimeout(150);
      await bringUp(page, '.b-table', 7);
      await page.waitForTimeout(800);
    },
  },
];

const tables: CompileShot[] = [
  {
    png: 'article-pdf.png',
    about: 'The article test file beside its PDF, nothing selected: Table 1 with booktabs’ rules, its caption above, math in its cells and a \\ref drawn as its number; Table 2 a grid of \\hline and |, its caption below, as the file has it. The \\ref chips in the paragraph print 1 and 2.',
    run: tblBeside('article', 0),
  },
  {
    png: 'article-pdf-2.png',
    about: 'Further down: Table 3, a table* in \\small with \\tabcolsep 4pt and \\arraystretch 1.2, its label inside the caption, columns r r p{5cm} with @{} at both ends and a \\cmidrule under the first two. Then a table with no caption (so no number), l||r, \\hline\\hline, \\cline{2-2}, \\addlinespace, and cells kept as LaTeX (\\texttt, Width\\,(qubits)) drawn as printed. The last two tables stay raw LaTeX: one merges cells (\\multicolumn), the other has a comment.',
    run: tblBeside('article', 2),
  },
  {
    png: 'ieee-pdf.png',
    about: 'IEEEtran (conference): “TABLE I” on a line of its own over the caption in small capitals, as the PDF prints it; \\ref prints I.',
    run: tblBeside('ieee', 0),
  },
  {
    png: 'revtex-pdf.png',
    about: 'REVTeX (aps, pra, reprint) with ruledtabular: “TABLE I.” and the caption over the table, double rules at its top and foot, as wide as the column.',
    run: tblBeside('revtex', 0),
  },
  {
    png: 'latex-cells.png',
    about: 'Cells kept as LaTeX, drawn as the PDF prints them while the cursor is elsewhere: siunitx (\\num{12345.6} with its thin space, \\SI{24.0}{\\nano\\second}, \\SI{1.2+-0.3}{\\percent} as 1.2(3) %), the file’s own \\qpu{A} (\\newcommand in the preamble) in small capitals, \\shortstack’s two lines, Pad\\\'{e}, \\texttt, a minus set out with \\llap, a strut making the last row taller, and a \\ref as its number.',
    run: tblBeside('latex', 0),
  },
  {
    png: 'latex-cell-editing.png',
    about: 'The cell \\SI{24.0}{\\nano\\second} clicked: with the cursor in it, it shows its LaTeX to edit (as raw LaTeX shows it); the other cells stay drawn. Esc, or the cursor leaving the cell, draws it again. A cell holding what the app can’t draw shows its LaTeX all the time, as before. A drawn cell is tinted faintly under the pointer.',
    run: async (page) => {
      await openTbl(page, 'latex');
      await page.locator('.tex-printed', { hasText: '24.0' }).click();
      await bringUp(page, '.b-table', 0);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'toolbar.png',
    about: 'The cursor in the “Qubits” cell: the block’s toolbar, as a figure has one (round 1’s look A, his pick): Row ▾, Column ▾, the column’s alignment (center here), Lines ▾ (Booktabs) and Settings. Tab goes to the next cell (a new row after the last), ↩ to the cell below, Esc selects the table.',
    run: inGates,
  },
  {
    png: 'row.png',
    about: 'Row ▾ open: Insert row above, Insert row below, Delete row 1. Column ▾ has the same for columns, by letter (Delete column B).',
    run: async (page) => {
      await inGates(page);
      await page.getByRole('button', { name: 'Row', exact: true }).click();
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'lines.png',
    about: 'Lines ▾ open: Booktabs (ticked), Lines (\\hline at the top, under the header and at the foot), Grid (every rule, | between columns) and No lines. A table whose rules are its own says “Lines: own” and ticks none until one is picked.',
    run: async (page) => {
      await inGates(page);
      await page.getByRole('button', { name: 'Lines', exact: true }).click();
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'settings.png',
    about: 'Settings open: Label and Placement as a figure has them (Full width shows in a two-column document), and the caption Above or Below the table.',
    run: async (page) => {
      await inGates(page);
      await page.locator('.tbl-tools').getByRole('button', { name: 'Settings' }).click();
      await page.waitForTimeout(150);
    },
  },
  {
    png: 'new.png',
    about: 'The sample (no booktabs), Table in the toolbar on an empty line under the first paragraph, then typed with Tab between cells: “Gate⇥Qubits⇥Matrix⇥H⇥1⇥”. A new table has three columns, a header row over two empty rows, booktabs’ rules and the caption above, empty with its hint; \\usepackage{booktabs} was added to the preamble, said in the notice.',
    run: async (page) => {
      await openSample(page);
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Table', exact: true }).click();
      await page.keyboard.type('Gate');
      for (const t of ['Qubits', 'Matrix', 'H', '1', '']) {
        await page.keyboard.press('Tab');
        await page.keyboard.type(t);
      }
      await page.locator('.notice').first().waitFor();
      await bringUp(page, '.b-table', 0);
      await page.waitForTimeout(200);
    },
  },
  {
    png: 'panes.png',
    about: 'Three panes, the cursor in a cell of Table 1: the right pane’s Selected block has the same controls (Row, Column, the alignment, Lines, Label, Placement, the caption’s side) and the LaTeX the table writes.',
    run: async (page) => {
      await openTbl(page, 'article');
      await toPanes(page);
      await cursorAt(page, 'Hadamard');
      await page.getByRole('tab', { name: 'Selected block' }).click().catch(() => undefined);
      await bringUp(page, '.b-table', 0);
      await page.waitForTimeout(300);
    },
  },
  {
    png: 'narrow.png',
    width: 735,
    about: 'A window 735 wide: the table’s toolbar takes two lines, breaking after the alignment (rows and columns above, Lines and Settings below), as it needs about 550 points; it is one line from about 1000 wide.',
    run: inGates,
  },
];
// Round 1 of v0.5 step 6: Git sync's screens, each in a sample state set by
// ?git=<scene> (src/looks/git.ts). Nothing goes online or touches Git.
const GIT_PATH = '~/Documents/Papers/grover.tex';
async function gitDoc(page: Page, text = SMALL) {
  await inPage(page, (q, [p, t]: string[]) => {
    q.fake.put(p, t);
    return q.open(p);
  }, [GIT_PATH, text]);
  await page.waitForSelector('.titlebar .docname:has-text("grover.tex")');
  await page.waitForSelector('.b-title-view');
  await compiledNow(page);
}
const gitMarks = (page: Page) => page.evaluate(() => {
  const w = window as unknown as { qutexGitLook: (e: unknown) => void; qutexEditor: unknown };
  w.qutexGitLook(w.qutexEditor);
});
const gitHome = (scene: string, png: string, about: string): CompileShot => ({
  png,
  about,
  url: `?git=${scene}`,
  run: async (page) => {
    await fillRecent(page);
    await page.mouse.move(1400, 900);
  },
});
const gitWindow = (scene: string, png: string, about: string, more?: (page: Page) => Promise<void>, text?: string): CompileShot => ({
  png,
  about,
  url: `?git=${scene}`,
  run: async (page) => {
    await gitDoc(page, text);
    await more?.(page);
    await page.mouse.move(1400, 600);
  },
});
const gitSettings = (scene: string, png: string, about: string): CompileShot => ({
  png,
  about,
  width: 460,
  height: 900,
  url: `?window=settings&pane=sync&git=${scene}`,
  run: async (page) => {
    await page.waitForSelector('.settings-tab[aria-selected="true"]');
    const need = await page.evaluate(() => {
      const box = document.querySelector<HTMLElement>('.settings-pane')!;
      return Math.ceil(box.lastElementChild!.getBoundingClientRect().bottom + box.scrollTop + parseFloat(getComputedStyle(box).paddingBottom));
    });
    await page.setViewportSize({ width: 460, height: need });
  },
});
const CLASH_TEXT = SMALL.replace('Checking items one at a time takes', 'A classical search checks them one at a time and takes');
const git: CompileShot[] = [
  gitHome('home', 'home.png', 'The home screen: Open from Git… beside Open…. It opens a project from Overleaf, GitHub or any Git server into a folder on this Mac.'),
  gitHome('open', 'open.png', 'Open from Git… pressed, not signed in to GitHub: a link to paste, Sign in with GitHub… to pick from your repositories instead, and the folder it goes in. Open waits for a link.'),
  gitHome('open-overleaf', 'open-overleaf.png', 'An Overleaf project’s address pasted, as the browser shows it (sample id): QuTeX reads it as an Overleaf project and says its Git needs the owner’s paid plan. The folder name comes from the link and can be changed.'),
  gitHome('token', 'token.png', 'Open pressed: Overleaf asks for its Git token, as Overleaf’s Git does. Where to make one in Overleaf, and that it is kept in macOS’s Keychain. (Sample: a token typed.)'),
  gitHome('token-refused', 'token-refused.png', 'The same card when Overleaf refused the token: why it may have been refused, in red, and the field empty again.'),
  gitHome('code', 'code.png', 'Sign in with GitHub…: QuTeX opens github.com/login/device in the browser and shows the code to type there (GitHub’s own example code), then waits. Needs the OAuth app registered under his account.'),
  gitHome('open-github', 'open-github.png', 'Signed in to GitHub (sample account a-student): the person’s repositories to pick from, with Find; the link field still works for Overleaf or another server.'),
  gitHome('getting', 'getting.png', 'Open pressed: the project coming down, with Stop. Once it is down, the document opens in its own window.'),
  gitWindow('synced', 'synced.png', 'A document that syncs with Overleaf: Sync in the status bar, beside saving, and when it last synced. The sample page, opened from ~/Documents/Papers.'),
  gitWindow('changed', 'changed.png', 'Saved changes here that Overleaf doesn’t have yet: the status bar says so. Sync sends them.'),
  gitWindow('incoming', 'incoming.png', 'QuTeX looked (when the document opened, and every 5 minutes) and found changes on Overleaf: Sync turns blue and the status bar says so. Nothing is merged until Sync is pressed.'),
  gitWindow('syncing', 'syncing.png', 'Sync pressed: sending this side’s changes and bringing in Overleaf’s.'),
  gitWindow('merged', 'merged.png', 'Synced: Overleaf’s changes are in the document (here a paragraph of “One iteration” and Figure 1), each marked in the margin until it is edited here or Sync is pressed again, and a note says what came in.', async (page) => {
    await gitMarks(page);
    await page.locator('.notice').first().waitFor();
    await page.evaluate(() => document.querySelector('.came-in')?.scrollIntoView({ block: 'center' }));
  }),
  gitWindow('clash', 'clash.png', 'The first paragraph changed here and on Overleaf (sample changes): this side’s version stays in place, marked Yours; Overleaf’s is under it as the PDF prints it, with who and when; the words that differ are marked in both. Keep yours or Keep Overleaf’s settles it; the status bar asks for a pick, and Sync waits.', async (page) => {
    await gitMarks(page);
    await page.locator('.notice').first().waitFor();
  }, CLASH_TEXT),
  gitWindow('failed', 'failed.png', 'No internet: the status bar says “Couldn’t sync” in red, and a note says why and that the changes are saved here.', async (page) => {
    await page.locator('.notice').first().waitFor();
  }),
  gitWindow('panel-off', 'panel-off.png', 'A document on this Mac that doesn’t sync: the Document panel (the file name in the toolbar) starts with Sync, Put on GitHub… and Sync with a Git address…. The status bar shows no Sync until it syncs.', openPanel),
  gitWindow('put', 'put.png', 'Put on GitHub… (signed in): a new repository under the person’s account, private unless Public is picked; what goes in it.', openPanel),
  gitWindow('connect', 'connect.png', 'Sync with a Git address…: an Overleaf project’s address (or any Git address) for a document already on this Mac. A repository that already has files is shown first and asked about.', openPanel),
  gitWindow('panel-synced', 'panel-synced.png', 'The Document panel of a document that syncs: where it syncs with, when it last did, Sync now, and the project’s page on Overleaf.', openPanel),
  gitSettings('settings', 'settings.png', 'Settings’ new Sync pane, signed in to GitHub (sample account): Sign out; the name each sync is saved under, with GitHub’s private address for the email; the logins kept in macOS’s Keychain, each with Forget.'),
  gitSettings('settings-out', 'settings-out.png', 'The Sync pane signed out: Sign in with GitHub…, and an email typed by hand.'),
  { ...gitWindow('narrow', 'narrow.png', 'Half his screen, 735 wide: the status bar with Sync, the save state first. What doesn’t fit is cut at the right, as before.'), width: 735 },
];
// v0.5 step 6, part a: Git sync for real, one window going through the
// states in turn. A Git server on this Mac that asks for a login
// (scripts/git-server.ts, Git's own http-backend) holds the sample page as a
// project; the page's Git calls run the app's own Rust (scripts/dev-git.ts)
// in a scratch home folder and keychain file; a co-author's changes are made
// with Git on the command line. Nothing goes online.
type GitA = { page: Page; context: BrowserContext; tmp: string; served: string; home: string; url: (name: string, slow?: boolean) => string; servers: ChildProcess[] };
let gitASetUp: Promise<GitA> | null = null;
const gitAt = () => (gitASetUp ??= only === 'git-c' ? gitCSetup() : gitASetup());
const gitSh = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const CO_AUTHOR = ['-c', 'user.name=Co Author', '-c', 'user.email=co@example.org'];
function gitServe(served: string, slow: boolean): Promise<{ child: ChildProcess; port: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(root, 'scripts', 'git-server.ts'), served, '0', 'student:right', ...(slow ? ['--slow'] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout!.once('data', (b: Buffer) => {
      const m = /ready (\d+)/.exec(b.toString());
      if (m) resolve({ child, port: m[1] });
      else reject(new Error(b.toString()));
    });
    child.on('error', reject);
  });
}
async function gitASetup(): Promise<GitA> {
  const tmp = mkdtempSync(join(tmpdir(), 'qutex-shoot-git-'));
  const served = join(tmp, 'served');
  const home = join(tmp, 'app', 'home');
  mkdirSync(served, { recursive: true });
  mkdirSync(join(home, 'Documents'), { recursive: true });
  // A bare repository with `files` in its first commit.
  const repo = (name: string, files: Record<string, string>) => {
    gitSh(['init', '-q', '--bare', '-b', 'main', join(served, name)]);
    const w = join(tmp, `seed-${name}`);
    gitSh(['clone', '-q', join(served, name), w]);
    for (const [f, t] of Object.entries(files)) writeFileSync(join(w, f), t);
    gitSh(['add', '-A'], w);
    gitSh([...CO_AUTHOR, 'commit', '-q', '-m', 'Started'], w);
    gitSh(['push', '-q', 'origin', 'main'], w);
    rmSync(w, { recursive: true, force: true });
  };
  repo('grover.git', { 'grover.tex': SMALL });
  repo('big.git', { 'grover.tex': SMALL, 'data.txt': Array.from({ length: 150000 }, (_, i) => `${i} ${Math.random()}`).join('\n') });
  repo('shared.git', { 'slides.tex': '\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Grover’s search}\nSample slides.\n\\end{frame}\n\\end{document}\n', 'refs.bib': '@book{nielsen2010, title={Quantum Computation and Quantum Information}}\n' });
  const plain = await gitServe(served, false);
  const slow = await gitServe(served, true);
  await devPost('git-test', { place: join(tmp, 'app'), fresh: true });
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:1421/');
  await page.waitForFunction(() => 'qutex' in window);
  return { page, context, tmp, served, home, url: (name, s) => `http://127.0.0.1:${(s ? slow : plain).port}/${name}`, servers: [plain.child, slow.child] };
}
async function gitAEnd() {
  const g = await gitASetUp!;
  for (const s of g.servers) s.kill();
  await devPost('git-test', { github: null });
  rmSync(g.tmp, { recursive: true, force: true });
}
// A co-author's change to one file, pushed.
function coAuthor(g: GitA, name: string, file: string, change: (t: string) => string) {
  const them = join(g.tmp, 'them');
  rmSync(them, { recursive: true, force: true });
  gitSh(['clone', '-q', join(g.served, name), them]);
  writeFileSync(join(them, file), change(readFileSync(join(them, file), 'utf8')));
  gitSh(['add', '-A'], them);
  gitSh([...CO_AUTHOR, 'commit', '-q', '-m', 'Their change'], them);
  gitSh(['push', '-q', 'origin', 'main'], them);
}
// Types `text` at the end of the paragraph that starts with `start`; waits
// for the save.
async function typeAtEnd(page: Page, start: string, text: string) {
  await page.evaluate(
    ([s, t]) => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let at: number | null = null;
      ed.state.doc.descendants((n, p) => {
        if (at === null && n.isTextblock && n.textContent.startsWith(s)) at = p + n.nodeSize - 1;
        return at === null;
      });
      if (at === null) throw new Error(`no paragraph starting ${s}`);
      ed.chain().insertContentAt(at, t).run();
    },
    [start, text] as const,
  );
  await page.waitForFunction(() => !(window as unknown as Required<DevHooks>).qutex.session().getStatus().dirty, null, { timeout: 10000 });
  await page.waitForTimeout(600); // the status bar's state after the save
}
const syncLineIs = (page: Page, text: string) => page.waitForFunction((t) => document.querySelector('.sb-sync-line')?.textContent === t, text, { timeout: 30000 });
const noticeSays = (page: Page, text: string) => page.waitForFunction((t) => [...document.querySelectorAll('.notice-text')].some((n) => n.textContent?.includes(t)), text, { timeout: 30000 });
async function pressSyncNow(page: Page) {
  await page.locator('.sb-sync .sb-btn').click();
  await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.sb-sync .sb-btn')?.disabled, null, { timeout: 30000 });
}
async function openFromDisk(page: Page, path: string) {
  await inPage(page, (q, [p, t]: string[]) => {
    q.fake.put(p, t);
    return q.open(p);
  }, [path, readFileSync(path, 'utf8')]);
  await page.waitForFunction((n) => document.querySelector('.titlebar .docname-text')?.textContent === n, path.split('/').pop());
  await page.waitForSelector('.b-title-view');
  await compiledNow(page).catch(() => undefined);
}
const GIT_LINK = 'input[placeholder="An Overleaf project, or a Git address"]';
const signIn = (page: Page) => page.locator('[role="dialog"][aria-label="Sign in to 127.0.0.1"]');
const lastSent = (g: GitA, name: string) => gitSh(['--git-dir', join(g.served, name), 'log', '-1', '--format=%s” by %an <%ae>']);
const gitAShot = (png: string, about: string, run: (g: GitA, shot: CompileShot) => Promise<Page | void>, width?: number): CompileShot => {
  const shot: CompileShot = {
    png,
    about,
    width,
    run: async () => {
      const g = await gitAt();
      const page = (await run(g, shot)) ?? g.page;
      // WebKit (here) can keep drawing an older frame of a scrolled page:
      // 2026-12-15, every picture after the first clash one showed the page
      // 114 px further down than it was. Something new drawn on top, then
      // taken away, makes it draw the page where it is.
      await page.evaluate(async () => {
        const frame = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const dot = document.body.appendChild(document.createElement('div'));
        dot.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;background:rgba(0,0,0,0.01);pointer-events:none;z-index:99999';
        await frame();
        dot.remove();
        await frame();
      });
      return page;
    },
  };
  return shot;
};
const gitA: CompileShot[] = [
  gitAShot('home.png', 'The home screen: Open from Git… beside Open…. (Recent: sample files.)', async ({ page }) => {
    await fillRecent(page);
    await page.mouse.move(1400, 900);
  }),
  gitAShot('open.png', 'Open from Git… pressed and a Git address pasted: here a test server on this Mac (127.0.0.1) holding the sample page as a project. The folder name comes from the address and can be changed; the folder goes in ~/Documents unless Choose… picks another place. GitHub’s sign-in is part c, so it isn’t on the card yet.', async ({ page, url }) => {
    await page.locator('.home-git > button').click();
    await page.locator(GIT_LINK).fill(url('grover.git'));
    await page.waitForFunction(() => document.querySelector('.git-path')?.textContent === '~/Documents/');
  }),
  gitAShot('login.png', 'Open pressed: the server asked who you are, so QuTeX asks for the login it wants (a name and a password or token, typed here), kept in macOS’s Keychain once it works.', async ({ page }) => {
    await page.locator('.home-git button:has-text("Open")').last().click();
    await signIn(page).waitFor({ timeout: 60000 });
    await signIn(page).locator('input[type="text"]').fill('student');
    await signIn(page).locator('input[type="password"]').fill('wrong');
  }),
  gitAShot('refused.png', 'A wrong password: the server refused it, and the card says so in red. The user name stays; the password field is empty again, with the cursor in it.', async ({ page }) => {
    await signIn(page).locator('button:has-text("Continue")').click();
    await signIn(page).locator('.git-note.warn').waitFor({ timeout: 30000 });
  }),
  gitAShot('opened.png', 'The right password: the project came down into ~/Documents/grover and its document opened. The status bar has Sync, beside saving, and says it is synced. Nothing was sent anywhere but the test server.', async ({ page }) => {
    await signIn(page).locator('input[type="password"]').fill('right');
    await signIn(page).locator('button:has-text("Continue")').click();
    await page.waitForFunction(() => document.querySelector('.titlebar .docname-text')?.textContent === 'grover.tex', null, { timeout: 60000 });
    await page.waitForSelector('.b-title-view');
    await compiledNow(page).catch(() => undefined);
    await syncLineIs(page, 'Synced with 127.0.0.1 just now');
    await page.mouse.move(1400, 600);
  }),
  gitAShot('changed.png', 'A sentence typed at the end of the first paragraph and saved: the status bar says there is a change to send.', async ({ page }) => {
    await typeAtEnd(page, 'We are given', ' The oracle is the only way to tell the marked item apart.');
    await page.mouse.move(1400, 600);
  }),
  gitAShot('no-name.png', 'Sync pressed with no name or email set (the scratch home folder has no Git settings either): nothing is committed, and the note says where to put them, with Open Settings.', async ({ page }) => {
    await pressSyncNow(page);
    await noticeSays(page, 'Git saves each sync under a name and email');
  }),
  gitAShot(
    'settings.png',
    'Settings’ Sync pane: the name and email each sync is saved under, typed here; the login the server took, kept in the Keychain (here a scratch keychain file), with Forget. Left empty, the name and email would come from Git’s own settings, shown in grey.',
    async ({ context }) => {
      const s = await context.newPage();
      await s.goto('http://localhost:1421/?window=settings&pane=sync');
      await s.waitForSelector('.git-logins li');
      await s.locator('label:has-text("Name") input').fill('A. Student');
      await s.locator('label:has-text("Email") input').fill('student@example.org');
      await s.locator('label:has-text("Email") input').press('Enter');
      await s.waitForTimeout(800);
      await s.locator('label:has-text("Email") input').blur();
      const need = await s.evaluate(() => {
        const box = document.querySelector<HTMLElement>('.settings-pane')!;
        return Math.ceil(box.lastElementChild!.getBoundingClientRect().bottom + box.scrollTop + parseFloat(getComputedStyle(box).paddingBottom));
      });
      await s.setViewportSize({ width: 460, height: need });
      return s;
    },
    460,
  ),
  gitAShot('sent.png', 'Sync pressed again: committed and sent, and the note says so.', async (g, shot) => {
    await g.page.bringToFront();
    await pressSyncNow(g.page);
    await noticeSays(g.page, 'Synced with 127.0.0.1. Your changes are sent.');
    shot.about += ` The commit on the server, as Git shows it: “${lastSent(g, 'grover.git')}.`;
  }),
  gitAShot('incoming.png', 'A co-author changed the last paragraph of “One iteration” and pushed it (with Git on the command line). QuTeX looked (when a document opens and every 5 minutes; here asked at once): Sync turns blue and the status bar says so. Nothing is merged until Sync is pressed.', async (g) => {
    coAuthor(g, 'grover.git', 'grover.tex', (t) => t.replace('so a single iteration gives $\\sin^2(\\pi/2) = 1$.', 'so a single iteration gives $\\sin^2(\\pi/2) = 1$. For larger $N$, about $\\frac{\\pi}{4}\\sqrt{N}$ iterations are needed.'));
    await inPage(g.page, (q) => q.gitSync().look(), null);
    await syncLineIs(g.page, '127.0.0.1 has new changes');
    await g.page.mouse.move(1400, 600);
  }),
  gitAShot('merged.png', 'The abstract changed here too, then Sync: the two are merged, the co-author’s paragraph comes in marked in the margin (until it is edited here or Sync is pressed again), the merge is sent, and the note says what came in.', async (g, shot) => {
    await typeAtEnd(g.page, 'This sample page', ' Larger cases are left for later.');
    await pressSyncNow(g.page);
    await noticeSays(g.page, 'Yours are sent.');
    await g.page.evaluate(() => document.querySelector('.came-in')?.scrollIntoView({ block: 'center' }));
    await g.page.mouse.move(1400, 600);
    shot.about += ` On the server: “${lastSent(g, 'grover.git')}.`;
  }),
  gitAShot(
    'merged-1280.png',
    'The same at 1280 wide, the real window’s size: “Changed on 127.0.0.1” wraps to two lines beside the bar, inside the page’s margin. Before his try (2026-12-15) it was one line and ran past the page’s edge, at 1470 too.',
    async (g) => {
      await g.page.setViewportSize({ width: 1280, height: 821 });
      await g.page.waitForTimeout(300);
      await g.page.evaluate(() => document.querySelector('.came-in')?.scrollIntoView({ block: 'center' }));
      await g.page.mouse.move(1200, 600);
    },
    1280,
  ),
  gitAShot(
    'merged-narrow.png',
    'At 735 wide the page’s margin is too narrow for the words: they sit above the block at the right, as the selected block’s name does at this width, and the bar stays in the margin.',
    async (g) => {
      await g.page.setViewportSize({ width: 735, height: 956 });
      await g.page.waitForTimeout(300);
      await g.page.evaluate(() => document.querySelector('.came-in')?.scrollIntoView({ block: 'center' }));
      await g.page.mouse.move(700, 600);
    },
    735,
  ),
  gitAShot('clash.png', 'The first paragraph changed in the same line here and by the co-author: Git can’t merge that line, so nothing here is changed and nothing is sent. The note says which file; the status bar says it couldn’t sync. Picking a version block by block is part b.', async (g) => {
    await g.page.setViewportSize({ width: 1470, height: 956 });
    coAuthor(g, 'grover.git', 'grover.tex', (t) => t.replace('one of which is marked', 'exactly one of which is marked'));
    await typeAtEnd(g.page, 'We are given', ' Here N = 4.');
    await pressSyncNow(g.page);
    await noticeSays(g.page, 'changed in the same lines here and on 127.0.0.1');
    await g.page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop = 0));
    await g.page.mouse.move(1400, 600);
  }),
  gitAShot('panel-off.png', 'Another document, ~/Documents/notes/notes.tex, that doesn’t sync: no Sync in the status bar; the Document panel (the file name in the toolbar) starts with Sync, and Sync with a Git address…. File > Sync opens it here too.', async (g) => {
    const notes = join(g.home, 'Documents', 'notes', 'notes.tex');
    mkdirSync(join(g.home, 'Documents', 'notes'), { recursive: true });
    writeFileSync(notes, SMALL.replace("Grover's search on two qubits", 'Notes on Grover’s search'));
    await openFromDisk(g.page, notes);
    await openPanel(g.page);
  }),
  gitAShot('connect.png', 'Sync with a Git address…: the address of a repository (here one on the test server that already holds slides and a .bib).', async ({ page, url }) => {
    await page.locator('button:has-text("Sync with a Git address…")').click();
    await page.locator('[role="dialog"][aria-label="Sync with a Git address"] input').fill(url('shared.git'));
  }),
  gitAShot('has-files.png', 'Connect: the repository already has files, so QuTeX lists them and asks before putting anything there. Nothing was made in the notes folder yet.', async ({ page }) => {
    await page.locator('[role="dialog"][aria-label="Sync with a Git address"] button:has-text("Connect")').click();
    await page.waitForSelector('.git-there', { timeout: 30000 });
  }),
  gitAShot('panel-synced.png', 'Put beside them: notes.tex goes in beside the slides and the .bib, and theirs come here. The panel now says where it syncs and when it last did, with Sync now; the status bar has Sync.', async ({ page }) => {
    await page.locator('button:has-text("Put beside them")').click();
    await syncLineIs(page, 'Synced with 127.0.0.1 just now');
    await page.waitForSelector('.dp-sync-line');
    await page.mouse.move(1400, 600);
  }),
  gitAShot('panel-login.png', 'The login forgotten in Settings, a change typed and Sync pressed in the status bar: the server asks again, so the Document panel opens at its Sync part with the login card.', async ({ page }) => {
    await devPost('git', { call: 'forget', host: '127.0.0.1' });
    await page.keyboard.press('Escape');
    await typeAtEnd(page, 'We are given', ' More to come.');
    await pressSyncNow(page);
    await signIn(page).waitFor({ timeout: 30000 });
    await signIn(page).locator('input[type="text"]').fill('student');
    await page.mouse.move(1400, 600);
  }),
  gitAShot(
    'narrow.png',
    'Half his screen, 735 wide, after the login was typed and Sync went on (the panel closed): the status bar with Sync; what doesn’t fit is cut at the right, as before.',
    async ({ page }) => {
      await signIn(page).locator('input[type="password"]').fill('right');
      await signIn(page).locator('button:has-text("Continue")').click();
      await noticeSays(page, 'Synced with 127.0.0.1.');
      await page.locator('.doc-panel button[aria-label="Close"]').click();
      await page.setViewportSize({ width: 735, height: 956 });
      await page.waitForTimeout(400);
    },
    735,
  ),
  gitAShot('getting.png', 'Open from Git… on a bigger project from a slow server: how much has come so far, with Stop; Git doesn’t know the size until it’s all down, so the bar moves without filling. Stop takes the half-made folder away. (Recent shows the two scratch folders in full: the dev page doesn’t know their home folder, while the app shows them from ~.)', async ({ page, url }) => {
    await page.setViewportSize({ width: 1470, height: 956 });
    await inPage(page, (q) => q.home(), null);
    await page.waitForSelector('.home');
    await page.locator('.home-git > button').click();
    await page.locator(GIT_LINK).fill(url('big.git', true));
    await page.locator('.home-git button:has-text("Open")').last().click();
    await page.waitForFunction(() => /so far\.$/.test(document.querySelector('.home-git .git-note')?.textContent ?? ''), null, { timeout: 30000 });
    await page.waitForTimeout(1500);
  }),
  gitAShot('unreachable.png', 'After Stop, an address on a server that isn’t there (no internet would look the same): the card says so and nothing is made.', async ({ page }) => {
    await page.locator('.home-git button:has-text("Stop")').click();
    await page.waitForFunction(() => !!document.querySelector('.home-git button:not([disabled])') && document.querySelector('.home-git')?.textContent?.includes('Choose…'), null, { timeout: 30000 });
    await page.locator(GIT_LINK).fill('http://127.0.0.1:9/thesis.git');
    await page.locator('.home-git button:has-text("Open")').last().click();
    await page.waitForFunction(() => document.querySelector('.home-git .git-note.warn')?.textContent?.startsWith('QuTeX couldn’t reach'), null, { timeout: 40000 });
    await page.mouse.move(1400, 900);
  }),
];

// v0.5 step 6, part b: clashes picked block by block, for real, on the
// same Git server. The sample page with a plot figure (the test file's) and
// a .bib; sample changes on both sides that Git can't merge line by line:
// a paragraph and an equation changed on both, a paragraph changed here and
// deleted there, paragraphs added at the same spot, the preamble, a .bib
// reference and the plot (saved at two sizes).
const GROVER_B = SMALL.replace('\\usepackage{braket}\n', '\\usepackage{braket}\n\\usepackage{graphicx}\n').replace(
  '% end circuit fig:grover-2q\n',
  '% end circuit fig:grover-2q\n\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.6\\linewidth]{figures/grover-success.png}\n  \\caption{The chance of measuring the marked item after $k$ iterations of Grover\'s search.}\n  \\label{fig:grover-success}\n\\end{figure}\n',
);
const NIELSEN = '@book{nielsen2010,\n  author = {Nielsen, Michael A. and Chuang, Isaac L.},\n  title = {Quantum Computation and Quantum Information},\n  year = {2010},\n}\n';
function gitBSeed(g: GitA) {
  const w = join(g.tmp, 'seed-grover-b');
  gitSh(['init', '-q', '--bare', '-b', 'main', join(g.served, 'grover-b.git')]);
  gitSh(['clone', '-q', join(g.served, 'grover-b.git'), w]);
  mkdirSync(join(w, 'figures'), { recursive: true });
  writeFileSync(join(w, 'grover.tex'), GROVER_B);
  writeFileSync(join(w, 'refs.bib'), NIELSEN);
  cpSync(fileURLToPath(new URL('../tests/fixtures/figures/grover-success.png', import.meta.url)), join(w, 'figures', 'grover-success.png'));
  gitSh(['add', '-A'], w);
  gitSh([...CO_AUTHOR, 'commit', '-q', '-m', 'Started'], w);
  gitSh(['push', '-q', 'origin', 'main'], w);
  rmSync(w, { recursive: true, force: true });
}
// The plot saved again at `width` pixels, by macOS's sips.
function resized(g: GitA, width: number): Buffer {
  const to = join(g.tmp, `plot-${width}.png`);
  execFileSync('/usr/bin/sips', ['-Z', String(width), fileURLToPath(new URL('../tests/fixtures/figures/grover-success.png', import.meta.url)), '--out', to], { stdio: 'ignore' });
  return readFileSync(to);
}
const scrollTo = (page: Page, selector: string, block: 'start' | 'center' | 'end' = 'center') =>
  page.evaluate(([sel, b]) => document.querySelector(sel)?.scrollIntoView({ block: b as ScrollLogicalPosition }), [selector, block] as const);
const gitBDoc = (g: GitA) => join(g.home, 'Documents', 'grover-b', 'grover.tex');
let narrowB: BrowserContext | null = null;
const gitB: CompileShot[] = [
  gitAShot(
    'clash.png',
    'Sync pressed after both sides changed the sample page (sample changes). Git can’t merge them line by line, so QuTeX merges block by block: the co-author’s change to the abstract that clashes with nothing is in, tagged in the margin; the first paragraph, changed on both sides, keeps this side’s version in place, outlined as Yours, with the co-author’s under it as the PDF prints it, who and when, the words that differ marked in both, and Keep yours or Keep 127.0.0.1’s. The note says what waits, with Show it; the status bar counts it, and Sync waits until every version is picked.',
    async (g) => {
      await devPost('git', { call: 'set-who', name: 'A. Student', email: 'student@example.org' });
      gitBSeed(g);
      const dir = join(g.home, 'Documents', 'grover-b');
      await devPost('git', { call: 'clone', url: g.url('grover-b.git'), into: dir, login: { user: 'student', secret: 'right' } });
      // The co-author's.
      const them = join(g.tmp, 'them');
      rmSync(them, { recursive: true, force: true });
      gitSh(['clone', '-q', join(g.served, 'grover-b.git'), them]);
      const theirs = GROVER_B.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{physics}\n')
        .replace('find the marked state with certainty.', 'find the marked state with certainty when $N = 4$.')
        .replace('Checking items one at a time takes about $N/2$ queries on average.', 'Checking the items one by one takes about $N/2$ queries on average, and $N$ in the worst case.')
        .replace('D = 2\\ket{s}\\bra{s} - I.', 'D = 2\\,\\ket{s}\\bra{s} - I.')
        .replace(/After \$k\$ iterations[^\n]*\n\n/, '')
        .replace('\\end{enumerate}\n', '\\end{enumerate}\n\nFigure~\\ref{fig:grover-success} shows the chance of measuring the marked item after each iteration.\n');
      writeFileSync(join(them, 'grover.tex'), theirs);
      writeFileSync(join(them, 'refs.bib'), NIELSEN.replace('  year = {2010},\n', '  year = {2010},\n  edition = {10th anniversary},\n'));
      writeFileSync(join(them, 'figures', 'grover-success.png'), resized(g, 500));
      gitSh(['add', '-A'], them);
      gitSh([...CO_AUTHOR, 'commit', '-q', '-m', 'Their changes'], them);
      gitSh(['push', '-q', 'origin', 'main'], them);
      // This side's, saved before the document opens.
      const mine = GROVER_B.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{amssymb}\n')
        .replace('Checking items one at a time takes about $N/2$ queries on average.', 'A classical search checks the items one at a time and takes about $N/2$ queries on average.')
        .replace('D = 2\\ket{s}\\bra{s} - I.', 'D = 2\\ket{s}\\bra{s} - I_N.')
        .replace('so a single iteration gives', 'so one iteration gives')
        .replace('\\end{enumerate}\n', '\\end{enumerate}\n\nThe circuit uses two qubits and no ancilla.\n');
      writeFileSync(gitBDoc(g), mine);
      writeFileSync(join(dir, 'refs.bib'), NIELSEN.replace('  year = {2010},\n', '  year = {2010},\n  publisher = {Cambridge University Press},\n'));
      writeFileSync(join(dir, 'figures', 'grover-success.png'), resized(g, 600));
      await openFromDisk(g.page, gitBDoc(g));
      await syncLineIs(g.page, '127.0.0.1 has new changes');
      await g.page.locator('.sb-sync .sb-btn').click();
      await g.page.waitForFunction(() => document.querySelector('.sb-sync-line')?.textContent?.startsWith('Pick a version'), null, { timeout: 30000 });
      await noticeSays(g.page, 'Their other changes are in.');
      await g.page.waitForSelector('.clash-theirs');
      await compiledNow(g.page).catch(() => undefined);
      await scrollTo(g.page, '.came-in', 'start');
      await g.page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop -= 60));
      await g.page.mouse.move(1400, 600);
    },
  ),
  gitAShot('clash-equation.png', 'Further down: the diffusion equation, changed on both sides, is outlined the same way; for a block that isn’t a paragraph, the co-author’s version shows as LaTeX, the words that differ marked.', async ({ page }) => {
    await scrollTo(page, '.clash-theirs:has(pre.clash-latex)');
    await page.mouse.move(1400, 600);
  }),
  gitAShot(
    'clash-deleted-added.png',
    'A paragraph changed here and deleted by the co-author: this side’s version stays in place until Keep it or Delete it. Below the list, a paragraph added on each side at the same spot: Keep yours, Keep 127.0.0.1’s, or Keep both (theirs first).',
    async ({ page }) => {
      await scrollTo(page, '.clash-theirs[data-kind="deleted-there"]', 'start');
      await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop -= 140));
      await page.mouse.move(1400, 600);
    },
  ),
  gitAShot('clash-figure.png', 'The plot, saved again by each side (sample change: the same plot at two sizes): the co-author’s picture is under the figure, with Keep yours or Keep 127.0.0.1’s. A picture is picked whole.', async ({ page }) => {
    await page.waitForSelector('.clash-theirs img.clash-picture');
    await page.waitForFunction(() => [...document.querySelectorAll<HTMLImageElement>('img')].every((i) => i.complete));
    await scrollTo(page, '.clash-theirs:has(img.clash-picture)');
    await page.mouse.move(1400, 600);
  }),
  gitAShot(
    'clash-narrow.png',
    'Half his screen, 735 wide: the margin is too narrow for the Yours tag, so it sits above the block at the right, as the selected block’s name does at this width.',
    async (g) => {
      // A window of its own, opened on the same file: once a page is made
      // narrower and wide again, WebKit's pictures of it keep an old scroll
      // place and the narrow toolbar.
      narrowB = await browser.newContext({ viewport: { width: 735, height: 956 }, deviceScaleFactor: 2 });
      const page = await narrowB.newPage();
      await page.goto('http://localhost:1421/');
      await page.waitForFunction(() => 'qutex' in window);
      await openFromDisk(page, gitBDoc(g));
      await page.waitForSelector('.block.clash', { timeout: 30000 });
      await page.waitForTimeout(400);
      await scrollTo(page, '.block.clash', 'start');
      await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop -= 80));
      await page.mouse.move(700, 600);
      return page;
    },
    735,
  ),
  gitAShot(
    'shown.png',
    'Show it pressed in the note: the first change to pick, in reading order, comes to the top of the page area, with the co-author’s version and the buttons under it, and the note goes. The status bar still counts what waits; its line is a button now.',
    async ({ page }) => {
      await narrowB?.close();
      narrowB = null;
      await page.locator('.notice button:has-text("Show it")').click();
      await page.waitForFunction(() => !document.querySelector('.notice'));
      await page.waitForTimeout(400);
      await page.mouse.move(1400, 600);
    },
  ),
  gitAShot(
    'shown-next.png',
    'The status bar’s “Pick a version…” pressed (here from the keyboard, so its focus ring shows): the next change waiting, the equation, comes to the top. Pressed again it goes on through the paragraphs and the figure, then to the preamble and the reference in the Document panel, then round to the first.',
    async ({ page }) => {
      await page.locator('.sb-line-btn').focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(500);
      await page.mouse.move(1400, 600);
    },
  ),
  gitAShot(
    'panel.png',
    'The Document panel opened (the file name in the toolbar): Sync now waits, and every version to pick is listed. The preamble and files other than the document show both versions as LaTeX here, with who changed it there and the buttons; the ones on the page have Show on the page as well as their buttons.',
    async ({ page }) => {
      await openPanel(page);
      await page.waitForSelector('.dp-pick');
      await scrollTo(page, '.dp-picks', 'start');
      await page.mouse.move(700, 600);
    },
  ),
  gitAShot('panel-more.png', 'Further down the list: the paragraphs on the page, and last the .bib reference, both versions with the words that differ marked. (The plot is first in the list: “Their picture is under the figure.”)', async ({ page }) => {
    await scrollTo(page, '.dp-pick:last-child', 'end');
    await page.mouse.move(700, 600);
  }),
  gitAShot(
    'picking.png',
    'Picks made: Keep both for the preamble and Keep 127.0.0.1’s for the reference, in the panel, which says what was kept; on the page, Keep 127.0.0.1’s for the first paragraph and Keep yours for the equation. The status bar counts what is left.',
    async ({ page }) => {
      const pick = (sel: string, label: string) => page.locator(sel).locator(`button:has-text("${label}")`).first().click();
      await pick('.dp-pick:has-text("The preamble")', 'Keep both');
      await pick('.dp-pick:has-text("in refs.bib")', 'Keep 127.0.0.1’s');
      await page.locator('.clash-theirs').first().locator('button:has-text("Keep 127.0.0.1’s")').click();
      await page.locator('.clash-theirs:has(pre.clash-latex)').locator('button:has-text("Keep yours")').click();
      await page.waitForTimeout(500);
      await scrollTo(page, '.dp-picks', 'start');
      await page.mouse.move(700, 600);
    },
  ),
  gitAShot('picked.png', 'Delete it, Keep both and the picture’s Keep 127.0.0.1’s: every version is picked. The status bar says Sync sends the result; the page shows the co-author’s paragraph with this side’s after it, and the paragraph deleted there is gone.', async ({ page }) => {
    await page.locator('.clash-theirs[data-kind="deleted-there"] button:has-text("Delete it")').click();
    await page.locator('.clash-theirs[data-kind="added"] button:has-text("Keep both")').click();
    await page.locator('.clash-theirs:has(img.clash-picture) button:has-text("Keep 127.0.0.1’s")').click();
    await syncLineIs(page, 'Picked: Sync sends the result');
    await page.locator('.doc-panel button[aria-label="Close"]').click();
    await page.waitForTimeout(300);
    await scrollTo(page, '.b-enumerate, ol', 'start');
    await page.evaluate(() => (document.querySelector('.editor-scroll')!.scrollTop -= 200));
    await page.mouse.move(1400, 600);
  }),
  gitAShot('sent.png', 'Sync: the merge is committed with both sides as its parents and sent; the note says so.', async (g, shot) => {
    await pressSyncNow(g.page);
    await noticeSays(g.page, 'The versions you picked are sent.');
    await g.page.mouse.move(1400, 600);
    const parents = gitSh(['--git-dir', join(g.served, 'grover-b.git'), 'log', '-1', '--format=%p']).split(' ').length;
    shot.about += ` On the server: “${lastSent(g, 'grover-b.git')}, with ${parents} parents.`;
  }),
];

// Part c: scripts/git-server.ts --github stands in for GitHub (its sign-in
// page, its API and its Git) as the user a-student, with three of their
// repositories; the app's Rust talks to it in GitHub's place
// (QUTEX_GITHUB). Its address is 127.0.0.1, so "Synced with 127.0.0.1".
async function gitCSetup(): Promise<GitA> {
  const tmp = mkdtempSync(join(tmpdir(), 'qutex-shoot-gh-'));
  const served = join(tmp, 'github');
  const home = join(tmp, 'app', 'home');
  mkdirSync(join(served, 'a-student'), { recursive: true });
  mkdirSync(join(home, 'Documents', 'grover'), { recursive: true });
  const repo = (name: string, isPrivate: boolean, files: Record<string, string>) => {
    const bare = join(served, 'a-student', `${name}.git`);
    gitSh(['init', '-q', '--bare', '-b', 'main', bare]);
    if (isPrivate) writeFileSync(join(bare, 'qutex-private'), '');
    const w = join(tmp, `seed-${name}`);
    gitSh(['clone', '-q', bare, w]);
    for (const [f, t] of Object.entries(files)) writeFileSync(join(w, f), t);
    gitSh(['add', '-A'], w);
    gitSh([...CO_AUTHOR, 'commit', '-q', '-m', 'Started'], w);
    gitSh(['push', '-q', 'origin', 'main'], w);
    rmSync(w, { recursive: true, force: true });
  };
  repo('homework-3', false, { 'homework.tex': '\\documentclass{article}\n\\begin{document}\nSample homework.\n\\end{document}\n' });
  repo('grover-search', true, { 'grover.tex': SMALL });
  repo('notes', false, { 'notes.tex': '\\documentclass{article}\n\\begin{document}\nSample notes.\n\\end{document}\n' });
  writeFileSync(join(home, 'Documents', 'grover', 'grover.tex'), SMALL);
  const gh = await new Promise<{ child: ChildProcess; port: string }>((resolve, reject) => {
    const child = spawn('node', [join(root, 'scripts', 'git-server.ts'), served, '0', 'a-student:unused', '--github'], { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout!.once('data', (b: Buffer) => {
      const m = /ready (\d+)/.exec(b.toString());
      if (m) resolve({ child, port: m[1] });
      else reject(new Error(b.toString()));
    });
    child.on('error', reject);
  });
  const base = `http://127.0.0.1:${gh.port}`;
  await devPost('git-test', { place: join(tmp, 'app'), fresh: true, github: base });
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:1421/');
  await page.waitForFunction(() => 'qutex' in window);
  return { page, context, tmp, served, home, url: () => base, servers: [gh.child] };
}
// The code the page shows, answered on the stand-in's GitHub page.
async function answerCode(g: GitA, where: Page, yes: boolean) {
  await where.waitForSelector('.git-code-text', { timeout: 15000 });
  const code = await where.locator('.git-code-text').innerText();
  await fetch(`${g.url('')}/login/device?code=${encodeURIComponent(code)}&answer=${yes ? 'yes' : 'no'}`);
}
const ghCard = (page: Page, title: string) => page.locator(`[role="dialog"][aria-label="${title}"]`);
const gitC: CompileShot[] = [
  gitAShot('open.png', 'Open from Git… on the home screen: under the link, Sign in with GitHub… to pick from your repositories. (Its GitHub buttons show only once QuTeX has his OAuth app’s Client ID; here a server on this Mac stands in for GitHub.)', async ({ page }) => {
    await fillRecent(page);
    await page.locator('.home-git > button').click();
    await page.locator('.home-git button:has-text("Sign in with GitHub…")').waitFor({ timeout: 10000 });
    await page.mouse.move(1400, 900);
  }),
  gitAShot('code.png', 'Sign in with GitHub… pressed: QuTeX asked GitHub for a code and opened GitHub’s page in the browser (not pictured); the card shows the code to type there, with Copy, and waits.', async ({ page }) => {
    await page.locator('.home-git button:has-text("Sign in with GitHub…")').click();
    await page.waitForSelector('.git-code-text', { timeout: 15000 });
    await page.mouse.move(1400, 900);
  }),
  gitAShot('denied.png', 'On GitHub’s page, the sign-in was refused (the stand-in was told “no”): the card says so, and Close goes back.', async (g) => {
    await answerCode(g, g.page, false);
    await ghCard(g.page, 'Sign in with GitHub').locator('.git-note.warn').waitFor({ timeout: 15000 });
  }),
  gitAShot('list.png', 'Signed in (Close, Sign in with GitHub… again, and “yes” on the stand-in’s page): the card lists a-student’s repositories (GitHub sends the one pushed to last first; the stand-in sends them by name), the private one tagged. ↓ picked grover-search, and the folder name follows it.', async (g) => {
    const { page } = g;
    await ghCard(page, 'Sign in with GitHub').locator('button:has-text("Close")').click();
    await page.locator('.home-git button:has-text("Sign in with GitHub…")').click();
    await answerCode(g, page, true);
    await page.waitForFunction(() => document.querySelectorAll('.git-repos [role="option"]').length === 3, null, { timeout: 15000 });
    await page.locator('.git-repos').focus();
    await page.keyboard.press('ArrowDown');
    await page.mouse.move(1400, 900);
  }),
  gitAShot('opened.png', 'Return: grover-search came into ~/Documents/grover-search and opened, synced. GitHub’s sign-in is its login; nothing was typed.', async ({ page }) => {
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.titlebar .docname-text')?.textContent === 'grover.tex', null, { timeout: 60000 });
    await page.waitForSelector('.b-title-view');
    await compiledNow(page).catch(() => undefined);
    await syncLineIs(page, 'Synced with 127.0.0.1 just now');
    await page.mouse.move(1400, 600);
  }),
  gitAShot('panel.png', 'Another copy of the sample page, in ~/Documents/grover and in no Git project: the Document panel’s Sync part offers Put on GitHub… and Sync with a Git address….', async (g) => {
    await openFromDisk(g.page, join(g.home, 'Documents', 'grover', 'grover.tex'));
    await g.page.locator('.titlebar .docname').click();
    await g.page.locator('.dp-sync button:has-text("Put on GitHub…")').waitFor({ timeout: 10000 });
    await g.page.locator('.dp-sync').scrollIntoViewIfNeeded();
    await g.page.mouse.move(1400, 600);
  }),
  gitAShot('put.png', 'Put on GitHub… pressed: the name comes from the file, Private is on, and the card says what it sends.', async ({ page }) => {
    await page.locator('.dp-sync button:has-text("Put on GitHub…")').click();
    await ghCard(page, 'Put on GitHub').waitFor();
    await page.mouse.move(1400, 600);
  }),
  gitAShot('put-name.png', 'A name GitHub wouldn’t take, typed: the card says why, and Put on GitHub waits.', async ({ page }) => {
    await ghCard(page, 'Put on GitHub').locator('input[type="text"]').fill('grover search');
  }),
  gitAShot('put-taken.png', 'A name a-student already has, with files in it: nothing is made, and the card says so.', async ({ page }) => {
    const put = ghCard(page, 'Put on GitHub');
    await put.locator('input[type="text"]').fill('notes');
    await put.locator('button:has-text("Put on GitHub")').click();
    await put.locator('.git-note.warn').waitFor({ timeout: 20000 });
  }),
  gitAShot('put-done.png', 'Named grover-draft: the private repository was made and the document synced with it; the panel says where it syncs. (The notice says GitHub, from the button; the status bar and the panel name the stand-in’s address, 127.0.0.1. On github.com both say GitHub.)', async (g, shot) => {
    const put = ghCard(g.page, 'Put on GitHub');
    await put.locator('input[type="text"]').fill('grover-draft');
    await put.locator('button:has-text("Put on GitHub")').click();
    await syncLineIs(g.page, 'Synced with 127.0.0.1 just now');
    await g.page.mouse.move(1400, 600);
    shot.about += ` On the stand-in: “${lastSent(g, join('a-student', 'grover-draft.git'))}.`;
  }),
  gitAShot(
    'settings.png',
    'Settings’ Sync pane, signed in: who, with Sign out; the history’s email is GitHub’s private noreply address, shown and not typed.',
    async ({ context }) => {
      const s = await context.newPage();
      await s.goto('http://localhost:1421/?window=settings&pane=sync');
      await s.waitForSelector('fieldset:has(legend:has-text("GitHub")) button:has-text("Sign out")');
      await s.setViewportSize({ width: 460, height: 400 });
      await fitSettings(s);
      return s;
    },
    460,
  ),
  gitAShot(
    'settings-out.png',
    'Sign out pressed: the sign-in is forgotten on this Mac, and Sign in with GitHub… is back. The email is the one typed, or Git’s own (grey).',
    async ({ context }) => {
      const s = context.pages().at(-1)!;
      await s.locator('button:has-text("Sign out")').click();
      await s.waitForSelector('button:has-text("Sign in with GitHub…")');
      await s.setViewportSize({ width: 460, height: 400 });
      await fitSettings(s);
      return s;
    },
    460,
  ),
];
// Sizes the Settings window to its Sync pane, grown until the pane doesn't scroll.
async function fitSettings(s: Page) {
  await s.waitForSelector('text=None yet. QuTeX asks'); // the logins, the pane's last part
  for (let i = 0; i < 5; i++) {
    const short = await s.evaluate(() => {
      const box = document.querySelector<HTMLElement>('.settings-pane')!;
      return box.scrollHeight - box.clientHeight;
    });
    if (short <= 0) return;
    await s.setViewportSize({ width: 460, height: s.viewportSize()!.height + short + 16 });
  }
}

// ---- Raw LaTeX and restyled headings shown as printed, round 2 (2026-12-17) ----
// The resume layout from his template (Sourabh Bajaj's, MIT), every entry a
// [slot]: no one's details.
const RESUME = readFileSync(new URL('./looks/raw/resume-layout.tex', import.meta.url), 'utf8');
const piecesShown = (page: Page, sel: string, n: number) =>
  page.waitForFunction(([s, k]) => [...document.querySelectorAll<HTMLImageElement>(s)].filter((i) => i.complete && i.naturalWidth > 0).length >= k, [sel, n] as const, { timeout: 20000 });
const printsShown = (page: Page, n: number) => piecesShown(page, '.raw-print img', n);
const openResume = async (page: Page) => {
  await openIn(page, '~/Documents/resume/resume.tex', RESUME);
  await printsShown(page, 7);
  await piecesShown(page, '.printed-pieces img', 6);
};
// Into the Education entry's LaTeX, a line added after Coursework.
const addToEducation = async (page: Page) => {
  await page.locator('.raw-print:not(.raw-quiet)').nth(1).click();
  await page.waitForSelector('.cm-focused');
  await page.keyboard.press('Meta+ArrowUp'); // from the LaTeX's start
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('\\resumeItem{Activities}{[Activities]}');
};
const raw: CompileShot[] = [
  {
    png: 'resume.png',
    about: 'On for every document now, with look B: each raw LaTeX block shows its piece of the PDF bare on the page. The section titles are printed too, because this layout restyles them (titlesec’s \\titleformat: small capitals with a rule under). The comment lines (%-----------EDUCATION) print nothing, so they show as a thin grey line of their text.',
    run: openResume,
  },
  {
    png: 'hover-heading.png',
    about: 'The pointer over the Education title: its edge shows, as over a raw block.',
    run: async (page) => {
      await openResume(page);
      await page.locator('.printed-heading').nth(0).hover();
    },
  },
  {
    png: 'heading-editing.png',
    about: 'A click on the Education title: the cursor goes into it and it shows its text to edit, as a heading does in QuTeX, with no number, as this document prints none. The other titles stay printed.',
    run: async (page) => {
      await openResume(page);
      await page.locator('.printed-heading').nth(0).click();
      await page.waitForFunction(() => document.querySelectorAll('.printed-heading').length === 5);
    },
  },
  {
    png: 'editing.png',
    about: 'A click on the Education entry shows its LaTeX, as before, with the cursor in it.',
    run: async (page) => {
      await openResume(page);
      await page.locator('.raw-print:not(.raw-quiet)').nth(1).click();
      await page.waitForSelector('.cm-focused');
    },
  },
  {
    png: 'after.png',
    about: 'A line typed into the Education entry (\\resumeItem{Activities}{[Activities]}), then Esc: once the compile is done, the entry shows its new piece with the Activities line. Esc leaves the block selected (its blue outline).',
    run: async (page) => {
      await openResume(page);
      await addToEducation(page);
      await page.keyboard.press('Escape');
      await compiledNow(page);
      await page.waitForFunction(() => document.querySelectorAll('.raw-print:not(.raw-quiet)').length === 7 && [...document.querySelectorAll<HTMLImageElement>('.raw-print img')].every((i) => i.complete && i.naturalWidth > 0), null, { timeout: 20000 });
    },
  },
  {
    png: 'error.png',
    about: 'A mistake typed into the Skills entry (\\oops): TeX stops there, so the block shows its LaTeX with the error. The other entries keep the pieces of the last PDF made without errors.',
    run: async (page) => {
      await openResume(page);
      await page.locator('.raw-print:not(.raw-quiet)').nth(6).click();
      await page.waitForSelector('.cm-focused');
      await page.keyboard.press('Meta+ArrowUp');
      await page.keyboard.type('\\oops ');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => (window as unknown as Required<DevHooks>).qutex.compiler().getStatus().errors.length > 0, null, { timeout: 20000 });
      await page.evaluate(() => [...document.querySelectorAll('.cm-content')].find((c) => c.textContent?.includes('\\oops'))?.scrollIntoView({ block: 'center' }));
    },
  },
  {
    png: 'panes.png',
    about: 'Panes: the printed pieces and titles beside the PDF they came from, at QuTeX’s text size. Where the column is narrower than a piece, its right side is past the column’s edge until scrolled to.',
    run: async (page) => {
      await openResume(page);
      await toPanes(page);
      await pdfDrawn(page);
      await printsShown(page, 7);
    },
  },
  {
    png: 'panes-scrolled.png',
    about: 'Panes, with the Education entry scrolled sideways to its right edge. The pieces stay at QuTeX’s text size; an entry wider than the column scrolls on its own, with the trackpad or the scroll bar macOS shows while scrolling.',
    run: async (page) => {
      await openResume(page);
      await toPanes(page);
      await pdfDrawn(page);
      await printsShown(page, 7);
      await page.locator('.raw-print:not(.raw-quiet)').nth(1).evaluate((d) => d.scrollTo({ left: d.scrollWidth }));
    },
  },
  {
    png: 'theorem.png',
    about: 'A raw block inside a theorem (sample content: a table in a theorem about Grover’s search) is shown as printed too. This document doesn’t restyle its headings, so its section title is QuTeX’s own, as before.',
    run: async (page) => {
      await openIn(page, '~/Documents/Papers/theorem.tex', readFileSync(new URL('./looks/raw/theorem.tex', import.meta.url), 'utf8'));
      await printsShown(page, 1);
    },
  },
  {
    png: 'mixed.png',
    about: 'A test file written by hand: paragraphs kept as LaTeX (\\noindent, \\verb) show as printed; the \\label line and the comments print nothing, so they show as thin grey lines.',
    run: async (page) => {
      await openIn(page, '~/Documents/Papers/hand-written.tex', fixture('hand-written.tex'));
      await printsShown(page, 3);
      await page.evaluate(() => document.querySelector('.raw-quiet')?.scrollIntoView({ block: 'start' }));
    },
  },
];

// ---- The bug pass (2026-12-17, his picks 2026-12-18) ------------------------
// The block menu's ⋯, adding at the end, where the cursor starts, and what the
// pass fixed that can be seen. Sample content.
const toEnd = (page: Page) => page.evaluate(() => document.querySelector('.add-end')?.scrollIntoView({ block: 'center' }));
const openGrover = async (page: Page) => {
  await openIn(page, '~/Documents/Papers/grover-sample.tex', fixture('grover-sample.tex'));
  await page.waitForSelector('.add-end');
};
const sampleTex = (body: string, preamble = '') =>
  `\\documentclass{article}\n\\usepackage{amsmath,amsthm}\n\\newtheorem{theorem}{Theorem}\n${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
const pass: CompileShot[] = [
  {
    png: 'end.png',
    about: 'The row under the last block, past a thin rule: the kinds used most, one click each, with More… for the rest (the insert list). Each puts the new block at the end of the document.',
    run: async (page) => {
      await openGrover(page);
      await toEnd(page);
    },
  },
  {
    png: 'tag.png',
    caret: true,
    about: 'A click on an equation opens it with the cursor at its start. Its tag in the left margin has a ⋯ button, under the pointer here, which opens macOS’s own menu: Delete Block, Duplicate, Move Up, Move Down, Copy LaTeX. A right-click on any block opens the same menu.',
    run: async (page) => {
      await openGrover(page);
      const eq = page.locator('.ProseMirror > .block[data-kind^="Equation"]').first();
      await eq.scrollIntoViewIfNeeded();
      await eq.click();
      await page.waitForSelector('.block-tag');
      await page.locator('.block-tag button').hover();
    },
  },
  {
    png: 'cursor.png',
    caret: true,
    about: 'A click low in a printed raw block: its LaTeX shows with the cursor at the very start, whatever line was clicked.',
    run: async (page) => {
      await openResume(page);
      const piece = page.locator('.raw-print:not(.raw-quiet) img').nth(1);
      const b = (await piece.boundingBox())!;
      await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.85);
      await page.waitForSelector('.cm-focused');
    },
  },
  {
    png: 'bars.png',
    about: 'Panes: the printed pieces are wider than the pane, so the whole column scrolls sideways, with one bar at its foot that stays.',
    run: async (page) => {
      await openResume(page);
      await page.getByRole('radio', { name: 'Panes' }).click();
      await page.waitForFunction(() => ((e) => e.scrollWidth > e.clientWidth)(document.querySelector('.editor-scroll')!));
    },
  },
  {
    png: 'bars-right.png',
    about: 'The same column scrolled to its right end: the dates and places, lined up as on the PDF.',
    run: async (page) => {
      await openResume(page);
      await page.getByRole('radio', { name: 'Panes' }).click();
      await page.waitForFunction(() => ((e) => e.scrollWidth > e.clientWidth)(document.querySelector('.editor-scroll')!));
      await page.locator('.editor-scroll').evaluate((e) => void (e.scrollLeft = e.scrollWidth));
    },
  },
  {
    png: 'narrow.png',
    width: 735,
    about: 'A window 735 wide: there is no margin for the tag, so it sits on the outline’s top edge with its ⋯.',
    run: async (page) => {
      await openGrover(page);
      const eq = page.locator('.ProseMirror > .block[data-kind^="Equation"]').first();
      await eq.scrollIntoViewIfNeeded();
      await eq.click();
      await page.waitForSelector('.block-tag');
    },
  },
  {
    png: 'theorem-outline.png',
    about: 'A theorem that starts with an equation keeps its heading on a line of its own, as TeX prints it, and a proof made of raw LaTeX shows its heading and end mark once. The outline draws the math in a heading.',
    run: async (page) => {
      await openIn(
        page,
        '~/Documents/Papers/theorem-sample.tex',
        sampleTex(
          '\\section{The state $|\\psi\\rangle$}\n\nSample content.\n\n\\begin{theorem}\n\\begin{equation}\nU_f|x\\rangle = (-1)^{f(x)}|x\\rangle\n\\end{equation}\n\\end{theorem}\n\n\\begin{proof}\n\\begin{center}\nSample proof set as raw \\textsc{LaTeX}.\n\\end{center}\n\\end{proof}\n\n\\section{Gates that keep $\\langle\\psi|\\psi\\rangle$}\n\nSample content.',
        ),
      );
      await page.waitForSelector('.raw-print', { timeout: 15000 });
    },
  },
  {
    png: 'appendix.png',
    about: 'Sections after \\appendix are lettered as TeX numbers them (sample content).',
    run: async (page) => {
      await openIn(
        page,
        '~/Documents/Papers/appendix-sample.tex',
        sampleTex('\\section{Main part}\n\nSee Appendix~\\ref{sec:extra} and Section~\\ref{sec:more}.\n\n\\appendix\n\n\\section{Extra steps}\\label{sec:extra}\n\nSample content.\n\n\\subsection{More steps}\\label{sec:more}\n\nSample content.\n\n\\section{Gate counts}\n\nSample content.'),
      );
    },
  },
  {
    png: 'preamble-error.png',
    about: 'An error in the preamble, picked from the toolbar’s list: the Document panel opens at that line with TeX’s message under it.',
    run: async (page) => {
      await openIn(page, '~/Documents/Papers/error-sample.tex', sampleTex('\\section{Sample}\n\nSample content.', '\\newcomand{\\kk}{k}\n'));
      await page.waitForSelector('button.compile-state', { timeout: 15000 });
      await page.locator('button.compile-state').click();
      await page.locator('.error-item').first().click();
      await page.waitForSelector('.doc-panel');
    },
  },
  {
    png: 'home.png',
    about: 'The template tiles say Today’s date, where they showed the day their pictures were made.',
    run: async (page) => {
      await page.waitForSelector('.home .tpl-canvas canvas[data-rendered="yes"]', { timeout: 10000 });
    },
  },
];

// ---- v0.5 step 7: LaTeX kept in a line of text ----

const OTHERS = readFileSync(new URL('../tests/fixtures/others.tex', import.meta.url), 'utf8').replace('draws first.', 'draws first. \\oops{x} is a command QuTeX doesn’t know.');
// \\oops is defined out of the reader's sight, so TeX takes it.
const OTHERS_TEX = OTHERS.replace('\\begin{document}', '\\expandafter\\def\\csname oops\\endcsname#1{#1}\n\\begin{document}');
const openOthers = async (page: Page) => {
  await openIn(page, '~/Documents/grover/others.tex', OTHERS_TEX);
  await page.waitForSelector('.tex-piece');
};
const pieceOf = (page: Page, text: string) => page.locator('.tex-piece', { hasText: text }).first();
const pieces: CompileShot[] = [
  {
    png: 'pieces.png',
    about: 'What QuTeX can draw reads as the text around it (35 ns, Grover in small capitals, bold by {\\bf}, the file’s own \\todo). A comment, which prints nothing, is a small grey tag with its words. A command it can’t draw shows its LaTeX.',
    run: openOthers,
  },
  {
    png: 'pieces-open.png',
    about: 'A click on 35 ns opens its LaTeX in the line. ↩, Esc or a click elsewhere closes it.',
    run: async (page) => {
      await openOthers(page);
      await pieceOf(page, '35').click();
      await page.waitForSelector('.tex-piece .tex-input');
    },
  },
  {
    png: 'pieces-hover.png',
    about: 'The pointer over 35 ns: a light tint says it opens.',
    run: async (page) => {
      await openOthers(page);
      await pieceOf(page, '35').hover();
    },
  },
];

const compileShots = only === 'pieces' ? pieces : only === 'pass' ? pass : only === 'raw' ? raw : only === 'git' ? git : only === 'git-a' ? gitA : only === 'git-b' ? gitB : only === 'git-c' ? gitC : only === 'python' ? pyShots : only === 'python-update' ? pyUpdate : only === 'tables' ? tables : only === 'around' ? around : only === 'sync' ? sync : only === 'theorems' ? theorems : only === 'compiling' ? compiling : only === 'home' ? home : only === 'circuits' ? circuits : only === 'editor' ? editor : only === 'notices' ? notices : only === 'reach' ? reach : only === 'colour' ? colour : only === 'notation' ? notation : only === 'narrow' ? narrow : only === 'histogram' ? histogram : only === 'image' ? image : only === 'bloch' ? bloch : only === 'cite' ? cite : only === 'popup' ? popup : only === 'tectonic' ? tectonic : only === 'templates' ? templates : only === 'rowmenu' ? rowMenu : only === 'settings-tabs' ? settingsTabs : only === 'revtex-heads' ? revtexHeads : [];

const server = await createServer({ root, logLevel: 'error', server: { port: 1421, strictPort: true } });
const devPost = (route: string, body: object) =>
  fetch(`http://localhost:1421/__qutex/${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((res) => res.text());
const pyNow = async () => JSON.parse(await devPost('python-status', { again: false })) as { own: { state: string; outdated: boolean } };
const until = async (test: () => Promise<boolean>, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end && !(await test()); ) await new Promise((r) => setTimeout(r, 250));
};
// The dev server's Python as a shot needs it (CompileShot.py).
async function pySetup(py: PyState) {
  await devPost('own-python-stop', {});
  await until(async () => !['downloading', 'setting-up'].includes((await pyNow()).own.state), 120000); // Remove waits for it
  await devPost('own-python-test', { fresh: py.own === 'absent', offline: false, slow: false });
  const was = (await pyNow()).own;
  if (py.own === 'ready' && (was.state !== 'ready' || was.outdated)) {
    await devPost('own-python-download', {});
    await until(async () => ['ready', 'failed'].includes((await pyNow()).own.state), 300000);
  }
  await devPost('own-python-test', { offline: !!py.offline, slow: !!py.slow, older: !!py.older, started: !!py.started });
  await devPost('python-off', { on: !!py.off });
  await devPost('python-choice', { choice: py.choice ?? 'auto' });
}
const texTest = (r: object) =>
  fetch('http://localhost:1421/__qutex/tex-test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) }).then((res) => {
    if (!res.ok) throw new Error(`tex-test: HTTP ${res.status}`);
  });
await server.listen();
const browser = await webkit.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto('http://localhost:1421/');
  await page.waitForFunction(() => 'qutex' in window);
  for (const s of shots) {
    await inPage(page, (q) => {
      q.setAutosave(true);
      q.fake.failing.clear();
      q.fake.unreadable.clear();
    }, null);
    if (s.file) {
      const text = readFileSync(s.path ?? new URL(`../tests/fixtures/${s.file}`, import.meta.url), 'utf8');
      await page.evaluate(([name, t]) => (window as unknown as Required<DevHooks>).showTex(name, t), [s.file, text]);
    } else await inPage(page, (q) => q.showSample(), null);
    await page.waitForTimeout(400);
    await page.evaluate((where) => {
      const el = document.querySelector('.editor-scroll')!;
      el.scrollTop = where === 'bottom' ? el.scrollHeight : 0;
    }, s.scroll ?? 'top');
    await page.evaluate(() => document.fonts.ready);
    if (s.act) await s.act(page);
    await page.waitForTimeout(200);
    await page.screenshot({ path: out + s.png });
    console.log('wrote', out + s.png);
  }
  await page.close();
  for (const s of compileShots) {
    const context = await browser.newContext({ viewport: { width: s.width ?? 1470, height: s.height ?? 956 }, deviceScaleFactor: 2 });
    const p = await context.newPage();
    p.on('pageerror', (e) => console.error('page error:', e.message));
    if (s.png === 'no-tex.png') await p.route(/\/__qutex\/info/, (r) => r.fulfill({ json: { found: false, distribution: null, engine: null, ready: false, installed: null, choice: 'installed' } }));
    if (s.info) await p.route(/\/__qutex\/info/, (r) => r.fulfill({ json: s.info }));
    if (s.py) await pySetup(s.py);
    if (s.tex) {
      const { choice, ...test } = s.tex;
      if (choice) await context.addInitScript((c) => localStorage.setItem('qutex-tex', c), choice);
      await texTest(test);
    }
    await p.goto(`http://localhost:1421/${s.url ?? ''}`);
    await p.waitForFunction(() => 'qutex' in window || document.querySelector('.settings-window'));
    await p.evaluate(() => document.fonts.ready);
    const shot = (await s.run(p)) ?? p;
    await p.waitForTimeout(200);
    await shot.screenshot({ path: out + s.png, ...(s.caret && { caret: 'initial' as const, animations: 'disabled' as const }) });
    console.log('wrote', out + s.png);
    await context.close();
  }
  if (compileShots.some((s) => s.tex)) await texTest({});
  if (compileShots.some((s) => s.py)) await pySetup({ own: 'absent' });
} finally {
  if (gitASetUp) await gitAEnd();
  await browser.close();
  await server.close();
  if (imageWork) rmSync(imageWork, { recursive: true, force: true });
}

// Pictures of the real window, taken by hand with screencapture (HANDOFF.md).
const real = [
  { png: 'real-window.png', about: 'The real app window (Tauri, macOS), taken with screencapture: a file named on the command line, opened.' },
  { png: 'real-reloaded.png', about: 'The real app, two seconds after its file was changed from outside (a heading renamed, saved the way VS Code saves): reloaded.' },
  { png: 'real-restore-dialog.png', about: 'The real app at start, with a recovery copy left from before: macOS’s dialog offers the changes back.' },
  { png: 'real-page.png', about: 'The real app (Tauri, macOS), taken with screencapture: a file compiled by the installed TeX, in Page.' },
  { png: 'real-pdf-window.png', about: 'The real app: Open PDF, the PDF in its own window beside the main one.' },
  { png: 'real-panes.png', about: 'The real app in Three panes, with an error typed into a block.' },
  { png: 'real-home.png', about: 'The real app (Tauri, macOS) as it starts with no file named: the home screen, with Recent from its settings file.' },
  { png: 'real-circuits.png', about: 'The real app (Tauri, macOS) on a copy of the circuits test file: each circuit’s picture compiled on its own by the installed TeX through the Rust back end (compile_circuit) and drawn by pdf.js.' },
  { png: 'real-reach.png', about: 'The real app (Tauri, macOS): Home at the left of the title bar, by the window’s buttons; its file moved away from outside, so Save shows at the right; √ (inline math) beside Bold and Italic, greyed while the title block is selected.' },
  { png: 'real-notices.png', about: 'The real app (Tauri, macOS): its file moved away from outside. The problem pops up as a red card at the bottom right; the status bar says it in a few red words.' },
  { png: 'real-reloaded-note.png', about: 'The real app: the file put back and changed from outside. The problem leaves by itself, the file is reloaded ("any two"), and a note says so.' },
  { png: 'real-editor.png', about: 'The real app (Tauri, macOS), driven by script once VS Code had Accessibility permission: the Bell pair opened with a double click on its picture, → → → H X typed, then CNOT dragged from the list onto the bottom wire (its control there, its target above). The figure above was compiled again by the installed TeX.' },
  { png: 'real-new.png', about: 'The real app: Circuit in the toolbar opens the editor on the new figure, the keys in its grid; H, C and M typed make the usual Bell pair.' },
  { png: 'real-colour.png', about: 'The real app (Tauri, macOS): the title bar in the icon’s blue around the window’s own buttons, and the outline’s dots for equations (violet) and the figure (blue).' },
  { png: 'real-menu.png', about: 'The real app (Tauri, macOS), driven by script with real keys and clicks: “ The state |psi> and <phi| and <a|b>.” typed into the first paragraph, and “+|Phi->” into the equation (one click opened it). The |ψ⟩ menu opened with a click, the caret still in “End here.”; |+⟩ picked next went in as a new equation under it.' },
  { png: 'real-menu-alone.png', about: 'The real app after “Put in the symbol alone” was ticked in its Settings window: the menu’s foot says so. |Ψ⁻⟩ picked here went into the sentence as $\\ket{\\Psi^-}$.' },
  { png: 'real-settings.png', about: 'The real Settings window. Asked for 460 high, macOS 27 counted the title bar in it and cut the new setting’s last line off; the page now grows its window to fit.' },
  { png: 'real-900.png', about: 'The real window made 900 wide: the toolbar’s second step, the buttons on the right as icons and the file name cut short. (The page itself runs past the window’s edge at this width, as before this step.)' },
  { png: 'real-735.png', about: 'The real app (Tauri, macOS) on a copy of the sample, its window made 735 wide by script: the text and insert buttons in a second row under the band, the file name whole, and the page narrowed to fit at the same type size, equation (1) inside it.' },
  { png: 'real-735-panes.png', about: 'The same window after a click on Panes: Three panes under 1000 wide starts with the sidebar hidden, so the column keeps room to read; the sidebar button brings it back.' },
  { png: 'real-1280-panes.png', about: 'The same window made 1280 wide again: the sidebar it hid comes back by itself, and the toolbar is back in one row.' },
  { png: 'real-punct-750.png', about: 'The real app (Tauri, macOS) on a copy of punct.png’s text, its window made 750 wide by script, a width where Playwright’s WebKit hangs the “!” after |11⟩ (746 to 755): the real window does the same, the “!” beside |11⟩ at the end of the third line.' },
  { png: 'real-open.png', about: 'The real app (Tauri, macOS; release build, scratch home) on a copy of the image figures test file, Figure 3 clicked in the outline: the PNG (Figure 2) and the JPG (Figure 3) read by the Rust back end (read_image) and drawn from blob: addresses under the app’s own policy; Figure 1, the PDF, by pdf.js. Compiled in the file’s folder: PDF up to date.' },
  { png: 'real-picked.png', about: 'The real app: Figure in the toolbar opened macOS’s Open dialog; “Plot One.png” typed in with ⌘⇧G and opened. Copied into figures/ as plot-one.png (the same bytes), put in after the selected Figure 3 at 80%, the cursor in its caption; autosaved into the file.' },
  { png: 'real-pasted.png', about: 'The real app: a PNG put on the pasteboard and ⌘V pressed with the cursor in Figure 4’s caption: saved as figures/pasted-1.png (the same bytes) and put in as Figure 5. One ⌘Z took it out of the file again; the file stayed in figures/.' },
  { png: 'real-forward.png', about: 'The real app: Figure 4 replaced with a HEIC through Replace… (made into figures/photo.png by sips in the Rust back end); then that file rotated from outside while the app was behind. Brought forward, the window read it again and drew it turned.' },
  { png: 'real-drop-line.png', about: 'The real app: “Plot One.png” dragged from a Finder window and held over the page: the blue line under the first paragraph. Let go, the figure went there (before Figure 1). The first try put it at the cursor instead: Tauri’s drop position on macOS is in points, not pixels as it says, and was halved; fixed here.' },
  { png: 'real-numbers.png', about: 'The real app after his answers: an image pasted twice. The first, with a caption typed, is Figure 1; the second has no caption yet, so no number, as in LaTeX (the Outline says “Image, no caption”). The same image again used the file already there: “Used the existing figures/pasted-1.png”.' },
  { png: 'real-no-python.png', about: 'The real app (Tauri, macOS; release build, scratch home, so it finds no Python) on a copy of the sample with two Bloch spheres: each sphere’s place says Python with Qiskit draws it, with Choose Python… and How to install Qiskit. Its figure file isn’t there yet, so LaTeX says so under the block.' },
  { png: 'real-wrong-pick.png', about: 'The real app: Choose Python… with python3.10-config picked by mistake in the Open dialog. Refused in plain words. (Since then the path is shown from ~ when it is in the home folder, as the WebKit check sees.)' },
  { png: 'real-drawn.png', about: 'The real app: python3.10 picked next. Both spheres drawn by Qiskit (plot_bloch_vector) in the user’s own Python, their files read back with the vectors in their Subject; the document compiled again at once: PDF up to date. The refusal from before stayed: it now goes when a pick works (checked in WebKit).' },
  { png: 'real-qiskit-run.png', about: 'The real app: Circuit’s chevron, From Qiskit code…, a Bell pair typed in and Run. The circuit, written as OpenQASM 2 by Qiskit, went in where the cursor was (in the Title) as fig:bell, named from its variable, with no caption.' },
  { png: 'real-paste-ask.png', about: 'The real app: Qiskit code put on the pasteboard and ⌘V pressed with the cursor at the end of the first paragraph: QuTeX asks first, Run or Paste as text.' },
  { png: 'real-paste-run.png', about: 'The real app: Run picked. The code’s circuit (duo: H, then CZ) went in under the paragraph as fig:duo. The pasteboard held the same text afterwards.' },
  { png: 'real-python-settings.png', about: 'The real Settings window (620 high now): the Python group says which Qiskit and Python are used, picked here, with Choose Python… and Use the one QuTeX finds. The path is in full since the scratch home holds no Python.' },
  { png: 'real-chips.png', about: 'The real app (Tauri, macOS; release build, scratch home) on a copy of citations.tex and its .bib in a scratch folder, its window 1280 wide: after the first compile each cite shows what BibTeX numbered it, [3], and [1, 2] for two keys, and the References block lists what the PDF prints. At this width the buttons on the right show their icons only, from the start.' },
  { png: 'real-picker.png', about: 'The real app: “ Also [@kay” typed with real keys at the end of the last paragraph. The picker sits inside the window (in the first try, before the fix, it ran past the right edge), and the toolbar keeps its step while the PDF is out of date (before the fix, the buttons on the right lost their words here for good).' },
  { png: 'real-cited.png', about: 'The real app: ↩ wrote \\cite{kay2018} into the file (saved automatically) and, once compiled, the chip is [4]. The toolbar is as it was before typing.' },
  { png: 'real-import.png', about: 'The real app (first try): the block’s double click opened the References panel; Import .bib… through macOS’s Open dialog (⌘⇧G to the folder) picked more.bib. shor1997 went into citations.bib on disk, not cited yet; nielsen2010 was already there and was left out, as the notice says.' },
  { png: 'real-unsrt.png', about: 'The real app (first try): Style unsrt. The file’s \\bibliographystyle line changed, and after the compile the cites, the list and the panel go in the order first cited. (The blue circle over “drawn” is macOS’s own Writing Tools button, a small window of its own, not the page.)' },
  { png: 'real-two-files.png', about: 'His answers of 2026-12-07 in the real app (release build, scratch home, window 1280 wide) on a copy of cite-notes.tex with citations.bib and natbib.bib beside it: after the first compile the notes are in the chips as the PDF prints them, [1, p. 212] and [2, 3, Thm. 3], each \\nocite is a quiet dashed tag, and the list has the references of both files.' },
  { png: 'real-key-taken.png', about: 'The real app: the block’s double click opened the panel, grover1996 opened, and its key changed to grover96 with real keys. natbib.bib already has grover96, so nothing is written and the document is left alone: “Not saved: grover96 is already a key in natbib.bib.”' },
  { png: 'real-rename.png', about: 'The real app, rebuilt after the fix below, on a fresh copy: the key typed as grover96x. citations.bib is written, the cite in the text follows (\\cite[p.~212]{grover96x} on disk), the note says “Renamed grover1996 to grover96x in 1 cite”, and after the compile the chip is [1, p. 212] again. In the first try the compile the write started ran before the cites were renamed, so for a moment the other numbers moved up and Grover dropped out of the list; the rename now goes in before that compile (test:cite checks what each compile is sent).' },
  { png: 'real-natbib.png', about: 'The real app on a natbib document (plainnat): each \\citet and \\citep as the PDF prints it, Grover [1996], [Grover, 1997], [see Bennett et al., 1997, Thm. 3], [Grover, 1996, 1997], [Nielsen and Chuang, 2010, ch. 6]; the PDF’s own text, read by PDFKit, has the same words. The list goes by author, without numbers.' },
  { png: 'real-natbib-panel.png', about: 'The same, with the panel opened by the block’s double click: the rows have no numbers in author-year style, and the Style menu keeps plainnat beside plain and unsrt. (The blue circle in the text is macOS’s Writing Tools button again.)' },
  { png: 'real-writing-tools-before.png', about: 'The Writing Tools button, before (v0.4 step 1): the real app (release build, scratch home) built without the new code, on a copy of citations.tex. A double click on the third reference selected the References block and opened the panel; macOS put its Writing Tools button (the blue circle, a 53×48 window of the app’s own) at the left of the second paragraph.' },
  { png: 'real-writing-tools-after.png', about: 'After: the same build with the new code (a selected block leaves a caret inside itself, not text selected), the same double click. The block is selected and the panel open, and no Writing Tools window appears: the app has one window, in three tries (the third, the second and the fifth reference, 3 s each).' },
  { png: 'real-first-fetch.png', about: 'The real app (Tauri, macOS; release build, 65.9 MiB, scratch home with QuTeX’s own TeX picked in its settings file) on a copy of the sample, seconds after it opened: Tectonic, inside the app, getting its TeX files. At the window’s 1280 width the buttons on the right show icons only (the spinner’s tooltip said “Getting TeX files…”, the words before his pick of “Downloading…”); the note at the bottom right says why.' },
  { png: 'real-first-done.png', about: 'The same window 17 s after it opened: the first PDF made, put beside the .tex, the note gone. The status bar: XeLaTeX, Tectonic 0.17.0, last compile 17 s, 2 pages. The circuit block’s picture was made by Tectonic too. Its cache: 47 MB.' },
  { png: 'real-small.png', about: 'The smaller download (release build without Tectonic, 14.4 MiB; scratch home whose settings file still picks QuTeX’s own TeX, as if from the larger copy): it compiles with the installed TeX instead. The status bar says pdfLaTeX, TeX Live 2026; no Tectonic cache is made.' },
  { png: 'real-ask.png', about: 'v0.5 step 5 in the real app (release build, scratch home, so none of his Python is found), on a copy of bloch.tex without its figures folder: each sphere’s place offers QuTeX’s own Python.' },
  { png: 'real-downloading.png', about: 'Download Python pressed (through Accessibility): 3 s later, the real download from GitHub and PyPI under way, every sphere’s place showing it.' },
  { png: 'real-setting-up.png', about: 'Two seconds after it was unpacked: the setup run, once. It was ready 18 s after the click, 233 MB on disk, and Python had compiled 669 files of Qiskit’s.' },
  { png: 'real-drawn.png', about: 'Then both spheres drawn by QuTeX’s own Python (figures/bloch.pdf and bloch-bell.pdf, each saying its vector), the document compiled again with no errors.' },
  { png: 'real-settings-ready.png', about: 'The real Settings window at its Python pane: Automatic uses QuTeX’s own here, downloaded, 233 MB, with Remove.' },
  { png: 'real-settings-removed.png', about: 'After Remove: its folder gone from the app’s data folder (only settings.json left), Download now offered; the window grew to fit. The spheres stay, as their PDFs are in the document’s folder.' },
  { png: 'real-settings-downloading.png', about: 'Download now, about 2 s in (17 MB), just before Stop. After Stop: no folder left behind, no curl running, Download now again.' },
  { png: 'real-update-setting-up.png', about: 'Its update in the real app (release build, scratch home; 2026-12-10): QuTeX’s own Python downloaded with Download now, QuTeX quit, its record changed by hand to an older list (Qiskit 2.5.0), QuTeX started again. A second after the start the update was downloading by itself; Settings, opened by its button, caught it setting up.' },
  { png: 'real-updated.png', about: 'Seconds later: Qiskit 2.6.3, made from this QuTeX’s list, the one before gone from the data folder. A start after that downloaded nothing.' },
  { png: 'real-01-home.png', about: 'v0.5 step 6, part a, in the real app (release build, scratch home, its logins in a keychain file of its own, never his login keychain; 2026-12-15): the home screen, Open from Git… beside Open….' },
  { png: 'real-02-open.png', about: 'Open from Git… clicked and the address of a Git server on this Mac (scripts/git-server.ts, which asks for a login) typed with real keys: the card names the server and offers ~/Documents/grover.' },
  { png: 'real-03-login.png', about: 'Open pressed: the server asked who we are, so the login card came up, the caret in User name.' },
  { png: 'real-04-refused.png', about: 'student and a wrong password typed, ↩ pressed: the server refused it. The user name stays, the caret goes to the password.' },
  { png: 'real-05-opened.png', about: 'The right password: the project came down into ~/Documents/grover and grover.tex opened and compiled. The status bar has Sync and says it is synced. (The compile left grover.pdf in the folder; Sync leaves it out, as the Rust tests check.)' },
  { png: 'real-06-changed.png', about: 'A sentence typed at the end of the abstract with real keys, saved automatically: the status bar says the change isn’t on the server yet.' },
  { png: 'real-07-synced.png', about: 'Sync in the status bar clicked: the notice says the change is sent. On the server: one new commit, “Changed the abstract”, by A. Student (the name in Settings), grover.tex only. The kept login was used; nothing asked again.' },
  { png: 'real-08-file-menu.png', about: 'macOS’s own File menu (dark, as his Mac is): Sync under Compile. Another sentence typed, then File > Sync clicked: a second commit on the server.', width: 334 },
  { png: 'real-09-settings-sync.png', about: 'The real Settings window at its Sync pane: the name and email from the settings file, and the login kept in the keychain file for 127.0.0.1, with Forget.', width: 460 },
  { png: 'real-10-forgot.png', about: 'Forget clicked: the item is gone from the keychain file (security dump-keychain finds none), and the pane says so. His own keychain list was the same before and after.', width: 460 },
  { png: 'real-11-file-menu.png', about: 'After his try, a second run (2026-12-15, the same kind of scratch home): macOS’s File menu has Open from Git… under Open….', width: 343 },
  { png: 'real-12-first-sync.png', about: 'A Git project cloned with Git on the command line, never synced by QuTeX, its grover.tex opened from Recent. Sync pressed: macOS’s own dialog asks once, naming the address. Cancel sent nothing (the server had no new commit).' },
  { png: 'real-13-login.png', about: 'A sentence typed, Sync pressed again and Sync picked in the dialog: the server asked who we are, so the login card came up in the Document panel.' },
  { png: 'real-14-synced.png', about: 'The right password: the change is sent (on the server, a new commit “Changed the abstract” by A. Student). Pressed again later, Sync asked nothing.' },
  { png: 'real-15-home-here.png', about: 'Open PDF, then Home at the left of the title bar: this window shows the home screen and the PDF window closes (its place kept in the settings file). No new window.' },
  { png: 'real-16-menu-card.png', about: 'grover.tex opened again from Recent in that window, then File > Open from Git…: with no home window open, the menu opens one with the card up and the caret in the link.' },
  { png: 'real-1-opened.png', about: 'v0.5 step 6, part b, in the real app (release build, scratch home, its logins in a keychain file of its own; 2026-12-15), against a Git server on this Mac: the sample project, where a co-author changed the preamble, two paragraphs, equation (2), the reference and the picture and pushed, and this side changed the same and saved. Sample changes.' },
  { png: 'real-2-clash.png', about: 'Sync pressed and the login typed into the card: the merge waits. The first paragraph keeps this side in place, outlined, with the co-author’s under it; the notice and the status bar say what waits. The notice covers the box’s buttons here (open question).' },
  { png: 'real-3-reopened.png', about: 'QuTeX quit and started again on the file (a new build, with Show it going in reading order): what was left to pick is shown again from Git’s merge state and the record of picks.' },
  { png: 'real-4-picked-one.png', about: 'Keep 127.0.0.1’s pressed under the paragraph: their text in place, the outline gone, the count in the status bar one less.' },
  { png: 'real-5-panel.png', about: 'The file name opens the Document panel: its Sync part lists every pick, 6 of 7 left. The picture, the preamble, equation (2), the paragraph deleted there, the paragraphs added at the same spot and the reference were then picked from here.' },
  { png: 'real-6-all-picked.png', about: 'Every version picked: the status bar says Picked: Sync sends the result, and the preamble has their \\usepackage{physics} before this side’s \\usepackage{amssymb} (Keep both).' },
  { png: 'real-7-sent.png', about: 'Sync pressed (and the login typed again, as this build started with a new keychain file): the merge is sent. On the server, main is the merge with both sides as parents, every pick in its files, and it compiles with latexmk.' },
  { png: 'real-8-next.png', about: 'Round 2, a signed build (npm run build:app) on the same trial project, opened with both clashes waiting: the status bar’s “Pick a version…” pressed twice. The first press brought the paragraph to the top of the page area, the second (here) the equation.' },
  { png: 'real-9-notice.png', about: 'Round 2: after those picks were sent, a second clash, a paragraph changed on both sides, with its note covering the Keep buttons.' },
  { png: 'real-10-shown.png', about: 'Show it pressed in that note: the paragraph comes to the top of the page area and the note goes, so its buttons are clear.' },
  { png: 'real-c-code.png', about: 'v0.5 step 6, part c, in the real app (a signed build, npm run build:app, copied to a scratch folder; scratch home, its logins in a keychain file of its own; 2026-12-17), with the server on this Mac standing in for GitHub (QUTEX_GITHUB): Open from Git…, then Sign in with GitHub…. The code came through Tauri’s channel. No browser opened: QuTeX opens only https pages, and the stand-in is http.' },
  { png: 'real-c-list.png', about: '“yes” on the stand-in’s page (curl): signed in, the card lists a-student’s two repositories, the private one tagged.' },
  { png: 'real-c-opened.png', about: 'A double click on grover-search: the private repository came into ~/Documents/grover-search with the sign-in as its login, and opened, synced. No Keychain dialog.' },
  { png: 'paper-before.png', about: 'A public arXiv paper (2612.13470v1, on this Mac only) as QuTeX read it before this step: 74 of its 94 blocks raw LaTeX, each shown as a piece of the PDF, not text to edit.' },
  { png: 'paper-after.png', about: 'The same place now (look A): 8 of 94 blocks raw. The text, headings and figures are blocks to edit.' },
  { png: 'real-dots-menu.png', about: 'The real app (a signed build, scratch home, 2026-12-18): a printed raw block clicked, then the ⋯ on its tag, which opens macOS’s own menu.' },
  { png: 'real-right-click.png', about: 'The same menu from a right-click on the block. Delete Block took it out of the file, and ⌘Z put the file back byte for byte.' },
].filter((r) => existsSync(out + r.png));
const figures = [...real, ...compileShots, ...shots]
  .map((s) => `<figure style="width:${'width' in s && s.width ? s.width : 1470}px"><img src="${s.png}" alt=""><figcaption><b>${s.png}</b>: ${s.about.replace(/</g, '&lt;')}</figcaption></figure>`)
  .join('\n');
writeFileSync(
  out + 'index.html',
  `<!doctype html><meta charset="utf-8"><title>${folder}</title>
<style>body{font:14px/1.5 -apple-system,sans-serif;margin:24px;color:#18181b}img{width:100%;border:1px solid #d4d4d8}figure{display:inline-block;vertical-align:top;max-width:100%;margin:0 24px 32px 0}</style>
<h1>${folder}</h1>
<p>Playwright's WebKit at 1470&times;956 unless the caption says otherwise; each picture is shown at its own size. Sample content, except his-paper.png.</p>
${figures}
`,
);
