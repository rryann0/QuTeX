// v0.2 step 4 in the real editor, in Playwright's WebKit: the notation
// helpers (docs/SPEC.md, "Notation helpers"). Typing |psi>, <psi| and <a|b>
// in text, in an equation and in inline math, ⌘Z after each, things that
// must stay as typed, a ket in MathLive as one unit; the toolbar's |ψ⟩ menu
// by pointer and by keyboard: Ket and Bra in text, in an equation, in its
// LaTeX and with a block selected, a state and a gate as their definitions
// and, with Settings' "Put in the symbol alone", as their symbols; the
// braket line added to the preamble; the toolbar, wider by the |ψ⟩ button,
// at 1280 and 1000 (narrower windows: scripts/narrow-check.ts). What the app wrote is read back byte for byte and
// compiled with latexmk at the end.
// Starts its own Vite server.
//
//   node scripts/notation-check.ts

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1429, strictPort: true } });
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

const inEditor = <T, A>(page: Page, fn: (ed: Editor, arg: A) => T, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
      return (0, eval)(`(${source})`)(ed, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
const settle = (page: Page, ms = 150) => page.waitForTimeout(ms);

// A short paper with no braket line, so the app has to add it.
const START = `\\documentclass[11pt]{article}
\\usepackage{amsmath}

\\begin{document}

\\section{Kets}
Start here.

\\begin{equation}
  a + b
\\end{equation}

End here.

\\end{document}
`;

async function open(page: Page, name: string, text = START) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await settle(page, 100);
}

async function cursorAfter(page: Page, text: string) {
  const found = await inEditor(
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
  if (!found) throw new Error(`text not found: ${text}`);
  await settle(page, 50);
}

// The LaTeX of each equation, top to bottom.
const equations = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const out: string[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'equation' && out.push(n.attrs.latex as string)));
      return out;
    },
    null,
  );

// The paragraph holding `text`, as written (its line in the file).
const line = async (page: Page, text: string) => (await tex(page)).split('\n').find((l) => l.includes(text)) ?? '';

// In WebKit, Playwright types | as the Backslash key with no Shift, which
// MathLive takes as \ (it reads the key's place); a real keyboard sends
// Shift with it.
async function typeMath(page: Page, text: string) {
  for (const ch of text) {
    if (ch === '|') await page.keyboard.press('Shift+Backslash');
    else await page.keyboard.type(ch);
    await page.waitForTimeout(30);
  }
  await settle(page, 120);
}

// Waits until a math field has the keyboard: it takes it a frame after it
// is put on the page.
async function fieldReady(page: Page) {
  await page.waitForFunction(() => document.activeElement?.tagName === 'MATH-FIELD', null, { timeout: 5000 });
  await settle(page, 100);
}

const fieldLatex = (page: Page) => page.evaluate(() => (document.activeElement as HTMLElement & { getValue?: (f: string) => string }).getValue?.('latex') ?? null);
const activeTag = (page: Page) => page.evaluate(() => document.activeElement?.tagName.toLowerCase() ?? '');

