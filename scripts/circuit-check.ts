// v0.2 step 2 in the real editor, in Playwright's WebKit, on the disk and
// dialogs the page holds in memory (src/file/fake.ts): a circuit block's
// picture, compiled by TeX on its own; its caption typed under the picture;
// Copy as quantikz and Save as .tex figure; Label, Placement and Full width in
// Page's settings panel and in Three panes' Selected block; the OpenQASM
// field; a figure changed by hand (Keep my LaTeX, Rewrite from the circuit);
// a new circuit from the toolbar, the insert list and the / menu, with the
// \usepackage lines it needs, opening the circuit editor (step 3); and
// OpenQASM pasted, QSound's download among it.
// What the app wrote is compiled with latexmk at the end.
// Starts its own Vite server.
//
//   node scripts/circuit-check.ts

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Locator, Page } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixture = (f: string) => readFileSync(new URL(`../tests/fixtures/${f}`, import.meta.url), 'utf8');

const server = await createServer({ root, logLevel: 'error', server: { port: 1427, strictPort: true } });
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
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
// Runs `fn` on the editor in the page.
const inEditor = <T, A>(page: Page, fn: (ed: Editor, arg: A) => T, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
      return (0, eval)(`(${source})`)(ed, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;
const onDisk = (page: Page, path: string) => inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? null, path);
const answer = (page: Page, ...answers: string[]) => inPage(page, (q, a: string[]) => void q.fake.answers.push(...a), answers);
const asked = (page: Page) => inPage(page, (q) => q.fake.asked.splice(0), null);
const copied = (page: Page) => inPage(page, (q) => q.fake.copied.at(-1) ?? null, null);
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
// The notices at the bottom of the window, oldest first; `note`, the newest.
// `Storage`: where the window's note is, to put up notes of a check's own.
type Storage = { qutex: { note: (text: string) => void } };
const notes = (page: Page) => page.locator('.notice .notice-text').allInnerTexts();
const note = async (page: Page) => (await notes(page)).at(-1) ?? '';
const preamble = async (page: Page) => {
  const t = await tex(page);
  return t.slice(0, t.indexOf('\\begin{document}'));
};
// The figure's lines in the file, from its begin marker to its end marker.
const figureText = async (page: Page, marker: string) => {
  const t = await tex(page);
  const from = t.indexOf(`% begin circuit ${marker}\n`);
  const end = `% end circuit ${marker}`;
  const to = t.indexOf(end, from);
  return from < 0 || to < 0 ? '' : t.slice(from, to + end.length);
};

async function open(page: Page, name: string, text = fixture(name)) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(100);
}

async function layout(page: Page, to: 'page' | 'panes') {
  await inPage(page, (q, l: 'page' | 'panes') => q.setLayout(l), to);
  await page.waitForTimeout(150);
}

// The circuit block labeled `label` (or with that marker), as shown.
async function figure(page: Page, label: string): Promise<Locator> {
  await inEditor(
    page,
    (ed, l: string) => {
      document.querySelectorAll('[data-check]').forEach((e) => e.removeAttribute('data-check'));
      ed.state.doc.forEach((n, pos) => {
        if (n.attrs.label === l || n.attrs.marker === l) (ed.view.nodeDOM(pos) as HTMLElement | null)?.setAttribute('data-check', l);
      });
    },
    label,
  );
  return page.locator(`[data-check="${label}"]`);
}

// What the editor's selection is: a whole block (its type), or the cursor in
// a block (the block's type and the cursor's offset in it).
const selection = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const s = ed.state.selection;
      const node = (s as unknown as { node?: { type: { name: string } } }).node;
      if (node) return { whole: node.type.name, in: null, index: s.$from.index(0) };
      return { whole: null, in: s.$from.depth ? s.$from.node(1).type.name : null, index: s.$from.index(0) };
    },
    null,
  );

const labels = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: string[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'circuit' && all.push(String(n.attrs.label ?? n.attrs.marker))));
      return all;
    },
    null,
  );

async function drawn(block: Locator, timeout = 30000) {
  return block
    .locator('canvas[data-rendered="yes"]')
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
}

