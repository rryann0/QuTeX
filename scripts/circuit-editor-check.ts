// v0.2 step 3 in the real editor, in Playwright's WebKit, on the disk the
// page holds in memory (src/file/fake.ts): the circuit editor docked at the
// window's foot (docs/SPEC.md, "Circuit"). Opening it from the block and from
// Three panes; its keys (arrows, H X Y Z S T M C, ⌫, Delete, ↩, Esc, ⌘Z);
// the gate list (a click, ↩, a drag from it, a drag that can't land, Esc in a
// drag); moving gates and control dots; the selected gate's settings
// (qubits, angles, Remove gate); Qubits − and +; each change one undo step of
// the document; the block's picture and Three panes' fields following it;
// the editor following the circuit selected; gates the list doesn't have
// (QSound's mcx, gates a file defines, several registers); a new circuit
// opening it; Done and Esc; Edit > Undo and Redo from the menu bar in the
// grid, the document, a text field and a code box. What the app wrote is read
// back (no figure taken for edited by hand) and compiled with latexmk at the
// end.
// Starts its own Vite server.
//
//   node scripts/circuit-editor-check.ts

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

const server = await createServer({ root, logLevel: 'error', server: { port: 1428, strictPort: true } });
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

async function open(page: Page, name: string, text = fixture(name)) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await settle(page, 100);
}

async function layout(page: Page, to: 'page' | 'panes') {
  await inPage(page, (q, l: 'page' | 'panes') => q.setLayout(l), to);
  await settle(page);
}

// The circuit block labeled `label` (or with that marker), as shown.
async function figure(page: Page, label: string): Promise<Locator> {
  await inEditor(
    page,
    (ed, l: string) => {
      document.querySelectorAll(`[data-check="${l}"]`).forEach((e) => e.removeAttribute('data-check'));
      ed.state.doc.forEach((n, pos) => {
        if (n.type.name === 'circuit' && (n.attrs.label === l || n.attrs.marker === l)) (ed.view.nodeDOM(pos) as HTMLElement | null)?.setAttribute('data-check', l);
      });
    },
    label,
  );
  return page.locator(`[data-check="${label}"]`);
}

// The OpenQASM the circuit block labeled `label` holds, or null.
const qasmOf = (page: Page, label: string) =>
  inEditor(
    page,
    (ed, l: string) => {
      let q: string | null = null;
      ed.state.doc.forEach((n) => {
        if (n.type.name === 'circuit' && (n.attrs.label === l || n.attrs.marker === l)) q = String(n.attrs.qasm);
      });
      return q;
    },
    label,
  ) as Promise<string | null>;
// Its gate lines, after the declarations.
const gateLines = async (page: Page, label: string) =>
  ((await qasmOf(page, label)) ?? '').split('\n').filter((l) => !/^(OPENQASM|include|qreg|creg|gate)\b/.test(l));

const selection = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const s = ed.state.selection;
      const node = (s as unknown as { node?: { type: { name: string } } }).node;
      if (node) return { whole: node.type.name, in: null as string | null };
      return { whole: null as string | null, in: s.$from.depth ? s.$from.node(1).type.name : null };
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

const drawn = (block: Locator, timeout = 30000) =>
  block
    .locator('canvas[data-rendered="yes"]')
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);

const active = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el) return '';
    if (el.classList.contains('ce-grid')) return 'grid';
    if (el.classList.contains('ProseMirror')) return 'document';
    return `${el.tagName.toLowerCase()}${el.getAttribute('name') ? `[${el.getAttribute('name')}]` : ''}${el.dataset.gate ? `[${el.dataset.gate}]` : ''}`;
  });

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

const center = async (l: Locator) => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
};

