// Types into the editor in Playwright's WebKit (the engine Tauri uses on a
// Mac) and checks the LaTeX the document would be saved as: every sample file
// comes back byte for byte when nothing is edited, and each edit below changes
// the file the way it should and nothing else. Starts its own Vite server.
//
//   node scripts/editor-check.ts

import type { Editor } from '@tiptap/core';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import { readDocument } from '../src/latex/read.ts';
import { frameFor, mergeCells, tableLatex } from '../src/latex/table.ts';
import type { TableData } from '../src/latex/table.ts';
import type { Inline } from '../src/latex/model.ts';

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
const content = (d: TableData, row: number, col: number): Inline[] => (d.rows[row].cells[col] as { content: Inline[] }).content;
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
    name: 'a theorem’s name among thmtools’ options is changed there, the others as they were',
    file: 'theorems-options.tex',
    run: async (page) => {
      await cursorAt(page, 'with fewer queries');
      await page.locator('.thm-note-in').click();
      await page.keyboard.press('Meta+a');
      await page.keyboard.type('Lower bound');
      await page.keyboard.press('Enter');
    },
    expect: (t) => t.replace('name=Optimality', 'name=Lower bound'),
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
    name: 'Merge cells, after dragging over two, makes them one',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      const middle = async (text: string, nth = 0) => {
        const b = (await page.locator('.tbl').first().locator('td', { hasText: text }).nth(nth).boundingBox())!;
        return [b.x + b.width / 2, b.y + b.height / 2] as const;
      };
      await page.mouse.move(...(await middle('Gate')));
      await page.mouse.down();
      await page.mouse.move(...(await middle('Qubits')), { steps: 5 });
      await page.mouse.up();
      await page.getByRole('button', { name: 'Merge cells' }).click();
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.rows[0].cells.splice(0, 2, { content: [...content(d, 0, 0), { type: 'text', text: ' ', marks: [] }, ...content(d, 0, 1)], span: { cols: 2, spec: 'c' } }, null))),
  },
  {
    name: 'Merge cells by the keyboard alone: ⇧→ and ⇧↓ select, Tab goes to the button, ↩ merges and typing goes on',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      for (const key of ['Shift+ArrowDown', 'Shift+ArrowRight', 'Tab']) await page.keyboard.press(key);
      check('Tab from selected cells goes to Merge cells', (await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === 'Merge cells');
      await page.keyboard.press('Enter');
      await page.keyboard.type('!');
    },
    expect: (t) =>
      freshTable(t.replace('\\usepackage{booktabs}\n', '\\usepackage{booktabs}\n\\usepackage{multirow}\n'), 0, (d) => {
        Object.assign(d, mergeCells(d, { top: 1, left: 0, bottom: 3, right: 2 }));
        content(d, 1, 0).push({ type: 'text', text: '!', marks: [] });
      }),
  },
  {
    name: 'Split cell, clicked in a merged one, gives its cells back',
    file: 'tables-merged.tex',
    run: async (page) => {
      await cursorAt(page, 'One qubit');
      await page.getByRole('button', { name: 'Split cell' }).click();
    },
    expect: (t) => freshTable(t, 0, (d) => void (d.rows[4].cells = [{ content: content(d, 4, 0) }, plain(''), plain(''), plain('')])),
  },
  {
    name: 'Width: Scaled, in the table’s Settings, puts it in a box as wide as the column',
    file: 'tables.tex',
    run: async (page) => {
      await cursorAt(page, 'Hadamard');
      await page.locator('.tbl-tools').getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('radio', { name: 'Scaled' }).click();
    },
    expect: (t) => freshTable(t.replace('\\usepackage{booktabs}\n', '\\usepackage{booktabs}\n\\usepackage{graphicx}\n'), 0, (d) => void (d.box = { open: '\\resizebox{\\linewidth}{!}{', close: '}' })),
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
  // The tables papers kept raw before 2026-12-21: a note, two tabulars.
  {
    name: 'typing in a table’s note writes the table fresh with it',
    file: 'tables-around.tex',
    run: async (page) => {
      await cursorAt(page, 'Note:');
      await page.keyboard.type(' here');
    },
    expect: (t) => freshTable(t, 4, (d) => void ((d.note![0] as { text: string }).text = 'Note: here the iterations are ')),
  },
  {
    name: 'Note: None, in the table’s Settings, takes the note and the lines before it away',
    file: 'tables-around.tex',
    run: async (page) => {
      await cursorAt(page, 'Note:');
      await page.locator('.tbl-tools').getByRole('button', { name: 'Settings' }).click();
      await page.getByRole('radiogroup', { name: 'Note' }).getByRole('radio', { name: 'None' }).click();
    },
    expect: (t) =>
      freshTable(t, 4, (d) => {
        delete d.note;
        d.frame = frameFor(d.frame, true, true, true, false);
      }),
  },
  {
    name: 'typing in a table’s second tabular changes that one',
    file: 'tables-around.tex',
    run: async (page) => {
      await cursorAt(page, '0.9992');
      await page.keyboard.type('1');
    },
    expect: (t) => freshTable(t, 5, (d) => void (d.more![0].rows[1].cells[4] = plain('0.99921'))),
  },
  {
    name: 'Tab from a tabular’s last cell goes to the next tabular’s first',
    file: 'tables-around.tex',
    run: async (page) => {
      // ↩ in the caption goes to the first cell; the first tabular has ten.
      await cursorAt(page, 'success after them.');
      await page.keyboard.press('Enter');
      for (let i = 0; i < 10; i++) await page.keyboard.press('Tab');
      await page.keyboard.type('k');
    },
    expect: (t) => freshTable(t, 5, (d) => void (d.more![0].rows[0].cells[0] = plain('k'))),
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

  // ---- The bug pass (2026-12-17): each case is a bug the pass found -------
  type Ed = import('@tiptap/core').Editor;
  const selected = (page: Page) =>
    page.evaluate(() => {
      const s = (window as unknown as { qutexEditor: Ed }).qutexEditor.state.selection;
      const node = (s as { node?: { type: { name: string }; attrs: { id?: string } } }).node;
      return { node: node?.type.name ?? null, id: node?.attrs.id ?? null, parent: s.$from.parent.type.name };
    });
  // The cursor at the end of the textblock holding `text`.
  const endOf = (page: Page, text: string) =>
    page.evaluate((t) => {
      const ed = (window as unknown as { qutexEditor: Ed }).qutexEditor;
      let at = -1;
      ed.state.doc.descendants((n, p) => {
        if (at < 0 && n.isTextblock && n.textContent.includes(t)) at = p + n.nodeSize - 1;
        return at < 0;
      });
      ed.chain().focus().setTextSelection(at).run();
    }, text);

  // Backspace or Delete beside an equation selects it first (it took the
  // equation away, with its \label).
  await open(page, 'grover-sample.tex');
  const grover = await tex(page);
  await cursorAt(page, 'Each iteration applies', 'before');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  check('Backspace after an equation selects it and deletes nothing', (await selected(page)).node === 'equation' && (await tex(page)) === grover, `  ${JSON.stringify(await selected(page))}`);
  await endOf(page, 'Start from the uniform superposition');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(100);
  check('Delete before an equation selects it and deletes nothing', (await selected(page)).node === 'equation' && (await tex(page)) === grover, `  ${JSON.stringify(await selected(page))}`);

  // Delete at the end of a list item joins the next item's text (it nested
  // the next item in a list of its own).
  await endOf(page, 'Hadamard gates on both qubits');
  await page.keyboard.press('Delete');
  await page.waitForTimeout(100);
  {
    const t = await tex(page);
    check('Delete at the end of an item joins the next one to it', t.includes('prepare $\\ket{s}$.A controlled-$Z$') && !t.includes('\\begin{itemize}') && (t.match(/\\item /g) ?? []).length === (grover.match(/\\item /g) ?? []).length - 1, firstDiff(t, grover));
  }

  // Esc in an equation selects it (the cursor went to the next paragraph),
  // and Enter opens it again.
  await open(page, 'grover-sample.tex');
  await page.locator('.b-eq-view').nth(1).click();
  await page.waitForSelector('.b-eq-view.editing');
  await page.waitForTimeout(300);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  check('Esc in an equation leaves it selected', (await selected(page)).node === 'equation', `  ${JSON.stringify(await selected(page))}`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  check('and Enter opens it again, the file unchanged', (await page.locator('.b-eq-view.editing').count()) === 1 && (await tex(page)) === grover);

  // ⌘⌫ at the end of a figure's caption deletes the caption's line (it went
  // back to the first heading, through two figures).
  await open(page, 'circuits.tex');
  const circuits = await tex(page);
  const bell = page.locator('.fig-caption').nth(1).locator('.caption-text');
  await bell.click();
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.press('Meta+Backspace');
  await page.waitForTimeout(600);
  {
    const t = await tex(page);
    // In the file as on the page (WebKit's own ⌘⌫ left it in the file).
    check('⌘⌫ in a caption deletes only the caption’s text', t.includes('\\section{Circuits}') && !t.includes('A Bell pair.') && t.length >= circuits.length - 40 && (await page.locator('.fig-caption').nth(1).innerText()).includes('Type a caption'), firstDiff(t, circuits));
  }
  await page.keyboard.press('Meta+KeyZ');
  await bell.click();
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.press('Meta+Shift+ArrowLeft');
  await page.waitForTimeout(100);
  check('⇧⌘← in a caption stops at its start', (await page.evaluate(() => getSelection()?.toString())) === 'A Bell pair.', `  ${JSON.stringify(await page.evaluate(() => getSelection()?.toString()))}`);

  // A table in a list's item (2026-12-21): its own toolbar and Settings, as a
  // table at the top level has them.
  await open(page, 'tables-around.tex');
  await cursorAt(page, 'The smallest search');
  const inList = page.locator('.b-list .b-table');
  check('a table in a list’s item shows its toolbar with the cursor in it', await inList.locator('.tbl-tools').isVisible());
  check('and the title bar’s block menu says Table', (await page.getByLabel('Text style').evaluate((s: HTMLSelectElement) => s.selectedOptions[0]?.textContent)) === 'Table');
  await inList.locator('.tbl-tools').getByRole('button', { name: 'Settings' }).click();
  check('and its Settings, with its label', (await inList.getByLabel('Label').inputValue()) === 'tab_{small}_search');
  check('the file unchanged', (await tex(page)) === load('tables-around.tex'));

  // Raw LaTeX: one undo for the document. Undone text came back with a
  // second ⌘Z; a block inserted while typing in it went to the top; ⌘Z
  // went to the top.
  const RAW = '\\documentclass{article}\n\\begin{document}\nFirst paragraph.\n\n\\begin{verbatim}\nraw one\n\\end{verbatim}\n\nLast paragraph.\n\\end{document}\n';
  const intoRaw = async () => {
    await page.locator('.b-raw-view').first().click();
    await page.waitForSelector('.b-raw-view .cm-focused');
    await page.keyboard.press('Meta+ArrowDown');
  };
  await open(page, 'raw.tex', RAW);
  await intoRaw();
  await page.keyboard.type('ABC');
  await page.waitForTimeout(700);
  await page.keyboard.press('Meta+KeyZ');
  await page.waitForTimeout(100);
  check('⌘Z in raw LaTeX undoes the typing', (await tex(page)) === RAW, firstDiff(await tex(page), RAW));
  check('and leaves the raw block selected in the document', (await selected(page)).node === 'raw', `  ${JSON.stringify(await selected(page))}`);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+KeyZ');
  await page.waitForTimeout(100);
  check('a second ⌘Z doesn’t bring the typing back', (await tex(page)) === RAW, firstDiff(await tex(page), RAW));
  await intoRaw();
  check('raw LaTeX draws its own cursor', (await page.locator('.b-raw-view .cm-cursorLayer .cm-cursor').count()) === 1);
  await page.getByRole('button', { name: 'Equation', exact: true }).first().click();
  await page.waitForTimeout(300);
  {
    const order = await page.evaluate(() => {
      const out: string[] = [];
      (window as unknown as { qutexEditor: Ed }).qutexEditor.state.doc.forEach((n) => void out.push(n.type.name));
      return out;
    });
    check('a block inserted while typing in raw LaTeX goes right after it', order.indexOf('equation') === order.indexOf('raw') + 1, `  ${order.join(' ')}`);
  }

  // The insert list ("/"): typing more starts again at the first row (↓ kept
  // its place, so Enter put in another block), and Esc keeps it closed.
  await open(page, 'grover-sample.tex');
  await endOf(page, 'and runs one iteration:');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape'); // no list item: out of the list first
  await page.keyboard.type('/');
  await page.waitForSelector('.popover.slash');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  await page.keyboard.type('h');
  await page.waitForTimeout(100);
  check('typing more in the insert list picks its first row', (await page.locator('.popover.slash [aria-selected="true"]').innerText()).trim() === 'Heading 1', await page.locator('.popover.slash [aria-selected="true"]').innerText());
  await page.keyboard.press('Escape');
  await page.keyboard.type('e');
  await page.waitForTimeout(100);
  check('and after Esc it stays closed while typing', (await page.locator('.popover.slash').count()) === 0);

  // The block menu: a right-click on a block, macOS's menu (its stand-in here).
  await open(page, 'grover-sample.tex');
  const eq = page.locator('.b-eq-view').first();
  await eq.click({ button: 'right' });
  const menu = await page.evaluate(() => (window as unknown as { qutex: { fake: { menu: { items: string[] } | null } } }).qutex.fake.menu?.items ?? null);
  check('a right-click on a block opens its menu', JSON.stringify(menu) === JSON.stringify(['Delete Block', 'Duplicate', '— Move Up', 'Move Down', '— Copy LaTeX']), `  ${JSON.stringify(menu)}`);
  await page.evaluate(() => (window as unknown as { qutex: { fake: { menu: { pick: (l: string) => void } } } }).qutex.fake.menu.pick('Delete Block'));
  await page.waitForTimeout(100);
  {
    const t = await tex(page);
    check('and Delete Block takes it out whole', !t.includes('eq:uniform') && t.includes('\\label{eq:diffusion}'), firstDiff(t, grover));
  }

  // ---- The bugs left from the pass, and his picks of 2026-12-18 ------------
  const PRE = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n';
  const file = (body: string) => `${PRE}${body}\n\\end{document}\n`;
  const same = (name: string, got: string, want: string) => check(name, got === want, firstDiff(got, want));
  const paste = async (text: string, html = '') => {
    await page.evaluate(
      ([t, h]) => {
        const data = new DataTransfer();
        data.setData('text/plain', t);
        if (h) data.setData('text/html', h);
        document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
      },
      [text, html],
    );
    await page.waitForTimeout(100);
  };
  // What ⌘C puts on the clipboard, pasted at the cursor.
  const copy = () =>
    page.evaluate(() => {
      const data = new DataTransfer();
      document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true }));
      return [data.getData('text/plain'), data.getData('text/html')] as const;
    });

  // A click on an equation starts the cursor at its beginning, wherever it
  // is clicked; so does its LaTeX, with a cursor you can see.
  const TWO = file('\\begin{equation}\n  abc = 1\n\\end{equation}\n\n\\begin{align}\n  p &= q \\\\\n  r &= s\n\\end{align}\n\nAfter.');
  await open(page, 'start.tex', TWO);
  for (const [i, want, name] of [[0, 'xabc=1', 'an equation'], [1, 'xp &= q', 'an align']] as const) {
    const box = (await page.locator('.b-eq-view').nth(i).locator('.katex-html').boundingBox())!;
    await page.mouse.click(box.x + box.width - 4, box.y + box.height - 6);
    await page.waitForSelector('.b-eq-view.editing math-field');
    await page.waitForTimeout(250);
    await page.keyboard.type('x');
    await page.waitForTimeout(150);
    const t = await tex(page);
    check(`a click at the end of ${name} starts the cursor at its beginning`, t.replace(/\s/g, '').includes(want.replace(/\s/g, '')), t);
    await page.keyboard.press('Escape');
  }
  await open(page, 'start.tex', TWO);
  await page.locator('.b-eq-view').first().click();
  await page.waitForSelector('.b-eq-view.editing math-field');
  await page.getByRole('button', { name: 'LaTeX', exact: true }).click();
  await page.waitForSelector('.b-eq-view .cm-focused');
  await page.keyboard.press('Escape');
  await page.locator('.b-eq-view').first().click();
  await page.waitForSelector('.b-eq-view .cm-focused');
  check('its LaTeX draws a cursor', (await page.locator('.b-eq-view .cm-cursorLayer .cm-cursor').count()) === 1);
  await page.keyboard.type('y');
  check('at the start too', (await tex(page)).replace(/\s/g, '').includes('yabc=1'), await tex(page));

  // The row under the last block adds one at the end.
  await open(page, 'end.tex', file('Only line.'));
  const row = page.getByRole('group', { name: 'Add a block at the end' });
  check('a row under the last block offers the kinds', (await row.getByRole('button').allInnerTexts()).map((x) => x.trim()).join(' ') === 'Paragraph Heading Equation Raw LaTeX Circuit Table More…', (await row.getByRole('button').allInnerTexts()).join('|'));
  await row.getByRole('button', { name: 'Add heading at the end' }).click();
  await page.keyboard.type('New part');
  same('and Heading puts one there, the cursor in it', await tex(page), file('Only line.\n\n\\section{New part}'));
  await row.getByRole('button', { name: 'More…' }).click();
  await page.waitForSelector('.popover.slash');
  check('More… opens the whole list', (await page.locator('.popover.slash [role="option"]').count()) > 8, String(await page.locator('.popover.slash [role="option"]').count()));
  await page.keyboard.press('Escape');

  // The ⋯ on the selected block's tag.
  await open(page, 'grover-sample.tex');
  await cursorAt(page, 'Each iteration applies');
  await page.locator('.block-tag button').click();
  check('the ⋯ on the selected block’s tag opens its menu', (await page.evaluate(() => (window as unknown as { qutex: { fake: { menu: { items: string[] } | null } } }).qutex.fake.menu?.items[0])) === 'Delete Block');

  // Pasted LaTeX is read as LaTeX; prose with math in it keeps the rest.
  const pasted = async (name: string, body: string, at: string, text: string, want: string) => {
    await open(page, 'paste.tex', file(body));
    if (at) await cursorAt(page, at);
    else await page.locator('.blocks p.block').last().click();
    await paste(text);
    same(name, (await tex(page)).replace('\\usepackage{braket}\n', ''), file(want)); // the ket brings its package
  };
  await pasted('pasted $x$ is math, its spaces kept', 'So we have it.', 'So', ' the state $\\ket{\\psi}$ and', 'So the state $\\ket{\\psi}$ and we have it.');
  await pasted('pasted \\textbf is bold', 'So we have it.', 'So ', '\\textbf{now} ', 'So \\textbf{now} we have it.');
  await pasted('prose with math in it keeps its % and its $5', 'So we have it.', 'So ', '50% of $x^2$ for $5 and $10 ', 'So 50\\% of $x^2$ for \\$5 and \\$10 we have it.');
  await pasted('dollars alone stay dollars', 'So we have it.', 'So ', '$5 and $10 ', 'So \\$5 and \\$10 we have it.');
  await pasted('a pasted section and equation are blocks', 'Before.\n\nAfter.', 'Before.', '\n\n\\section{Two}\n\nText.\n\n\\begin{equation}\n  a = b\n\\end{equation}\n', 'Before.\n\n\\section{Two}\n\nText.\n\n\\begin{equation}\n  a = b\n\\end{equation}\n\nAfter.');
  await page.keyboard.press('Meta+KeyZ');
  same('and one ⌘Z takes them back', await tex(page), file('Before.\n\nAfter.'));
  await pasted('in a heading, blocks paste as their text', '\\section{One}\n\nAfter.', 'One', '\\section{Two}', '\\section{One\\textbackslash{}section\\{Two\\}}\n\nAfter.');

  // A copy has no label the document has already, nor the name on a
  // figure's marker lines; a block cut and pasted keeps its own.
  await open(page, 'grover-sample.tex');
  await page.locator('.b-eq-view').first().click();
  await page.waitForSelector('.b-eq-view.editing');
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(100);
  const equation = await copy();
  await endOf(page, 'Each iteration applies');
  await paste(...equation);
  const count = (t: string, what: string) => t.split(what).length - 1;
  check('a pasted copy of an equation leaves the label behind', count(await tex(page), '\\label{eq:uniform}') === 1 && count(await tex(page), '\\begin{equation}') === count(grover, '\\begin{equation}') + 1, await tex(page));
  await open(page, 'circuits.tex');
  await page.evaluate(() => {
    const ed = (window as unknown as { qutexEditor: Ed }).qutexEditor;
    let at = -1;
    ed.state.doc.forEach((n, p) => void (at < 0 && n.type.name === 'circuit' && (at = p)));
    ed.chain().focus().setNodeSelection(at).run();
  });
  const circuit = await copy();
  await page.evaluate(() => {
    const ed = (window as unknown as { qutexEditor: Ed }).qutexEditor;
    ed.chain().focus().setTextSelection(ed.state.doc.content.size - 1).run();
  });
  await paste(...circuit);
  {
    const begins = [...(await tex(page)).matchAll(/% begin circuit (\S+)/g)].map((m) => m[1]);
    const labels = [...(await tex(page)).matchAll(/\\label\{(fig:[^}]*)\}/g)].map((m) => m[1]);
    check('a pasted copy of a circuit has a name and a label of its own', new Set(begins).size === begins.length && new Set(labels).size === labels.length && begins.length === count(circuits, '% begin circuit') + 1, `${begins} | ${labels}`);
  }

  // ↓ goes from one equation to the next, with no stop between them.
  await open(page, 'run.tex', file('First.\n\n\\begin{equation}\n  a\n\\end{equation}\n\n\\begin{equation}\n  b\n\\end{equation}\n\n\\begin{verbatim}\nraw\n\\end{verbatim}\n\nLast.'));
  await cursorAt(page, 'First.');
  const steps: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowDown');
    await page.waitForTimeout(80);
    if ((await active(page)).includes('cm-content')) {
      steps.push('in raw');
      await page.keyboard.press('Meta+ArrowDown');
    } else steps.push((await selected(page)).node ?? (await selected(page)).parent);
  }
  check('↓ goes through a run of equations and raw LaTeX, one block a press', steps.join(', ') === 'equation, equation, in raw, paragraph', steps.join(', '));

  // Everything selected and deleted.
  await open(page, 'all.tex', load('grover-sample.tex'));
  await page.locator('.blocks p.block').first().click();
  await page.keyboard.press('Meta+KeyA');
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(100);
  check('⌘A ⌫ leaves one empty line', (await page.evaluate(() => (window as unknown as { qutexEditor: Ed }).qutexEditor.state.doc.childCount)) === 1 && !(await tex(page)).includes('\\section'), (await tex(page)).slice(-200));
  await page.keyboard.type('Anew.');
  check('and typing goes on there', (await tex(page)).includes('\\begin{document}\n\nAnew.') || (await tex(page)).includes('\\begin{document}\nAnew.'), (await tex(page)).slice(-200));
  await open(page, 'all.tex', load('grover-sample.tex'));
  await page.locator('.blocks p.block').first().click();
  await page.keyboard.press('Meta+KeyA');
  await page.keyboard.type('Over.');
  check('⌘A and typing replaces it all', (await tex(page)).includes('Over.') && !(await tex(page)).includes('\\section'), (await tex(page)).slice(-300));

  // ⌫ in math just started closes it.
  await open(page, 'dollar.tex', file('So we have it.'));
  await cursorAt(page, 'So ');
  await page.keyboard.type('$');
  await page.waitForSelector('.m-inline.editing math-field');
  await page.waitForTimeout(200);
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(150);
  await page.keyboard.type('here ');
  same('⌫ in empty inline math takes it away, the cursor back in the text', await tex(page), file('So here we have it.'));

  // Edit > Undo in the menu bar, in raw LaTeX and on a slider.
  const editUndo = () => page.evaluate(() => (window as unknown as { qutexEditMenu: (a: string) => void }).qutexEditMenu('undo'));
  await open(page, 'raw.tex', RAW);
  await intoRaw();
  await page.keyboard.type('ABC');
  await page.waitForTimeout(700);
  await editUndo();
  await page.waitForTimeout(100);
  same('Edit > Undo takes back what was typed in raw LaTeX', await tex(page), RAW);
  await page.evaluate(() => {
    const s = Object.assign(document.createElement('input'), { type: 'range', id: 'probe' });
    document.body.append(s);
  });
  await cursorAt(page, 'First paragraph.');
  await page.keyboard.type(' More');
  await page.locator('#probe').focus();
  await editUndo();
  await page.waitForTimeout(100);
  same('and the document’s last change while a slider has the keys', await tex(page), RAW);
  await page.evaluate(() => document.getElementById('probe')?.remove());

  // Theorems: one that starts with an equation, the note's kets, and a label
  // that can't be used.
  await open(page, 'theorems.tex');
  {
    const at = await page.evaluate(() => {
      const t = [...document.querySelectorAll('.b-thm')].find((x) => x.querySelector('.thm-body .block:first-child > .b-eq-view'))!;
      return { heading: t.querySelector('.thm-name')!.getBoundingClientRect().bottom, equation: t.querySelector('.b-eq .m')!.getBoundingClientRect().top, style: getComputedStyle(t.querySelector('.eqn')!).fontStyle };
    });
    check('a theorem that starts with an equation has its heading on a line of its own', at.heading <= at.equation + 2, JSON.stringify(at));
    check('and the equation’s number is upright', at.style === 'normal', at.style);
  }
  const theorems = await tex(page);
  await cursorAt(page, 'A first statement');
  const noteIn = page.locator('.b-thm.selected .thm-note-in');
  await noteIn.click();
  await page.keyboard.type('the state |psi> and $<a|b>$');
  await page.waitForTimeout(100);
  check('|psi> in a theorem’s note becomes a ket', (await noteIn.inputValue()) === 'the state $\\ket{\\psi}$ and $\\braket{a|b}$', await noteIn.inputValue());
  await page.keyboard.press('Escape');
  same('and Esc drops the note', await tex(page), theorems);
  const labelIn = page.locator('.thm-label-in input');
  await labelIn.click();
  await page.keyboard.press('Meta+KeyA');
  await page.keyboard.type('lem:b');
  check('a label another block has is refused, with the reason', (await labelIn.getAttribute('aria-invalid')) === 'true' && (await labelIn.getAttribute('title')) === 'Another block has the label lem:b.', String(await labelIn.getAttribute('title')));
  await page.locator('.blocks .b-h1').filter({ hasText: 'Second' }).click();
  await page.waitForTimeout(150);
  check('and it stays in view once the cursor is elsewhere', (await labelIn.count()) === 1 && (await labelIn.inputValue()) === 'lem:b' && (await labelIn.getAttribute('aria-invalid')) === 'true');
  await labelIn.click();
  await page.keyboard.press('Meta+ArrowRight');
  await page.keyboard.type('2');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(100);
  check('until it is fixed', (await tex(page)).includes('\\label{lem:b2}'), (await tex(page)).slice(0, 700));

  // Math at the size of its text, typed or drawn; a figure's caption where the PDF has it.
  const FIGURE = (caption: string) => `\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.4\\linewidth]{none.png}\n  \\caption{${caption}}\n\\end{figure}`;
  const LOOKS = file(`\\section{The state $\\psi$}\n\nSome $x$ here.\n\n\\begin{equation}\n  y = 1\n\\end{equation}\n\n${FIGURE('Short, with $z$.')}\n\n${FIGURE('A caption of many words. '.repeat(12).trim())}`);
  await open(page, 'start.tex', LOOKS);
  const sizes = await page.locator('.ProseMirror .katex').evaluateAll((all) => all.map((k) => [getComputedStyle(k).fontSize, getComputedStyle(k.closest('.b-h1, .fig-caption, .blocks')!).fontSize]));
  check('math in a heading, a paragraph, an equation and a caption is the size of its text', sizes.length === 4 && sizes.every(([k, t]) => k === t), JSON.stringify(sizes));
  // The x of "Some x here": where its letter is, and how high its line.
  const letter = () =>
    page.evaluate(() => {
      const p = document.querySelector('.blocks p.block')!;
      const walk = document.createTreeWalker(p.querySelector('math-field')?.shadowRoot ?? p.querySelector('.katex-html')!, NodeFilter.SHOW_TEXT);
      while (walk.nextNode() && walk.currentNode.textContent !== 'x');
      const r = document.createRange();
      r.selectNodeContents(walk.currentNode);
      const b = r.getBoundingClientRect();
      return { middle: b.top + b.height / 2, line: p.getBoundingClientRect().height };
    });
  const atRest = await letter();
  await page.locator('.blocks p.block .katex').click();
  await page.waitForSelector('.blocks p.block math-field');
  await page.waitForTimeout(200);
  const opened = await letter();
  check('opening math in a line moves neither it nor the line', Math.abs(opened.middle - atRest.middle) < 1 && Math.abs(opened.line - atRest.line) < 0.5, JSON.stringify([atRest, opened]));
  await page.keyboard.press('Escape');
  await page.locator('.b-eq-view').click();
  const typing = await page.locator('math-field.mf-display').evaluate((f) => [getComputedStyle(f).fontSize, getComputedStyle(f.closest('.blocks')!).fontSize]);
  check('and so is an equation being typed', typing[0] === typing[1], typing.join(' / '));
  // How far the caption's text is from each side of its figure.
  const beside = (n: number) =>
    page.locator('.b-image').nth(n).evaluate((f) => {
      const fig = f.getBoundingClientRect();
      const c = f.querySelector('.fig-caption')!.getBoundingClientRect();
      return { left: Math.round(c.left - fig.left), right: Math.round(fig.right - c.right) };
    });
  const [short, long] = [await beside(0), await beside(1)];
  check('a short caption is centred under its picture', short.left > 50 && Math.abs(short.left - short.right) <= 1, JSON.stringify(short));
  check('a long one is as wide as the text', long.left === 0 && long.right === 0, JSON.stringify(long));
  await open(page, 'start.tex', LOOKS.replace(/\\documentclass(\[[^\]]*\])?\{[^}]*\}/, '\\documentclass[conference]{IEEEtran}'));
  const conference = await beside(0);
  check('centred in an IEEE conference paper', Math.abs(conference.left - conference.right) <= 1, JSON.stringify(conference));
  await open(page, 'start.tex', LOOKS.replace(/\\documentclass(\[[^\]]*\])?\{[^}]*\}/, '\\documentclass[journal]{IEEEtran}'));
  check('and at the left in an IEEE journal, as its PDF has it', (await beside(0)).left === 0, JSON.stringify(await beside(0)));

  // The outline: each click goes to its row at once, math drawn as math.
  await open(page, 'grover-sample.tex');
  await page.setViewportSize({ width: 1470, height: 500 });
  const outline = page.locator('.outline');
  const inView = (sel: string) => page.locator(sel).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return r.top >= 40 && r.top < innerHeight - 30;
  });
  await outline.getByRole('button').last().click();
  await page.waitForTimeout(150);
  await outline.getByRole('button', { name: 'Title' }).click();
  await page.waitForTimeout(250);
  check('the outline’s Title goes to the title, from the end', (await inView('.b-title')) && (await selected(page)).node === 'title', JSON.stringify(await selected(page)));
  await outline.getByRole('button').last().click();
  await page.waitForTimeout(250);
  check('and its last row to the end again', !(await inView('.b-title')));
  await page.setViewportSize({ width: 1470, height: 956 });
  await open(page, 'heads.tex', file('\\section{The state $\\ket{\\psi}$}\n\nText.\n\\appendix\n\\section{Proofs}'));
  check('math in a heading is drawn in the outline', (await outline.locator('.katex').count()) === 1 && !(await outline.innerText()).includes('\\ket'), await outline.innerText());
  check('a section after \\appendix is lettered, the text above it still text', /A\s*Proofs/.test(await outline.innerText()) && (await page.locator('.blocks p.block').first().innerText()).trim() === 'Text.', await outline.innerText());

  // Panes: the button for the right pane acts on the panel that is there.
  await page.getByRole('radio', { name: 'Panes' }).click();
  await page.locator('.titlebar').getByRole('button', { name: /heads\.tex/ }).click();
  await page.waitForSelector('.doc-panel');
  await page.getByRole('button', { name: 'Hide right pane' }).click();
  check('Hide right pane closes the Document panel that is there', (await page.locator('.doc-panel, .rightpane').count()) === 0);
  await page.getByRole('button', { name: 'Show right pane' }).click();
  check('and Show right pane brings the PDF back', (await page.locator('.rightpane').count()) === 1);
  await page.getByRole('radio', { name: 'Page' }).click();

  // LaTeX kept as a piece of a line of text (v0.5 step 7): drawn as printed,
  // opened by a click or ↩, written back, and its numbers kept up to date.
  {
    const PIECES = load('pieces.tex');
    const piece = (t: string) => page.locator('.tex-piece', { hasText: t }).first();
    const field = page.locator('.tex-piece .tex-input');
    const saved = async () => (await tex(page)).replace(/\s+/g, ' ');
    await open(page, 'pieces.tex');
    check('pieces: the file comes back byte for byte', (await tex(page)) === PIECES, firstDiff(await tex(page), PIECES));
    check('pieces: \\SI{24.0}{\\micro\\second} is drawn', (await piece('24.0').getAttribute('data-look')) === 'drawn' && /^24\.0[µμ]s$/.test((await piece('24.0').innerText()).replace(/\s/g, '')), await piece('24.0').innerText());
    check('pieces: the file’s own \\qpu{A} is drawn', (await piece('qpu-A').locator('.p-sc').count()) === 1);
    check('pieces: a comment is a tag, a footnote a raised number', (await page.locator('.tex-piece[data-look="tag"]', { hasText: /footnote|% a comment/ }).count()) === 1 && (await page.locator('.fn-mark.raised').allInnerTexts()).join() === '1', (await page.locator('.fn-mark').allInnerTexts()).join());
    const nums = await page.locator('.ref').evaluateAll((els) => els.map((e) => e.getAttribute('data-num')));
    check('pieces: \\cref, \\Cref and \\autoref show their names', ['section\u00a01', 'eqs.\u00a0(1) and\u00a0(2)', 'fig.\u00a01', 'Theorem\u00a01', 'Equation\u00a0(2)', 'Figure\u00a01', 'section\u00a02'].join() === nums.join(), nums.join());
    await page.evaluate(() => {
      const { qutexEditor: e } = window as unknown as { qutexEditor: Editor };
      let at = 0;
      e.state.doc.forEach((n, pos) => void (!at && n.type.name === 'heading' && (at = pos + 1)));
      e.view.dispatch(e.state.tr.insert(at, e.schema.nodes.tex.create({ latex: '\\texorpdfstring{$x^2$}{x2}' })));
    });
    const row = page.locator('.outline .katex', { hasText: 'x^2' });
    await row.waitFor({ timeout: 5000 }).catch(() => {});
    check('pieces: math in a heading’s piece is drawn in the outline too', (await row.count()) === 1);
    await page.evaluate(() => void (window as unknown as { qutexEditor: Editor }).qutexEditor.commands.undo());
    await piece('24.0').click();
    check('pieces: a click opens its LaTeX', (await field.inputValue()) === '\\SI{24.0}{\\micro\\second}' && (await active(page)).includes('tex-input'));
    await field.fill('\\SI{36.0}{\\micro\\second}');
    await page.keyboard.press('Enter');
    await page.keyboard.type(' now');
    check('pieces: ↩ closes it, and typing goes on after it', (await saved()).includes('time is \\SI{36.0}{\\micro\\second} now on \\qpu{A}'), await saved());
    check('pieces: the comment in the same paragraph still ends its line', /% a comment\n\\label\{here\}It rises/.test(await tex(page)), await tex(page));
    const before = await tex(page);
    await piece('36.0').click();
    await field.fill('\\SI{36.0}{\\micro');
    check('pieces: an open brace is marked and stays out of the document', (await field.getAttribute('aria-invalid')) === 'true' && (await tex(page)) === before);
    await page.keyboard.press('Enter');
    check('pieces: and ↩ keeps it open until it is closed', (await field.count()) === 1);
    await field.fill('a $x$ \\textbf{b}');
    await page.keyboard.press('Escape');
    check('pieces: text typed in its place becomes text', (await saved()).includes('time is a $x$ \\textbf{b} now'), await saved());
    await page.locator('.tex-piece[data-look="tag"]', { hasText: '% a comment' }).click();
    await field.fill('');
    await page.keyboard.press('Backspace');
    check('pieces: Backspace in an empty one removes it', !(await tex(page)).includes('% a comment') && (await field.count()) === 0);
    await cursorAt(page, ' now on ');
    await page.keyboard.press('ArrowRight');
    check('pieces: → selects a piece', (await selected(page)).node === 'tex', JSON.stringify(await selected(page)));
    await page.keyboard.press('Enter');
    check('pieces: and ↩ opens it', (await field.count()) === 1 && (await field.inputValue()) === '\\qpu{A}');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.type('x');
    check('pieces: ← at its start leaves it, the cursor before it', (await saved()).includes('now on x\\qpu{A}'), await saved());
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`editor checks: ${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
