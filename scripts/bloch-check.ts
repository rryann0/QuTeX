// v0.3 step 4 in the real editor, in Playwright's WebKit: Bloch spheres
// (docs/SPEC.md, "Bloch sphere") and circuits from Qiskit code or OpenQASM
// (docs/SPEC.md, "Circuit"). The documents are held in memory
// (src/file/fake.ts) under real folders, and the dev server runs the user's
// own Python with Qiskit, as the app's back end does (scripts/dev-python.ts),
// so every sphere here is drawn by Qiskit into a real PDF.
//
// Figure ▾ Bloch sphere: |0⟩ drawn into figures/bloch.pdf, the State panel
// open; a typed state, a refused one, the common states, ⌘Z; the sphere
// taken from a circuit put in with From OpenQASM…, the gate slider and
// chips, the qubit; the circuit changed (the note, Draw again) and renamed
// (followed); Settings; Three panes; no Python (the box, How to install
// Qiskit, wrong picks refused, Choose Python…); QuTeX's own Python (v0.5 step
// 5: offered, its download failing with no internet, slowed and stopped, then
// downloaded for real, set up and drawing; the Qiskit card; Settings' choices,
// its update (stopped, failed, done) and Remove; from the paste note); the
// sample saved first; From Qiskit code… (its
// circuits, a stopped run with its line, one too big); ⌘V of Qiskit code
// (Run, Paste as text); a PDF in step left alone on reopening, and one that
// isn't QuTeX's. What the app wrote is compiled with latexmk.
//
//   node scripts/bloch-check.ts

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { Editor } from '@tiptap/core';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const fixtures = new URL('../tests/fixtures/', import.meta.url);

const server = await createServer({ root, logLevel: 'error', server: { port: 1434, strictPort: true } });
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

const work = mkdtempSync(join(tmpdir(), 'qutex-bloch-'));
const folder = (name: string) => {
  const f = join(work, name);
  mkdirSync(f, { recursive: true });
  return f;
};

// The vector a PDF QuTeX drew says it shows (its Subject), or null.
function pdfVector(path: string): number[] | null {
  if (!existsSync(path)) return null;
  const m = /\/Subject\s*\(QuTeX Bloch vector (\S+) (\S+) (\S+?)\)/.exec(readFileSync(path).toString('latin1'));
  return m ? [m[1], m[2], m[3]].map(Number) : null;
}
const sameV = (a: number[] | null, b: number[]) => !!a && a.every((x, i) => Math.abs(x - b[i]) < 5e-6);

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
const noted = async (page: Page, text: string, timeout = 5000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if ((await notes(page)).some((n) => n.includes(text))) return true;
    await page.waitForTimeout(50);
  }
  return false;
};
const closeNotes = (page: Page) =>
  page.evaluate(() => document.querySelectorAll<HTMLElement>('.notice button[aria-label="Close notice"]').forEach((b) => b.click()));