// What the app wrote, read back and compiled at the end.
const written: { name: string; text: string }[] = [];

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1429/');
  await page.waitForFunction(() => 'qutex' in window);
  await page.evaluate(() => localStorage.removeItem('qutex-ket-symbols'));

  const ketButton = page.getByRole('button', { name: 'Kets, states and gates' });
  const menu = page.getByRole('menu', { name: 'Kets, states and gates' });
  const item = (name: string | RegExp) => menu.getByRole('menuitem', { name });
  const notes = () => page.locator('.notice .notice-text').allInnerTexts();

  // ---- Typing in text --------------------------------------------------------------------
  await open(page, 'typed.tex');
  await cursorAfter(page, 'Start here.');
  await page.keyboard.type(' The state |psi> and |Phi+> and <phi| and <a|b> and |0>|1>.');
  await settle(page, 300);
  check(
    'typed |psi>, |Phi+>, <phi|, <a|b> and |0>|1> become kets, a bra and a braket',
    (await line(page, 'The state')) === 'Start here. The state $\\ket{\\psi}$ and $\\ket{\\Phi^+}$ and $\\bra{\\phi}$ and $\\braket{a|b}$ and $\\ket{0}$$\\ket{1}$.',
    await line(page, 'The state'),
  );
  check('the braket line is added to the preamble', (await tex(page)).includes('\\usepackage{amsmath}\n\\usepackage{braket}\n'), (await tex(page)).slice(0, 120));
  check('a notice says so', (await notes()).some((n) => n.includes('\\usepackage{braket}')), JSON.stringify(await notes()));
  check('the cursor is after the last ket, in the text', (await activeTag(page)) === 'div' && (await inEditor(page, (ed) => ed.state.selection.$from.parent.textContent.endsWith('.'), null)));
  written.push({ name: 'typed', text: await tex(page) });

  await page.keyboard.type(' Then |chi>');
  await settle(page);
  await page.keyboard.press('Meta+z');
  await settle(page);
  check('⌘Z gives back |chi> as typed', (await line(page, 'Then')).endsWith('Then \\textbar{}chi\\textgreater{}'), await line(page, 'Then'));
  await page.keyboard.press('Meta+Shift+z');
  await settle(page);
  check('⇧⌘Z makes it the ket again', (await line(page, 'Then')).endsWith('Then $\\ket{\\chi}$'), await line(page, 'Then'));

  await open(page, 'plain.tex');
  await cursorAfter(page, 'End here.');
  await page.keyboard.type(' So x |a b> y, a<b and c>d, |> and || > 1.');
  await settle(page, 200);
  check(
    'a | and > with a space between, a < b, an empty |> and || > stay as typed',
    (await line(page, 'End here.')) === 'End here. So x \\textbar{}a b\\textgreater{} y, a\\textless{}b and c\\textgreater{}d, \\textbar{}\\textgreater{} and \\textbar{}\\textbar{} \\textgreater{} 1.',
    await line(page, 'End here.'),
  );
  check('nothing typed there needs braket', !(await tex(page)).includes('braket'));

  // ---- Typing in math --------------------------------------------------------------------
  await open(page, 'math.tex');
  await cursorAfter(page, 'Start here.');
  await page.getByRole('button', { name: 'Equation', exact: true }).click();
  await fieldReady(page);
  await typeMath(page, 'U|psi>+|->+<a|b>');
  check('in an equation, |psi>, |-> and <a|b> become a ket, a ket and a braket', (await fieldLatex(page)) === 'U\\ket{\\psi}+\\ket{-}+\\braket{a|b}', String(await fieldLatex(page)));
  await page.keyboard.press('Meta+z');
  await settle(page);
  check('⌘Z in the equation gives back b> as typed', (await fieldLatex(page)) === 'U\\ket{\\psi}+\\ket{-}+\\bra{a}b>', String(await fieldLatex(page)));
  await page.keyboard.press('Meta+Shift+z');
  await settle(page);
  await typeMath(page, '+|x|>0');
  check('|x| > 0 stays an absolute value', (await fieldLatex(page)) === 'U\\ket{\\psi}+\\ket{-}+\\braket{a|b}+|x|>0', String(await fieldLatex(page)));
  await page.keyboard.press('Escape');
  await settle(page);
  check('the equation is written with them', (await equations(page))[0] === 'U\\ket{\\psi}+\\ket{-}+\\braket{a|b}+|x|>0', JSON.stringify(await equations(page)));

  // Inline math, opened with $.
  await cursorAfter(page, 'End here.');
  await page.keyboard.type(' Let $');
  await fieldReady(page);
  await typeMath(page, '|0>');
  await page.keyboard.type('$');
  await page.keyboard.type(' be.');
  await settle(page);
  check('in inline math, |0> becomes a ket', (await line(page, 'End here.')) === 'End here. Let $\\ket{0}$ be.', await line(page, 'End here.'));

  // A ket in MathLive is one unit: the arrow keys step over it, ⌫ deletes it.
  await open(page, 'whole.tex', START.replace('  a + b', '  a\\ket{\\psi}b'));
  await page.locator('.b-eq-view').first().click();
  await fieldReady(page);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('Q');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('R');
  await settle(page);
  check('the arrow keys step over a ket in an equation', (await fieldLatex(page)) === 'aR\\ket{\\psi}Qb', String(await fieldLatex(page)));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Backspace');
  await settle(page);
  check('⌫ deletes the ket whole', (await fieldLatex(page)) === 'aRQb', String(await fieldLatex(page)));
  await page.keyboard.press('Escape');

  // ---- The |ψ⟩ menu, by pointer ---------------------------------------------------------------
  await open(page, 'menu.tex');
  await cursorAfter(page, 'Start here.');
  await page.keyboard.type(' Take ');
  await ketButton.click();
  check('the |ψ⟩ button opens the menu', (await menu.count()) === 1 && (await ketButton.getAttribute('aria-expanded')) === 'true');
  check('it has Ket, Bra, eight states, five gates and Settings', (await menu.getByRole('menuitem').count()) === 16, String(await menu.getByRole('menuitem').count()));
  check('opened by pointer, the keyboard stays in the document', (await activeTag(page)) === 'div');
  check('Ket shows what to type for it', (await item(/^Ket:/).innerText()).includes('|psi>'), await item(/^Ket:/).innerText());
  await item('Plus state').hover();
  check('pointing at |+⟩ shows its definition at the foot', (await menu.locator('.ket-preview .katex-mathml annotation').textContent())?.trim() === '\\ket{+} = \\frac{1}{\\sqrt{2}}(\\ket{0} + \\ket{1})');
  check('the foot says it puts in the definition', (await menu.locator('.ket-settings').innerText()).startsWith('Puts in the definition.'));
  await item(/^Ket:/).click();
  await fieldReady(page);
  check('Ket closes the menu and opens inline math for its name', (await menu.count()) === 0 && (await activeTag(page)) === 'math-field');
  await typeMath(page, 'psi');
  await page.keyboard.press('Escape');
  await page.keyboard.type(' now.');
  await settle(page);
  check('the name typed in the empty ket is written, its Greek letter a letter', (await line(page, 'Take')) === 'Start here. Take $\\ket{\\psi}$ now.', await line(page, 'Take'));

  await ketButton.click();
  await item('Bell state Phi plus').click();
  await fieldReady(page);
  await settle(page);
  const eqs = await equations(page);
  check('a Bell state goes in as a new equation under the paragraph, written out', eqs[0] === '\\ket{\\Phi^+} = \\frac{1}{\\sqrt{2}}(\\ket{00} + \\ket{11})', JSON.stringify(eqs));
  check('the new equation is open for typing', (await activeTag(page)) === 'math-field');
  await page.keyboard.press('Escape');
  await settle(page);
  const numbers = await page.locator('.b-eq-view .eqn').allInnerTexts();
  check('the equation below it is numbered (2) on the page now', JSON.stringify(numbers) === '["(1)","(2)"]', JSON.stringify(numbers));

  // While typing in an equation: at the caret. (Clicking an equation below
  // one that joins the paragraph above: the click opens it.)
  await page.locator('.b-eq-view').nth(1).click();
  await fieldReady(page);
  await page.keyboard.press('End');
  await typeMath(page, '+');
  await ketButton.click();
  check('the menu opened by pointer leaves the keyboard in the equation', (await activeTag(page)) === 'math-field');
  await item('Hadamard gate').click();
  await settle(page);
  check(
    'a gate picked while typing an equation goes in at the caret',
    (await fieldLatex(page)) === 'a+b+H=\\frac{1}{\\sqrt2}\\begin{pmatrix}1 & 1\\\\ 1 & -1\\end{pmatrix}',
    String(await fieldLatex(page)),
  );
  await ketButton.click();
  await item(/^Bra:/).click();
  await typeMath(page, 'phi');
  await page.keyboard.press('Escape');
  await settle(page);
  check('Bra in an equation: an empty bra at the caret, its name typed', (await equations(page))[1].endsWith('\\end{pmatrix}\\bra{\\phi}'), JSON.stringify(await equations(page)));

  // In the equation's LaTeX.
  await page.locator('.b-eq-view').nth(1).click();
  await page.getByRole('button', { name: 'LaTeX', exact: true }).click();
  await settle(page);
  await page.keyboard.press('Meta+ArrowDown');
  await ketButton.click();
  await item(/^Ket:/).click();
  await page.keyboard.type('\\chi');
  await settle(page);
  check('Ket in the LaTeX box puts \\ket{} in with the caret between its braces', (await equations(page))[1].endsWith('\\bra{\\phi}\\ket{\\chi}'), JSON.stringify(await equations(page)));
  await page.keyboard.press('Escape');
  await settle(page);

  // A block selected, no text cursor: a new equation.
  await inEditor(
    page,
    (ed) => {
      let at = -1;
      ed.state.doc.forEach((n, p) => void (at < 0 && n.type.name === 'equation' && (at = p)));
      ed.chain().focus().setNodeSelection(at).run();
    },
    null,
  );
  await settle(page);
  const before = (await equations(page)).length;
  await ketButton.click();
  await item(/^Ket:/).click();
  await fieldReady(page);
  await typeMath(page, '1');
  await page.keyboard.press('Escape');
  await settle(page);
  check('Ket with a block selected makes a new equation holding the ket', (await equations(page)).length === before + 1 && (await equations(page))[1] === '\\ket{1}', JSON.stringify(await equations(page)));

  await ketButton.click();
  await page.mouse.click(700, 600);
  await settle(page);
  check('a click elsewhere closes the menu', (await menu.count()) === 0);
  written.push({ name: 'menu', text: await tex(page) });

  // ---- The |ψ⟩ menu, by keyboard --------------------------------------------------------------
  await open(page, 'keys.tex');
  await cursorAfter(page, 'End here.');
  await ketButton.focus();
  await page.keyboard.press('Enter');
  await settle(page);
  const focused = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '');
  check('Return on the button opens the menu with the keyboard on Ket', (await menu.count()) === 1 && (await focused()).startsWith('Ket'), await focused());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  check('↓ ↓ goes to the first state', (await focused()) === 'Ket 0', await focused());
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  check('→ → goes to |+⟩', (await focused()) === 'Plus state', await focused());
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  check('↓ ↓ goes to the gate below it', (await focused()) === 'Pauli Y gate', await focused());
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await fieldReady(page);
  await page.keyboard.press('Escape');
  await settle(page);
  check('Return picks it: X written out as a new equation', (await equations(page)).at(-1) === 'X = \\begin{pmatrix} 0 & 1 \\\\ 1 & 0 \\end{pmatrix}', JSON.stringify(await equations(page)));
  await ketButton.focus();
  await page.keyboard.press('ArrowDown');
  await settle(page);
  check('↓ on the button opens it too', (await menu.count()) === 1);
  await page.keyboard.press('Escape');
  await settle(page);
  check('Esc closes it and the keyboard goes back to the button', (await menu.count()) === 0 && (await focused()) === 'Kets, states and gates', await focused());
  await page.keyboard.press('Enter');
  await settle(page);
  await page.keyboard.press('Tab');
  await settle(page);
  check('Tab out of it closes it', (await menu.count()) === 0);

  // ---- Settings' "Put in the symbol alone" ----------------------------------------------------
  // Reached from the menu's foot, which opens Settings at its General pane.
  await ketButton.click();
  await settle(page);
  const [settings] = await Promise.all([context.waitForEvent('page'), menu.locator('.ket-settings').click()]);
  await settings.waitForSelector('.settings-tab[aria-selected="true"]');
  check('the menu’s Settings… opens Settings at General', (await settings.locator('.settings-tab[aria-selected="true"]').innerText()) === 'General' && new URL(settings.url()).searchParams.get('pane') === 'general', settings.url());
  const tick = settings.getByRole('checkbox', { name: /Put in the symbol alone/ });
  await tick.waitFor();
  check('Settings has "Put in the symbol alone", off', (await tick.count()) === 1 && !(await tick.isChecked()));
  await tick.check();
  await settings.close();

  await open(page, 'alone.tex');
  await cursorAfter(page, 'Start here.');
  await page.keyboard.type(' Take ');
  await ketButton.click();
  await settle(page);
  check('the foot says it puts in the symbol alone', (await menu.locator('.ket-settings').innerText()).startsWith('Puts in the symbol alone.'));
  await item('Bell state Psi minus').click();
  await settle(page);
  await page.keyboard.type(' now.');
  check('with it, a state goes in as its symbol in the sentence', (await line(page, 'Take')) === 'Start here. Take $\\ket{\\Psi^-}$ now.', await line(page, 'Take'));
  await ketButton.click();
  await item('CNOT gate').click();
  await fieldReady(page);
  await page.keyboard.press('Escape');
  await settle(page);
  check(
    'and a gate as its matrix alone, a new equation',
    (await equations(page))[0] === '\\begin{pmatrix} 1 & 0 & 0 & 0 \\\\ 0 & 1 & 0 & 0 \\\\ 0 & 0 & 0 & 1 \\\\ 0 & 0 & 1 & 0 \\end{pmatrix}',
    JSON.stringify(await equations(page)),
  );
  written.push({ name: 'alone', text: await tex(page) });
  await page.evaluate(() => localStorage.removeItem('qutex-ket-symbols'));

  // A gate picked while typing inline math, in a paper with no amsmath: its
  // pmatrix needs amsmath, so the app adds that line too.
  await open(page, 'no-ams.tex', START.replace('\\usepackage{amsmath}\n', '').replace(/\\begin\{equation\}[\s\S]*?\\end\{equation\}\n\n/, ''));
  await cursorAfter(page, 'Start here.');
  await page.keyboard.type(' Then $');
  await fieldReady(page);
  await ketButton.click();
  await item('Pauli X gate').click();
  await settle(page);
  await page.keyboard.type('$');
  await page.keyboard.type(' flips it.');
  await settle(page);
  check(
    'a gate picked in inline math goes in at the caret',
    (await line(page, 'Then')) === 'Start here. Then $X = \\begin{pmatrix} 0 & 1 \\\\ 1 & 0 \\end{pmatrix}$ flips it.',
    await line(page, 'Then'),
  );
  check('and the app adds amsmath for its matrix', (await tex(page)).includes('\\usepackage{amsmath}'));
  written.push({ name: 'no-ams', text: await tex(page) });

  // ---- The toolbar at narrower widths -------------------------------------------------------
  // The |ψ⟩ button made the toolbar wider. With the sample (its Sample tag
  // and Save…) it didn't fit the real window's 1280 even before; now the
  // buttons on the right show their icons only, then the file name is cut,
  // and both come back as the window widens.
  const bar = () =>
    page.evaluate(() => {
      const h = document.querySelector<HTMLElement>('.titlebar')!;
      const end = h.getBoundingClientRect().left + h.clientWidth - parseFloat(getComputedStyle(h).paddingRight);
      const d = h.querySelector<HTMLElement>('.docname')!;
      const n = h.querySelector<HTMLElement>('.docname-text')!;
      return {
        step: h.classList.contains('tight-2') ? 2 : h.classList.contains('tight') ? 1 : 0,
        fits: h.querySelector('.seg')!.getBoundingClientRect().right <= end + 0.5,
        spills: d.scrollWidth > d.clientWidth + 1,
        cut: n.scrollWidth > n.clientWidth + 1,
        rows: !!document.querySelector('.toolrow'),
        name: Math.round(n.clientWidth),
      };
    });
  await page.evaluate(() => (window as unknown as Required<DevHooks>).qutex.showSample());
  await page.waitForSelector('.b-title-view');
  await page.setViewportSize({ width: 1280, height: 821 });
  await settle(page, 300);
  let b = await bar();
  check('at 1280 with the sample, the whole toolbar fits, the buttons on the right as icons', b.fits && b.step === 2 && !b.cut, JSON.stringify(b));
  check(
    'and they keep their names and tooltips',
    (await page.getByRole('button', { name: 'Compile', exact: true }).getAttribute('title')) === 'Compile now (⌘↩)' &&
      (await page.getByRole('button', { name: 'Save…' }).count()) === 1 &&
      (await page.getByRole('button', { name: 'Open PDF' }).count()) === 1 &&
      (await page.getByRole('radio', { name: 'Panes' }).count()) === 1 &&
      (await page.evaluate(() => {
        // The PDF's state, whichever it is now: its tooltip says its words.
        const state = document.querySelector<HTMLElement>('.titlebar .compile-state');
        const words = state?.querySelector('.lbl')?.textContent ?? '';
        return words !== '' && state?.title === words;
      })),
  );
  await open(page, 'homework-3-entanglement-and-bell-states.tex');
  await page.setViewportSize({ width: 1030, height: 700 });
  await settle(page, 300);
  b = await bar();
  // It is cut to no less than 120px before the toolbar takes a second row
  // (scripts/narrow-check.ts has the narrower windows).
  check('at 1030 a long file name is cut short, to 120px or more, in one row, and nothing spills', b.fits && b.cut && !b.rows && b.name >= 119 && !b.spills, JSON.stringify(b));
  await page.setViewportSize({ width: 1470, height: 956 });
  await settle(page, 300);
  b = await bar();
  check('back at 1470 the name comes back whole', b.fits && !b.cut, JSON.stringify(b));
  // A name this long leaves no room for the labels at 1470; at 1800 there is.
  await page.setViewportSize({ width: 1800, height: 956 });
  await settle(page, 300);
  b = await bar();
  check('and with room for them, the labels too', b.fits && b.step < 2 && !b.cut, JSON.stringify(b));
  await page.setViewportSize({ width: 1470, height: 956 });

  // ---- What was written reads back as written -------------------------------------------------
  for (const { name, text } of written) {
    await open(page, `${name}-again.tex`, text);
    check(`${name} opens again byte for byte`, (await tex(page)) === text);
  }
} finally {
  await browser.close();
  await server.close();
}

// ---- What the app wrote, compiled ----------------------------------------------------
const latexmk = '/Library/TeX/texbin/latexmk';
const work = mkdtempSync(join(tmpdir(), 'qutex-notation-'));
let keep = false;
try {
  for (const { name, text } of written) {
    writeFileSync(join(work, `${name}.tex`), text);
    try {
      execFileSync(latexmk, ['-pdf', '-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], { cwd: work, stdio: 'pipe', timeout: 120000 });
      check(`latexmk compiles ${name}`, true);
    } catch (e) {
      keep = true;
      const out = String((e as { stdout?: Buffer }).stdout ?? e);
      check(`latexmk compiles ${name}`, false, out.split('\n').filter((l) => l.startsWith('!')).join('\n') || out.slice(-400));
    }
  }
} finally {
  if (keep) console.log(`Kept for a look: ${work}`);
  else rmSync(work, { recursive: true, force: true });
}

console.log(`${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
