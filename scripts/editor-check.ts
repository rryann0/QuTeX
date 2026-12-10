// Types into the editor in Playwright's WebKit (the engine Tauri uses on a
// Mac) and checks the LaTeX the document would be saved as: every sample file
// comes back byte for byte when nothing is edited, and each edit below changes
// the file the way it should and nothing else. Starts its own Vite server.
//
//   node scripts/editor-check.ts

import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import { readDocument } from '../src/latex/read.ts';
import { tableLatex } from '../src/latex/table.ts';
import type { TableData } from '../src/latex/table.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const load = (f: string) => readFileSync(new URL(f, fixtures), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1423, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
let failed = 0;
let passed = 0;

function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAILED: ${name}${detail ? `\n${detail}` : ''}`);
  }
}

// The first place the texts differ, for a failure message.
function firstDiff(a: string, b: string): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `  at ${i}:\n  got:      ${JSON.stringify(a.slice(Math.max(0, i - 40), i + 60))}\n  expected: ${JSON.stringify(b.slice(Math.max(0, i - 40), i + 60))}`;
}

async function open(page: Page, file: string, text = load(file)) {
  await page.evaluate(([n, t]) => (window as unknown as { showTex: (n: string, t: string) => void }).showTex(n, t), [file, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(100);
}

const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());

// Puts the cursor in the document just after `text` (or before it).
async function cursorAt(page: Page, text: string, where: 'after' | 'before' = 'after') {
  const found = await page.evaluate(
    ([t, w]) => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let pos = -1;
      ed.state.doc.descendants((node, p) => {
        if (pos >= 0 || !node.isText) return;
        const i = node.text!.indexOf(t);
        if (i >= 0) pos = p + i + (w === 'after' ? t.length : 0);
      });
      if (pos < 0) return false;
      ed.chain().focus().setTextSelection(pos).run();
      return true;
    },
    [text, where] as const,
  );
  if (!found) throw new Error(`text not found: ${text}`);
  await page.waitForTimeout(50);
}

const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    return el?.className?.toString() ?? el?.tagName ?? '';
  });

type Case = { name: string; file: string; run: (page: Page) => Promise<void>; expect: (original: string) => string };

// The file with its `n`th table (from 0) changed and written fresh, as the
// editor writes an edited table (src/latex/table.ts; its exact output is
// checked in tests/table.test.ts).
function freshTable(t: string, n: number, change: (d: TableData) => void): string {
  const b = readDocument(t).blocks.filter((x) => x.kind === 'table')[n] as TableData & { source: string };
  const d = structuredClone(b);
  change(d);
  return t.replace(b.source, tableLatex(d, '\n'));
}
const plain = (text: string) => ({ content: text ? [{ type: 'text' as const, text, marks: [] }] : [] });
const emptyRow = (n: number) => ({ cells: Array.from({ length: n }, () => plain('')) });

const cases: Case[] = [
  {
    name: 'typing at the end of a hard-wrapped paragraph writes it as one line',
    file: 'hand-written.tex',
    run: async (page) => {
      await cursorAt(page, 'basis:');
      await page.keyboard.type(' too');
    },
    expect: (t) =>
      t.replace(
        'The Hadamard gate is $H = (X + Z)/\\sqrt{2}$.\nIt maps the computational basis to the\n\\emph{diagonal} basis:',
        'The Hadamard gate is $H = (X + Z)/\\sqrt{2}$. It maps the computational basis to the \\emph{diagonal} basis: too',
      ),
  },
  {
    name: '⌘B makes the selected word bold',
    file: 'grover-sample.tex',
    run: async (page) => {
      await cursorAt(page, 'marked state is measured', 'before');
      await page.keyboard.down('Shift');
      for (let i = 0; i < 'marked'.length; i++) await page.keyboard.press('ArrowRight');
      await page.keyboard.up('Shift');
      await page.keyboard.press('Meta+b');
    },
    expect: (t) => t.replace('the marked state is measured', 'the \\textbf{marked} state is measured'),
  },
  {
    name: '$ starts inline math and the closing $ ends it',
    file: 'template-paper.tex',
    run: async (page) => {
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Let $');
      await page.waitForTimeout(150);
      // A letter keeps the cursor in the superscript (a digit would leave
      // it, as x^2 does in LaTeX); → leaves it.
      await page.keyboard.type('x^n');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type('$');
      await page.waitForTimeout(100);
      await page.keyboard.type(' be it.');
    },
    expect: (t) => t.replace('\\section{Introduction}\n', '\\section{Introduction}\n\nLet $x^n$ be it.\n'),
  },
  {
    name: 'the toolbar’s Inline math button starts inline math, as $ does',
    file: 'template-paper.tex',
    run: async (page) => {
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Let ');
      await page.getByRole('toolbar', { name: 'Text' }).getByRole('button', { name: 'Inline math' }).click();
      await page.waitForTimeout(150);
      await page.keyboard.type('x^n');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type('$');
      await page.waitForTimeout(100);
      await page.keyboard.type(' be it.');
    },
    expect: (t) => t.replace('\\section{Introduction}\n', '\\section{Introduction}\n\nLet $x^n$ be it.\n'),
  },
  {
    name: 'quotes and dashes typed become LaTeX’s',
    file: 'template-paper.tex',
    run: async (page) => {
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Pages 3--5 say "it\'s fine".');
    },
    expect: (t) => t.replace('\\section{Introduction}\n', "\\section{Introduction}\n\nPages 3--5 say ``it's fine''.\n"),
  },
  {
    name: '→ at the end of inline math leaves it',
    file: 'template-paper.tex',
    run: async (page) => {
      await cursorAt(page, 'Introduction');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Let $');
      await page.waitForTimeout(150);
      await page.keyboard.type('x^2');
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type(' be it.');
    },
    expect: (t) => t.replace('\\section{Introduction}\n', '\\section{Introduction}\n\nLet $x^2$ be it.\n'),
  },
  {
    name: 'the Equation button adds an equation that joins the paragraph above',
    file: 'grover-sample.tex',
    run: async (page) => {
      await cursorAt(page, 'queries on average');
      await page.getByRole('button', { name: 'Equation', exact: true }).click();
      await page.waitForTimeout(200);
      await page.keyboard.type('a+b');
      await page.keyboard.press('Escape');
    },
    expect: (t) => t.replace('\\sqrt{N}$ queries.\n', '\\sqrt{N}$ queries.\n\\begin{equation}\n  a+b\n\\end{equation}\n'),
  },
  {
    name: 'opening an equation and pressing Esc changes nothing',
    file: 'grover-sample.tex',
    run: async (page) => {
      await page.locator('.b-eq-view').first().click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
    },
    expect: (t) => t,
  },
  {
    name: 'an equation typed as LaTeX',
    file: 'grover-sample.tex',
    run: async (page) => {
      await page.locator('.b-eq-view').nth(1).click();
      await page.waitForTimeout(300);
      const latex = page.getByRole('button', { name: 'LaTeX', exact: true });
      if (!(await latex.isDisabled()) && (await latex.getAttribute('aria-pressed')) !== 'true') await latex.click();
      await page.getByLabel('Equation as LaTeX').click();
      await page.keyboard.press('Meta+ArrowDown');
      await page.keyboard.type(' + 0');
      await page.keyboard.press('Escape');
    },
    expect: (t) => t.replace('D = 2\\ket{s}\\bra{s} - I.', 'D = 2\\ket{s}\\bra{s} - I. + 0'),
  },
  {
    name: 'opening inline math and pressing Esc changes nothing',
    file: 'grover-sample.tex',
    run: async (page) => {
      await page.locator('.m-inline').first().click();
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
    },
    expect: (t) => t,
  },
  {
    name: '⌘⇧L adds a raw LaTeX block, written as typed',
    file: 'template-homework.tex',
    run: async (page) => {
      await cursorAt(page, 'Problem 1');
      await page.keyboard.press('Meta+Shift+l');
      await page.waitForTimeout(200);
      await page.keyboard.type('\\newpage % here');
      await page.keyboard.press('Escape');
    },
    expect: (t) => t.replace('\\section*{Problem 1}\n', '\\section*{Problem 1}\n\n\\newpage % here\n'),
  },
  {
    name: '/ then h and Enter makes a heading, numbered like its neighbours',
    file: 'template-homework.tex',
    run: async (page) => {
      await cursorAt(page, 'Problem 2');
      await page.keyboard.press('Enter');
      await page.keyboard.type('/h');
      await page.waitForTimeout(100);
      await page.keyboard.press('Enter');
      await page.keyboard.type('Problem 3');
    },
    expect: (t) => t.replace('\\section*{Problem 2}\n', '\\section*{Problem 2}\n\n\\section*{Problem 3}\n'),
  },
  {
    name: 'a list: Enter adds an item, Tab indents it, numbers nest as numbers',
    file: 'template-paper.tex',
    run: async (page) => {
      await cursorAt(page, 'Introduction');
      await page.getByRole('button', { name: 'List', exact: true }).click();
      await page.keyboard.type('One');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Two');
      await page.keyboard.press('Tab');
      await page.getByRole('button', { name: '1, 2, 3' }).click();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Three');
    },
    expect: (t) =>
      t.replace(
        '\\section{Introduction}\n',
        '\\section{Introduction}\n\n\\begin{itemize}\n  \\item One\n  \\begin{enumerate}\n    \\item Two\n  \\end{enumerate}\n  \\item Three\n\\end{itemize}\n',
      ),
  },
  {
    name: 'undo takes an edit back to the file as it was',
    file: 'grover-sample.tex',
    run: async (page) => {
      await cursorAt(page, 'One iteration');
      await page.keyboard.type(' of it');
      await page.waitForTimeout(600);
      await page.keyboard.press('Meta+z');
    },
    expect: (t) => t,
  },
  {
    name: 'editing a run-in paragraph keeps its \\paragraph title',
    file: 'run-in.tex',
    run: async (page) => {
      await cursorAt(page, 'one of which is marked');
      await page.keyboard.type(' twice');
    },
    expect: (t) =>
      t.replace('\\paragraph{Setup.} We are given $N$ items,\none of which is marked.', '\\paragraph{Setup.} We are given $N$ items, one of which is marked twice.'),
  },
  {
    name: 'the style menu turns a heading into a paragraph',
    file: 'template-homework.tex',
    run: async (page) => {
      await cursorAt(page, 'Problem 2');
      await page.getByLabel('Text style').selectOption('paragraph');
    },
    expect: (t) => t.replace('\\section*{Problem 2}', 'Problem 2'),
  },
  // Theorem blocks (v0.5 step 2), changed in place. The fields are clicked,
  // so one the text lay over (round 1's pictures found it) takes no click.
  {
    name: 'a note typed in a theorem’s brackets goes on its \\begin line',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'in the plane of');
      await page.locator('.thm-note-in').click();
      await page.keyboard.type('Rotation');
      await page.keyboard.press('Enter');
    },
    expect: (t) => t.replace('\\begin{lemma}\\label{lem:rotation}', '\\begin{lemma}[Rotation]\\label{lem:rotation}'),
  },
  {
    name: 'Esc in a theorem’s note field puts the old note back',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'iterations the marked item');
      await page.locator('.thm-note-in').click();
      await page.keyboard.press('Meta+a');
      await page.keyboard.type('Search');
      await page.keyboard.press('Escape');
    },
    expect: (t) => t,
  },
  // The real-app trial found ↩ dropping a note that can't be written, and
  // ")" wrapping away from its field.
  {
    name: 'a note with a ] outside braces stays in its field, edged in red, until Esc',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'in the plane of');
      const field = page.locator('.thm-note-in');
      await field.click();
      await page.keyboard.type('a]b');
      await page.keyboard.press('Enter');
      const kept = await field.evaluate((e) => [document.activeElement === e, e.getAttribute('aria-invalid'), (e as HTMLInputElement).value, e.getAttribute('title')]);
      if (kept[0] !== true || kept[1] !== 'true' || kept[2] !== 'a]b' || !String(kept[3]).includes(']')) throw new Error(`after ↩: ${JSON.stringify(kept)}`);
      await page.keyboard.press('Escape');
    },
    expect: (t) => t,
  },
  {
    name: 'a long note keeps its brackets and full stop on its field’s line',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'in the plane of');
      await page.locator('.thm-note-in').click();
      await page.keyboard.type('a note long enough to push the heading onto a second line of its own');
      const lines = await page.locator('.thm-keep', { has: page.locator('.thm-note-in') }).evaluate((e) => e.getClientRects().length);
      const top = await page.locator('.thm-note-in').evaluate((e) => e.getBoundingClientRect().top);
      const kind = await page.locator('.thm-kind-in').evaluate((e) => e.getBoundingClientRect().top);
      if (lines !== 1 || top <= kind) throw new Error(`the note's part has ${lines} line boxes; field at ${top}, kind at ${kind}`);
      await page.keyboard.press('Escape');
    },
    expect: (t) => t,
  },
  {
    name: 'a label typed after a theorem’s heading goes after its \\begin',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'cannot be improved');
      await page.locator('.thm-label-in input').click();
      await page.keyboard.type('rem:optimal');
      await page.keyboard.press('Enter');
    },
    expect: (t) => t.replace('\\begin{remark}\n', '\\begin{remark}\\label{rem:optimal}\n'),
  },
  {
    name: 'a theorem’s label changed in its heading is changed in the refs to it, a proof’s note included',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'Search needs');
      await page.locator('.thm-label-in input').click();
      await page.keyboard.press('Meta+a');
      await page.keyboard.type('cor:search');
      await page.keyboard.press('Enter');
      const note = await page.locator('.notice-text').last().innerText();
      if (note !== 'Renamed cor:queries to cor:search in 1 ref') throw new Error(`the notice says ${JSON.stringify(note)}`);
    },
    expect: (t) => t.replaceAll('cor:queries', 'cor:search'),
  },
  {
    name: 'a label typed key by key in Selected block takes its refs along, emptied on the way and past a label the equation has',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      const layout = (to: 'page' | 'panes') => page.evaluate((l) => (window as unknown as { qutex: { setLayout: (l: string) => void } }).qutex.setLayout(l), to);
      await layout('panes');
      try {
        await page.waitForTimeout(300);
        await cursorAt(page, 'Search needs');
        await page.getByRole('tab', { name: 'Selected block' }).click();
        const field = page.getByRole('region', { name: 'Selected block' }).getByRole('textbox', { name: 'Label' });
        await field.click();
        await page.keyboard.press('End');
        for (let i = 0; i < 'cor:queries'.length; i++) await page.keyboard.press('Backspace');
        await page.keyboard.type('eq:angle2');
        const note = await page.locator('.notice-text').last().innerText();
        if (note !== 'Renamed cor:queries to eq:angle2 in 1 ref') throw new Error(`the notice says ${JSON.stringify(note)}`);
      } finally {
        await layout('page');
        await page.waitForTimeout(300);
      }
    },
    expect: (t) => t.replaceAll('cor:queries', 'eq:angle2'),
  },
  {
    name: 'the kind’s menu in a theorem’s heading changes its environment',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'Search needs');
      await page.locator('.thm-kind-in').selectOption('lemma');
    },
    expect: (t) => t.replace('\\begin{corollary}\\label{cor:queries}', '\\begin{lemma}\\label{cor:queries}').replace('queries.\n\\end{corollary}', 'queries.\n\\end{lemma}'),
  },
  {
    name: 'typing in a theorem’s body changes that line alone',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'Two qubits need one');
      await page.keyboard.type(' more');
    },
    expect: (t) => t.replace('Two qubits need one iteration.', 'Two qubits need one more iteration.'),
  },
  {
    name: 'the style menu’s Paragraph takes a theorem apart, its text kept',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'Two qubits');
      await page.getByLabel('Text style').selectOption('paragraph');
    },
    expect: (t) => t.replace('\\begin{claim}\nTwo qubits need one iteration.\n\\end{claim}', 'Two qubits need one iteration.'),
  },
  {
    name: '↩ on an empty last line of a theorem leaves it, for a new paragraph after',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'than a constant.');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
    },
    expect: (t) => t.replace('a constant.\n\\end{remark}\n', 'a constant.\n\\end{remark}\n\nThen.\n'),
  },
  {
    name: '↩ ↩ at the end of the last theorem goes onto the empty line after it',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'one iteration.');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
    },
    expect: (t) => t.replace('one iteration.\n\\end{claim}\n', 'one iteration.\n\\end{claim}\n\nThen.\n'),
  },
  {
    name: '↩ on a theorem’s only line, empty, goes below and keeps the theorem',
    file: 'theorems-amsthm.tex',
    run: async (page) => {
      await cursorAt(page, 'Two qubits need one iteration.');
      for (let i = 0; i < 'Two qubits need one iteration.'.length; i++) await page.keyboard.press('Backspace');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
      // A theorem with nothing in it isn't written, so ↑ goes back to type in it.
      await page.keyboard.press('ArrowUp');
      await page.keyboard.type('Two.');
    },
    expect: (t) => t.replace('\\begin{claim}\nTwo qubits need one iteration.\n\\end{claim}\n', '\\begin{claim}\nTwo.\n\\end{claim}\n\nThen.\n'),
  },
  // ↩ ↩ at the end of an abstract leaves it, past what LaTeX keeps with it.
  {
    name: '↩ on an empty last line of an abstract leaves it, for a new paragraph after',
    file: 'grover-sample.tex',
    run: async (page) => {
      await cursorAt(page, 'marked state with certainty.');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
    },
    expect: (t) => t.replace('with certainty.\n\\end{abstract}\n', 'with certainty.\n\\end{abstract}\n\nThen.\n'),
  },
  {
    name: '↩ ↩ in a REVTeX abstract goes past its \\maketitle, as text before it prints above the title',
    file: 'template-aps.tex',
    run: async (page) => {
      await cursorAt(page, '[Abstract]');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
    },
    expect: (t) => t.replace('\\maketitle\n', '\\maketitle\n\nThen.\n'),
  },
  {
    name: '↩ ↩ in an IEEE abstract goes past its keywords',
    file: 'template-ieee.tex',
    run: async (page) => {
      await cursorAt(page, '[Abstract]');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Then.');
    },
    expect: (t) => t.replace('\\end{IEEEkeywords}\n', '\\end{IEEEkeywords}\n\nThen.\n'),
  },
  // Table blocks (v0.5 step 4): typing in cells, the keys, and the block's
  // controls by real clicks.
  {
    name: 'a cell kept as LaTeX, clicked, takes what is typed into its LaTeX',
    file: 'tables-latex.tex',
    run: async (page) => {
      await page.locator('.tex-printed', { hasText: '24.0' }).click();
      await page.keyboard.type('!');
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.rows[1].cells[2] = { latex: '\\SI{24.0}{\\nano\\second}!' })),
  },
  {
    name: 'typing in a table’s cell writes that table fresh',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'CNOT');
      await page.keyboard.type(' gate');
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.rows[3].cells[0] = plain('CNOT gate'))),
  },
  {
    name: 'Tab selects the next cell’s text, which typing replaces, bold kept',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Qubits');
      await page.keyboard.press('Tab');
      await page.keyboard.type('Unitary');
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.rows[0].cells[2] = { content: [{ type: 'text', text: 'Unitary', marks: ['bold'] }] })),
  },
  {
    name: 'Tab in a table’s last cell makes a row, with the grid’s rules',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, '32');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.type('6');
      await page.keyboard.press('Tab');
      await page.keyboard.type('64');
      await page.keyboard.press('Tab');
      await page.keyboard.type('6');
    },
    expect: (t) =>
      freshTable(t, 1, (d) => {
        d.rows.push({ cells: ['6', '64', '6'].map(plain) });
        d.rules.push([{ kind: 'hline' }]);
      }),
  },
  {
    name: '↩ in a table’s last row goes to a new line after it',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'CNOT');
      await page.keyboard.press('Enter');
      await page.keyboard.type('After.');
    },
    expect: (t) => t.replace('    \\bottomrule\n  \\end{tabular}\n\\end{table}\n', '    \\bottomrule\n  \\end{tabular}\n\\end{table}\n\nAfter.\n'),
  },
  {
    name: 'Esc in a cell selects the table; Backspace removes it',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Register');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Backspace');
    },
    expect: (t) => t.replace(/\n\\begin\{table\}\n {2}\\begin\{tabular\}\{l\|\|r\}[\s\S]*?\\end\{table\}\n/, ''),
  },
  {
    name: 'Row ▾ Insert row below, clicked, puts an empty row under the cursor’s',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      await page.getByRole('button', { name: 'Row', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Insert row below' }).click();
      await page.keyboard.type('S');
    },
    expect: (t) =>
      freshTable(t, 0, (d) => {
        d.rows.splice(2, 0, { cells: [plain('S'), plain(''), plain('')] });
        d.rules.splice(2, 0, []);
      }),
  },
  {
    name: 'Column ▾ Delete column, clicked, takes the cursor’s column out',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Iterations');
      await page.getByRole('button', { name: 'Column', exact: true }).click();
      await page.getByRole('menuitem', { name: 'Delete column C' }).click();
    },
    expect: (t) =>
      freshTable(t, 1, (d) => {
        d.columns.pop();
        d.seps.pop();
        for (const r of d.rows) r.cells.pop();
      }),
  },
  {
    name: 'Lines ▾ Grid, clicked, rules every row and column',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      await page.getByRole('button', { name: 'Lines', exact: true }).click();
      await page.getByRole('menuitemradio', { name: 'Grid' }).click();
    },
    expect: (t) =>
      freshTable(t, 0, (d) => {
        d.seps = ['|', '|', '|', '|'];
        d.rules = d.rules.map(() => [{ kind: 'hline' }]);
      }),
  },
  {
    name: 'the alignment buttons align the cursor’s column',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      await page.getByRole('radio', { name: 'Right' }).click();
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.columns[0] = { align: 'r' })),
  },
  {
    name: 'Table in the toolbar puts in a table, and \\usepackage{booktabs} for its rules',
    file: 'grover-sample.tex',
    run: async (page) => {
      await cursorAt(page, 'queries.');
      await page.keyboard.press('Enter');
      await page.getByRole('button', { name: 'Table', exact: true }).click();
      await page.keyboard.type('Gate');
    },
    expect: (t) =>
      t
        .replace('\\usetikzlibrary{quantikz2}\n', '\\usetikzlibrary{quantikz2}\n\\usepackage{booktabs}\n')
        .replace(
          'queries.\n',
          'queries.\n\n' +
            tableLatex(
              {
                kind: 'table',
                placement: 'ht',
                wide: false,
                frame: ['centering', 'caption', 'label', 'tabular'],
                ruled: false,
                columns: [{ align: 'l' }, { align: 'l' }, { align: 'l' }],
                seps: ['', '', '', ''],
                rows: [{ cells: [plain('Gate'), plain(''), plain('')] }, emptyRow(3), emptyRow(3)],
                rules: [[{ kind: 'toprule' }], [{ kind: 'midrule' }], [], [{ kind: 'bottomrule' }]],
              },
              '\n',
            ) +
            '\n',
        ),
  },
  {
    name: 'Esc in a raw LaTeX block selects it; Backspace removes it',
    file: 'homework-sample.tex',
    run: async (page) => {
      await page.locator('.b-raw .cm-content').first().click();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Backspace');
    },
    expect: (t) => t.replace(/\n\\begin\{center\}[\s\S]*?\\end\{center\}/, ''),
  },
];

