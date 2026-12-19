// Footnotes (v0.5 step 7, round 3) in Playwright's WebKit: the numbers in
// the line and the texts under their blocks; a new one by the toolbar's
// button; typing, bold, math, a cite and undo in one; the keys into and out
// of it; taking one out; REVTeX's, numbered as cites; the file as written.
// Starts its own Vite server.
//
//   node scripts/footnote-check.ts [folder for pictures]

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (name: string) => readFileSync(new URL(`../tests/fixtures/${name}`, import.meta.url), 'utf8');
const source = fixture('footnotes.tex');
const PORT = Number(process.env.PORT ?? 1441);
const shots = process.argv[2];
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

try {
  const page = await (await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 })).newPage();
  page.on('pageerror', (e) => check('no errors in the page', false, e.stack ?? e.message));
  page.on('console', (m) => m.type() === 'error' && check('no errors in the console', false, m.text()));
  const picture = async (name: string) => void (shots && (await page.screenshot({ path: join(shots, `${name}.png`) })));
  const tex = () => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
  const open = async (name: string, text: string) => {
    await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
    await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text);
  };
  // Where the keyboard is: a footnote's text, the page, or neither.
  const place = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      return a?.classList.contains('fn-text') ? `footnote ${a.previousElementSibling!.textContent}` : a?.classList.contains('ProseMirror') ? 'page' : (a?.tagName ?? '');
    });
  const inField = () => page.waitForFunction(() => document.activeElement?.nodeName === 'MATH-FIELD');
  const selection = () => page.evaluate(() => {
    const s = (window as unknown as { qutexEditor: Editor }).qutexEditor.state.selection;
    return `${s.$from.parent.type.name} ${s.$from.parentOffset}`;
  });
  const marks = () => page.locator('.fn-mark').allInnerTexts();
  const block = (words: string) => page.locator('.ProseMirror > .block').filter({ hasText: words }).first();
  const cursorAt = (words: string) =>
    page.evaluate((w) => {
      const e = (window as unknown as { qutexEditor: Editor }).qutexEditor;
      let at = -1;
      e.state.doc.descendants((n, pos) => void (n.isText && at < 0 && n.text!.includes(w) && (at = pos + n.text!.indexOf(w) + w.length)));
      e.commands.setTextSelection(at);
      e.view.focus();
    }, words);

  // The samples' one picture, as they are saved nowhere.
  await page.route('**/__qutex/image?*', (r) => r.fulfill({ path: join(root, 'tests/fixtures/figures/grover-success.pdf'), contentType: 'application/pdf' }));
  await page.goto(`http://localhost:${PORT}/`);
  await page.waitForFunction(() => 'qutex' in window);
  await open('footnotes.tex', source);
  check('numbered as the PDF prints them, the raw one counted', (await marks()).join() === '1,2,3,4,6', (await marks()).join());
  const first = block('One of');
  check('both texts under their paragraph', (await first.locator('.fn-item').count()) === 2 && (await first.locator('.fn-text').first().innerText()).startsWith('Checking them one at a time'), await first.innerText());
  check('math and a cite drawn in them', (await first.locator('.fn-text .katex').count()) === 1 && (await first.locator('.fn-text .ref').getAttribute('data-num')) === '[1]');
  check('a \\ref to a footnote shows its number', (await block('The count in footnote').locator('.ref').getAttribute('data-num')) === '2');
  check('in a list and a lemma too', (await page.locator('.b-list .fn-item').count()) === 1 && (await page.locator('.b-thm .fn-item').count()) === 1);
  await picture('footnotes');

  // Typing in one.
  await first.locator('.fn-text em').click();
  check('a click goes into the text', (await place()) === 'footnote 2', await place());
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.type(' Each costs "one" |x>');
  await page.keyboard.type(' and $');
  await inField();
  await page.keyboard.type('N');
  await page.keyboard.press('Escape');
  await page.keyboard.type(' tries');
  check('typed as in any text: quotes, a ket, math', (await tex()).includes("A \\emph{query} is one call of the oracle. Each costs ``one'' $\\ket{x}$ and $N$ tries}"), await tex());
  check('still in the footnote after math', (await place()) === 'footnote 2', await place());
  await page.keyboard.press('Meta+b');
  await page.keyboard.type(' in all');
  await page.keyboard.press('Meta+b');
  check('⌘B makes bold', (await tex()).includes('$N$ tries\\textbf{ in all}}'), (await tex()).slice(300, 900));
  check('and the toolbar’s Bold is for it', !(await page.locator('button[aria-label="Bold"]').isDisabled()));
  await picture('footnote-typing');
  await page.keyboard.type('[@');
  await page.locator('.cite-picker').waitFor();
  const at = (await first.locator('.fn-text').nth(1).boundingBox())!;
  const pick = (await page.locator('.cite-picker').boundingBox())!;
  check('the cite picker opens at the cursor in it', pick.y > at.y && pick.y < at.y + at.height + 40, `${pick.y} for ${at.y}`);
  await page.keyboard.press('Enter');
  check('and cites there', (await tex()).includes('\\cite{grover}}') && (await place()) === 'footnote 2', await place());
  for (let i = 0; i < 20 && (await tex()) !== source; i++) await page.keyboard.press('Meta+z');
  check('⌘Z takes it all back, byte for byte', (await tex()) === source, await tex());

  // Keys in and out.
  await cursorAt('is marked.');
  await page.keyboard.press('ArrowRight');
  check('→ stops on the number', (await page.evaluate(() => (window as unknown as { qutexEditor: Editor }).qutexEditor.state.selection.toJSON().type)) === 'node');
  await page.keyboard.press('Enter');
  check('↩ goes into its text, at the start', (await place()) === 'footnote 1' && (await selection()) === 'footnote 0', `${await place()} ${await selection()}`);
  await page.keyboard.press('ArrowDown');
  check('↓ goes to the next one', (await place()) === 'footnote 2', await place());
  await page.keyboard.press('ArrowUp');
  check('↑ goes back', (await place()) === 'footnote 1', await place());
  await page.keyboard.press('Escape');
  check('Esc goes back to the line, after the number', (await place()) === 'page' && (await selection()).startsWith('paragraph'), `${await place()} ${await selection()}`);
  await page.keyboard.type('X');
  check('and typing goes on there', (await tex()).includes('\\cite{grover}.}X Grover'), (await tex()).slice(300, 700));
  await page.keyboard.press('Meta+z');
  await page.locator('.fn-mark').nth(1).click();
  check('a click on the number goes into its text', (await place()) === 'footnote 2', await place());
  await page.keyboard.press('ArrowDown');
  check('↓ from the last goes to the block below', (await place()) === 'page' && (await page.locator('.ProseMirror > .selected').innerText()).startsWith('The count'), await place());

  // Math in one, clicked from the page.
  await first.locator('.fn-text .katex').click();
  await inField();
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.type('+1');
  await page.keyboard.press('Escape');
  check('a formula in one opens at a click and closes into its text', (await place()) === 'footnote 1' && (await tex()).includes('about $N/2+1$ tries'), `${await place()} ${(await tex()).slice(300, 500)}`);
  await page.keyboard.press('Meta+z');
  await cursorAt('one at a time takes about ');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await inField();
  await page.keyboard.press('Escape');
  check('and opens with → and ↩', (await place()) === 'footnote 1' && (await tex()) === source, await place());

  // A new one, by the button.
  const button = page.locator('button[aria-label="Footnote"]');
  await cursorAt('leaves out the checks');
  await button.click();
  check('the button puts one in, its text ready', (await place()) === 'footnote 3' && (await marks()).join() === '1,2,3,4,5,7', `${await place()} ${(await marks()).join()}`);
  await picture('footnote-new');
  await page.keyboard.type('They cost one more query each.');
  check('typed and written', (await tex()).includes('leaves out the checks\\footnote{They cost one more query each.}.'), await tex());
  check('off inside a footnote', await button.isDisabled());
  await page.keyboard.press('Enter');
  check('↩ goes back to the line', (await place()) === 'page', await place());
  await page.keyboard.press('Backspace');
  check('Backspace selects it first', (await marks()).length === 6);
  await page.keyboard.press('Backspace');
  check('then takes it out', (await marks()).length === 5 && !(await tex()).includes('one more query'), await tex());
  await button.click();
  await page.keyboard.press('Escape');
  check('one left empty goes', (await marks()).length === 5 && !(await tex()).includes('\\footnote{}'));

  // In a heading and in captions, written as LaTeX needs it there.
  await cursorAt('The search');
  check('on in a heading', await button.isEnabled());
  await button.click();
  await page.keyboard.type('Sample note.');
  check('a heading’s stays out of the contents', (await tex()).includes('\\section[The search]{The search\\protect\\footnote{Sample note.}}') && (await place()) === 'footnote 1', (await tex()).slice(200, 500));
  check('the rest count on from it', (await marks()).join() === '1,2,3,4,5,7', (await marks()).join());
  check('and the outline shows the title alone', (await page.locator('.outline').innerText()).includes('The search') && !(await page.locator('.outline').innerText()).includes('Sample note'));
  await page.keyboard.press('Escape');
  for (let i = 0; i < 20 && (await tex()) !== source; i++) await page.keyboard.press('Meta+z');
  check('⌘Z takes it back', (await tex()) === source);
  const places = fixture('footnotes-places.tex');
  await open('footnotes-places.tex', places);
  check('in headings and captions, numbered in order', (await marks()).join() === '1,2,3,4,5,6,7,8', (await marks()).join());
  const texts = (kind: string) => page.locator(`.ProseMirror > ${kind} .fn-text`).allInnerTexts();
  check('a caption’s texts are under its figure or table', (await texts('.b-image')).join('|') === 'Of measuring the marked item.|The second note of one caption.' && (await texts('.b-table')).join() === 'A caption of one line.', `${(await texts('.b-image')).join('|')} ${(await texts('.b-table')).join()}`);
  await page.locator('.b-image').first().scrollIntoViewIfNeeded();
  await picture('footnotes-captions');
  await cursorAt('after each step');
  await button.click();
  await page.keyboard.type('Between them.');
  const written = await tex();
  check('a third in the caption takes its place', (await marks()).length === 9 && written.includes('\\addtocounter{footnote}{3}') && written.includes('after each step\\footnotemark[\\numexpr\\value{footnote}-1\\relax], whose') && written.includes('\n\\footnotetext[\\numexpr\\value{footnote}-1\\relax]{Between them.}\n'), written.slice(500, 1500));
  await page.keyboard.press('Escape');
  await cursorAt('CNOT');
  check('off in a table’s cell, where LaTeX loses it', await button.isDisabled());
  for (let i = 0; i < 20 && (await tex()) !== places; i++) await page.keyboard.press('Meta+z');
  check('⌘Z gives the file back, byte for byte', (await tex()) === places);
  await open('footnotes.tex', source);

  // Pasted text goes in as one run.
  await first.locator('.fn-text em').click();
  await page.keyboard.press('Meta+ArrowRight');
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.setData('text/plain', ' Two lines,\nwith $x^2$.');
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  });
  check('pasted lines go in as one run, math read', (await tex()).includes('of the oracle. Two lines, with $x^2$.}'), (await tex()).slice(300, 800));

  await page.setViewportSize({ width: 735, height: 900 });
  await page.waitForTimeout(300);
  await picture('footnotes-narrow');
  await page.setViewportSize({ width: 1470, height: 956 });

  // REVTeX puts them in the reference list, numbered as cites.
  await open('footnotes-revtex.tex', fixture('footnotes-revtex.tex'));
  check('REVTeX’s are numbered after the list’s entries', (await marks()).join() === '[2],[3]', (await marks()).join());
  await picture('footnotes-revtex');
  await open('footnotes-places-revtex.tex', fixture('footnotes-places-revtex.tex'));
  check('its figures and tables letter their own', (await marks()).join() === '[1],[2],[3],a,b,[4],a,[5]', (await marks()).join());
} finally {
  await browser.close();
  await server.close();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
