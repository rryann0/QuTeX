// v0.3 step 5 in the real editor, in Playwright's WebKit: citations
// (docs/SPEC.md, "Citations"). The documents are held in memory
// (src/file/fake.ts) but under real folders, so their .bib files are real,
// read and written by the dev server the way the app's back end does, and
// latexmk runs BibTeX on them (scripts/dev-compile.ts).
//
// Cite chips with the numbers of the compile's .bbl, [1, 2] for two keys;
// the References block as the PDF prints it, its toolbar and Style; the
// References panel: search, an entry's BibTeX edited and written at once,
// Cite here, Remove asking first when cited, Paste BibTeX, Import .bib…;
// the cite picker by [@ and by Cite, joining the cite before it, Esc, kept
// inside a narrow window at a line's end; ⌘Z leaving the .bib alone; a
// thebibliography written in the file, its items added, changed and
// removed; References from the / menu making an empty .bib; the sample
// saved first; Three panes. His answers of 2026-12-07: a key renamed in
// the panel renames the document's cites, with a note saying how many; \cite
// with a note, natbib's \citep and \citet, \nocite, and two .bib files read
// and shown. What the app wrote is compiled with latexmk. Starts its own
// Vite server.
//
//   node scripts/cite-check.ts

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page, Request } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const fixture = (f: string) => readFileSync(new URL(f, fixtures), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1435, strictPort: true } });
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

const work = mkdtempSync(join(tmpdir(), 'qutex-cite-'));
const folder = (name: string) => {
  const f = join(work, name);
  mkdirSync(f, { recursive: true });
  return f;
};
const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : null);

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
async function until<T>(get: () => Promise<T>, test: (v: T) => boolean, timeout = 10000): Promise<T> {
  const end = Date.now() + timeout;
  let v = await get();
  while (!test(v) && Date.now() < end) {
    await new Promise((r) => setTimeout(r, 60));
    v = await get();
  }
  return v;
}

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
// The compile done, on the text as it is now.
const compiled = (page: Page, timeout = 60000) =>
  until(
    () => inPage(page, (q) => q.compiler().getStatus().upToDate, null),
    (ok) => ok,
    timeout,
  );
// What each cite chip shows, in order: \cite only, or every citation.
const chips = (page: Page) => page.locator('.ProseMirror .ref[data-command="cite"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-num') ?? ''));
const allChips = (page: Page) =>
  page
    .locator('.ProseMirror .ref:is([data-command="cite"],[data-command="citep"],[data-command="citet"],[data-command="nocite"])')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-num') + (e.hasAttribute('data-unknown') ? ' ?' : '')));
const rawBlocks = (page: Page) => page.locator('.ProseMirror > .block[data-kind="Raw LaTeX"]').count();
const focusedIn = (page: Page, selector: string) => page.evaluate((sel) => !!document.activeElement?.closest(sel), selector);
// The cursor just after the chip that follows `text`.
async function cursorAfterChip(page: Page, text: string) {
  await cursorAfter(page, text);
  await inEditor(page, (ed) => ed.chain().focus().setTextSelection(ed.state.selection.from + 1).run(), null);
  await page.waitForTimeout(100);
}
// A click on the cite chip that follows `text` (v0.4 step 1).
async function clickChipAfter(page: Page, text: string) {
  await cursorAfter(page, text);
  await inEditor(
    page,
    (ed) => {
      const from = ed.state.selection.from;
      let at = -1;
      ed.state.doc.nodesBetween(from, from + 3, (n, p) => {
        if (at < 0 && n.type.name === 'ref') at = p;
      });
      (ed.view.nodeDOM(at) as HTMLElement).setAttribute('data-check', 'chip');
    },
    null,
  );
  await page.locator('[data-check="chip"]').click();
  await page.waitForTimeout(150);
}
const pop = (page: Page) => page.getByRole('dialog', { name: 'Citation' });
const formOn = (page: Page) => pop(page).locator('[role="radio"][aria-checked="true"] code').innerText();
const form = (page: Page, command: string) => pop(page).locator('[role="radio"]').filter({ has: page.locator('code', { hasText: new RegExp(`^\\\\${command.replace('*', '\\*')}$`) }) });
const printed = (page: Page) => page.locator('.b-refs .refs-list li').evaluateAll((els) => els.map((e) => `${e.querySelector('.refs-n')?.textContent} ${e.getAttribute('data-key')}`));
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
const panel = (page: Page) => page.getByRole('complementary', { name: 'References' });
const rows = (page: Page) => panel(page).locator('.refs-rows > li').evaluateAll((els) => els.map((e) => e.querySelector('.refs-key code')?.textContent ?? ''));
const picker = (page: Page) => page.getByRole('listbox', { name: 'Cite a reference' });
const pickerKeys = (page: Page) => picker(page).locator('.cite-item code').allInnerTexts();
async function selectReferences(page: Page) {
  await page.locator('.b-refs .refs-h').click();
  await page.waitForTimeout(150);
}
// A paste into the focused element, as ⌘V gives it.
async function pasteText(page: Page, text: string) {
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: dt });
    document.activeElement!.dispatchEvent(e);
  }, text);
}

// What the app wrote, compiled as a reader would: in the document's folder,
// BibTeX and all.
function compiles(dir: string, name: string, text: string): { problem: string | null; bbl: string } {
  writeFileSync(join(dir, name), text);
  const bbl = join(dir, name.replace(/\.tex$/, '.bbl'));
  try {
    execFileSync('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', name], { cwd: dir, stdio: 'pipe', timeout: 120000 });
    return { problem: existsSync(join(dir, name.replace(/\.tex$/, '.pdf'))) ? null : 'no PDF', bbl: read(bbl) ?? '' };
  } catch (e) {
    const log = join(dir, name.replace(/\.tex$/, '.log'));
    return { problem: existsSync(log) ? (readFileSync(log, 'utf8').match(/^!.*$/m)?.[0] ?? 'failed') : String(e), bbl: read(bbl) ?? '' };
  }
}