try {
  const page = await browser.newPage({ viewport: { width: 1470, height: 956 } });
  page.on('pageerror', (e) => check('no page errors', false, `  ${e.message}`));
  await page.goto('http://localhost:1423/');
  await page.waitForFunction(() => 'showTex' in window);

  // Every sample file, untouched, comes back byte for byte.
  const files = readdirSync(fixtures).filter((f) => f.endsWith('.tex'));
  for (const f of files) {
    await open(page, f);
    const got = await tex(page);
    check(`${f} comes back byte for byte`, got === load(f), got === load(f) ? '' : firstDiff(got, load(f)));
  }

  for (const c of cases) {
    await open(page, c.file);
    try {
      await c.run(page);
      await page.waitForTimeout(150);
      const got = await tex(page);
      const want = c.expect(load(c.file));
      check(c.name, got === want, got === want ? '' : firstDiff(got, want));
    } catch (e) {
      check(c.name, false, `  ${(e as Error).message}`);
    }
  }

  // The arrow keys move into a raw LaTeX block and out again.
  await open(page, 'homework-sample.tex');
  await cursorAt(page, 'for each eigenvalue gives:');
  await page.keyboard.press('ArrowDown');
  check('↓ at the end of a paragraph moves into the raw LaTeX block below', (await active(page)).includes('cm-content'));
  await page.keyboard.press('ArrowUp');
  check('↑ on its first line moves back to the paragraph', (await active(page)).includes('ProseMirror'));

  // A table's cells kept as LaTeX are drawn as printed, and show their LaTeX
  // while the cursor is in one (his ask, 2026-12-09).
  await open(page, 'tables-latex.tex');
  const drawn = () => page.locator('.tbl td[data-printed]').count();
  const shown = (text: string) => page.locator('.tex-printed', { hasText: text }).first().innerText();
  check('every cell kept as LaTeX is drawn as printed', (await drawn()) === 12, `  ${await drawn()} drawn`);
  check('siunitx: \\SI{24.0}{\\nano\\second} is drawn as 24.0 ns', (await shown('24.0')).replace(/\s/g, '') === '24.0ns');
  check('the file’s own macro: \\qpu{A} is drawn as qpu-A in small capitals', (await page.locator('.tex-printed .p-sc', { hasText: 'qpu' }).count()) === 2);
  await page.locator('.tex-printed', { hasText: '24.0' }).click();
  const editing = await page.evaluate(() => {
    const td = [...document.querySelectorAll('.tbl td[data-tex]')].find((x) => !x.hasAttribute('data-printed') && x.textContent?.includes('nano'));
    return td ? (td as HTMLElement).innerText.trim() : null;
  });
  check('clicked, the cell shows its LaTeX and the others stay drawn', editing === '\\SI{24.0}{\\nano\\second}' && (await drawn()) === 11, `  ${editing}, ${await drawn()} drawn`);
  await page.keyboard.press('Escape');
  check('Esc selects the table, and the cell is drawn again', (await drawn()) === 12);
  await cursorAt(page, 'Device');
  await page.keyboard.press('ArrowRight');
  const arrowed = await page.evaluate(() => {
    const td = [...document.querySelectorAll('.tbl td[data-tex]')].find((x) => !x.hasAttribute('data-printed'));
    return td ? (td as HTMLElement).innerText.trim() : null;
  });
  check('→ from the cell before puts the cursor in a LaTeX cell, which shows its LaTeX', arrowed?.startsWith('\\shortstack') === true && (await drawn()) === 11, `  ${arrowed}`);
  // The table selected leaves no text selected in the page, so macOS's
  // Writing Tools put no button over it (quietSelection.ts, his yes of
  // 2026-12-09).
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const quietTable = await page.evaluate(() => {
    const s = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection as { node?: { type: { name: string } } };
    return { node: s.node?.type.name ?? null, collapsed: document.getSelection()?.isCollapsed ?? false };
  });
  check('the table selected, no text is selected in the page', quietTable.node === 'table' && quietTable.collapsed, `  ${JSON.stringify(quietTable)}`);
  // With the table selected, a click on a drawn cell's empty part, held and
  // moved a little as a hand does while the cell grows under it: the cursor
  // goes to that cell's end, not a drag across cells (texCells.ts).
  const stack = page.locator('.tbl td[data-tex]').first();
  const box = (await stack.boundingBox())!;
  await page.mouse.move(box.x + 8, box.y + box.height - 8);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.move(box.x + 11, box.y + box.height - 5);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const landed = await page.evaluate(() => {
    const s = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection;
    return { kind: s.constructor.name, empty: s.empty, tex: s.$from.parent.attrs.tex as boolean, atEnd: s.from === s.$from.end(), text: s.$from.parent.textContent };
  });
  check('the table selected, a click on a drawn cell puts the cursor at its end', landed.kind === 'TextSelection' && landed.empty && landed.tex && landed.atEnd && landed.text.startsWith('\\shortstack'), `  ${JSON.stringify(landed)}`);
  // With everything selected (⌘A), a click into a LaTeX cell: WebKit doesn't
  // go on painting the LaTeX it shows as selected (texCells.ts).
  await page.keyboard.press('Meta+a');
  await page.waitForTimeout(200);
  await stack.locator('.tex-printed').click();
  await page.waitForTimeout(300);
  const shot = await page.screenshot({ clip: (await stack.boundingBox())! });
  const painted = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 2] > 200 && d[i] < 200 && d[i + 2] - d[i] > 40) n++;
    return n;
  }, shot.toString('base64'));
  const into = await stack.innerText();
  check('everything selected, a click into a LaTeX cell shows its LaTeX not painted as selected', into.startsWith('\\shortstack') && painted === 0, `  ${painted} selection-blue pixels; ${into.slice(0, 20)}`);

  // A selected block leaves the page's caret where ProseMirror doesn't read
  // it, so the browser's selection comes to rest. v0.4 step 1 left it inside
  // the block: ProseMirror read it and wrote its own back, and the caret was
  // put back, without end while an equation was selected (quietSelection.ts,
  // found 2026-12-09).
  for (const [file, kind] of [['grover-sample.tex', 'equation'], ['tables-latex.tex', 'table'], ['images.tex', 'image'], ['circuits.tex', 'circuit'], ['theorems-ieee.tex', 'theorem']] as const) {
    await open(page, file);
    await page.evaluate((kind) => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let pos = -1;
      ed.state.doc.forEach((n, p) => {
        if (pos < 0 && n.type.name === kind) pos = p;
      });
      ed.chain().focus().setNodeSelection(pos).run();
    }, kind);
    await page.waitForTimeout(200);
    const rest = await page.evaluate(async () => {
      let changes = 0;
      const count = () => changes++;
      document.addEventListener('selectionchange', count);
      await new Promise((r) => setTimeout(r, 400));
      document.removeEventListener('selectionchange', count);
      const s = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection as { node?: { type: { name: string } } };
      return { node: s.node?.type.name ?? null, collapsed: document.getSelection()?.isCollapsed ?? false, changes };
    });
    check(`the ${kind} selected: no text is selected in the page, and the selection rests`, rest.node === kind && rest.collapsed && rest.changes === 0, `  ${JSON.stringify(rest)}`);
    await page.locator('.blocks p.block').first().click({ position: { x: 3, y: 6 } });
    await page.waitForTimeout(200);
    const away = await page.evaluate(() => {
      const s = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor.state.selection;
      return { kind: s.constructor.name, empty: s.empty, block: s.$from.parent.type.name };
    });
    check(`the ${kind} selected, a click on a paragraph puts the cursor in it`, away.kind === 'TextSelection' && away.empty && away.block === 'paragraph', `  ${JSON.stringify(away)}`);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`editor checks: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