// Puts the cursor just after `text`.
async function cursorAfter(page: Page, text: string) {
  return inEditor(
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
}

async function paste(page: Page, text: string) {
  await page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData('text/plain', t);
    document.querySelector('.ProseMirror')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
  await page.waitForTimeout(150);
}

// What the app wrote, compiled as a reader would.
const written: { name: string; text: string }[] = [];

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1427/');
  await page.waitForFunction(() => 'qutex' in window);
  await layout(page, 'page');

  // ---- The sample's circuit ------------------------------------------------------
  const sample = fixture('grover-sample.tex');
  await open(page, 'grover-sample.tex');
  {
    let fig = await figure(page, 'fig:grover-2q');
    check('the sample opens with its circuit as a circuit block', (await fig.count()) === 1);
    check('its picture is drawn by TeX', await drawn(fig));
    const box = await fig.locator('canvas').boundingBox();
    check('at about the size it has on the page', !!box && box.width > 300 && box.width < 700, JSON.stringify(box));
    check(
      '"Figure 1:" and the caption are under it',
      (await fig.locator('.fig-caption').getAttribute('data-num')) === '1' && /^Grover.s search for/.test(await fig.locator('.caption-text').innerText()),
      await fig.locator('.fig-caption').innerText(),
    );
    check('opening it changes nothing in the file', (await tex(page)) === sample);
    check('no toolbar while the cursor is elsewhere', (await page.locator('.circuit-tools').count()) === 0);

    await fig.locator('.fig-picture').click();
    await page.waitForTimeout(100);
    const sel = await selection(page);
    check('a click on the picture selects the whole figure', sel.whole === 'circuit', JSON.stringify(sel));
    const tools = page.getByRole('toolbar', { name: 'Circuit block' });
    check('and shows its toolbar', await tools.isVisible());

    // Deleted and brought back, it is drawn again at once at its size.
    const height = (await fig.boundingBox())!.height;
    await page.keyboard.press('Backspace');
    await page.waitForTimeout(100);
    check('Backspace deletes the selected figure', (await page.locator('.b-circuit').count()) === 0);
    await page.keyboard.press('Meta+KeyZ');
    const again = await page.evaluate(() => document.querySelector('.b-circuit')?.getBoundingClientRect().height ?? 0);
    check('⌘Z brings it back, its place kept while it is redrawn', Math.abs(again - height) <= 2, `${again} px, was ${height} px`);
    fig = await figure(page, 'fig:grover-2q');
    await drawn(fig);
    await fig.locator('.fig-picture').click();
    await page.waitForTimeout(100);

    // Copy as quantikz
    await tools.getByRole('button', { name: 'Copy as quantikz' }).click();
    const copy = (await copied(page)) ?? '';
    check(
      'Copy as quantikz puts the quantikz on the pasteboard, with the packages it needs',
      copy.startsWith('% Needs \\usepackage{tikz} and \\usetikzlibrary{quantikz2} in the preamble.\n\\begin{quantikz}') && copy.includes('\\gate{H}') && copy.trimEnd().endsWith('\\end{quantikz}'),
      copy,
    );
    check('the button says Copied', (await tools.getByRole('button', { name: 'Copied' }).count()) === 1);
    written.push({ name: 'copied', text: copy });

    // Save as .tex figure
    await answer(page, '/sample/grover-2q.tex');
    await tools.getByRole('button', { name: 'Save as .tex figure' }).click();
    await page.waitForTimeout(150);
    const q = await asked(page);
    check('Save as .tex figure asks where, named for the label, next to the document', JSON.stringify(q) === '["Save /sample/grover-2q.tex"]', JSON.stringify(q));
    const saved = (await onDisk(page, '/sample/grover-2q.tex')) ?? '';
    check(
      'and writes the figure there',
      saved.startsWith('% Needs \\usepackage{tikz}, \\usetikzlibrary{quantikz2} and \\usepackage{adjustbox} in the preamble.\n% begin circuit fig:grover-2q\n') &&
        saved.includes('\\label{fig:grover-2q}') &&
        saved.includes('\\begin{adjustbox}{max width=\\linewidth}'),
      saved.slice(0, 300),
    );
    check('a notice says so', (await note(page)) === 'Saved the figure as grover-2q.tex', await note(page));
    written.push({ name: 'saved', text: saved });
    await answer(page, '/sample/grover-sample.tex');
    await tools.getByRole('button', { name: 'Save as .tex figure' }).click();
    await page.waitForTimeout(150);
    const refused = await asked(page);
    check('it won’t save over the document itself', JSON.stringify(refused) === '["Save /sample/grover-2q.tex","Couldn’t save the figure"]', JSON.stringify(refused));
    check('saving changes nothing in the document', (await tex(page)) === sample);

    // Settings
    const settings = tools.getByRole('button', { name: 'Settings' });
    check('Settings starts closed', (await settings.getAttribute('aria-expanded')) === 'false');
    await settings.click();
    const panel = page.getByRole('group', { name: 'Figure settings' });
    check('Settings opens Label and Placement under the toolbar', (await panel.isVisible()) && (await settings.getAttribute('aria-expanded')) === 'true');
    const label = panel.getByRole('textbox', { name: 'Label' });
    check('Label shows the figure’s label', (await label.inputValue()) === 'fig:grover-2q');
    check('Full width isn’t offered in one column', (await panel.getByRole('checkbox', { name: /Full width/ }).count()) === 0);
    await label.fill('fig:grover 2q');
    await page.waitForTimeout(100);
    check('a label with a space is explained, not written', (await panel.locator('.field-problem').count()) === 1 && (await tex(page)) === sample, await panel.locator('.field-problem').innerText().catch(() => ''));
    await label.fill('fig:grover-two');
    await page.waitForTimeout(100);
    const renamed = await figureText(page, 'fig:grover-two');
    check('a good label goes into \\label{}, and the marker lines follow it', renamed.includes('\\label{fig:grover-two}') && renamed.endsWith('% end circuit fig:grover-two'), renamed.slice(-200));
    check('the panel stays open while typing', await panel.isVisible());
    check('the changed figure is written with its box, so \\usepackage{adjustbox} is added', (await preamble(page)).includes('\\usetikzlibrary{quantikz2}\n\\usepackage{adjustbox}\n'), await preamble(page));
    check('and a notice says so', (await note(page)) === 'Added \\usepackage{adjustbox} to the preamble', await note(page));
    await panel.getByRole('combobox', { name: 'Placement' }).selectOption({ label: 'Top of page' });
    await page.waitForTimeout(100);
    check('Placement goes into \\begin{figure}[…]', (await figureText(page, 'fig:grover-two')).includes('\\begin{figure}[t]'));
    await settings.click();
    check('Settings closes again', (await panel.count()) === 0);

    // The caption
    await cursorAfter(page, 'the diffusion step.');
    await page.waitForTimeout(100);
    check('the cursor goes into the caption', (await selection(page)).in === 'circuit');
    check('the toolbar shows while the cursor is in the caption', await tools.isVisible());
    await page.keyboard.type(' One iteration.');
    await page.waitForTimeout(100);
    check('typing in the caption changes \\caption{}', (await figureText(page, 'fig:grover-two')).includes('the diffusion step. One iteration.}'), await figureText(page, 'fig:grover-two'));
    await page.keyboard.press('Escape');
    check('Esc in the caption selects the figure', (await selection(page)).whole === 'circuit');
    await page.keyboard.press('Enter');
    const back = await selection(page);
    check('Enter on the selected figure goes back to the end of its caption', back.in === 'circuit', JSON.stringify(back));
    await page.keyboard.press('Enter');
    const after = await selection(page);
    check('Enter in the caption goes to a new line after the figure', after.in === 'paragraph' && after.index === back.index + 1, JSON.stringify(after));
    await page.keyboard.type('Then measure.');
    await page.waitForTimeout(100);
    check('typed there, it follows the figure in the file', (await tex(page)).includes('% end circuit fig:grover-two\n\nThen measure.\n'), (await tex(page)).slice(-200));
    for (let i = 0; i < 12; i++) await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(150);
    const undone = await tex(page);
    check(
      '⌘Z takes it all back but the added \\usepackage line',
      undone === sample.replace('\\usetikzlibrary{quantikz2}\n', '\\usetikzlibrary{quantikz2}\n\\usepackage{adjustbox}\n'),
      undone.slice(0, 200),
    );
  }

  // ---- Three panes: the Selected block ------------------------------------------
  await open(page, 'grover-sample.tex');
  await layout(page, 'panes');
  {
    const fig = await figure(page, 'fig:grover-2q');
    await drawn(fig);
    await fig.locator('.fig-picture').click();
    await page.getByRole('tab', { name: 'Selected block' }).click();
    await page.waitForTimeout(150);
    const pane = page.getByRole('region', { name: 'Selected block' });
    check('Three panes shows no toolbar on the figure', (await page.locator('.circuit-tools').count()) === 0);
    check('the Selected block shows the circuit and its number', (await pane.locator('.insp-h').innerText()).replace(/\s+/g, ' ').trim() === 'Circuit Figure 1', await pane.locator('.insp-h').innerText());
    check('with Copy as quantikz and Save as .tex figure', (await pane.getByRole('button', { name: 'Copy as quantikz' }).count()) === 1 && (await pane.getByRole('button', { name: 'Save as .tex figure' }).count()) === 1);
    const caption = pane.getByRole('textbox', { name: 'Caption' });
    check('Caption shows the caption as LaTeX', (await caption.inputValue()) === "Grover's search for $\\ket{11}$ on two qubits: the oracle, then the diffusion step.", await caption.inputValue());
    await caption.fill('Grover on $\\ket{11}$');
    await page.waitForTimeout(150);
    check('a caption typed there goes into \\caption{}', (await figureText(page, 'fig:grover-2q')).includes('\\caption{Grover on $\\ket{11}$}'), await figureText(page, 'fig:grover-2q'));
    check('and shows under the picture, its math drawn', (await fig.locator('.caption-text .katex').count()) === 1 && (await fig.locator('.caption-text').innerText()).startsWith('Grover on'));
    await caption.fill('Grover on \\foo{x}');
    await page.waitForTimeout(150);
    check('a command it doesn’t know is kept in the caption as LaTeX', (await fig.locator('.caption-text .tex-piece').count()) === 1 && (await figureText(page, 'fig:grover-2q')).includes('\\caption{Grover on \\foo{x}}'));
    await caption.fill('Grover & others');
    await page.waitForTimeout(150);
    check('a caption LaTeX can’t take is explained, not written', (await pane.locator('.field-problem').count()) === 1 && (await figureText(page, 'fig:grover-2q')).includes('\\caption{Grover on \\foo{x}}'));
    await caption.fill('Grover on $\\ket{11}$');
    check('Label and Placement are there too', (await pane.getByRole('textbox', { name: 'Label' }).inputValue()) === 'fig:grover-2q' && (await pane.getByRole('combobox', { name: 'Placement' }).inputValue()) === 'ht');
    check('the LaTeX it writes is shown', (await pane.locator('.field', { hasText: 'LaTeX it writes' }).innerText()).includes('\\begin{quantikz}'));

    // The OpenQASM field
    const qasm = pane.getByRole('textbox', { name: 'Circuit as OpenQASM 2' });
    check('the OpenQASM field shows the circuit', (await qasm.innerText()).includes('cz q[0],q[1];'));
    await qasm.click();
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('x q[1];');
    await page.waitForTimeout(150);
    const changed = await figureText(page, 'fig:grover-2q');
    check('a line typed there goes into the figure', changed.includes('% measure q -> c;\n% x q[1];\n') && changed.includes('\\meter{} & \\gate{X}'), changed);
    check('and the picture is drawn again', (await fig.locator('.fig-picture-in').getAttribute('data-state')) !== 'failed' && (await drawn(fig)));
    await page.waitForFunction(() => document.querySelector('.b-circuit .fig-picture-in')?.getAttribute('data-state') === 'drawn', null, { timeout: 30000 }).catch(() => {});
    check('the drawing settles', (await fig.locator('.fig-picture-in').getAttribute('data-state')) === 'drawn');
    await page.keyboard.type('\nfoo q[0];');
    await page.waitForTimeout(150);
    const problem = await pane.locator('.field-problem').innerText().catch(() => '');
    check('a line it can’t read is explained', problem.includes('foo') && problem.endsWith('The figure keeps the last circuit that read.'), problem);
    check('and the figure keeps the last circuit that read', (await figureText(page, 'fig:grover-2q')) === changed);
    await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(150);
    check('⌘Z in the field takes the line back', (await pane.locator('.field-problem').count()) === 0 && !(await qasm.innerText()).includes('foo'), await qasm.innerText());
    const nodeQasm = () => inEditor(page, (ed) => String(ed.state.doc.nodeAt(ed.state.selection.from)?.attrs.qasm), null);
    await inEditor(page, (ed) => ed.commands.undo(), null);
    await page.waitForTimeout(150);
    check('the editor’s undo shows in the field', (await qasm.innerText()).trim() === (await nodeQasm()).trim() && !(await nodeQasm()).includes('x q[1];'), await qasm.innerText());
    written.push({ name: 'edited-sample', text: await tex(page) });
  }

  // ---- Two columns, and a figure changed by hand --------------------------------
  const two = fixture('circuits.tex');
  await open(page, 'circuits.tex');
  await layout(page, 'page');
  {
    check('a file with figures opens unchanged', (await tex(page)) === two);
    const all = page.locator('.b-circuit');
    const count = await all.count();
    const shown = JSON.stringify(await labels(page));
    check('each figure the app wrote is a circuit block', shown === '["fig:grover-3q","fig:bell","fig:harmony-walk","fig:every-gate"]', shown);
    let all_drawn = true;
    for (let i = 0; i < count; i++) all_drawn = (await drawn(all.nth(i), 60000)) && all_drawn;
    check('and each picture is drawn', all_drawn);

    const offer = page.getByRole('group', { name: 'Figure edited by hand' });
    check('the figure changed by hand shows the offer', (await offer.count()) === 1 && (await offer.innerText()).includes('This figure’s LaTeX was changed by hand'));
    check('its LaTeX can’t be typed in until a choice is made', (await page.locator('.b-raw .cm-content').first().getAttribute('contenteditable')) === 'false');
    await offer.getByRole('button', { name: 'Keep my LaTeX' }).click();
    await page.waitForTimeout(150);
    const kept = await tex(page);
    check('Keep my LaTeX makes it raw LaTeX: its marker lines go', !kept.includes('% begin circuit fig:edited') && !kept.includes('% end circuit fig:edited') && kept.length < two.length, kept.slice(0, 100));
    check('and nothing else changes', kept === two.replace(/% begin circuit fig:edited\n/, '').replace(/\n% end circuit fig:edited/, ''));
    check('the offer goes, and the LaTeX can be typed in', (await offer.count()) === 0 && (await page.locator('.b-raw .cm-content').first().getAttribute('contenteditable')) === 'true');
    await inEditor(page, (ed) => ed.commands.undo(), null);
    await page.waitForTimeout(150);
    check('undo brings the offer back', (await tex(page)) === two && (await offer.count()) === 1);
    await offer.getByRole('button', { name: 'Rewrite from the circuit' }).click();
    await page.waitForTimeout(150);
    check('Rewrite from the circuit makes it a circuit block again', (await page.locator('.b-circuit').count()) === count + 1 && (await offer.count()) === 0);
    const rewritten = await figureText(page, 'fig:edited');
    check('written from its OpenQASM, caption and label', rewritten.includes('\\label{fig:edited}') && rewritten.includes('\\caption{The two-qubit circuit with one gate changed by hand in its quantikz.}') && rewritten.includes('\\begin{adjustbox}'), rewritten);
    await inEditor(page, (ed) => ed.commands.undo(), null);
    await page.waitForTimeout(150);
    check('undo brings the hand-made LaTeX back', (await tex(page)) === two);

    // Full width
    const bell = await figure(page, 'fig:bell');
    await bell.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
    const wide = page.getByRole('group', { name: 'Figure settings' }).getByRole('checkbox', { name: /Full width/ });
    check('Full width is offered in two columns', (await wide.count()) === 1 && !(await wide.isChecked()));
    await wide.check();
    await page.waitForTimeout(150);
    const across = await figureText(page, 'fig:bell');
    check('Full width writes figure*', across.includes('\\begin{figure*}') && across.includes('\\end{figure*}'), across);
    // The figure stays selected, as it was before the tick (v0.5 step 1,
    // setAttrs): ProseMirror spans its DOM then, hidden by its
    // ProseMirror-hideselection style, so no text shows selected.
    const after = await inEditor(page, (ed) => ({ type: ed.state.selection.toJSON().type as string, name: ed.state.doc.nodeAt(ed.state.selection.from)?.type.name, hidden: ed.view.dom.classList.contains('ProseMirror-hideselection') }), null);
    const selected = await page.evaluate(() => getSelection()?.toString() ?? '');
    check('ticking it leaves the figure selected and no text shown selected on the page', after.type === 'node' && after.name === 'circuit' && (selected === '' || after.hidden), JSON.stringify({ ...after, selected: selected.slice(0, 40) }));
    written.push({ name: 'two-columns', text: await tex(page) });

    // Three panes shows the offer too.
    await layout(page, 'panes');
    await inEditor(
      page,
      (ed) => {
        ed.state.doc.forEach((n, pos) => {
          if (n.type.name === 'raw' && n.attrs.circuit) ed.chain().focus().setNodeSelection(pos).run();
        });
      },
      null,
    );
    await page.getByRole('tab', { name: 'Selected block' }).click();
    await page.waitForTimeout(150);
    const pane = page.getByRole('region', { name: 'Selected block' });
    check('Three panes’ Selected block shows the offer too', (await pane.getByRole('group', { name: 'Figure edited by hand' }).count()) === 1);
    await pane.getByRole('button', { name: 'Keep my LaTeX' }).click();
    await page.waitForTimeout(150);
    check('and its Keep my LaTeX works there', !(await tex(page)).includes('% begin circuit fig:edited') && (await page.getByRole('group', { name: 'Figure edited by hand' }).count()) === 0);
  }

  // ---- A new circuit -------------------------------------------------------------------
  const paper = fixture('template-paper.tex');
  await open(page, 'template-paper.tex');
  await layout(page, 'page');
  {
    check('the template starts without TikZ', !paper.includes('tikz'));
    await cursorAfter(page, 'Introduction');
    await page.getByRole('toolbar', { name: 'Insert' }).getByRole('button', { name: 'Circuit', exact: true }).click();
    await page.waitForTimeout(200);
    const fig = await figure(page, 'fig:circuit-1');
    check('the toolbar’s Circuit adds a circuit block, labeled fig:circuit-1', (await fig.count()) === 1);
    // His pick of 2026-12-06: the circuit editor opens on a new circuit, the
    // keys in its grid; its caption is typed after.
    check('the circuit editor opens on it', (await page.getByRole('region', { name: 'Circuit editor' }).count()) === 1);
    check('with the keys in its grid', await page.evaluate(() => document.activeElement?.classList.contains('ce-grid') ?? false));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
    check('Esc closes it, and the cursor is in the empty caption', (await page.getByRole('region', { name: 'Circuit editor' }).count()) === 0 && (await selection(page)).in === 'circuit');
    check('which asks for one', (await fig.locator('.caption-hint').innerText()) === 'Type a caption');
    // LaTeX numbers a figure at its caption, so a new one has no number yet.
    check('with no "Figure n:" until it has a caption, as in LaTeX', (await fig.locator('.fig-caption[data-num]').count()) === 0);
    const caption = await fig.locator('.fig-caption').boundingBox();
    check('the hint on one line with the place to type', !!caption && caption.height < 32, JSON.stringify(caption));
    check(
      'the three lines a circuit needs are added to the preamble',
      (await preamble(page)).includes('\\usepackage{tikz}\n\\usetikzlibrary{quantikz2}\n\\usepackage{adjustbox}\n'),
      await preamble(page),
    );
    check('and a notice says so', (await note(page)) === 'Added \\usepackage{tikz}, \\usetikzlibrary{quantikz2} and \\usepackage{adjustbox} to the preamble', await note(page));
    check('its picture is drawn: two qubits, no gates yet', await drawn(fig));
    const empty = await figureText(page, 'fig:circuit-1');
    check('it writes no \\caption until one is typed', !empty.includes('\\caption') && empty.includes('\\label{fig:circuit-1}'), empty);
    await page.keyboard.type('Two qubits.');
    await page.waitForTimeout(100);
    check('a caption typed is written', (await figureText(page, 'fig:circuit-1')).includes('\\caption{Two qubits.}'));
    // "Figure 1:" is drawn before the caption's text, on its line.
    const box = await fig.locator('.fig-caption').boundingBox();
    const typed = await fig.locator('.caption-text').boundingBox();
    check('and it is Figure 1, the number beside the caption', (await fig.locator('.fig-caption').getAttribute('data-num')) === '1' && !!box && !!typed && typed.y - box.y < 4 && typed.x > box.x + 40, JSON.stringify({ box, typed }));
    for (let i = 0; i < 6; i++) await page.keyboard.press('Meta+KeyZ');
    await page.waitForTimeout(150);
    check('⌘Z takes the circuit away; the preamble lines stay', (await page.locator('.b-circuit').count()) === 0 && (await preamble(page)).includes('\\usepackage{adjustbox}'));
    await page.keyboard.press('Meta+Shift+KeyZ');
    await page.waitForTimeout(150);
    check('⇧⌘Z puts it back', (await page.locator('.b-circuit').count()) === 1);

    await layout(page, 'panes');
    await page.locator('.insert').getByRole('button', { name: 'Circuit', exact: true }).click();
    await page.waitForTimeout(200);
    const sorted = async () => JSON.stringify((await labels(page)).sort());
    check('the insert list’s Circuit adds one too, labeled fig:circuit-2', (await sorted()) === '["fig:circuit-1","fig:circuit-2"]', await sorted());
    check('and opens the editor on it', (await page.locator('.ce-dock').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);
    await page.keyboard.press('Enter');
    await page.keyboard.type('/circ');
    await page.waitForTimeout(150);
    check('/ lists Circuit', (await page.getByRole('option', { name: /Circuit/ }).count()) === 1);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    check('and makes one in place of the line', (await sorted()) === '["fig:circuit-1","fig:circuit-2","fig:circuit-3"]' && !(await tex(page)).includes('/circ'), await sorted());
    check('which opens the editor too', (await page.locator('.ce-dock').count()) === 1);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(100);

    // Pasted OpenQASM
    await page.keyboard.press('Enter');
    await paste(page, fixture('qsound/piece.qasm'));
    const pasted = (await labels(page)).filter((l) => l.startsWith('fig:harmony'));
    check(
      'QSound’s download pasted makes a block for each circuit small enough',
      JSON.stringify(pasted) === '["fig:harmony-walk-2","fig:harmony-walk-3","fig:harmony-walk-4","fig:harmony-walk-6","fig:harmony-walk-7","fig:harmony-walk-8"]',
      JSON.stringify(pasted),
    );
    const holding = await inEditor(page, (ed) => (ed.state.selection.$from.depth ? ed.state.selection.$from.node(1).attrs.label : null), null);
    check('the cursor ends in the last one’s caption', holding === 'fig:harmony-walk-8', String(holding));
    check(
      'a notice names the ones left out',
      (await note(page)) === 'Left out Groove (80 qubits), Melody (96 qubits), Crash groove (80 qubits) and Glitch (48 qubits): too many qubits for a figure.',
      await note(page),
    );
    let ok = true;
    for (const l of pasted) ok = (await drawn(await figure(page, l), 60000)) && ok;
    check('each is drawn', ok);
    const before = await tex(page);
    await cursorAfter(page, 'Two qubits.');
    await page.keyboard.press('Enter');
    await paste(page, 'OPENQASM 2.0;\nqreg q[2];\nfoo q[0];');
    check('OpenQASM that doesn’t read makes no block', (await labels(page)).length === 9);
    check('a notice says why, as a problem', (await note(page)).startsWith('Couldn’t read the pasted OpenQASM.') && (await page.locator('.notice.problem[role="alert"]').count()) === 1, await note(page));
    await page.locator('.notice.problem .notice-close').click();
    check('its × closes it', (await page.locator('.notice.problem').count()) === 0);
    await paste(page, 'Plain words.');
    check('other text pastes as text', (await tex(page)).includes('Plain words.') && before !== (await tex(page)));
    written.push({ name: 'new-circuits', text: await tex(page) });
  }

  // ---- Pasted into a paper without TikZ: two notes at once ----------------------
  await open(page, 'template-paper.tex');
  {
    await cursorAfter(page, 'Introduction');
    await page.keyboard.press('Enter');
    await page.mouse.move(5, 5); // the pointer away from where the notices come up
    await paste(page, fixture('qsound/piece.qasm'));
    const both = await notes(page);
    check(
      'the note naming the circuits left out and the one naming the lines added show together, one above the other',
      both.length === 2 &&
        both[0].startsWith('Left out Groove (80 qubits)') &&
        both[1] === 'Added \\usepackage{tikz}, \\usetikzlibrary{quantikz2} and \\usepackage{adjustbox} to the preamble',
      JSON.stringify(both),
    );
    const [upper, lower] = [await page.locator('.notice').nth(0).boundingBox(), await page.locator('.notice').nth(1).boundingBox()];
    check('at the bottom of the window, above the status bar', !!upper && !!lower && upper.y + upper.height <= lower.y && lower.y + lower.height <= 956 - 26, JSON.stringify({ upper, lower }));
    const caret = await inEditor(page, (ed) => ed.view.coordsAtPos(ed.state.selection.head).bottom, null);
    check('the cursor isn’t under them', !!upper && caret < upper.y, `cursor bottom ${caret}, notices top ${upper?.y}`);
    await page.locator('.notice').nth(0).hover();
    await page.waitForTimeout(6300);
    const held = await notes(page);
    check('after six seconds the one under the pointer stays; the other is gone', held.length === 1 && held[0].startsWith('Left out Groove'), JSON.stringify(held));
    await page.mouse.move(5, 5);
    await page.waitForTimeout(6300);
    check('and it leaves six seconds after the pointer does', (await notes(page)).length === 0, JSON.stringify(await notes(page)));
    for (const text of ['One', 'Two', 'Three', 'Four']) await inEditor(page, (ed, t: string) => (ed.storage as unknown as Storage).qutex.note(t), text);
    await page.waitForTimeout(100);
    check('no more than three notes show; the oldest goes first', JSON.stringify(await notes(page)) === '["Two","Three","Four"]', JSON.stringify(await notes(page)));
    await inEditor(page, (ed) => (ed.storage as unknown as Storage).qutex.note('Two'), null);
    await page.waitForTimeout(100);
    check('a note put up again moves to the bottom, once', JSON.stringify(await notes(page)) === '["Three","Four","Two"]', JSON.stringify(await notes(page)));
  }
  // ---- Pictures drawn after a paste don't push the cursor out of view ----------
  // Circuits not drawn before in this run, so their pictures start small.
  await open(page, 'template-paper.tex');
  {
    await cursorAfter(page, 'Introduction');
    await page.keyboard.press('Enter');
    const fresh = Array.from(
      { length: 8 },
      (_, i) => `// Fresh ${i + 1}\nOPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[4];\nh q[0];\ncx q[0],q[1];\nry(0.${i + 1}3) q[2];\ncx q[2],q[3];\n`,
    ).join('\n');
    await paste(page, fresh);
    let all = true;
    for (let i = 1; i <= 8; i++) all = (await drawn(await figure(page, `fig:fresh-${i}`), 60000)) && all;
    await page.waitForTimeout(300);
    const where = await page.evaluate(() => {
      const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
      const caret = ed.view.coordsAtPos(ed.state.selection.head);
      const pane = document.querySelector('.editor-scroll')!.getBoundingClientRect();
      const notices = document.querySelector('.notices')!;
      const floor = notices.childElementCount ? Math.min(pane.bottom, notices.getBoundingClientRect().top) : pane.bottom;
      return { top: caret.top, bottom: caret.bottom, ceiling: pane.top, floor };
    });
    check(
      'after a paste, the cursor stays in view while the new circuits’ pictures draw',
      all && where.top >= where.ceiling && where.bottom <= where.floor,
      JSON.stringify(where),
    );
  }
} finally {
  await browser.close();
  await server.close();
}

// ---- What the app wrote, compiled ----------------------------------------------------
const latexmk = '/Library/TeX/texbin/latexmk';
const work = mkdtempSync(join(tmpdir(), 'qutex-circuit-'));
const wrap = (body: string) =>
  `\\documentclass{article}\n\\usepackage{tikz}\n\\usetikzlibrary{quantikz2}\n\\usepackage{adjustbox}\n\\usepackage{braket}\n\\begin{document}\n${body}\n\\end{document}\n`;
try {
  for (const { name, text } of written) {
    if (name === 'saved') {
      writeFileSync(join(work, 'grover-2q.tex'), text);
      writeFileSync(join(work, `${name}.tex`), wrap('See Figure~\\ref{fig:grover-2q}.\n\n\\input{grover-2q}'));
    } else if (name === 'copied') writeFileSync(join(work, `${name}.tex`), wrap(text));
    else writeFileSync(join(work, `${name}.tex`), text);
    try {
      execFileSync(latexmk, ['-pdf', '-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], { cwd: work, stdio: 'pipe', timeout: 120000 });
      check(`latexmk compiles ${name}`, true);
    } catch (e) {
      const out = String((e as { stdout?: Buffer }).stdout ?? e);
      check(`latexmk compiles ${name}`, false, out.split('\n').filter((l) => l.startsWith('!')).join('\n') || out.slice(-400));
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