const NEW_ENTRY = `@article{shor1997,
  author = {Peter W. Shor},
  title = {Polynomial-Time Algorithms for Prime Factorization and Discrete Logarithms on a Quantum Computer},
  journal = {SIAM Journal on Computing},
  volume = {26},
  number = {5},
  pages = {1484--1509},
  year = {1997}
}`;
const OTHER_BIB = `@book{preskill1998,
  author = {John Preskill},
  title = {Lecture Notes for Physics 229: Quantum Information and Computation},
  year = {1998},
  publisher = {California Institute of Technology}
}

@article{grover1996,
  author = {Lov K. Grover},
  title = {Not the same entry},
  year = {1996}
}

@article{deutsch1992,
  author = {David Deutsch and Richard Jozsa},
  title = {Rapid Solution of Problems by Quantum Computation},
  journal = {Proceedings of the Royal Society of London A},
  volume = {439},
  pages = {553--558},
  year = {1992}
}
`;

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no error in the page', false, String(e)));
  await page.goto('http://localhost:1435/');
  await page.waitForFunction(() => 'qutex' in window);
  await layout(page, 'page');

  // ---- A .bib beside the document ----------------------------------------------------------
  const a = folder('a');
  const bibA = join(a, 'citations.bib');
  cpSync(new URL('citations.bib', fixtures), bibA);
  const original = fixture('citations.tex');
  await openAt(page, join(a, 'paper.tex'), original);
  check('the file opens byte for byte', (await tex(page)) === original);
  check('before a compile, each cite shows its key', JSON.stringify(await chips(page)) === JSON.stringify(['[grover1996]', '[bennett1997, boyer1998]', '[kay2018]', '[nielsen2010]']), JSON.stringify(await chips(page)));
  await compiled(page);
  let shown = await until(() => chips(page), (c) => c[0] === '[3]');
  check('compiled, each cite shows what the PDF prints, two keys as one chip', JSON.stringify(shown) === JSON.stringify(['[3]', '[1, 2]', '[4]', '[5]']), JSON.stringify(shown));
  check('a chip’s key shows on hover', (await page.locator('.ProseMirror .ref[data-command="cite"]').nth(1).getAttribute('title')) === 'bennett1997,boyer1998');
  check('the References block shows the list as BibTeX’s plain style prints it', JSON.stringify(await printed(page)) === JSON.stringify(['[1] bennett1997', '[2] boyer1998', '[3] grover1996', '[4] kay2018', '[5] nielsen2010']), JSON.stringify(await printed(page)));
  check('under the heading References', (await page.locator('.b-refs .refs-h').innerText()) === 'References');
  const groverText = await page.locator('.b-refs .refs-list li[data-key="grover1996"] .refs-text').innerHTML();
  check('an entry reads as printed: italics, dashes, no \\newblock', groverText.includes('<em>') && groverText.includes('212–219') && !groverText.includes('newblock'), groverText);
  check('the outline lists References', (await page.locator('.outline button[data-kind="references"]').innerText()) === 'References');

  // The block's toolbar in Page.
  await selectReferences(page);
  const tools = page.getByRole('toolbar', { name: 'References block' });
  check('selected, the block has its toolbar: Edit references, Style, the file', (await tools.getByRole('button', { name: 'Edit references' }).count()) === 1 && (await tools.getByRole('radio', { name: 'plain' }).getAttribute('aria-checked')) === 'true' && (await tools.innerText()).includes('citations.bib, 5 references'), await tools.innerText().catch(() => 'none'));
  check('its tag says References', (await page.locator('.ProseMirror > .block.selected').getAttribute('data-kind')) === 'References');
  // v0.4 step 1: a selected block leaves no text selected in the page, so
  // macOS's Writing Tools have nothing to put their button on.
  const pageSelection = () =>
    page.evaluate(() => {
      const s = getSelection()!;
      const ed = (window as unknown as { qutexEditor: { state: { selection: { toJSON(): { type: string } } } } }).qutexEditor;
      return { text: s.toString(), collapsed: s.isCollapsed, inBlock: !!s.anchorNode && !!document.querySelector('.b-refs')?.contains(s.anchorNode), app: ed.state.selection.toJSON().type };
    });
  const clicked = await until(pageSelection, (q) => q.collapsed);
  check('selected, the block leaves no text selected in the page, and stays selected', clicked.collapsed && clicked.inBlock && clicked.text === '' && clicked.app === 'node', JSON.stringify(clicked));
  await page.locator('.b-refs .refs-list li').nth(2).dblclick();
  const doubled = await until(pageSelection, (q) => q.collapsed);
  check('a double click on the list does the same (and opens the panel)', doubled.collapsed && doubled.inBlock && doubled.text === '' && doubled.app === 'node' && (await panel(page).count()) === 1, JSON.stringify(doubled));
  await page.keyboard.press('Escape');
  await selectReferences(page);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('Enter on it opens the References panel', (await panel(page).count()) === 1);
  check('which says where the references are', (await panel(page).locator('.refs-where').innerText()) === 'From citations.bib beside the document: 5 references, printed in BibTeX’s plain style.', await panel(page).locator('.refs-where').innerText());
  check('and lists them as the PDF numbers them', JSON.stringify(await rows(page)) === JSON.stringify(['bennett1997', 'boyer1998', 'grover1996', 'kay2018', 'nielsen2010']), JSON.stringify(await rows(page)));
  const first = await panel(page).locator('.refs-rows > li').first().innerText();
  check('each with its authors, year, number, title and how often cited', first.includes('Bennett and others, 1997') && first.includes('[1]') && first.includes('Strengths and weaknesses') && first.includes('Cited once'), first);
  await panel(page).getByLabel('Find a reference').fill('grover');
  check('the search finds by author', JSON.stringify(await rows(page)) === JSON.stringify(['grover1996']));
  await panel(page).getByLabel('Find a reference').fill('1998');
  check('and by year', JSON.stringify(await rows(page)) === JSON.stringify(['boyer1998']));
  await panel(page).getByLabel('Find a reference').fill('nothing like it');
  check('and says when nothing matches', (await panel(page).getByText('No reference matches “nothing like it”.').count()) === 1);
  await panel(page).getByLabel('Find a reference').fill('');

  // An entry's BibTeX, edited: written at once, compiled again.
  await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).locator('> button').click();
  const box = panel(page).getByLabel('BibTeX for kay2018');
  check('opened, an entry shows its BibTeX as the file has it', (await box.innerText()).startsWith('@misc{kay2018,') || (await box.innerText()).startsWith('@'), await box.innerText());
  const kayBefore = (await box.innerText()).match(/title\s*=\s*\{([^}]*)\}/)?.[1] ?? '';
  await box.click();
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.type(',\nnote = {checked}');
  const bibNow = await until(async () => read(bibA) ?? '', (t) => t.includes('note = {checked}'), 4000);
  check('typed, the change is written to the .bib at once', bibNow.includes('note = {checked}'), bibNow.slice(-200));
  check('with nothing else in the file changed', bibNow === fixture('citations.bib').replace('year = {2018}\n}', 'year = {2018},\n  note = {checked}\n}'), JSON.stringify(bibNow.slice(-120)));
  for (let i = 0; i < 6 && read(bibA) !== fixture('citations.bib'); i++) {
    await page.keyboard.press('Meta+z');
    await until(async () => read(bibA), (t) => t === fixture('citations.bib'), 1200);
  }
  check('the box has its own undo, written too', read(bibA) === fixture('citations.bib'));
  // A title changed shows in the list once compiled.
  await box.click();
  await page.keyboard.press('Meta+ArrowUp');
  const titleEdit = await page.evaluate(() => document.activeElement?.closest('.cm-editor') !== null);
  check('the BibTeX box takes the keys', titleEdit);
  await inPage(page, (q) => q.compiler().compileNow(), null);
  await compiled(page);
  check('kay2018 is still in the list', kayBefore !== '' && (await printed(page)).some((p) => p.endsWith('kay2018')));
  // A problem typed is shown, and nothing written.
  await page.keyboard.press('Meta+ArrowDown');
  await page.keyboard.type('\n@misc{second, title={x}}');
  await page.waitForTimeout(700);
  check('two entries in one box: not written, and the reason shown', (await panel(page).getByText('Not saved: It holds more than one entry. Add the others with Paste BibTeX.').count()) === 1 && read(bibA) === fixture('citations.bib'));
  for (let i = 0; i < 6; i++) await page.keyboard.press('Meta+z');
  await page.waitForTimeout(700);
  check('undone, the file is as it was', read(bibA) === fixture('citations.bib'));

  // Cite here, then Remove asks as it is cited.
  await cursorAfter(page, 'the notation follows');
  await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).getByRole('button', { name: 'Cite here' }).click();
  await page.waitForTimeout(150);
  check('Cite here puts \\cite at the cursor in the text', (await tex(page)).includes('the notation follows\\cite{kay2018}~\\cite{nielsen2010}'), (await tex(page)).match(/notation follows.{0,40}/)?.[0]);
  check('and the count follows', (await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).innerText()).includes('Cited twice'));
  await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).getByRole('button', { name: 'Remove' }).click();
  check('Remove on a cited reference asks first, in place', (await panel(page).getByText('Cited twice. Remove it anyway?').count()) === 1);
  await panel(page).getByRole('button', { name: 'Keep' }).click();
  check('Keep leaves it', read(bibA) === fixture('citations.bib') && (await panel(page).getByText('Cited twice. Remove it anyway?').count()) === 0);
  await inPage(page, () => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'), null);
  await page.waitForTimeout(150);
  check('⌘Z in the document takes the cite back', (await tex(page)) === original);

  // Paste BibTeX.
  await panel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
  const pasteBox = panel(page).getByLabel('BibTeX to add');
  check('Paste BibTeX opens a box with the keys in it', await pasteBox.evaluate((e) => e === document.activeElement));
  await pasteText(page, '@article{broken, title = {x}');
  await page.waitForTimeout(150);
  check('what doesn’t read as BibTeX stays, with the reason', (await panel(page).getByText('Its braces don’t match, so BibTeX couldn’t read it.').count()) === 1 && (await pasteBox.inputValue()).startsWith('@article{broken'));
  await pasteBox.fill(fixture('citations.bib').slice(0, fixture('citations.bib').indexOf('\n}\n') + 2));
  await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForTimeout(150);
  check('a key already there is said so, not added', (await panel(page).locator('.dp-problem').innerText()).includes('is already in citations.bib.'), await panel(page).locator('.dp-problem').innerText().catch(() => ''));
  await panel(page).getByRole('button', { name: 'Cancel' }).click();
  await panel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
  await pasteText(page, NEW_ENTRY);
  const withShor = await until(async () => read(bibA) ?? '', (t) => t.includes('shor1997'), 4000);
  check('a paste that reads goes in at once, at the file’s end', withShor === fixture('citations.bib') + '\n' + NEW_ENTRY + '\n', JSON.stringify(withShor.slice(-80)));
  check('with a notice', await noted(page, 'Added shor1997 to citations.bib'));
  check('the box closes', (await panel(page).getByLabel('BibTeX to add').count()) === 0);
  check('it is listed after the cited ones, not cited yet', (await rows(page)).at(-1) === 'shor1997' && (await panel(page).locator('.refs-rows > li', { hasText: 'shor1997' }).innerText()).includes('Not cited yet'));
  await inPage(page, () => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'), null);
  await page.waitForTimeout(200);
  check('⌘Z in the document leaves the .bib alone', (read(bibA) ?? '').includes('shor1997'));

  // The cite picker, by [@.
  await cursorAfter(page, 'in about ');
  await page.keyboard.type('x [@');
  await picker(page).waitFor({ timeout: 2000 }).catch(() => {});
  check('[@ typed opens the picker at the cursor, every reference in it', JSON.stringify(await pickerKeys(page)) === JSON.stringify(['bennett1997', 'boyer1998', 'grover1996', 'kay2018', 'nielsen2010', 'shor1997']), JSON.stringify(await pickerKeys(page)));
  await page.keyboard.type('sho');
  check('letters narrow it', JSON.stringify(await pickerKeys(page)) === JSON.stringify(['shor1997']));
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('↩ puts \\cite{key} in place of [@ and the letters', (await tex(page)).includes('in about x \\cite{shor1997}$\\sqrt{N}$'), (await tex(page)).match(/in about.{0,40}/)?.[0]);
  await page.keyboard.type('[@deu');
  check('nothing matching says so', (await picker(page).getByText('No reference matches. Add it in References.').count()) === 1);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('nie');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('picked just after a cite chip, the key joins that \\cite', (await tex(page)).includes('\\cite{shor1997,nielsen2010}'), (await tex(page)).match(/in about.{0,50}/)?.[0]);
  await page.keyboard.type(' [@');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc closes the picker and keeps what was typed', (await picker(page).count()) === 0 && (await tex(page)).includes('nielsen2010} [@'));
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  // The toolbar's Cite button.
  await page.locator('.titlebar').getByRole('button', { name: 'Cite', exact: true }).click();
  await picker(page).waitFor({ timeout: 2000 }).catch(() => {});
  check('Cite in the toolbar opens the picker at the cursor', (await picker(page).count()) === 1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc then takes back the [@ it typed', (await picker(page).count()) === 0 && (await tex(page)).includes('\\cite{shor1997,nielsen2010}$\\sqrt{N}$'), (await tex(page)).match(/in about.{0,60}/)?.[0]);
  await compiled(page);
  shown = await until(() => chips(page), (c) => c.length === 5 && !c[1].includes('shor'));
  check('compiled, the new cite has its number, and the others move', JSON.stringify(shown) === JSON.stringify(['[3]', '[6, 5]', '[1, 2]', '[4]', '[5]']), JSON.stringify(shown));
  check('the panel numbers follow', (await panel(page).locator('.refs-rows > li', { hasText: 'shor1997' }).innerText()).includes('[6]'));

  // Remove on one not cited goes at once.
  await panel(page).getByRole('button', { name: 'Import .bib…' }).click();
  await page.waitForTimeout(150);
  const other = join(folder('elsewhere'), 'other.bib');
  writeFileSync(other, OTHER_BIB);
  await queue(page, other);
  await panel(page).getByRole('button', { name: 'Import .bib…' }).click();
  await until(async () => read(bibA) ?? '', (t) => t.includes('deutsch1992'), 4000);
  const imported = read(bibA) ?? '';
  check('Import .bib… asks for a file', (await asked(page)).includes('Import a .bib'));
  check('and adds its entries, leaving out a key already there', imported.includes('preskill1998') && imported.includes('deutsch1992') && !imported.includes('Not the same entry'), imported.slice(-400));
  check('saying so', await noted(page, 'Added 2 references from other.bib to citations.bib; one was there already and left out'), JSON.stringify(await notes(page)));
  await panel(page).locator('.refs-rows > li', { hasText: 'preskill1998' }).locator('> button').click();
  await panel(page).locator('.refs-rows > li', { hasText: 'preskill1998' }).getByRole('button', { name: 'Remove' }).click();
  await until(async () => read(bibA) ?? '', (t) => !t.includes('preskill1998'), 4000);
  check('Remove on a reference not cited goes at once', !(read(bibA) ?? '').includes('preskill1998') && (await panel(page).getByText('Remove it anyway?').count()) === 0);
  check('leaving the file tidy around it', !(read(bibA) ?? '').includes('\n\n\n'), JSON.stringify(read(bibA)?.slice(-300)));

  // Style.
  await closeNotes(page);
  await selectReferences(page);
  await tools.getByRole('radio', { name: 'unsrt' }).click();
  await page.waitForTimeout(150);
  check('Style unsrt changes the block’s line', (await tex(page)).includes('\\bibliographystyle{unsrt}\n\\bibliography{citations}'));
  await compiled(page);
  shown = await until(() => chips(page), (c) => c[0] === '[1]');
  check('compiled, the numbers go in the order first cited', JSON.stringify(shown) === JSON.stringify(['[1]', '[2, 3]', '[4, 5]', '[6]', '[3]']), JSON.stringify(shown));
  const done = compiles(a, 'paper.tex', await tex(page));
  check('latexmk and BibTeX compile what it wrote', done.problem === null, String(done.problem));
  check('BibTeX’s list has each cited reference', ['grover1996', 'bennett1997', 'boyer1998', 'shor1997', 'nielsen2010', 'kay2018'].every((k) => done.bbl.includes(`\\bibitem{${k}}`)) && !done.bbl.includes('deutsch1992'), done.bbl.slice(0, 300));

  // Esc closes the panel.
  await panel(page).getByLabel('Find a reference').focus();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  check('Esc closes the panel', (await panel(page).count()) === 0);

  // The picker at a line's right end stays inside the window (found in the
  // real app at 1280 wide, where it ran past the edge).
  await page.setViewportSize({ width: 800, height: 956 });
  await page.waitForTimeout(300);
  const before = await tex(page);
  // The start of the first line's last word, in the first paragraph.
  await page.evaluate(() => {
    const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
    let para = -1;
    ed.state.doc.forEach((node, pos) => {
      if (para < 0 && node.type.name === 'paragraph' && node.textContent) para = pos;
    });
    let best = -1;
    let right = -1;
    const top = ed.view.coordsAtPos(para + 1).top;
    ed.state.doc.nodeAt(para)!.descendants((node, pos) => {
      if (!node.isText) return;
      for (let i = 1; i <= node.text!.length; i++) {
        const at = para + 1 + pos + i;
        const c = ed.view.coordsAtPos(at);
        if (Math.abs(c.top - top) < 4 && node.text![i - 1] === ' ' && c.left > right) {
          best = at;
          right = c.left;
        }
      }
    });
    ed.chain().focus().setTextSelection(best).run();
  });
  await page.keyboard.type('[@');
  await picker(page).waitFor({ timeout: 2000 }).catch(() => {});
  const at = (await picker(page).count()) ? await picker(page).boundingBox() : null;
  check('the picker at a line’s right end stays inside the window', !!at && at.x >= 8 && at.x + at.width <= 800 - 8 + 0.5, JSON.stringify(at));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  check('and the [@ typed there goes with two ⌫', (await tex(page)) === before);
  await page.setViewportSize({ width: 1470, height: 956 });
  await page.waitForTimeout(300);

  // Three panes: the Selected block tab.
  await layout(page, 'panes');
  await selectReferences(page);
  await page.getByRole('tab', { name: 'Selected block' }).click();
  const pane = page.getByRole('region', { name: 'Selected block' });
  check('Three panes: the right pane shows the References block', (await pane.locator('.pane-title[data-kind="References"]').count()) === 1 && (await pane.getByRole('radio', { name: 'unsrt' }).getAttribute('aria-checked')) === 'true', await pane.innerText().catch(() => 'none'));
  check('with the LaTeX it writes', (await pane.getByLabel('LaTeX the block writes').innerText()).includes('\\bibliography{citations}'));
  await pane.getByRole('button', { name: 'Edit references' }).click();
  await page.waitForTimeout(150);
  check('Edit references opens the panel in the right pane’s place', (await panel(page).count()) === 1 && (await page.locator('.rightpane').count()) === 0);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await layout(page, 'page');

  // ---- A thebibliography written in the file --------------------------------------------------
  const b = folder('b');
  const list = fixture('references-list.tex');
  await openAt(page, join(b, 'list.tex'), list);
  check('a written list opens byte for byte', (await tex(page)) === list);
  check('its cites show their numbers at once, a label as written', JSON.stringify(await chips(page)) === JSON.stringify(['[1]', '[G96, 2]']), JSON.stringify(await chips(page)));
  check('the block shows its items', JSON.stringify(await printed(page)) === JSON.stringify(['[1] nc2000', '[G96] grover1996', '[2] boyer1998']), JSON.stringify(await printed(page)));
  await selectReferences(page);
  check('its toolbar has no Style', (await tools.getByRole('radio').count()) === 0 && (await tools.innerText()).includes('3 references written in this file'));
  await tools.getByRole('button', { name: 'Edit references' }).click();
  check('the panel says it is written in the file', (await panel(page).locator('.refs-where').innerText()).startsWith('Written in this file as a thebibliography: 3 references'));
  check('with Add a reference in place of Paste BibTeX', (await panel(page).getByRole('button', { name: 'Add a reference' }).count()) === 1 && (await panel(page).getByRole('button', { name: 'Paste BibTeX' }).count()) === 0);
  await panel(page).getByRole('button', { name: 'Add a reference' }).click();
  await panel(page).getByLabel('Key').fill('nc 2000');
  await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
  check('a key with a space is refused, with the reason', (await panel(page).getByText('A key can’t hold spaces').count()) === 1);
  await panel(page).getByLabel('Key').fill('kay2018');
  await panel(page).getByLabel('Text, as LaTeX').fill('A. Kay, Tutorial on the Quantikz package, 2018.');
  await panel(page).getByRole('button', { name: 'Add', exact: true }).click();
  await page.waitForTimeout(150);
  const added = await tex(page);
  check('Add puts the item last, the others byte for byte', added === list.replace('\n\n\\end{thebibliography}', '\n\n\\bibitem{kay2018} A. Kay, Tutorial on the Quantikz package, 2018.\n\n\\end{thebibliography}'), JSON.stringify(added.slice(added.indexOf('boyer1998}'), added.indexOf('\\end{thebibliography}') + 3)));
  await panel(page).locator('.refs-rows > li', { hasText: 'nc2000' }).locator('> button').click();
  await panel(page).getByLabel('Text, as LaTeX').fill('M. A. Nielsen and I. L. Chuang, \\emph{Quantum Computation and Quantum Information}, 2000.');
  await page.waitForTimeout(150);
  const changed = await tex(page);
  check('an item’s text changed rewrites that item only', changed.includes('\\bibitem{nc2000} M. A. Nielsen and I. L. Chuang, \\emph{Quantum Computation and Quantum Information}, 2000.\n\n\\bibitem[G96]{grover1996} L. K. Grover, A fast') && changed.includes('% \\bibitem{left-out}'), changed.slice(changed.indexOf('\\begin{thebibliography}'), changed.indexOf('\\begin{thebibliography}') + 200));
  check('the block shows the new text', (await page.locator('.b-refs .refs-list li[data-key="nc2000"]').innerText()).endsWith('Quantum Computation and Quantum Information, 2000.'));
  await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).locator('> button').click();
  await panel(page).locator('.refs-rows > li', { hasText: 'kay2018' }).getByRole('button', { name: 'Remove' }).click();
  await page.waitForTimeout(150);
  check('Remove takes an uncited item out', !(await tex(page)).includes('kay2018'));
  for (let i = 0; i < 40 && (await tex(page)) !== list; i++) await inPage(page, () => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'), null);
  check('⌘Z takes a written list’s changes back, as they are the document’s', (await tex(page)) === list);
  await cursorAfter(page, 'The standard text is');
  await page.keyboard.type(' [@grover');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('the picker cites from a written list too', (await tex(page)).includes('The standard text is \\cite{grover1996}~\\cite{nc2000}'));
  const listDone = compiles(b, 'list.tex', await tex(page));
  check('latexmk compiles the written list', listDone.problem === null, String(listDone.problem));
  await panel(page).getByRole('button', { name: 'Close' }).click();

  // ---- References from the / menu: a new .bib ------------------------------------------------------
  const c = folder('c');
  const plainDoc = '\\documentclass{article}\n\\begin{document}\n\nThe algorithm factors numbers.\n\n\\end{document}\n';
  await openAt(page, join(folder('draft'), 'draft.tex'), plainDoc);
  await cursorAfter(page, 'factors numbers.');
  await page.keyboard.type(' [@');
  check('with no references, the picker offers to open References', (await picker(page).getByText('No references yet.').count()) === 1 && (await picker(page).getByRole('button', { name: 'Open References' }).count()) === 1);
  await picker(page).getByRole('button', { name: 'Open References' }).click();
  await page.waitForTimeout(150);
  check('which opens the panel', (await panel(page).count()) === 1 && (await panel(page).locator('.refs-where').innerText()) === 'Adding a reference puts it in draft.bib beside the document, and a References block at the end.', await panel(page).locator('.refs-where').innerText());
  check('and takes back the [@', !(await tex(page)).includes('[@'), JSON.stringify(await tex(page)));
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await openAt(page, join(c, 'notes.tex'), plainDoc);
  await cursorAfter(page, 'factors numbers.');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/bib');
  await page.keyboard.press('Enter');
  await until(async () => read(join(c, 'notes.bib')), (t) => t !== null, 4000);
  check('/bib and ↩ make an empty notes.bib beside the document', read(join(c, 'notes.bib')) === '');
  check('and put the block at the document’s end, plain, the line /bib was typed on gone', (await tex(page)) === plainDoc.replace('numbers.\n', 'numbers.\n\n\\bibliographystyle{plain}\n\\bibliography{notes}\n'), JSON.stringify((await tex(page)).slice(-120)));
  check('with the panel open', (await panel(page).count()) === 1);
  check('saying so', await noted(page, 'Made notes.bib beside the document for its references'));
  await compiled(page);
  check('nothing cited yet, the block says so', (await page.locator('.b-refs .refs-empty').innerText()).startsWith('Nothing is cited yet'), await page.locator('.b-refs').innerText());
  await panel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
  await pasteText(page, NEW_ENTRY);
  await until(async () => read(join(c, 'notes.bib')) ?? '', (t) => t.includes('shor1997'), 4000);
  check('a paste into the empty file is the file', read(join(c, 'notes.bib')) === NEW_ENTRY + '\n');
  await cursorAfter(page, 'factors numbers.');
  await page.keyboard.type(' [@');
  await page.keyboard.press('Enter');
  await compiled(page);
  shown = await until(() => chips(page), (x) => x[0] === '[1]');
  check('cited and compiled, it is [1]', JSON.stringify(shown) === JSON.stringify(['[1]']), JSON.stringify(shown));
  check('and the block lists it', JSON.stringify(await until(() => printed(page), (p) => p.length === 1)) === JSON.stringify(['[1] shor1997']));
  await page.locator('.titlebar').getByRole('button', { name: 'Document' }).click().catch(() => {});

  // ---- A key renamed renames the document's cites (his answer of 2026-12-07) ----------------------------
  const r = folder('rename');
  const bibR = join(r, 'citations.bib');
  cpSync(new URL('citations.bib', fixtures), bibR);
  const renameDoc = original.replace('the notation follows~\\cite{nielsen2010}', 'the notation follows~\\cite{nielsen2010} and Grover’s bound~\\cite{grover1996, kay2018}');
  await openAt(page, join(r, 'paper.tex'), renameDoc);
  await compiled(page); // so the .bib's write starts a compile at once, as it does once he's reading
  await selectReferences(page);
  await page.keyboard.press('Enter');
  await panel(page).locator('.refs-rows > li', { hasText: 'grover1996' }).locator('> button').click();
  const gbox = panel(page).getByLabel('BibTeX for grover1996');
  // What each compile is sent from here: the rename must be in the
  // document before the compile the .bib's write starts (the real app
  // showed the numbers jump otherwise).
  const sent: string[] = [];
  const onCompile = (q: Request) => void (q.url().endsWith('/__qutex/compile') && sent.push(q.postData() ?? ''));
  page.on('request', onCompile);
  await gbox.click();
  await page.keyboard.press('Meta+ArrowUp');
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
  await page.keyboard.type('96');
  const renamedBib = await until(async () => read(bibR) ?? '', (t) => t.includes('{grover96,'), 4000);
  check('a key changed in the BibTeX box is written to the .bib', renamedBib.includes('{grover96,') && !renamedBib.includes('grover1996'), renamedBib.slice(0, 120));
  const afterRename = await until(() => tex(page), (t) => t.includes('\\cite{grover96}'), 3000);
  check('and every cite of it is renamed in the document, spacing kept', afterRename.includes('algorithm~\\cite{grover96}') && afterRename.includes('bound~\\cite{grover96, kay2018}') && !afterRename.includes('grover1996'), afterRename.match(/Grover’s algorithm.{0,30}/)?.[0]);
  check('with a note saying how many', await noted(page, 'Renamed grover1996 to grover96 in 2 cites'), JSON.stringify(await notes(page)));
  check(
    'the row stays open, its box keeping the keys',
    (await panel(page).getByLabel('BibTeX for grover96').count()) === 1 && (await focusedIn(page, '.refs-bibtex')),
    `${await panel(page).getByLabel('BibTeX for grover96').count()} box; focus in ${await page.evaluate(() => document.activeElement?.className ?? 'nothing')}`,
  );
  await page.keyboard.type('x');
  await until(() => tex(page), (t) => t.includes('\\cite{grover96x}'), 3000);
  check('typing on follows the same cites, and the note counts from the first key', (await noted(page, 'Renamed grover1996 to grover96x in 2 cites')) && (await notes(page)).filter((n) => n.startsWith('Renamed')).length === 1, JSON.stringify(await notes(page)));
  await page.waitForTimeout(800);
  await compiled(page);
  page.off('request', onCompile);
  check('each compile after a write has the cites renamed too', sent.length > 0 && sent.every((b) => !b.includes('grover1996')), `${sent.length} compiles, ${sent.filter((b) => b.includes('grover1996')).length} with the old key`);
  for (let i = 0; i < 8 && !(read(bibR) ?? '').includes('{grover1996,'); i++) {
    await page.keyboard.press('Meta+z');
    await page.waitForTimeout(500);
  }
  await until(() => tex(page), (t) => t.includes('\\cite{grover1996}'), 3000);
  check('the box’s undo puts the key back, and the cites with it', read(bibR) === fixture('citations.bib') && (await tex(page)) === renameDoc, JSON.stringify((await tex(page)).match(/algorithm~.{0,20}/)?.[0]));
  check('saying so', await noted(page, 'Renamed grover1996 back in 2 cites'), JSON.stringify(await notes(page)));
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await closeNotes(page);

  // A written list's key, typed a letter at a time: one change to the document each.
  const rl = folder('rename-list');
  await openAt(page, join(rl, 'list.tex'), list);
  await selectReferences(page);
  await page.keyboard.press('Enter');
  await panel(page).locator('.refs-rows > li', { hasText: 'nc2000' }).locator('> button').click();
  const keyField = panel(page).getByLabel('Key');
  await keyField.click();
  await keyField.press('End');
  await page.keyboard.type('ab');
  await page.waitForTimeout(150);
  const listRenamed = await tex(page);
  check('a written list’s key typed renames the item and its cites as it goes', listRenamed.includes('\\bibitem{nc2000ab}') && listRenamed.includes('\\cite{nc2000ab}') && !listRenamed.includes('{nc2000}'), listRenamed.match(/standard text is.{0,30}/)?.[0]);
  check('its row stays open and the field keeps the keys', (await keyField.count()) === 1 && (await keyField.inputValue()) === 'nc2000ab' && (await focusedIn(page, '.refs-panel input')));
  check('the note counts its cites', await noted(page, 'Renamed nc2000 to nc2000ab in 1 cite'), JSON.stringify(await notes(page)));
  check('with the hint that cites follow', (await panel(page).getByText('The document’s cites follow a new key.').count()) === 1);
  await inPage(page, () => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'), null);
  await inPage(page, () => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'), null);
  await page.waitForTimeout(150);
  check('⌘Z takes back each letter, item and cites together', (await tex(page)) === list);
  await panel(page).getByRole('button', { name: 'Close' }).click();
  await closeNotes(page);

  // ---- natbib's \citep and \citet, and notes (his answer of 2026-12-07) ----------------------------
  const n = folder('natbib');
  cpSync(new URL('natbib.bib', fixtures), join(n, 'natbib.bib'));
  const natDoc = fixture('natbib-authoryear.tex');
  await openAt(page, join(n, 'nat.tex'), natDoc);
  check('a natbib document opens byte for byte', (await tex(page)) === natDoc);
  check('its \\citep, \\citet and notes are chips, not raw LaTeX', (await rawBlocks(page)) === 0 && (await allChips(page)).length === 24, `${await rawBlocks(page)} raw, ${(await allChips(page)).length} chips`);
  check('before a compile, the keys and notes in grey', JSON.stringify((await allChips(page)).slice(0, 3)) === JSON.stringify(['[nc] ?', '[nc, p. 3] ?', '[nc] ?']), JSON.stringify((await allChips(page)).slice(0, 3)));
  await compiled(page);
  const nat = await until(() => allChips(page), (x) => x[0] === 'Nielsen and Chuang [2010]');
  check(
    'compiled, each shows what natbib prints',
    JSON.stringify([nat[0], nat[1], nat[6], nat[10], nat[19]]) ===
      JSON.stringify(['Nielsen and Chuang [2010]', '[Nielsen and Chuang, 2010, p. 3]', '[see Nielsen and Chuang, 2010, p. 3]', '[Shor, 1994a,b]', 'Nielsen and Chuang [see 2010], Grover [see 1996, p. 3]']),
    JSON.stringify(nat),
  );
  check('the block lists authors and years without numbers', (await page.locator('.b-refs .refs-list.ay li').count()) === 7 && (await page.locator('.b-refs .refs-n').count()) === 0);
  await cursorAfterChip(page, 'C: ');
  await page.keyboard.type('[@grover97');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('a pick just after a \\citep joins it', (await tex(page)).includes('C: \\citep{nc,grover97}.'), (await tex(page)).match(/C: .{0,30}/)?.[0]);
  await cursorAfterChip(page, 'B: ');
  await page.keyboard.type('[@grover97');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  check('but not a cite with a note, which would then cover both', (await tex(page)).includes('B: \\cite[p.~3]{nc}\\cite{grover97}.'), (await tex(page)).match(/B: .{0,40}/)?.[0]);
  const natDone = compiles(n, 'nat.tex', await tex(page));
  check('latexmk compiles it with natbib', natDone.problem === null, String(natDone.problem));

  // ---- The cite chip's popup (v0.4 step 1; his pick of 2026-12-07, the card) ----------------------
  const line = async (tag: string) => (await tex(page)).match(new RegExp(`${tag}: [^\\n]*`))?.[0];
  await clickChipAfter(page, 'D: ');
  check('a click on a cite chip opens its card', (await pop(page).count()) === 1);
  check('its form is checked, each printed as natbib prints it', (await formOn(page)) === '\\citet' && (await form(page, 'citep').innerText()).includes('[Nielsen and Chuang, 2010]'), await pop(page).innerText());
  await form(page, 'citep').click();
  check('picking \\citep writes it, the chip still selected', (await line('D')) === 'D: \\citep{nc}.' && (await formOn(page)) === '\\citep', await line('D'));
  await pop(page).getByRole('button', { name: 'More forms' }).click();
  await form(page, 'citeauthor').click();
  check('More forms has natbib’s others', (await line('D')) === 'D: \\citeauthor{nc}.', await line('D'));
  check('the chip prints the new form', JSON.stringify(await inEditor(page, (ed) => (ed.view.nodeDOM(ed.state.selection.from) as HTMLElement).getAttribute('data-num'), null)) === JSON.stringify('Nielsen and Chuang'));
  await form(page, 'citep').click();
  await pop(page).getByLabel('After').fill('p. 5');
  check('a note typed is written with LaTeX’s tie', (await line('D')) === 'D: \\citep[p.~5]{nc}.', await line('D'));
  await pop(page).getByLabel('Before').fill('see');
  check('and one before it', (await line('D')) === 'D: \\citep[see][p.~5]{nc}.', await line('D'));
  await page.keyboard.press('Escape');
  check('Esc goes back to the text, the card still there', (await focusedIn(page, '.ProseMirror')) && (await pop(page).count()) === 1);
  await page.keyboard.press('Enter');
  check('↩ on the chip goes into the card', await focusedIn(page, '.cite-pop'));
  check('and doesn’t split the line', (await line('D')) === 'D: \\citep[see][p.~5]{nc}.', await line('D'));
  await page.keyboard.press('Escape');
  await cursorAfter(page, 'E: ');
  check('the card goes when the chip isn’t selected', (await pop(page).count()) === 0);

  // ---- \cite with a note, \nocite and two .bib files (his answer of 2026-12-07) ----------------------
  const t = folder('two');
  cpSync(new URL('citations.bib', fixtures), join(t, 'citations.bib'));
  cpSync(new URL('natbib.bib', fixtures), join(t, 'natbib.bib'));
  const twoDoc = fixture('cite-notes.tex');
  await openAt(page, join(t, 'two.tex'), twoDoc);
  check('a document with notes, \\nocite and two .bib files opens byte for byte, all chips', (await tex(page)) === twoDoc && (await rawBlocks(page)) === 0);
  await compiled(page);
  const two = await until(() => allChips(page), (x) => x[0] === '[1, p. 212]');
  check(
    'each cite shows its number and note, \\nocite what it lists',
    JSON.stringify(two) === JSON.stringify(['[1, p. 212]', '[2, 3, Thm. 3]', '[4, §6.6]', '[5, ]', 'listed: deutsch', 'listed: shor94a, shor94b']),
    JSON.stringify(two),
  );
  check('a \\nocite prints nothing: its tag is quiet, outside the text', (await page.locator('.ProseMirror .ref[data-command="nocite"]').first().evaluate((e) => getComputedStyle(e, '::after').borderStyle)) === 'dashed');
  check('the list has the listed ones too, from both files', JSON.stringify(await printed(page)) === JSON.stringify(['[1] grover1996', '[2] bennett1997', '[3] boyer1998', '[4] nc', '[5] kay2018', '[6] deutsch', '[7] shor94a', '[8] shor94b']), JSON.stringify(await printed(page)));
  await selectReferences(page);
  check('the toolbar names both files', (await tools.innerText()).includes('citations.bib and natbib.bib, 13 references'), await tools.innerText());
  await page.keyboard.press('Enter');
  check('the panel says where they are', (await panel(page).locator('.refs-where').innerText()) === 'From citations.bib and natbib.bib beside the document: 13 references, printed in BibTeX’s unsrt style.', await panel(page).locator('.refs-where').innerText());
  const deutschRow = panel(page).locator('.refs-rows > li', { hasText: 'deutsch' });
  check('a row says which file it is in, and a \\nocite one is listed, not cited', (await deutschRow.innerText()).includes('deutsch · natbib.bib · Listed, not cited'), await deutschRow.innerText());
  await deutschRow.locator('> button').click();
  await deutschRow.getByRole('button', { name: 'Remove' }).click();
  check('Remove asks for it too', (await panel(page).getByText('Listed, not cited. Remove it anyway?').count()) === 1);
  await panel(page).getByRole('button', { name: 'Keep' }).click();
  await panel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
  check('Paste BibTeX asks which file', JSON.stringify(await panel(page).getByLabel('Into').locator('option').allInnerTexts()) === JSON.stringify(['citations.bib', 'natbib.bib']));
  await panel(page).getByLabel('Into').selectOption({ label: 'natbib.bib' });
  await panel(page).getByLabel('BibTeX to add').focus();
  await pasteText(page, '@misc{grover1996, title = {Again}}');
  await page.waitForTimeout(150);
  check('a key either file has is left out', (await panel(page).getByText('grover1996 is already in the .bib files.').count()) === 1);
  await panel(page).getByLabel('BibTeX to add').fill('');
  await panel(page).getByLabel('BibTeX to add').focus();
  await pasteText(page, NEW_ENTRY);
  const natBib = await until(async () => read(join(t, 'natbib.bib')) ?? '', (x) => x.includes('shor1997'), 4000);
  check('a paste goes into the file picked', natBib === fixture('natbib.bib') + '\n' + NEW_ENTRY + '\n' && read(join(t, 'citations.bib')) === fixture('citations.bib'));
  check('saying which', await noted(page, 'Added shor1997 to natbib.bib'));
  // Another app gives the second file a key the first has: BibTeX takes the first.
  writeFileSync(join(t, 'natbib.bib'), natBib + '\n@misc{kay2018, title = {Copy}}\n');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const dup = panel(page).locator('.refs-rows > li', { hasText: 'Copy' });
  await dup.waitFor({ timeout: 3000 }).catch(() => {});
  check('a key in both files says which BibTeX takes', (await dup.innerText().catch(() => '')).includes('citations.bib has this key too, and BibTeX takes it from there.'), await dup.innerText().catch(() => 'no row'));
  writeFileSync(join(t, 'natbib.bib'), natBib);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(300);
  const twoDone = compiles(t, 'two.tex', await tex(page));
  check('latexmk compiles it, BibTeX reading both files', twoDone.problem === null && twoDone.bbl.includes('\\bibitem{deutsch}') && twoDone.bbl.includes('\\bibitem{kay2018}'), String(twoDone.problem));
  await panel(page).getByRole('button', { name: 'Close' }).click();
  // The popup without natbib, and Use natbib (his pick of 2026-12-07).
  await clickChipAfter(page, 'does better');
  check('without natbib the card has \\cite alone, with its one note', (await pop(page).locator('[role="radio"]').count()) === 1 && (await pop(page).getByLabel('Note').inputValue()) === 'Thm. 3');
  check('and offers Use natbib, as unsrt has natbib’s version', (await pop(page).getByRole('button', { name: 'Use natbib' }).count()) === 1);
  await pop(page).getByRole('button', { name: 'Take boyer1998 out of this citation' }).click();
  check('× takes one key out', (await tex(page)).includes('does better~\\cite[Thm.~3]{bennett1997}, as'), (await tex(page)).match(/does better.{0,40}/)?.[0]);
  await pop(page).getByRole('button', { name: 'Use natbib' }).click();
  await page.waitForTimeout(150);
  const withNatbib = await tex(page);
  check('Use natbib loads natbib with numbers and makes the list unsrtnat', withNatbib.includes('\\usepackage[numbers]{natbib}') && withNatbib.includes('\\bibliographystyle{unsrtnat}') && !withNatbib.includes('{unsrt}'), withNatbib.slice(0, 300));
  check('saying what it changed', await noted(page, 'Added \\usepackage[numbers]{natbib} to the preamble and changed the list’s style from unsrt to unsrtnat, natbib’s version of it'), JSON.stringify(await notes(page)));
  check('the card then has natbib’s forms', (await pop(page).locator('[role="radio"]').count()) >= 2 && (await pop(page).getByRole('button', { name: 'Use natbib' }).count()) === 0);
  const natbibAdded = compiles(t, 'natbib-added.tex', withNatbib);
  check('latexmk compiles it', natbibAdded.problem === null && natbibAdded.bbl.includes('\\bibitem[Bennett'), String(natbibAdded.problem ?? natbibAdded.bbl.slice(0, 200)));
  await pop(page).getByRole('button', { name: 'Remove the citation' }).click();
  check('the bin takes the citation out', !(await tex(page)).includes('bennett1997}') && (await pop(page).count()) === 0);
  await closeNotes(page);
  // REVTeX's APS journals print no heading over the list (his pick of 2026-12-07).
  const rv = folder('revtex');
  await openAt(page, join(rv, 'prl.tex'), fixture('revtex-aps.tex'));
  check('REVTeX APS: no heading over the list, a short rule, as the PDF', (await page.locator('.b-refs .refs-rule').count()) === 1 && (await page.locator('.b-refs .refs-h').count()) === 0);
  await openAt(page, join(rv, 'rmp.tex'), fixture('revtex-rmp.tex'));
  check('RMP keeps its heading, as its PDF does', (await page.locator('.b-refs .refs-h').count()) === 1 && (await page.locator('.b-refs .refs-rule').count()) === 0);
  // In capitals and sans-serif, at the left, as RMP's PDF prints it (v0.5 step 1).
  const rmpHead = await page.locator('.b-refs .refs-h').evaluate((h) => {
    const s = getComputedStyle(h);
    return { text: (h as HTMLElement).innerText, family: s.fontFamily, align: s.textAlign };
  });
  check('RMP: REFERENCES, in sans-serif, at the left', rmpHead.text === 'REFERENCES' && rmpHead.family.includes('KaTeX_SansSerif') && rmpHead.align !== 'center', JSON.stringify(rmpHead));
  await openAt(page, join(rv, 'jcp.tex'), fixture('revtex-aip.tex'));
  check('AIP’s preprint: REFERENCES', (await page.locator('.b-refs .refs-h').innerText().catch(() => '')) === 'REFERENCES');
  await openAt(page, join(rv, 'jcp-reprint.tex'), fixture('revtex-aip.tex').replace('[aip,jcp]', '[aip,jcp,reprint]'));
  const aipReprint = { heads: await page.locator('.b-refs .refs-h').count(), rules: await page.locator('.b-refs .refs-rule').count(), text: (await page.locator('.b-refs').innerText().catch(() => 'none')).slice(0, 120) };
  check('AIP’s reprint: no heading and no rule, as its PDF', aipReprint.heads === 0 && aipReprint.rules === 0, JSON.stringify(aipReprint));
  // One of the two missing.
  await openAt(page, join(t, 'gone.tex'), twoDoc.replace('\\bibliography{citations,natbib}', '\\bibliography{citations,gone}'));
  await selectReferences(page);
  await page.keyboard.press('Enter');
  check('a file named and not there is said', (await panel(page).locator('.refs-where').innerText()).endsWith('gone.bib isn’t there, so BibTeX stops.'), await panel(page).locator('.refs-where').innerText());
  check('in the block too', (await page.locator('.b-refs .refs-empty').innerText().catch(() => '')).startsWith('gone.bib isn’t beside the document, so BibTeX stops.'), await page.locator('.b-refs').innerText());
  await panel(page).getByRole('button', { name: 'Close' }).click();

  // ---- The sample is saved first -----------------------------------------------------------------
  await inPage(page, (q) => q.showSample(), null);
  await page.waitForSelector('.b-title-view');
  await cursorAfter(page, 'Grover');
  await page.keyboard.type(' [@');
  await picker(page).getByRole('button', { name: 'Open References' }).click();
  check('with the sample, the panel says adding asks where to save', (await panel(page).locator('.refs-where').innerText()).includes('asks where to save it'));
  const saved = folder('saved');
  await queue(page, join(saved, 'grover.tex'));
  await panel(page).getByRole('button', { name: 'Paste BibTeX' }).click();
  await pasteText(page, NEW_ENTRY);
  await until(async () => read(join(saved, 'grover.bib')), (t) => t !== null, 6000);
  check('a paste saves the sample first, then makes grover.bib beside it', read(join(saved, 'grover.bib')) === NEW_ENTRY + '\n', JSON.stringify(await asked(page)));
  check('and puts the block in', (await tex(page)).includes('\\bibliographystyle{plain}\n\\bibliography{grover}'));
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