// What the app wrote, read back and compiled at the end.
const written: { name: string; text: string }[] = [];

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto('http://localhost:1428/');
  await page.waitForFunction(() => 'qutex' in window);

  const dock = page.getByRole('region', { name: 'Circuit editor' });
  const bar = dock.locator('.ce-bar');
  const note = () => dock.locator('.ce-note').innerText();
  const settings = dock.locator('.ce-gate-set');
  const ops = dock.locator('.ce-grid .ce-op');
  const opened = async () => (await dock.count()) === 1;
  const pictureNote = async (re: RegExp, timeout = 30000) => {
    const until = Date.now() + timeout;
    while (Date.now() < until) {
      if (re.test(await note())) return true;
      await settle(page, 100);
    }
    return false;
  };
  const SAMPLE = 'fig:grover-2q';

  // ---- Opening it from the block (Page) -------------------------------------------------
  await layout(page, 'page');
  await open(page, 'grover-sample.tex');
  {
    const fig = await figure(page, SAMPLE);
    await drawn(fig);
    await fig.locator('.fig-picture').click();
    await settle(page);
    const tools = page.getByRole('toolbar', { name: 'Circuit block' });
    check('the selected figure’s toolbar starts with Edit circuit', (await tools.getByRole('button').first().innerText()).trim() === 'Edit circuit', await tools.innerText());
    await tools.getByRole('button', { name: 'Edit circuit' }).click();
    await dock.waitFor({ timeout: 5000 });
    await settle(page, 300);
    const box = (await dock.boundingBox())!;
    const status = (await page.locator('.statusbar').boundingBox())!;
    check(
      'Edit circuit opens the editor along the window’s foot, across its width, 364 points high, above the status bar',
      box.x === 0 && box.width === 1470 && Math.abs(box.height - 364) <= 1 && Math.abs(box.y + box.height - status.y) <= 1,
      JSON.stringify({ box, status }),
    );
    check('with the keys in its grid', (await active(page)) === 'grid', await active(page));
    check('the block’s button says Editing below', (await tools.getByRole('button', { name: 'Editing below' }).count()) === 1);
    const pic = (await fig.locator('.fig-picture').boundingBox())!;
    const scroller = (await page.locator('.editor-scroll').boundingBox())!;
    check('the figure shows above the editor', pic.y >= scroller.y && pic.y + pic.height <= box.y + 1, JSON.stringify({ pic, scroller, dock: box.y }));
    check('its bar names the circuit, Figure 1, with 2 qubits', /Circuit\s*Figure 1/.test(await bar.innerText()) && (await bar.locator('.ce-count').innerText()) === '2', await bar.innerText());
    check('− is off while the last wire has gates', await bar.getByRole('button', { name: 'One qubit fewer' }).isDisabled());
    check('undo and redo are off before any change', (await bar.getByRole('button', { name: 'Undo' }).isDisabled()) && (await bar.getByRole('button', { name: 'Redo' }).isDisabled()));
    check('the grid draws the sample: two wires, 14 gates', (await dock.locator('.ce-wire').count()) === 2 && (await ops.count()) === 14, String(await ops.count()));
    check('the bar says where the picture came from', await pictureNote(/^Picture (compiled by TeX in \d+\.\d\d s|kept from an earlier compile by TeX)$/), await note());
    check('opening it changes nothing in the file', (await tex(page)) === fixture('grover-sample.tex'));

    // ---- Keys ----------------------------------------------------------------------------
    await page.keyboard.press('ArrowRight');
    await settle(page);
    check('→ moves the cursor onto the CZ and selects it', (await settings.locator('.ce-set-h').innerText()).includes('Controlled Z'), await settings.innerText());
    check(
      'its settings: Control q0, Target q1',
      (await settings.getByRole('combobox', { name: 'Control' }).inputValue()) === '0' && (await settings.getByRole('combobox', { name: 'Target' }).inputValue()) === '1',
    );
    check('the selected gate is drawn in blue', (await dock.locator('.ce-op.sel').count()) === 1);
    await page.keyboard.press('Escape');
    await settle(page);
    check('Esc deselects; the editor stays open', (await settings.innerText()).startsWith('No gate selected') && (await opened()));
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await settle(page);
    check('the cursor stops one column past the last gate, as a dashed box', (await dock.locator('.ce-cursor').count()) === 1 && (await dock.locator('.ce-op.sel').count()) === 0);
    await page.keyboard.press('h');
    await page.keyboard.press('h');
    await page.keyboard.press('x');
    await settle(page);
    check('typing H H X puts three gates in a row at the cursor', (await gateLines(page, SAMPLE)).slice(-3).join(' ') === 'h q[0]; h q[0]; x q[0];', (await gateLines(page, SAMPLE)).join(' '));
    check(
      'which the figure in the file draws',
      (await tex(page)).includes('\\meter{} & \\gate{H} & \\gate{H} & \\gate{X} \\\\'),
      (await tex(page)).split('\n').find((l) => l.includes('\\meter{} &')) ?? '',
    );
    check('the OpenQASM is written one line per gate, its registers kept', (await qasmOf(page, SAMPLE))!.startsWith('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\nh q[0];\nh q[1];\ncz q[0],q[1];'));
    const typed = (await gateLines(page, SAMPLE)).length;
    await page.keyboard.press('Backspace');
    await settle(page);
    check('⌫ with no gate selected removes the gate before the cursor, the X just typed', (await gateLines(page, SAMPLE)).at(-1) === 'h q[0];' && (await gateLines(page, SAMPLE)).length === typed - 1);
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);
    check('⌘Z in the grid brings it back', (await gateLines(page, SAMPLE)).at(-1) === 'x q[0];');
    await page.keyboard.press('Meta+Shift+KeyZ');
    await settle(page);
    check('⇧⌘Z takes it away again', (await gateLines(page, SAMPLE)).at(-1) === 'h q[0];');
    await bar.getByRole('button', { name: 'Undo' }).click();
    await settle(page);
    check('the bar’s undo does the same', (await gateLines(page, SAMPLE)).at(-1) === 'x q[0];');
    await bar.getByRole('button', { name: 'Redo' }).click();
    await settle(page);
    check('and its redo', (await gateLines(page, SAMPLE)).at(-1) === 'h q[0];');
    await page.locator('.ce-grid').focus();
    const hs = async () => (await gateLines(page, SAMPLE)).filter((l) => l === 'h q[0];').length;
    const before = await hs();
    await page.keyboard.press('h');
    await page.keyboard.press('h');
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);
    check('each change is an undo step of its own, however fast the next', (await hs()) === before + 1, `${before} then ${await hs()}`);
    await page.keyboard.press('Meta+KeyZ');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('c');
    await settle(page);
    check('C puts a CNOT with its control at the cursor; on the bottom wire its target goes above', (await gateLines(page, SAMPLE)).at(-1) === 'cx q[1],q[0];', (await gateLines(page, SAMPLE)).at(-1));
    await page.keyboard.press('ArrowLeft');
    await settle(page);
    check('← onto it selects it', (await settings.locator('.ce-set-h').innerText()).includes('CNOT'));
    await page.keyboard.press('Delete');
    await settle(page);
    check('Delete removes the selected gate', (await gateLines(page, SAMPLE)).at(-1) === 'h q[0];');

    // The block's picture follows, compiled by TeX (or kept from a run before).
    check('the bar says where the new picture came from', await pictureNote(/^Picture (compiled by TeX in \d+\.\d\d s|kept from an earlier compile by TeX)$/), await note());
    const state = await fig.locator('.fig-picture-in').getAttribute('data-state');
    check('and the block above shows it', state === 'drawn' && (await drawn(fig)), String(state));

    // ---- The gate list -------------------------------------------------------------------
    await page.locator('.ce-grid').focus();
    await page.keyboard.press('ArrowDown');
    await dock.locator('.ce-chip[data-gate=ry]').click();
    await settle(page);
    check('a click on a gate in the list puts it at the cursor', (await gateLines(page, SAMPLE)).at(-1) === 'ry(pi/2) q[1];', (await gateLines(page, SAMPLE)).at(-1));
    await dock.locator('.ce-chip[data-gate=tdg]').focus();
    await page.keyboard.press('Enter');
    await settle(page);
    const onQ1 = (await gateLines(page, SAMPLE)).filter((l) => l.endsWith(' q[1];'));
    check('↩ on a gate in the list does too, and the cursor steps past each', onQ1.slice(-2).join(' ') === 'ry(pi/2) q[1]; tdg q[1];', (await gateLines(page, SAMPLE)).join(' '));

    // Dragged from the list: the grid draws the result before the drop.
    const firstLines = async () => (await gateLines(page, SAMPLE)).slice(0, 3).join(' ');
    const was = await firstLines();
    const chip = await center(dock.locator('.ce-chip[data-gate=s]'));
    const firstH = await center(ops.first().locator('.ce-box'));
    const wire1 = (await dock.locator('.ce-wire').nth(1).boundingBox())!;
    await page.mouse.move(chip.x, chip.y);
    await page.mouse.down();
    await page.mouse.move(firstH.x, wire1.y, { steps: 12 });
    await settle(page);
    check('while a gate is dragged over the grid, it shows where it would go', (await dock.locator('.ce-op.ghost').count()) === 1);
    check('and nothing is written until the drop', (await firstLines()) === was);
    await page.mouse.up();
    await settle(page);
    check('dropped on a gate, it goes before it (in the column it was dropped on)', (await firstLines()) === 's q[1]; h q[0]; h q[1];', await firstLines());
    check('which the figure draws in the first column', (await tex(page)).includes('& \\gate{S} & \\gate{H} & \\control{}'), (await tex(page)).split('\n').find((l) => l.includes('\\gate{S}')) ?? '');
    check('and is selected', (await settings.locator('.ce-set-h').innerText()).trim().endsWith('S'));

    const toffoli = await center(dock.locator('.ce-chip[data-gate=ccx]'));
    const qasmNow = await qasmOf(page, SAMPLE);
    await page.mouse.move(toffoli.x, toffoli.y);
    await page.mouse.down();
    await page.mouse.move(firstH.x, wire1.y, { steps: 12 });
    await settle(page);
    check('a Toffoli held over two wires says why it can’t go', (await note()) === 'Toffoli (two controls, X) needs 3 qubits. Add one with Qubits +.', await note());
    await page.mouse.up();
    await settle(page);
    check('and dropping it changes nothing', (await qasmOf(page, SAMPLE)) === qasmNow);
    await page.mouse.move(chip.x, chip.y);
    await page.mouse.down();
    await page.mouse.move(firstH.x, wire1.y, { steps: 12 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await settle(page);
    check('Esc during a drag drops nothing', (await qasmOf(page, SAMPLE)) === qasmNow && (await opened()));

    // ---- Moving gates ----------------------------------------------------------------------
    await bar.getByRole('button', { name: 'One qubit more' }).click();
    await settle(page);
    check('Qubits + adds a wire, and a qubit to the register', (await dock.locator('.ce-wire').count()) === 3 && (await qasmOf(page, SAMPLE))!.includes('qreg q[3];'));
    check('− is on while the new wire is empty', await bar.getByRole('button', { name: 'One qubit fewer' }).isEnabled());
    const dot = dock.locator('.ce-op[data-op=cz] .ce-dot').first();
    const from = await center(dot);
    const wire2 = (await dock.locator('.ce-wire').nth(2).boundingBox())!;
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, wire2.y, { steps: 8 });
    await page.mouse.up();
    await settle(page);
    check('a control dot dragged to another wire moves the control there', (await gateLines(page, SAMPLE)).includes('cz q[2],q[1];'), (await gateLines(page, SAMPLE)).join(' '));
    check('then − is off: the last wire has a gate', await bar.getByRole('button', { name: 'One qubit fewer' }).isDisabled());
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);
    await bar.getByRole('button', { name: 'One qubit fewer' }).click();
    await settle(page);
    check('undone, − takes the wire away again', (await dock.locator('.ce-wire').count()) === 2 && (await qasmOf(page, SAMPLE))!.includes('qreg q[2];'));

    // The grid scrolls sideways when the circuit is wider than its part of
    // the editor (narrower since v0.3 step 2's Outcomes column): its end
    // brought into view, the drop goes just inside what shows.
    await dock.locator('.ce-grid-scroll').evaluate((el) => void (el.scrollLeft = el.scrollWidth));
    await settle(page);
    const xBox = dock.locator('.ce-op[data-op=x] .ce-box').first();
    const xFrom = await center(xBox);
    const gridBox = (await dock.locator('.ce-grid').boundingBox())!;
    const shown = (await dock.locator('.ce-grid-scroll').boundingBox())!;
    const xCount = (await gateLines(page, SAMPLE)).filter((l) => l === 'x q[0];').length;
    await page.mouse.move(xFrom.x, xFrom.y);
    await page.mouse.down();
    await page.mouse.move(Math.min(gridBox.x + gridBox.width, shown.x + shown.width) - 30, xFrom.y, { steps: 10 });
    await page.mouse.up();
    await settle(page);
    const row0 = (await tex(page)).split('\n').find((l) => l.trim().startsWith('\\lstick') && l.includes('\\meter{}')) ?? '';
    check(
      'a gate dragged past the last one goes to the end of its wire',
      row0.trim().endsWith('\\gate{X} \\\\') && (await gateLines(page, SAMPLE)).filter((l) => l === 'x q[0];').length === xCount,
      row0,
    );

    // ---- The selected gate's settings ------------------------------------------------
    await dock.locator('.ce-op[data-op=ry] .ce-box').click();
    await settle(page);
    const angle = settings.getByRole('textbox', { name: 'Angle' });
    check('a click on a gate selects it; an Ry has its angle', (await angle.inputValue()) === 'pi/2');
    await angle.fill('3*pi/4');
    await page.keyboard.press('Enter');
    await settle(page);
    check('an angle typed goes into the OpenQASM', (await gateLines(page, SAMPLE)).includes('ry(3*pi/4) q[1];'));
    check('and the gate’s box in the grid', (await dock.locator('.ce-op.sel .ce-box').innerText()).includes('π'), await dock.locator('.ce-op.sel .ce-box').innerText());
    await angle.fill('pi/');
    await settle(page);
    check('a wrong angle stays in the field with the reason', (await settings.locator('.field-problem').innerText()) === 'Use numbers, pi, + - * / and brackets, as in pi/2 or 3*pi/4.');
    await page.keyboard.press('Enter');
    await settle(page);
    check('and isn’t written', (await gateLines(page, SAMPLE)).includes('ry(3*pi/4) q[1];'));
    await page.keyboard.press('Escape');
    await settle(page);
    check('Esc puts the field back and the keys in the grid', (await angle.inputValue()) === '3*pi/4' && (await active(page)) === 'grid');
    await angle.fill('π/8');
    await page.keyboard.press('Enter');
    await settle(page);
    check('π is written as pi', (await gateLines(page, SAMPLE)).includes('ry(pi/8) q[1];'));
    // An angle no run has drawn before: TeX compiles it, and the bar says how long it took.
    const fresh = `0.${Date.now()}`;
    await angle.fill(fresh);
    await page.keyboard.press('Enter');
    check('a picture TeX had to compile: the bar says how long it took', await pictureNote(/^Picture compiled by TeX in \d+\.\d\d s$/), await note());
    await angle.fill('pi/8');
    await page.keyboard.press('Enter');
    await settle(page);
    await settings.getByRole('combobox', { name: 'Qubit' }).selectOption('0');
    await settle(page);
    check('its qubit can be changed', (await gateLines(page, SAMPLE)).includes('ry(pi/8) q[0];'));
    await settings.getByRole('button', { name: 'Remove gate' }).click();
    await settle(page);
    check('Remove gate removes it, and the keys go to the grid', !(await gateLines(page, SAMPLE)).some((l) => l.startsWith('ry')) && (await active(page)) === 'grid');

    // A notice put up while the editor is open sits above it.
    await inEditor(page, (ed) => (ed.storage as unknown as { qutex: { note: (t: string) => void } }).qutex.note('A check’s own note.'), null);
    await settle(page, 300);
    const notices = (await page.locator('.notices').boundingBox())!;
    check('notices sit above the editor', notices.y + notices.height <= box.y + 1, JSON.stringify({ notices, dock: box.y }));

    // Done: the figure has a caption, so it is selected whole.
    await bar.getByRole('button', { name: 'Done' }).click();
    await settle(page);
    const sel = await selection(page);
    check('Done closes the editor; the figure is selected, the keys in the document', !(await opened()) && sel.whole === 'circuit' && (await active(page)) === 'document', JSON.stringify(sel));
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);
    check('the document’s ⌘Z undoes the editor’s changes too', (await gateLines(page, SAMPLE)).some((l) => l.startsWith('ry(pi/8)')), (await gateLines(page, SAMPLE)).join(' '));
    await fig.locator('.fig-picture').dblclick();
    await dock.waitFor({ timeout: 5000 }).catch(() => {});
    check('a double click on the picture opens the editor too', await opened());
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await settle(page);
    check('Esc with nothing selected closes it', !(await opened()));
    written.push({ name: 'sample-edited', text: await tex(page) });
  }

  // ---- Following the circuit selected; gates the list doesn't have ----------------------
  await open(page, 'circuits.tex');
  {
    const grover = await figure(page, 'fig:grover-3q');
    const bell = await figure(page, 'fig:bell');
    const walk = await figure(page, 'fig:harmony-walk');
    await drawn(walk);
    await grover.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
    await dock.waitFor({ timeout: 5000 });
    check('Edit circuit on the first figure: Figure 1', /Figure 1\b/.test(await bar.innerText()));
    await bell.locator('.fig-picture').click();
    await settle(page);
    check(
      'selecting another circuit switches the editor to it (his pick)',
      /Figure 2\b/.test(await bar.innerText()) && (await ops.count()) === 4,
      await bar.innerText(),
    );
    check('and leaves the keys in the document', (await active(page)) === 'document');
    await cursorAfter(page, 'A Bell pair');
    await settle(page);
    check('the cursor put in text leaves it on that circuit', (await opened()) && /Figure 2\b/.test(await bar.innerText()));

    await walk.locator('.fig-picture').click();
    await settle(page);
    const mcx = dock.locator('.ce-op[data-op=mcx]');
    const mcxCount = await mcx.count();
    check('QSound’s harmony walk shows its mcx gates, three controls over an X', mcxCount > 0 && (await mcx.first().locator('.ce-dot').count()) === 3 && (await mcx.first().locator('.ce-box').innerText()).includes('X'), String(mcxCount));
    await mcx.first().locator('.ce-box').click();
    await settle(page);
    check(
      'selected, it is named, its qubits by role',
      (await settings.locator('.ce-set-h').innerText()).includes('X with several controls') && (await settings.getByRole('combobox', { name: 'Control' }).count()) === 3 && (await settings.getByRole('combobox', { name: 'Target' }).count()) === 1,
      await settings.innerText(),
    );
    check('and said to be defined in the OpenQASM', (await settings.innerText()).includes('Defined in the circuit’s OpenQASM'));
    await settings.getByRole('button', { name: 'Remove gate' }).click();
    await settle(page);
    const walkQasm = (await qasmOf(page, 'fig:harmony-walk'))!;
    check('removed like any other, the definition kept', (walkQasm.match(/^mcx /gm) ?? []).length === mcxCount - 1 && walkQasm.includes('\ngate mcx q0,q1,q2,q3 {'), walkQasm.slice(0, 200));
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);

    const every = await figure(page, 'fig:every-gate');
    await every.locator('.fig-picture').click();
    await settle(page);
    const before = (await qasmOf(page, 'fig:every-gate'))!;
    await bar.getByRole('button', { name: 'One qubit more' }).click();
    await settle(page);
    const after = (await qasmOf(page, 'fig:every-gate'))!;
    check('with two registers, Qubits + grows the last one', before.includes('qreg a[2];\nqreg b[3];') && after.includes('qreg a[2];\nqreg b[4];'), after.split('\n').filter((l) => l.startsWith('qreg')).join(' '));
    check('and the file’s own gate definitions stay', ['gate oracle a,b,c {', 'gate rot(theta) a {', 'gate mcx q0,q1,q2 {'].every((d) => after.includes(d)));
    await page.keyboard.press('Meta+KeyZ');
    await settle(page);
    check('⌘Z there undoes it', (await qasmOf(page, 'fig:every-gate')) === before);
    // A gate to the walk, so its figure is written fresh.
    await walk.locator('.fig-picture').click();
    await page.locator('.ce-grid').focus();
    await page.keyboard.press('z');
    await settle(page);
    written.push({ name: 'circuits-edited', text: await tex(page) });

    // The circuit being edited deleted: the editor closes.
    const count = (await labels(page)).length;
    await bell.locator('.fig-picture').click();
    await settle(page);
    check('(the Bell pair is being edited)', /Figure 2\b/.test(await bar.innerText()));
    await page.keyboard.press('Backspace');
    await settle(page);
    check('deleting the circuit being edited closes the editor', (await labels(page)).length === count - 1 && !(await opened()), JSON.stringify(await labels(page)));
  }

  // ---- Three panes -------------------------------------------------------------------------
  await open(page, 'grover-sample.tex');
  await layout(page, 'panes');
  {
    await page.getByRole('tab', { name: 'Selected block' }).click();
    const fig = await figure(page, SAMPLE);
    await fig.locator('.fig-picture').click();
    await settle(page);
    const pane = page.getByRole('region', { name: 'Selected block' });
    await pane.getByRole('button', { name: 'Edit circuit' }).click();
    await dock.waitFor({ timeout: 5000 });
    check('Selected block’s Edit circuit opens it, and says Editing below', (await pane.getByRole('button', { name: 'Editing below' }).getAttribute('aria-pressed')) === 'true');
    const box = (await dock.boundingBox())!;
    check('across the whole window in Three panes too', box.x === 0 && box.width === 1470);
    const foot = (await page.locator('.sidebar .side-foot').boundingBox())!;
    check('the sidebar’s Settings row stays in view above it (his pick)', foot.y >= 0 && foot.y + foot.height <= box.y, JSON.stringify({ foot, dock: box.y }));
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('y');
    await settle(page, 300);
    const cm = pane.getByRole('textbox', { name: 'Circuit as OpenQASM 2' });
    check('the OpenQASM box follows each change', (await cm.innerText()).trim().endsWith('y q[0];'), (await cm.innerText()).slice(-60));
    check('and the LaTeX box', (await pane.locator('.field').filter({ hasText: 'LaTeX it writes' }).innerText()).includes('\\gate{Y}'));
    await cm.click();
    await page.keyboard.press('Meta+KeyA');
    await page.keyboard.type('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[3];\nh q[0];\ncx q[0],q[2];');
    await settle(page, 300);
    check('OpenQASM typed in the box shows in the grid', (await dock.locator('.ce-wire').count()) === 3 && (await ops.count()) === 2, String(await ops.count()));
    await page.locator('.ce-grid').focus();
    await page.keyboard.press('Escape');
    await settle(page);
    check('Esc closes it in Three panes too', !(await opened()) && (await pane.getByRole('button', { name: 'Edit circuit' }).count()) === 1);
  }

  // ---- A new circuit ---------------------------------------------------------------------
  await open(page, 'template-paper.tex');
  await layout(page, 'page');
  {
    await cursorAfter(page, 'Introduction');
    await page.getByRole('toolbar', { name: 'Insert' }).getByRole('button', { name: 'Circuit', exact: true }).click();
    await dock.waitFor({ timeout: 5000 });
    await settle(page, 300);
    check('a new circuit opens the editor on it, empty, the keys in its grid (his pick)', (await ops.count()) === 0 && (await dock.locator('.ce-wire').count()) === 2 && (await active(page)) === 'grid');
    // LaTeX numbers a figure at its caption, so a new one has no number yet.
    check('its bar gives no figure number until it has a caption', !/Figure/.test(await bar.innerText()), await bar.innerText());
    await page.keyboard.press('h');
    await page.keyboard.press('c');
    await page.keyboard.press('m');
    await settle(page);
    check(
      'H C M typed: a Hadamard, a CNOT from the top wire down (his pick), a measure, and a classical register for it',
      (await qasmOf(page, 'fig:circuit-1')) === 'OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\ncreg c[2];\nh q[0];\ncx q[0],q[1];\nmeasure q[0] -> c[0];',
      (await qasmOf(page, 'fig:circuit-1')) ?? '',
    );
    await bar.getByRole('button', { name: 'Done' }).click();
    await settle(page);
    check('Done puts the cursor in the empty caption, to type one', !(await opened()) && (await selection(page)).in === 'circuit' && (await active(page)) === 'document');
    await page.keyboard.type('Three gates typed in the grid.');
    await settle(page);
    const fig = await figure(page, 'fig:circuit-1');
    check('the caption typed is written', (await tex(page)).includes('\\caption{Three gates typed in the grid.}'));
    check('its picture is drawn by TeX', await drawn(fig));
    check('with its caption it is Figure 1', (await fig.locator('.fig-caption').getAttribute('data-num').catch(() => null)) === '1');
    written.push({ name: 'new-circuit', text: await tex(page) });
  }

  // ---- Edit > Undo and Redo in the menu bar ---------------------------------------------
  // The menu item calls window.qutexEditMenu's function in the real app
  // (src/editor/editMenu.ts); it acts where the keys are.
  await open(page, 'grover-sample.tex');
  await layout(page, 'page');
  {
    const menu = (action: 'undo' | 'redo') => page.evaluate((a) => (window as unknown as { qutexEditMenu: (x: string) => void }).qutexEditMenu(a), action);
    const fig = await figure(page, SAMPLE);
    await drawn(fig);
    await fig.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
    await dock.waitFor({ timeout: 5000 });
    const count = async () => (await gateLines(page, SAMPLE)).length;
    const was = await count();
    for (let i = 0; i < 10; i++) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('h');
    await settle(page);
    const withH = await count();
    await menu('undo');
    await settle(page);
    check('the menu’s Undo, the keys in the grid, takes the gate back', (await count()) === was && (await active(page)) === 'grid', `${was} then ${await count()}`);
    await menu('redo');
    await settle(page);
    check('and its Redo puts it back', (await count()) === withH && withH !== was, `${was}, ${withH} then ${await count()}`);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await settle(page);
    await cursorAfter(page, 'and runs one iteration:');
    await page.keyboard.type(' Typed.');
    await settle(page);
    await menu('undo');
    await settle(page);
    check('in the document, it undoes as ⌘Z does', !(await tex(page)).includes('iteration: Typed.'), (await tex(page)).split('\n').find((l) => l.includes('runs one iteration')) ?? '');
    await menu('undo');
    await settle(page);
    check('and on, to the editor’s change before it', (await count()) === was, String(await count()));

    await layout(page, 'panes');
    await fig.locator('.fig-picture').click();
    await page.getByRole('tab', { name: 'Selected block' }).click();
    const pane = page.getByRole('region', { name: 'Selected block' });
    const label = pane.getByRole('textbox', { name: 'Label' });
    await label.click();
    await page.keyboard.press('End');
    await page.keyboard.type('x');
    await settle(page);
    const typed = await label.inputValue();
    await menu('undo');
    await settle(page);
    check('in a text field, it undoes the typing there', typed === 'fig:grover-2qx' && (await label.inputValue()) === 'fig:grover-2q', `${typed} then ${await label.inputValue()}`);
    const qasm = pane.getByRole('textbox', { name: 'Circuit as OpenQASM 2' });
    await qasm.click();
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.type('\nz q[1];');
    await settle(page, 300);
    const added = (await qasmOf(page, SAMPLE))!.trimEnd().endsWith('z q[1];');
    await menu('undo');
    await settle(page, 300);
    check('in a code box, it undoes the code box’s own typing', added && !(await qasm.innerText()).includes('z q[1];'), (await qasm.innerText()).slice(-40));
  }

  // ---- What was written reads back as the app's own -----------------------------------
  for (const { name, text } of written) {
    await open(page, `${name}.tex`, text);
    // A figure taken for edited by hand opens as raw LaTeX holding its circuit.
    const flagged = await inEditor(page, (ed) => {
      let n = 0;
      ed.state.doc.forEach((b) => void (b.type.name === 'raw' && b.attrs.circuit != null && n++));
      return n;
    }, null);
    const expected = name === 'circuits-edited' ? 1 : 0; // circuits.tex has one figure changed by hand on purpose
    check(`${name} opens again byte for byte, no circuit taken for edited by hand`, (await tex(page)) === text && flagged === expected, `${flagged} flagged`);
  }
} finally {
  await browser.close();
  await server.close();
}

// ---- What the app wrote, compiled ----------------------------------------------------
const latexmk = '/Library/TeX/texbin/latexmk';
const work = mkdtempSync(join(tmpdir(), 'qutex-circuit-editor-'));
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