const post = (page: Page, route: string, body: unknown) =>
  page.evaluate(
    ([r, b]) => fetch(`/__qutex/${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.text()),
    [route, body] as const,
  );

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

type B = { id: string; path: string; label: string | null; marker: string; state: { typed?: string; from?: string; qubit?: number; after?: number }; vector: number[]; width: number | null };
const spheres = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: unknown[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'bloch' && all.push({ ...n.attrs })));
      return all;
    },
    null,
  ) as Promise<B[]>;
const circuits = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: { label: string; qasm: string; id: string }[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'circuit' && all.push({ label: n.attrs.label, qasm: n.attrs.qasm, id: n.attrs.id })));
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
const waitFor = async (test: () => boolean, timeout = 40000) => {
  const end = Date.now() + timeout;
  while (!test() && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
  return test();
};
const sphere = (page: Page, nth: number) => page.locator('.b-bloch').nth(nth);
const drawn = (page: Page, nth: number, timeout = 40000) =>
  sphere(page, nth)
    .locator('canvas[data-rendered="yes"]')
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
async function cursorAfter(page: Page, text: string) {
  await inEditor(
    page,
    (ed, t: string) => {
      let pos = -1;
      ed.state.doc.descendants((node, p) => {
        if (pos >= 0 || !node.isText) return;
        const i = node.text!.indexOf(t);
        if (i >= 0) pos = p + i + t.length;
      });
      if (pos >= 0) ed.chain().focus().setTextSelection(pos).run();
    },
    text,
  );
  await page.waitForTimeout(100);
}
const bar = (page: Page) => page.locator('.titlebar, .toolrow');
async function insertSphere(page: Page) {
  await bar(page).getByRole('button', { name: 'Figure', exact: true }).click();
  await page.getByRole('menu', { name: 'Insert a figure' }).getByRole('menuitem', { name: 'Bloch sphere' }).click();
}
async function codeCard(page: Page, which: 'From Qiskit code…' | 'From OpenQASM…') {
  await bar(page).getByRole('button', { name: 'More ways to put in a circuit' }).click();
  await page.getByRole('menu', { name: 'Put in a circuit' }).getByRole('menuitem', { name: which }).click();
  return page.getByRole('dialog', { name: which === 'From Qiskit code…' ? 'Circuits from Qiskit code' : 'Circuits from OpenQASM' });
}
async function pasteText(page: Page, text: string) {
  await page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', t);
    const ed = (window as unknown as { qutexEditor: Editor }).qutexEditor;
    const e = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(e, 'clipboardData', { value: dt });
    ed.view.dom.dispatchEvent(e);
  }, text);
}
async function selectSphere(page: Page, nth: number) {
  await sphere(page, nth).locator('.fig-picture').first().click();
  await page.waitForTimeout(150);
}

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

const START = '\\documentclass{article}\n\\usepackage{amsmath}\n\n\\begin{document}\nFirst paragraph.\n\nSecond paragraph.\n\\end{document}\n';
const BELL = 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nmeasure q[0] -> c[0];\nmeasure q[1] -> c[1];';
const QISKIT = 'from qiskit import QuantumCircuit\n\nqc = QuantumCircuit(2, 2)\nqc.h(0)\nqc.cx(0, 1)\nqc.measure([0, 1], [0, 1])\n\nghz = QuantumCircuit(3)\nghz.h(0)\nghz.cx(0, 1)\nghz.cx(1, 2)\nsame = ghz\n';

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no error on the page', false, String(e)));
  await page.goto('http://localhost:1434/');
  await page.waitForFunction(() => 'qutex' in window);
  await layout(page, 'page');
  const status = JSON.parse(await post(page, 'python-status', { again: false })) as { python: { path: string; qiskit: string } | null };
  check('the dev server finds a Python with Qiskit', !!status.python, JSON.stringify(status));
  const pythonPath = status.python?.path ?? '';

  // ---- Figure ▾ Bloch sphere: |0⟩, drawn by Qiskit, its State panel open ----------------
  const paper = folder('paper');
  const pdf1 = join(paper, 'figures', 'bloch.pdf');
  await openAt(page, join(paper, 'paper.tex'), START);
  const figureButton = bar(page).getByRole('button', { name: 'Figure', exact: true });
  check('the Figure button opens a menu', (await figureButton.getAttribute('aria-haspopup')) === 'menu');
  await figureButton.click();
  const menu = page.getByRole('menu', { name: 'Insert a figure' });
  check('with Image… and Bloch sphere', JSON.stringify(await menu.getByRole('menuitem').allInnerTexts()) === JSON.stringify(['Image…', 'Bloch sphere']), JSON.stringify(await menu.getByRole('menuitem').allInnerTexts()));
  await page.keyboard.press('Escape');
  check('Esc closes the menu', (await menu.count()) === 0);
  await cursorAfter(page, 'First paragraph.');
  await insertSphere(page);
  let bs = await until(page, () => spheres(page), (b) => b.length === 1);
  check('Bloch sphere puts in a sphere of |0⟩', bs.length === 1 && bs[0].state.typed === '|0>' && sameV(bs[0].vector, [0, 0, 1]), JSON.stringify(bs));
  check('its file is figures/bloch.pdf and its label fig:bloch', bs[0]?.path === 'figures/bloch.pdf' && bs[0]?.label === 'fig:bloch' && bs[0]?.marker === 'fig:bloch');
  check('nothing was asked: the document has a folder', !(await asked(page)).some((a) => a.startsWith('Save')));
  check('Qiskit draws it into figures/bloch.pdf', await waitFor(() => sameV(pdfVector(pdf1), [0, 0, 1])), String(pdfVector(pdf1)));
  check('and the page shows it', await drawn(page, 0));
  const statePanel = page.getByRole('group', { name: 'The state' });
  check('its State panel is open', (await statePanel.count()) === 1);
  check('with the state’s box ready to type in', (await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name)) === 'state');
  check(
    'it says which Qiskit and Python draw it',
    (await statePanel.locator('.bloch-python').innerText()).startsWith(`Drawn by Qiskit ${status.python?.qiskit}, with the Python in `),
    await statePanel.locator('.bloch-python').innerText(),
  );
  let t = await tex(page);
  check('the file has its marker lines and figure', t.includes('% begin bloch fig:bloch vector=0,0,1\n% state |0>\n\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.45\\linewidth]{figures/bloch.pdf}\n  \\label{fig:bloch}\n\\end{figure}\n% end bloch fig:bloch'), t);
  check('and \\usepackage{graphicx} was added', t.includes('\\usepackage{graphicx}'));

  // ---- A typed state ----------------------------------------------------------------------
  const stateBox = statePanel.locator('input[name="state"]');
  await stateBox.fill('(|0> + e^(i pi/4)|1>)/sqrt(2)');
  check('the state shows as math while it is typed', (await statePanel.locator('.bloch-shown .katex').count()) === 1);
  check('but goes in only on Return', (await tex(page)).includes('vector=0,0,1'));
  await stateBox.press('Enter');
  t = await until(page, () => tex(page), (x) => x.includes('vector=0.707107,0.707107,0'));
  check('Return puts the state and its vector in the file', t.includes('% begin bloch fig:bloch vector=0.707107,0.707107,0\n% state (|0> + e^(i pi/4)|1>)/sqrt(2)'), t.split('\n').filter((l) => l.includes('bloch')).join(' | '));
  check('θ, φ and the vector show under it', (await statePanel.locator('.bloch-readout').innerText()).includes('Bloch vector (0.71, 0.71, 0.00), on the sphere: a pure state.'), await statePanel.locator('.bloch-readout').innerText());
  check('the sphere is drawn again for it', await waitFor(() => sameV(pdfVector(pdf1), [0.707107, 0.707107, 0])), String(pdfVector(pdf1)));
  await stateBox.fill('|2>');
  await stateBox.press('Enter');
  check('a state it can’t read says why', (await statePanel.locator('.field-problem').innerText().catch(() => '')).includes('knows the kets'));
  check('and changes nothing', (await tex(page)).includes('% state (|0> + e^(i pi/4)|1>)/sqrt(2)'));
  await statePanel.getByRole('button', { name: 'Use |+i>' }).click();
  t = await until(page, () => tex(page), (x) => x.includes('vector=0,1,0'));
  check('a common state’s button puts it in', t.includes('% begin bloch fig:bloch vector=0,1,0\n% state |+i>'));
  check('and is shown pressed', (await statePanel.getByRole('button', { name: 'Use |+i>' }).getAttribute('aria-pressed')) === 'true');
  await sphere(page, 0).locator('.caption-text').click();
  await page.keyboard.press('Meta+z');
  t = await until(page, () => tex(page), (x) => x.includes('vector=0.707107'));
  check('⌘Z takes the state back', t.includes('% state (|0> + e^(i pi/4)|1>)/sqrt(2)'));
  check('and the sphere follows', await waitFor(() => sameV(pdfVector(pdf1), [0.707107, 0.707107, 0])));
  await page.keyboard.type('A state on the equator.');
  await page.waitForTimeout(150);
  check('with a caption it is Figure 1', (await sphere(page, 0).locator('.fig-caption').getAttribute('data-num').catch(() => null)) === '1');

  // ---- From OpenQASM…, then a sphere taken from the circuit ------------------------------
  const chevron = bar(page).getByRole('button', { name: 'More ways to put in a circuit' });
  check('Circuit has a chevron beside it', (await chevron.count()) === 1 && (await bar(page).getByRole('button', { name: 'Circuit', exact: true }).count()) === 1);
  let card = await codeCard(page, 'From OpenQASM…');
  check('From OpenQASM… opens a card to paste it into', (await card.count()) === 1 && (await page.evaluate(() => document.activeElement?.tagName)) === 'TEXTAREA');
  await card.locator('textarea').fill('hello');
  await card.getByRole('button', { name: 'Put in' }).click();
  check('text that isn’t OpenQASM is refused in the card', (await card.locator('.field-problem').innerText().catch(() => '')).includes('isn’t OpenQASM'));
  await card.locator('textarea').fill(BELL);
  await card.getByRole('button', { name: 'Put in' }).click();
  let cs = await until(page, () => circuits(page), (c) => c.length === 1);
  check('Put in makes a circuit block of it, and the card closes', cs.length === 1 && cs[0].label === 'fig:circuit-1' && (await card.count()) === 0, JSON.stringify(cs));
  await selectSphere(page, 0);
  const tools = page.getByRole('toolbar', { name: 'Bloch sphere block' });
  check('a selected sphere has State and Settings', (await tools.getByRole('button', { name: 'State' }).count()) === 1 && (await tools.getByRole('button', { name: 'Settings' }).count()) === 1);
  if ((await statePanel.count()) === 0) await tools.getByRole('button', { name: 'State' }).click();
  await statePanel.getByRole('radio', { name: 'From a circuit' }).click();
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.from !== undefined);
  check('From a circuit takes q0 of the circuit after its last gate', bs[0].state.from === 'fig:circuit-1' && bs[0].state.qubit === 0 && bs[0].state.after === 2 && sameV(bs[0].vector, [0, 0, 0]), JSON.stringify(bs[0]));
  t = await tex(page);
  check('the begin line names the circuit, and there is no state line', t.includes('% begin bloch fig:bloch from fig:circuit-1 qubit=0 after=2 vector=0,0,0\n\\begin{figure}'), t.split('\n').filter((l) => l.includes('bloch')).join(' | '));
  check('the slider says where it is', (await statePanel.getByText('After gate 2 of 2: CNOT on q0, q1, before the measurements').count()) === 1);
  check('entangled, q0 is at the centre', (await statePanel.locator('.bloch-readout').innerText()).includes('at the centre'));
  check('and drawn there', await waitFor(() => sameV(pdfVector(pdf1), [0, 0, 0])));
  const slider = statePanel.locator('input[name="after"]');
  await slider.focus();
  await page.keyboard.press('ArrowLeft');
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.after === 1);
  check('the slider moved back one gate: after the H, q0 is on the equator', bs[0].state.after === 1 && sameV(bs[0].vector, [1, 0, 0]), JSON.stringify(bs[0]));
  await statePanel.getByRole('group', { name: 'Gates' }).getByRole('button').nth(1).click();
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.after === 2);
  check('a gate’s chip takes the sphere after it', bs[0].state.after === 2);
  await statePanel.locator('select[name="qubit"]').selectOption('1');
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.qubit === 1);
  check('the qubit can be changed', bs[0].state.qubit === 1);
  await statePanel.locator('select[name="qubit"]').selectOption('0');
  await page.getByRole('group', { name: 'Gates' }).getByRole('button').nth(0).click();
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.after === 1 && b[0]?.state.qubit === 0);
  await waitFor(() => sameV(pdfVector(pdf1), [1, 0, 0]));

  // The circuit changes: a note, the sphere fades, Draw again.
  await inEditor(
    page,
    (ed) => {
      ed.state.doc.forEach((n, pos) => {
        if (n.type.name === 'circuit') ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, qasm: String(n.attrs.qasm).replace('h q[0];', 'x q[0];') }));
      });
    },
    null,
  );
  const stale = sphere(page, 0).locator('.stale-note');
  check('a changed circuit puts a note on the sphere', (await stale.innerText().catch(() => '')).includes('changed after this sphere was drawn'), await stale.innerText().catch(() => 'none'));
  check('the sphere fades meanwhile', (await sphere(page, 0).locator('.fig-picture.faded').count()) === 1);
  check('and isn’t drawn again by itself', sameV((await spheres(page))[0].vector, [1, 0, 0]));
  await stale.getByRole('button', { name: 'Draw again' }).click();
  bs = await until(page, () => spheres(page), (b) => sameV(b[0]?.vector, [0, 0, -1]));
  check('Draw again takes the vector the circuit gives now', sameV(bs[0].vector, [0, 0, -1]) && (await stale.count()) === 0, JSON.stringify(bs[0]));
  check('and Qiskit draws it', await waitFor(() => sameV(pdfVector(pdf1), [0, 0, -1])));

  // The circuit renamed: the sphere follows it.
  await page.locator('.b-circuit .fig-picture').first().click();
  await page.waitForTimeout(150);
  await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
  await page.locator('.b-circuit input[name="label"]').fill('fig:bell');
  bs = await until(page, () => spheres(page), (b) => b[0]?.state.from === 'fig:bell');
  check('the circuit’s new label: the sphere follows it', bs[0].state.from === 'fig:bell' && (await tex(page)).includes('% begin bloch fig:bloch from fig:bell qubit=0'));

  // Settings: the label, and the marker with it.
  await selectSphere(page, 0);
  await tools.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('group', { name: 'Figure settings' });
  check('Settings has Label, Placement, the width and the file', (await settings.locator('input[name="label"]').count()) === 1 && (await settings.locator('select[name="placement"]').count()) === 1 && (await settings.locator('input[name="width"]').count()) === 1 && (await settings.locator('.file-line').innerText()).includes('figures/bloch.pdf'));
  await settings.locator('input[name="label"]').fill('fig:q0');
  t = await until(page, () => tex(page), (x) => x.includes('% begin bloch fig:q0'));
  check('a new label: the marker lines follow it', t.includes('% begin bloch fig:q0 from fig:bell') && t.includes('% end bloch fig:q0') && t.includes('\\label{fig:q0}'));
  await settings.locator('input[name="width"]').fill('60');
  t = await until(page, () => tex(page), (x) => x.includes('width=0.6\\linewidth]{figures/bloch.pdf}'));
  check('the width slider sets its width', t.includes('width=0.6\\linewidth]{figures/bloch.pdf}'));

  // ---- Three panes ------------------------------------------------------------------------
  await layout(page, 'panes');
  await selectSphere(page, 0);
  const pane = page.getByRole('region', { name: 'Selected block' });
  await page.getByRole('tab', { name: 'Selected block' }).click();
  check('Three panes: the right pane shows the sphere', (await pane.locator('.pane-title[data-kind="Bloch sphere"]').count()) === 1 && (await pane.locator('.insp-h .muted').innerText()) === 'Figure 1', await pane.innerText().catch(() => 'none'));
  check('with where its state comes from, Caption, Label, Placement, the width, the file and its LaTeX', (await pane.getByRole('radiogroup', { name: 'The state comes from' }).count()) === 1 && (await pane.locator('input[name="label"]').count()) === 1 && (await pane.locator('input[name="width"]').count()) === 1 && (await pane.getByLabel('LaTeX the Bloch sphere writes').innerText()).includes('% begin bloch fig:q0'));
  // A change from the pane keeps the sphere selected: ProseMirror swaps the
  // node, and its selection fell into the caption, where the browser's own
  // highlight showed (found in the real app, v0.5 step 1).
  await pane.getByRole('group', { name: 'Gates' }).getByRole('button').nth(0).click();
  await page.waitForTimeout(200);
  const kept = await inEditor(page, (ed) => ({ type: ed.state.selection.toJSON().type as string, name: ed.state.doc.nodeAt(ed.state.selection.from)?.type.name }), null);
  check('a chip clicked in the pane leaves the sphere selected, not a cursor in its caption', kept.type === 'node' && kept.name === 'bloch', JSON.stringify(kept));
  await page.getByRole('tab', { name: 'PDF' }).click();
  await cursorAfter(page, 'Second paragraph.');
  await insertSphere(page);
  bs = await until(page, () => spheres(page), (b) => b.length === 2);
  check('a new sphere in Three panes: figures/bloch-2.pdf, fig:bloch-2', bs[1]?.path === 'figures/bloch-2.pdf' && bs[1]?.label === 'fig:bloch-2', JSON.stringify(bs[1]));
  await page.waitForTimeout(200);
  check('the right pane turns to it, with the state’s box ready', (await page.getByRole('tab', { name: 'Selected block' }).getAttribute('aria-selected')) === 'true' && (await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.name)) === 'state');
  check('and Qiskit draws it', await waitFor(() => sameV(pdfVector(join(paper, 'figures', 'bloch-2.pdf')), [0, 0, 1])));
  await layout(page, 'page');

  // ---- No Python -------------------------------------------------------------------------
  await post(page, 'python-off', { on: true });
  await inPage(page, (q) => q.refreshPython(true), null);
  await cursorAfter(page, 'Second paragraph.');
  await insertSphere(page);
  bs = await until(page, () => spheres(page), (b) => b.length === 3);
  // Put in after the same paragraph, it comes before the second one.
  const third = bs.findIndex((b) => b.label === 'fig:bloch-3');
  const box = sphere(page, third).locator('.bloch-nopython');
  await box.waitFor({ timeout: 5000 }).catch(() => {});
  check('with no Python, the sphere’s place says so', (await box.innerText().catch(() => '')).includes('Bloch spheres are drawn by Python, with Qiskit.'), await sphere(page, third).innerText());
  check('with Choose Python… and How to install Qiskit', (await box.getByRole('button', { name: 'Choose Python…' }).count()) === 1 && (await box.getByRole('button', { name: 'How to install Qiskit' }).count()) === 1);
  check('the block still went in, with its state in the file', (await tex(page)).includes('% begin bloch fig:bloch-3 vector=0,0,1'));
  check('the State panel says none was found', (await page.getByRole('group', { name: 'The state' }).locator('.bloch-python').innerText().catch(() => '')).includes('No Python with Qiskit found yet'));
  await box.getByRole('button', { name: 'How to install Qiskit' }).click();
  check('How to install Qiskit opens Qiskit’s guide', (await inPage(page, (q) => q.opened(), null)).includes('qiskit-install'));
  // Wrong picks first: a script that isn't Python (as python3.10-config,
  // picked by mistake in the real app), then a file that isn't there.
  const notPython = join(work, 'python3.10-config');
  writeFileSync(notPython, '#!/bin/sh\necho "Usage: python3.10-config --prefix" >&2\nexit 1\n', { mode: 0o755 });
  await queue(page, notPython);
  await box.getByRole('button', { name: 'Choose Python…' }).click();
  check('a pick that isn’t Python is refused in plain words', await noted(page, `Couldn’t use ${notPython}: it didn’t run as Python does, so it may not be one.`), JSON.stringify(await notes(page)));
  const missing = join(homedir(), 'qutex-check-no-such-python');
  if (!existsSync(missing)) {
    await queue(page, missing);
    await box.getByRole('button', { name: 'Choose Python…' }).click();
    check('a path in the home folder is shown from ~', await noted(page, "Couldn’t use ~/qutex-check-no-such-python: it isn’t there."), JSON.stringify(await notes(page)));
  }
  await queue(page, pythonPath);
  await box.getByRole('button', { name: 'Choose Python…' }).click();
  await page.waitForTimeout(200);
  check('Choose Python… asks with the Open dialog', (await asked(page)).at(-1) === 'Choose Python', JSON.stringify((await asked(page)).slice(-2)));
  check('the Python picked draws the sphere', await waitFor(() => sameV(pdfVector(join(paper, 'figures', 'bloch-3.pdf')), [0, 0, 1])));
  check('the box goes', await drawn(page, third, 10000));
  check('and a note says which Python is used', await noted(page, `Using Qiskit ${status.python?.qiskit}, with the Python in`));
  check('the refusals before it are gone', !(await notes(page)).some((n) => n.startsWith('Couldn’t use ')), JSON.stringify(await notes(page)));
  await post(page, 'python-forget', {});
  await closeNotes(page);

  // ---- From Qiskit code… -----------------------------------------------------------------
  card = await codeCard(page, 'From Qiskit code…');
  check('From Qiskit code… opens a card that says what runs it', (await card.locator('.code-card-note').innerText()).includes(`Runs with Qiskit ${status.python?.qiskit}`), await card.innerText());
  await card.locator('textarea').fill('from qiskit import QuantumCircuit\nqc = QuantumCircuit(2)\nqc.h(5)\n');
  await card.getByRole('button', { name: 'Run' }).click();
  const problem = await card.locator('.field-problem').waitFor({ timeout: 60000 }).then(() => card.locator('.field-problem').innerText()).catch(() => '');
  check('code that stops says where, in the card', problem.startsWith('The code stopped at line 3:'), problem);
  const before = (await circuits(page)).length;
  await card.locator('textarea').fill(QISKIT);
  await card.getByRole('button', { name: 'Run' }).click();
  cs = await until(page, () => circuits(page), (c) => c.length === before + 2, 60000);
  check('each QuantumCircuit left in a variable becomes a circuit, labelled from its name', cs.slice(before).map((c) => c.label).join() === 'fig:qc,fig:ghz', JSON.stringify(cs.map((c) => c.label)));
  check('a circuit held by two variables comes once', cs.length === before + 2);
  check('the card closes', (await card.count()) === 0);
  card = await codeCard(page, 'From Qiskit code…');
  await card.locator('textarea').fill('from qiskit import QuantumCircuit\nbig = QuantumCircuit(20)\nbig.h(0)\nsmall = QuantumCircuit(1)\nsmall.x(0)\n');
  await card.getByRole('button', { name: 'Run' }).click();
  cs = await until(page, () => circuits(page), (c) => c.length === before + 3, 60000);
  check('one of more than 16 qubits is left out, and a note names it', cs.at(-1)?.label === 'fig:small' && (await noted(page, 'Left out big (20 qubits)')));
  await closeNotes(page);

  // ---- No Python for pasted Qiskit code: Open Settings, at its Python pane -------------------
  await post(page, 'python-off', { on: true });
  await inPage(page, (q) => q.refreshPython(true), null);
  await cursorAfter(page, 'Second paragraph.');
  await pasteText(page, 'from qiskit import QuantumCircuit\nsolo = QuantumCircuit(1)\n');
  await page.locator('.notice').filter({ hasText: 'This is Qiskit code.' }).getByRole('button', { name: 'Run' }).click();
  const none = page.locator('.notice').filter({ hasText: 'QuTeX found none' });
  await none.waitFor({ timeout: 10000 }).catch(() => {});
  check('with no Python, Run says so in a note with Open Settings', (await none.getByRole('button', { name: 'Open Settings' }).count()) === 1, JSON.stringify(await notes(page)));
  const [settingsPage] = await Promise.all([page.waitForEvent('popup'), none.getByRole('button', { name: 'Open Settings' }).click()]);
  await settingsPage.waitForSelector('.settings-tab[aria-selected="true"]');
  const shown = await settingsPage.locator('.settings-tab[aria-selected="true"]').innerText();
  check('Open Settings opens Settings at its Python pane, and the note goes', shown === 'Python' && (await settingsPage.getByRole('button', { name: 'Choose Python…' }).count()) === 1 && (await none.count()) === 0, `${shown} ${settingsPage.url()}`);
  await settingsPage.close();
  check('and nothing went in', !(await tex(page)).includes('solo'));

  // ---- QuTeX's own Python (v0.5 step 5): offered, failed, stopped, downloaded, used, removed ----
  // Still no Python of his own. The dev server fetches the real files
  // (scripts/dev-own-python.ts), from the internet the first time.
  await post(page, 'own-python-test', { fresh: true, offline: true });
  await inPage(page, (q) => q.refreshPython(true), null);
  await closeNotes(page);
  const known = (await spheres(page)).map((b) => b.label);
  await cursorAfter(page, 'First paragraph.');
  await insertSphere(page);
  bs = await until(page, () => spheres(page), (b) => b.length === known.length + 1);
  const ownAt = bs.findIndex((b) => !known.includes(b.label));
  const ownFile = join(paper, ...(bs[ownAt]?.path ?? 'figures/none.pdf').split('/'));
  const ownBox = sphere(page, ownAt).locator('.bloch-nopython');
  await ownBox.waitFor({ timeout: 5000 }).catch(() => {});
  const boxSays = () => ownBox.innerText().catch(() => '');
  check('with no Python of his own, the sphere’s place offers QuTeX’s own, with its size', (await boxSays()).includes('QuTeX found no Python with Qiskit on this Mac. It can download its own: Python with Qiskit and matplotlib, about 82 MB, once.'), await boxSays());
  check('with Download Python first, then Choose Python… and How to install Qiskit', JSON.stringify(await ownBox.getByRole('button').allInnerTexts()) === JSON.stringify(['Download Python', 'Choose Python…', 'How to install Qiskit']), JSON.stringify(await ownBox.getByRole('button').allInnerTexts()));
  check('nothing is downloaded before it is pressed', JSON.parse(await post(page, 'python-status', { again: false })).own.state === 'absent');
  await ownBox.getByRole('button', { name: 'Download Python' }).click();
  const failedSays = 'Couldn’t download QuTeX’s own Python: there is no internet connection, or the server couldn’t be reached. Press Download again.';
  check('with no internet, the box says so, with Download again', (await until(page, boxSays, (t) => t.includes(failedSays), 10000)).includes(failedSays) && (await ownBox.getByRole('button', { name: 'Download again' }).count()) === 1, await boxSays());
  await post(page, 'own-python-test', { offline: false, slow: true });
  await ownBox.getByRole('button', { name: 'Download again' }).click();
  const coming = await until(page, boxSays, (t) => /Downloading QuTeX’s own Python: [1-9]\d* of 82 MB\./.test(t), 20000);
  check('Download again: the box shows it coming, in MB, with a bar and Stop', /Downloading QuTeX’s own Python: [1-9]\d* of 82 MB\./.test(coming) && (await ownBox.locator('progress').count()) === 1 && (await ownBox.getByRole('button', { name: 'Stop' }).count()) === 1, coming);
  check('and the State panel’s last line too', (await page.getByRole('group', { name: 'The state' }).locator('.bloch-python').innerText().catch(() => '')).startsWith('Downloading QuTeX’s own Python:'));
  await ownBox.getByRole('button', { name: 'Stop' }).click();
  check('Stop ends it, keeping nothing: the offer again', (await until(page, boxSays, (t) => t.includes('It can download its own'), 10000)).includes('It can download its own') && JSON.parse(await post(page, 'python-status', { again: false })).own.state === 'absent', await boxSays());
  await post(page, 'own-python-test', { slow: false });
  await ownBox.getByRole('button', { name: 'Download Python' }).click();
  const setUp = await until(page, boxSays, (t) => t.includes('Setting up QuTeX’s own Python, once: about 15 seconds.'), 300000);
  check('downloaded, it is set up once, and the box says so', setUp.includes('Setting up QuTeX’s own Python, once: about 15 seconds.'), setUp);
  check('then it draws the sphere', await waitFor(() => sameV(pdfVector(ownFile), [0, 0, 1]), 120000));
  check('the box goes', await drawn(page, ownAt, 10000));
  check('the State panel says QuTeX’s own Python drew it', (await page.getByRole('group', { name: 'The state' }).locator('.bloch-python').innerText().catch(() => '')).startsWith('Drawn by Qiskit 2.6.3, with QuTeX’s own Python'));
  await closeNotes(page);
  card = await codeCard(page, 'From Qiskit code…');
  check('the Qiskit card says the code runs in QuTeX’s own Python', (await card.locator('.code-card-note').innerText()).includes('Runs with Qiskit 2.6.3, in QuTeX’s own Python.'), await card.innerText());
  const beforeOwn = (await circuits(page)).length;
  await card.locator('textarea').fill('from qiskit import QuantumCircuit\nown = QuantumCircuit(2)\nown.h(0)\nown.cx(0, 1)\n');
  await card.getByRole('button', { name: 'Run' }).click();
  cs = await until(page, () => circuits(page), (c) => c.length === beforeOwn + 1, 60000);
  check('and runs it', cs.some((c) => c.label === 'fig:own'), JSON.stringify(cs.map((c) => c.label)));

  // Settings' Python pane, in its own window.
  const settingsWin = await context.newPage();
  await settingsWin.goto('http://localhost:1434/?window=settings&pane=python');
  const radio = (name: string) => settingsWin.getByRole('radio', { name });
  await radio('Automatic').waitFor();
  const about = (name: string) => settingsWin.locator('.settings-choice').filter({ has: radio(name) }).locator('.settings-about').innerText();
  check('Settings: Automatic, Your Python and QuTeX’s own Python, Automatic picked', (await settingsWin.getByRole('radio').count()) === 3 && (await radio('Automatic').isChecked()));
  check('Automatic says it uses QuTeX’s own here', (await about('Automatic')) === 'QuTeX found no Python with Qiskit on this Mac, so QuTeX’s own.', await about('Automatic'));
  const ownSays = await about('QuTeX’s own Python');
  check('QuTeX’s own Python: its versions and its size on this Mac, with Remove', /^Python 3\.14\.11 with Qiskit 2\.6\.3, Qiskit Aer and matplotlib, downloaded: \d+ MB on this Mac\.$/.test(ownSays) && (await settingsWin.getByRole('button', { name: 'Remove' }).count()) === 1, ownSays);
  await radio('Your Python').check();
  await settingsWin.waitForTimeout(200);
  check('Your Python is kept as the choice', JSON.parse(await post(page, 'python-status', { again: false })).choice === 'yours');
  await inPage(page, (q) => q.refreshPython(false), null);
  card = await codeCard(page, 'From Qiskit code…');
  check('and the window then offers no download: his own Python only', !(await card.innerText()).includes('Download Python') && (await card.locator('.code-card-note').innerText()).includes('QuTeX found none.'), await card.innerText());
  await card.getByRole('button', { name: 'Cancel' }).click();
  await radio('Automatic').check();
  await settingsWin.waitForTimeout(200);

  // It updates itself (his answer of 2026-12-10): as if downloaded from an
  // older list, then QuTeX starting.
  const ownStatus = async () => JSON.parse(await post(page, 'python-status', { again: false })) as { python: { qiskit: string; own: boolean } | null; own: { state: string; updating: boolean; outdated: boolean; problem: string | null } };
  const ownAbout = async () => {
    await settingsWin.reload();
    await radio('Automatic').waitFor();
    return about('QuTeX’s own Python');
  };
  const ownButtons = () => settingsWin.locator('.settings-sub').last().getByRole('button').allInnerTexts();
  await post(page, 'own-python-test', { older: true });
  const outdated = await ownStatus();
  check('one from an older list is ready, outdated, and used', outdated.own.state === 'ready' && outdated.own.outdated && outdated.python?.own === true && outdated.python.qiskit === '2.5.0', JSON.stringify(outdated.own));
  await post(page, 'own-python-test', { slow: true, started: true });
  const updatingSays = await until(settingsWin, ownAbout, (t) => /^Updating: [1-9]\d* of 82 MB\. Until it’s set up, the one downloaded before is used\.$/.test(t), 20000);
  check('at the start it updates itself: Settings shows it coming, with Stop', /^Updating: [1-9]\d* of 82 MB\./.test(updatingSays) && JSON.stringify(await ownButtons()) === JSON.stringify(['Stop']), updatingSays);
  const meanwhile = await ownStatus();
  check('meanwhile the one before is used', meanwhile.own.updating && meanwhile.python?.own === true && meanwhile.python.qiskit === '2.5.0', JSON.stringify(meanwhile));
  await settingsWin.getByRole('button', { name: 'Stop' }).click();
  const waitingSays = await until(settingsWin, ownAbout, (t) => t.includes('An update came'), 10000);
  check('Stop: the one before stays, the update waits for the next start, with Update now', waitingSays.endsWith('An update came with this version of QuTeX: it downloads at QuTeX’s next start.') && JSON.stringify(await ownButtons()) === JSON.stringify(['Update now', 'Remove']), waitingSays);
  await post(page, 'own-python-test', { slow: false, offline: true, started: true });
  const noNetSays = await until(settingsWin, ownAbout, (t) => t.includes('Couldn’t update it'), 10000);
  check('with no internet, it says why and that it tries again', noNetSays.endsWith('Couldn’t update it: there is no internet connection, or the server couldn’t be reached. QuTeX tries again at its next start.'), noNetSays);
  check('and the one before is still used', (await ownStatus()).python?.qiskit === '2.5.0');
  await post(page, 'own-python-test', { offline: false });
  await settingsWin.getByRole('button', { name: 'Update now' }).click();
  const settingUp = await until(page, ownStatus, (s) => s.own.state === 'setting-up', 120000);
  check('Update now: downloaded, then set up as an update', settingUp.own.updating && settingUp.python === null, JSON.stringify(settingUp));
  const updated = await until(page, ownStatus, (s) => s.own.state === 'ready', 120000);
  check('then the new one is used, no longer outdated', !updated.own.outdated && updated.python?.qiskit === '2.6.3', JSON.stringify(updated));
  check('and Settings shows it, with Remove only', /^Python 3\.14\.11 with Qiskit 2\.6\.3, Qiskit Aer and matplotlib, downloaded: \d+ MB on this Mac\.$/.test(await ownAbout()) && JSON.stringify(await ownButtons()) === JSON.stringify(['Remove']), await about('QuTeX’s own Python'));
  await post(page, 'own-python-test', { started: true });
  check('a start with it up to date fetches nothing', (await ownStatus()).own.state === 'ready');

  await settingsWin.getByRole('button', { name: 'Remove' }).click();
  const absentSays = 'Python 3.14.11 with Qiskit 2.6.3, Qiskit Aer and matplotlib, kept by QuTeX. Downloaded once, when asked: 82 MB to download, 233 MB on this Mac.';
  check('Remove takes it off, and the pane offers Download now', (await until(settingsWin, () => about('QuTeX’s own Python'), (t) => t === absentSays, 10000)) === absentSays && (await settingsWin.getByRole('button', { name: 'Download now' }).count()) === 1, await about('QuTeX’s own Python'));
  await settingsWin.close();

  // From the note that there is no Python for pasted Qiskit code.
  await inPage(page, (q) => q.refreshPython(false), null);
  await post(page, 'own-python-test', { slow: true });
  await cursorAfter(page, 'Second paragraph.');
  await pasteText(page, 'from qiskit import QuantumCircuit\nlater = QuantumCircuit(1)\n');
  await page.locator('.notice').filter({ hasText: 'This is Qiskit code.' }).getByRole('button', { name: 'Run' }).click();
  const offer = page.locator('.notice').filter({ hasText: 'It can download its own' });
  await offer.waitFor({ timeout: 10000 }).catch(() => {});
  check('pasted Qiskit code with no Python: the note offers Download Python and Open Settings', JSON.stringify(await offer.getByRole('button').allInnerTexts()) === JSON.stringify(['Download Python', 'Open Settings', '']), JSON.stringify(await notes(page)));
  await offer.getByRole('button', { name: 'Download Python' }).click();
  check('Download Python: a note shows it coming', await noted(page, 'Downloading QuTeX’s own Python:', 20000), JSON.stringify(await notes(page)));
  await post(page, 'own-python-test', { slow: false });
  check('then that it’s ready', await noted(page, 'QuTeX’s own Python is ready. Paste the Qiskit code again to run it.', 180000), JSON.stringify(await notes(page)));
  await closeNotes(page);

  // Choose Python… while Settings says QuTeX's own: the pick is used.
  await post(page, 'python-choice', { choice: 'own' });
  await post(page, 'python-pick', { path: pythonPath });
  check('a Python chosen by hand while Settings says QuTeX’s own makes the choice Your Python', JSON.parse(await post(page, 'python-status', { again: false })).choice === 'yours');
  await post(page, 'python-forget', {});
  await post(page, 'python-choice', { choice: 'auto' });
  await post(page, 'own-python-test', { fresh: true });

  await post(page, 'python-off', { on: false });
  await inPage(page, (q) => q.refreshPython(true), null);

  // ---- ⌘V of Qiskit code: Run, or Paste as text ---------------------------------------------
  await cursorAfter(page, 'Second paragraph.');
  await page.keyboard.press('Enter');
  await pasteText(page, 'from qiskit import QuantumCircuit\nduo = QuantumCircuit(2)\nduo.h(0)\nduo.cx(0, 1)\n');
  const ask = page.locator('.notice').filter({ hasText: 'This is Qiskit code.' });
  check('⌘V of Qiskit code asks first', (await ask.count()) === 1 && (await ask.getByRole('button', { name: 'Run' }).count()) === 1 && (await ask.getByRole('button', { name: 'Paste as text' }).count()) === 1);
  check('and pastes nothing yet', !(await tex(page)).includes('duo'));
  await ask.getByRole('button', { name: 'Run' }).click();
  cs = await until(page, () => circuits(page), (c) => c.some((x) => x.label === 'fig:duo'), 60000);
  check('Run puts in its circuit where it was pasted', cs.some((c) => c.label === 'fig:duo'));
  const order = await inEditor(page, (ed) => {
    const names: string[] = [];
    ed.state.doc.forEach((n) => void names.push(n.type.name === 'circuit' ? n.attrs.label : n.type.name === 'paragraph' ? `p:${n.textContent.slice(0, 6)}` : n.type.name));
    return names;
  }, null);
  check('just after the paragraph it was pasted under', order[order.indexOf('fig:duo') - 1] === 'p:Second' || order.slice(0, order.indexOf('fig:duo')).includes('p:Second'), JSON.stringify(order));
  await cursorAfter(page, 'First paragraph.');
  await pasteText(page, 'import qiskit\nprint(qiskit.__version__)');
  await ask.getByRole('button', { name: 'Paste as text' }).click();
  await page.waitForTimeout(200);
  check('Paste as text pastes it as text', (await tex(page)).includes('import qiskit'));
  check('and the question goes', (await ask.count()) === 0);

  // ---- What the app wrote compiles -----------------------------------------------------------
  t = await tex(page);
  const wrong = compiles(paper, 'paper.tex', t);
  check('latexmk compiles what the app wrote, with its spheres', wrong === null, String(wrong));

  // ---- Opened again: a PDF in step is left alone; one that isn't QuTeX's too -------------------
  const stamp = statSync(pdf1).mtimeMs;
  copyFileSync(new URL('figures/grover-success.pdf', fixtures), join(paper, 'figures', 'bloch-2.pdf'));
  const foreign = statSync(join(paper, 'figures', 'bloch-2.pdf')).mtimeMs;
  await openAt(page, join(paper, 'again.tex'), t);
  await page.waitForTimeout(4000);
  check('opened again, a sphere whose PDF is in step isn’t drawn again', statSync(pdf1).mtimeMs === stamp);
  check('a PDF that isn’t QuTeX’s is left as it is', statSync(join(paper, 'figures', 'bloch-2.pdf')).mtimeMs === foreign && pdfVector(join(paper, 'figures', 'bloch-2.pdf')) === null);
  check('and shown', await drawn(page, (await spheres(page)).findIndex((b) => b.label === 'fig:bloch-2'), 10000));
  // A copy never takes the name of a file another document in the folder has.
  const next = `figures/bloch-${Math.max(...(await spheres(page)).map((b) => Number(/-(\d+)\.pdf$/.exec(b.path)?.[1] ?? 1))) + 1}.pdf`;
  copyFileSync(new URL('figures/grover-success.pdf', fixtures), join(paper, next));
  const others = statSync(join(paper, next)).mtimeMs;
  const count = (await spheres(page)).length;
  await page.locator('.b-bloch').first().click({ button: 'right' });
  await inPage(page, (q) => q.fake.menu!.pick('Duplicate'), null);
  const copied = (await until(page, () => spheres(page), (b) => b.length === count + 1 && b[1].path !== next))[1];
  check('a copied sphere gets a name free in the folder too', copied?.path !== next && /^figures\/bloch-\d+\.pdf$/.test(copied?.path ?? ''), JSON.stringify(copied));
  check('and is drawn there, the other document’s file left alone', (await waitFor(() => sameV(pdfVector(join(paper, copied.path)), copied.vector))) && statSync(join(paper, next)).mtimeMs === others);
  await inEditor(page, (ed) => void ed.commands.undo(), null);
  await until(page, () => spheres(page), (b) => b.length === count);
  rmSync(join(paper, 'figures', 'bloch-3.pdf'));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  check('a sphere whose PDF went is drawn again when the window comes forward', await waitFor(() => sameV(pdfVector(join(paper, 'figures', 'bloch-3.pdf')), [0, 0, 1])));
  // TeX ran before it was drawn, so the PDF's figure was missing: drawn, the
  // document compiles again, with nothing missing.
  const clean = async () => {
    for (let i = 0; i < 120; i++) {
      const c = await inPage(page, (q) => {
        const st = q.compiler().getStatus();
        return { running: st.running, upToDate: st.upToDate, errors: st.errors.map((e) => e.message) };
      }, null);
      if (!c.running && c.upToDate && c.errors.length === 0) return 'clean';
      await page.waitForTimeout(250);
      if (i === 119) return JSON.stringify(c);
    }
    return 'never';
  };
  rmSync(join(paper, 'figures', 'bloch-3.pdf'));
  await openAt(page, join(paper, 'drawn-late.tex'), t);
  const late = await clean();
  check('a document opened before its sphere is drawn compiles again once it is, nothing missing', late === 'clean', late);

  // ---- The sample is saved first --------------------------------------------------------------
  await inPage(page, (q) => q.showSample(), null);
  await page.waitForSelector('.b-title-view');
  await cursorAfter(page, 'Grover');
  const n = (await spheres(page)).length;
  await insertSphere(page);
  await page.waitForTimeout(600);
  const said = await asked(page);
  check('with the sample, Bloch sphere asks to save it first', !!said.at(-1)?.startsWith('Save '), JSON.stringify(said.slice(-2)));
  check('Cancel there puts nothing in', (await spheres(page)).length === n);
} finally {
  await browser.close();
  await server.close();
  rmSync(work, { recursive: true, force: true });
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
