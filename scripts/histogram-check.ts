// v0.3 step 2 in the real editor, in Playwright's WebKit, on the disk and
// dialogs the page holds in memory (src/file/fake.ts): Run on a circuit's
// toolbar, the histogram block under it with its picture drawn by TeX, Run
// again, its settings in Page and in Three panes (shots, seed, bars, decimals,
// outcomes written, label, Counts of), Copy as pgfplots and Save as .tex
// figure, "out of date" when its circuit changes and on opening a file whose
// counts its circuit doesn't give, the refusals, Full width in two columns,
// a circuit's label carried to its histogram, a histogram edited by hand, and
// the circuit editor's Outcomes column, with its two tabs in a narrow window.
// What the app wrote is compiled with latexmk at the end.
// Starts its own Vite server.
//
//   node scripts/histogram-check.ts [--shots <folder>]   (--shots: keep pictures there)

import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
const shotsAt = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsAt) mkdirSync(shotsAt, { recursive: true });

const server = await createServer({ root, logLevel: 'error', server: { port: 1432, strictPort: true } });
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
const notes = (page: Page) => page.locator('.notice .notice-text').allInnerTexts();

async function open(page: Page, name: string, text = fixture(name)) {
  await page.evaluate(([n, t]) => (window as unknown as Required<DevHooks>).showTex(n, t), [name, text]);
  await page.waitForFunction((t) => (window as unknown as { currentTex?: () => string }).currentTex?.() === t, text, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(100);
}

async function layout(page: Page, to: 'page' | 'panes') {
  await inPage(page, (q, l: 'page' | 'panes') => q.setLayout(l), to);
  await page.waitForTimeout(150);
}

// The block labeled `label` (or with that marker), as shown.
async function block(page: Page, label: string): Promise<Locator> {
  await inEditor(
    page,
    (ed, l: string) => {
      document.querySelectorAll(`[data-check="${l}"]`).forEach((e) => e.removeAttribute('data-check'));
      ed.state.doc.forEach((n, pos) => {
        if (n.attrs.label === l || n.attrs.marker === l) (ed.view.nodeDOM(pos) as HTMLElement | null)?.setAttribute('data-check', l);
      });
    },
    label,
  );
  return page.locator(`[data-check="${label}"]`);
}

// The histograms in the document, as their data.
type H = { label: string | null; marker: string; from: string; bars: string; shots: number | null; seed: number | null; values: number[]; bits: string[]; wide: boolean; decimals: number | null; reversed: boolean };
const histograms = (page: Page) =>
  inEditor(
    page,
    (ed) => {
      const all: unknown[] = [];
      ed.state.doc.forEach((n) => void (n.type.name === 'histogram' && all.push({ ...n.attrs, caption: n.textContent })));
      return all;
    },
    null,
  ) as Promise<(H & { caption: string; id: string })[]>;

async function drawn(where: Locator, timeout = 30000) {
  return where
    .locator('canvas[data-rendered="yes"]')
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
}

// Drawn again after a change: no longer drawing, and the canvas done.
async function redrawn(where: Locator, timeout = 30000) {
  await where.page().waitForTimeout(400);
  return where
    .locator('.fig-picture-in[data-state="drawn"] canvas[data-rendered="yes"]')
    .first()
    .waitFor({ timeout })
    .then(() => true)
    .catch(() => false);
}

// Until the histograms say `n` (or the time is up).
async function until(page: Page, test: (hs: Awaited<ReturnType<typeof histograms>>) => boolean, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (test(await histograms(page))) return true;
    await page.waitForTimeout(50);
  }
  return false;
}

async function shoot(page: Page, name: string) {
  if (shotsAt) await page.screenshot({ path: join(shotsAt, `${name}.png`) });
}

// What the app wrote, compiled as a reader would.
const written: { name: string; text: string }[] = [];
const wrap = (body: string) => `\\documentclass{article}\n\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n\\begin{document}\n${body}\n\\end{document}\n`;

const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';
const NO_MEASURE = HEAD + 'qreg q[2];\nh q[0];';
const FIVE = HEAD + 'qreg q[5];\ncreg c[5];\nh q;\nmeasure q -> c;';
const SEVEN = HEAD + 'qreg q[7];\ncreg c[7];\nh q;\nmeasure q -> c;';

// A circuit's OpenQASM changed, as the circuit editor would change it.
const setQasm = (page: Page, marker: string, qasm: string) =>
  inEditor(
    page,
    (ed, [m, q]: [string, string]) => {
      ed.state.doc.forEach((n, pos) => {
        if (n.type.name === 'circuit' && n.attrs.marker === m) ed.view.dispatch(ed.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, qasm: q }));
      });
    },
    [marker, qasm] as [string, string],
  );

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no error on the page', false, String(e)));
  await page.goto('http://localhost:1432/');
  await page.waitForFunction(() => 'qutex' in window);
  await layout(page, 'page');

  // ---- Run on a circuit's toolbar ------------------------------------------------
  {
    await open(page, 'grover-sample.tex');
    const circuit = await block(page, 'fig:grover-2q');
    await circuit.locator('.fig-picture').click();
    const run = page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Run', exact: true });
    check('a selected circuit has Run on its toolbar', (await run.count()) === 1);
    await run.click();
    check('Run puts a histogram in the document', await until(page, (hs) => hs.length === 1));
    const [h] = await histograms(page);
    check(
      'with the sample circuit’s 1000 counts of 11, labelled from the circuit',
      h && JSON.stringify(h.values) === '[0,0,0,1000]' && h.label === 'fig:grover-2q-counts' && h.from === 'fig:grover-2q' && h.shots === 1000 && h.seed === 1,
      JSON.stringify(h),
    );
    check('its caption says the counts are simulated', h?.caption === 'Simulated measurement counts for Figure 1, 1000 shots.' || /Simulated measurement counts for Figure/.test(h?.caption ?? ''), h?.caption);
    const hist = await block(page, 'fig:grover-2q-counts');
    check('its picture is drawn by TeX', await drawn(hist));
    check('it says Figure 2 under the circuit’s Figure 1', (await hist.locator('.fig-caption .fl').innerText()).trim() === 'Figure 2:');
    const t = await tex(page);
    check('the file has the histogram after the circuit', t.indexOf('% begin histogram fig:grover-2q-counts from fig:grover-2q shots=1000 seed=1') > t.indexOf('% end circuit fig:grover-2q'));
    check('and pgfplots in the preamble', t.includes('\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}'));
    check('the histogram is selected, with its toolbar', (await page.getByRole('toolbar', { name: 'Histogram block' }).count()) === 1);
    await page.waitForTimeout(600);
    const seen = await hist.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const pane = document.querySelector('.page-bg, .plain-bg')!.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, paneTop: pane.top, paneBottom: pane.bottom };
    });
    check('the new histogram is in view, picture and caption', seen.top >= seen.paneTop && seen.bottom <= seen.paneBottom, JSON.stringify(seen));
    await shoot(page, 'run');
    written.push({ name: 'run', text: t });
  }

  // ---- Its toolbar and settings in Page --------------------------------------------
  {
    const hist = await block(page, 'fig:grover-2q-counts');
    const tools = page.getByRole('toolbar', { name: 'Histogram block' });
    const buttons = (await tools.getByRole('button').allInnerTexts()).map((s) => s.trim()).join('|');
    check('its toolbar: Run again, Copy as pgfplots, Save as .tex figure, Settings', buttons === 'Run again|Copy as pgfplots|Save as .tex figure|Settings', buttons);
    await tools.getByRole('button', { name: 'Settings' }).click();
    const set = page.getByRole('group', { name: 'Figure settings' });
    const fields = async () => (await set.locator('.field > span:first-child').allInnerTexts()).join('|');
    check('Settings opens Label, Placement, Shots, Seed, Bars show and Outcomes written', (await fields()) === 'Label|Placement|Shots|Seed|Bars show|Outcomes written', await fields());
    await shoot(page, 'settings');
    // The caption as the file has it (the Figure number in \\ref is drawn by CSS).
    const caption = async () => /% begin histogram fig:grover-2q-counts[^]*?\\caption\{(.*)\}\n/.exec(await tex(page))?.[1] ?? '';

    await set.locator('input[name=shots]').fill('500');
    await page.waitForTimeout(400);
    check('typing shots doesn’t run yet', (await histograms(page))[0]?.shots === 1000);
    await set.locator('input[name=shots]').press('Enter');
    check('Return runs it with 500 shots', await until(page, (hs) => hs[0]?.shots === 500 && JSON.stringify(hs[0].values) === '[0,0,0,500]'), JSON.stringify(await histograms(page)));
    check('and the default caption follows', (await caption()) === 'Simulated measurement counts for Figure~\\ref{fig:grover-2q}, 500 shots.', await caption());
    await set.locator('input[name=seed]').fill('9');
    await set.locator('input[name=seed]').blur();
    check('leaving the seed box runs it with that seed', await until(page, (hs) => hs[0]?.seed === 9));
    check('the file says so', (await tex(page)).includes('% begin histogram fig:grover-2q-counts from fig:grover-2q shots=500 seed=9\n'));
    await set.locator('input[name=shots]').fill('0');
    check('0 shots is refused in its own words', (await set.locator('.field-problem').innerText().catch(() => '')) === 'Shots must be a whole number from 1 to 1,000,000.', await set.locator('.field-problem').innerText().catch(() => ''));
    await set.locator('input[name=shots]').fill('500');
    await set.locator('input[name=shots]').press('Enter');

    await set.locator('select[name=bars]').selectOption('chances');
    check('Bars show: Chances keeps the counts, from the same run', await until(page, (hs) => hs[0]?.bars === 'chances' && JSON.stringify(hs[0].values) === '[0,0,0,500]'));
    check('and Decimals on the bars appears', (await fields()) === 'Label|Placement|Shots|Seed|Bars show|Outcomes written|Decimals on the bars', await fields());
    check('the caption says probabilities', (await caption()) === 'Simulated measurement probabilities for Figure~\\ref{fig:grover-2q}, from 500 shots.', await caption());
    await set.locator('select[name=decimals]').selectOption('3');
    await until(page, (hs) => hs[0]?.decimals === 3);
    let t = await tex(page);
    check('the file has the word chances, the counts over the shots, and 3 decimals', t.includes('shots=500 seed=9 chances\n') && t.includes('y filter/.expression={y/500}') && t.includes('precision=3'));
    written.push({ name: 'chances', text: t });

    await set.locator('select[name=bars]').selectOption('exact');
    check('Exact chances: no run, the chances themselves', await until(page, (hs) => hs[0]?.bars === 'exact' && JSON.stringify(hs[0].values) === '[0,0,0,1]' && hs[0].shots === null));
    check('Shots and Seed go away', !(await fields()).includes('Shots'), await fields());
    check('the caption says exact', (await caption()) === 'Exact measurement probabilities for Figure~\\ref{fig:grover-2q}.', await caption());
    t = await tex(page);
    check('the file has the word exact and no shots', t.includes('% begin histogram fig:grover-2q-counts from fig:grover-2q exact\n'));
    written.push({ name: 'exact', text: t });

    await set.locator('select[name=bars]').selectOption('counts');
    check('back to Counts: a run of 1000 shots, seed 1', await until(page, (hs) => hs[0]?.bars === 'counts' && hs[0].shots === 1000 && hs[0].seed === 1 && hs[0].values[3] === 1000));
    check('no Decimals for counts', !(await fields()).includes('Decimals'), await fields());

    await set.locator('select[name=reversed]').selectOption('yes');
    check('Outcomes written lowest bit first', await until(page, (hs) => hs[0]?.reversed === true));
    t = await tex(page);
    check('the file has the word reversed and q0 first on the axis', t.includes('shots=1000 seed=1 reversed\n') && t.includes('Outcome ($q_0q_1$)'));
    written.push({ name: 'reversed', text: t });
    await set.locator('select[name=reversed]').selectOption('no');

    await set.locator('input[name=label]').fill('fig:counts');
    check('a new label carries its marker', await until(page, (hs) => hs[0]?.label === 'fig:counts' && hs[0].marker === 'fig:counts'));
    await set.locator('input[name=label]').fill('fig:grover-2q-counts');
    await until(page, (hs) => hs[0]?.label === 'fig:grover-2q-counts');
    check('its picture is drawn after all that', await drawn(hist));

    // Copy as pgfplots, Save as .tex figure
    await tools.getByRole('button', { name: 'Copy as pgfplots' }).click();
    await page.waitForTimeout(100);
    const copy = (await inPage(page, (q) => q.fake.copied.at(-1) ?? null, null)) ?? '';
    check('Copy as pgfplots copies the tikzpicture, after what it needs', copy.startsWith('% Needs \\usepackage{pgfplots}') && copy.includes('\\begin{axis}') && !copy.includes('\\begin{figure}'), copy.slice(0, 200));
    check('and says Copied', (await tools.getByRole('button', { name: 'Copied' }).count()) === 1);
    written.push({ name: 'copied', text: wrap(copy) });
    await inPage(page, (q) => void q.fake.answers.push('/sample/grover-2q-counts.tex'), null);
    const asked = await inPage(page, (q) => q.fake.asked.length, null);
    await tools.getByRole('button', { name: 'Save as .tex figure' }).click();
    await page.waitForTimeout(200);
    const q = await inPage(page, (x, n: number) => x.fake.asked.slice(n), asked);
    check('Save as .tex figure asks where, named for the label', JSON.stringify(q) === '["Save /sample/grover-2q-counts.tex"]', JSON.stringify(q));
    const saved = (await inPage(page, (x) => x.fake.files.get('/sample/grover-2q-counts.tex')?.text ?? null, null)) ?? '';
    check('and saves the marked figure', saved.startsWith('% Needs') && saved.includes('% begin histogram fig:grover-2q-counts') && saved.includes('\\begin{figure}[ht]'), saved.slice(0, 200));
    check('with a notice', (await notes(page)).some((n) => n.startsWith('Saved the figure as')), JSON.stringify(await notes(page)));
    written.push({ name: 'saved', text: wrap(saved) });
  }

  // ---- Out of date, and the circuit editor's Outcomes column -------------------------------
  const dock = page.getByRole('region', { name: 'Circuit editor' });
  const outcomes = dock.locator('.ce-settings.outcomes');
  {
    const hist = await block(page, 'fig:grover-2q-counts');
    const circuit = await block(page, 'fig:grover-2q');
    await circuit.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Edit circuit' }).click();
    await dock.waitFor({ timeout: 5000 });
    await page.waitForTimeout(300);
    check('the circuit editor has the Outcomes of Figure 1', (await outcomes.locator('.ce-set-h').innerText().catch(() => '')) === 'Outcomes of Figure 1');
    const bars = async () => (await outcomes.locator('.outcome-bars li').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    check('its exact chances: 11 every time', JSON.stringify(await bars()) === '["00 0.0%","01 0.0%","10 0.0%","11 100.0%"]', JSON.stringify(await bars()));
    check('and its button runs into Figure 2', (await outcomes.getByRole('button').innerText()).trim() === 'Run into Figure 2', await outcomes.getByRole('button').innerText());
    await shoot(page, 'outcomes');

    await dock.locator('.ce-grid .ce-op').first().locator('.ce-box').click();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(300);
    check('a gate taken out changes the chances', JSON.stringify(await bars()) === '["00 25.0%","01 25.0%","10 25.0%","11 25.0%"]' || !(await bars()).includes('11 100.0%'), JSON.stringify(await bars()));
    const note = hist.locator('.stale-note');
    await note.waitFor({ timeout: 5000 }).catch(() => {});
    check('the histogram says it is out of date', (await note.innerText().catch(() => '')).startsWith('Figure 1 changed after this run, so these counts are out of date.'), await note.innerText().catch(() => ''));
    check('its picture is faded', (await hist.locator('.fig-picture.faded').count()) === 1);
    await shoot(page, 'stale');

    await outcomes.locator('input[name=run-shots]').fill('200');
    await outcomes.getByRole('button', { name: 'Run into Figure 2' }).click();
    check('Run into Figure 2 runs it with the shots typed there', await until(page, (hs) => hs[0]?.shots === 200 && hs[0].values.reduce((a, b) => a + b) === 200 && hs[0].values[3] !== 200), JSON.stringify(await histograms(page)));
    await page.waitForTimeout(300);
    check('and it is no longer out of date', (await note.count()) === 0 && (await hist.locator('.fig-picture.faded').count()) === 0);

    // A narrow window: the gate and the outcomes share one column, with two tabs.
    await page.setViewportSize({ width: 1000, height: 956 });
    await page.waitForTimeout(300);
    const tabs = dock.getByRole('tablist', { name: 'Gate or outcomes' });
    check('below 1100 points the Gate and the Outcomes are two tabs', (await tabs.count()) === 1 && (await outcomes.count()) === 0);
    await tabs.getByRole('tab', { name: 'Outcomes' }).click();
    check('Outcomes shows the outcomes', (await outcomes.count()) === 1 && (await tabs.getByRole('tab', { name: 'Outcomes' }).getAttribute('aria-selected')) === 'true');
    await shoot(page, 'narrow-outcomes');
    await dock.locator('.ce-grid .ce-op').first().locator('.ce-box').click();
    await page.waitForTimeout(150);
    check('selecting a gate shows the Gate tab', (await tabs.getByRole('tab', { name: 'Gate' }).getAttribute('aria-selected')) === 'true' && (await outcomes.count()) === 0);
    await page.setViewportSize({ width: 1470, height: 956 });
    await page.waitForTimeout(300);
    check('wide again, both show', (await tabs.count()) === 0 && (await outcomes.count()) === 1);

    // No measurement: a hint, and Run greyed.
    await setQasm(page, 'fig:grover-2q', NO_MEASURE);
    await page.waitForTimeout(300);
    check('no measurement: a hint to add one', (await outcomes.locator('.ce-hint').innerText().catch(() => '')) === 'Add a measurement (M) to see the outcomes.', await outcomes.locator('.ce-hint').innerText().catch(() => ''));
    check('and Run greyed', (await outcomes.getByRole('button', { name: 'Run into Figure 2' }).getAttribute('aria-disabled')) === 'true');
    await note.waitFor({ timeout: 5000 }).catch(() => {});
    check('the histogram says its circuit can’t be run now', (await note.innerText().catch(() => '')).startsWith('Figure 1 can’t be run now.'), await note.innerText().catch(() => ''));
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }

  // ---- Undo -------------------------------------------------------------------------
  {
    await open(page, 'grover-sample.tex');
    const circuit = await block(page, 'fig:grover-2q');
    await circuit.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Run', exact: true }).click();
    await until(page, (hs) => hs.length === 1);
    await page.keyboard.press('Meta+z');
    check('⌘Z takes a run’s histogram away', await until(page, (hs) => hs.length === 0, 3000));
  }

  // ---- Refusals, and Full width in two columns ------------------------------------------
  {
    await open(page, 'circuits.tex');
    const run = async (label: string) => {
      const c = await block(page, label);
      await c.locator('.fig-picture').click();
      await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Run', exact: true }).click();
      await page.waitForTimeout(300);
    };
    await setQasm(page, 'fig:bell', NO_MEASURE);
    await run('fig:bell');
    check('Run on a circuit with no measurement says so, and makes nothing', (await notes(page)).includes('The circuit has no measurement, so there is nothing to count. Add one first.') && (await histograms(page)).length === 0, JSON.stringify(await notes(page)));
    await setQasm(page, 'fig:bell', SEVEN);
    await run('fig:bell');
    check('one measuring 7 bits says a histogram shows up to 6', (await notes(page)).includes('The circuit measures 7 bits, so it has 128 outcomes; a histogram shows up to 6 bits (64 bars).') && (await histograms(page)).length === 0, JSON.stringify(await notes(page)));
    await setQasm(page, 'fig:grover-3q', FIVE);
    await run('fig:grover-3q');
    check('in two columns, 32 bars get Full width', await until(page, (hs) => hs.length === 1 && hs[0].wide && hs[0].bits.length === 5), JSON.stringify(await histograms(page)));
    const hist = await block(page, 'fig:grover-3q-counts');
    check('drawn', await drawn(hist));
    const t = await tex(page);
    check('the file has figure*', /% begin histogram fig:grover-3q-counts from fig:grover-3q shots=1000 seed=1\n\\begin\{figure\*\}/.test(t));
    await shoot(page, 'wide');
    written.push({ name: 'wide', text: t });

    // A circuit's new label goes with its histogram, and with \ref in the caption.
    const c = await block(page, 'fig:grover-3q');
    await c.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Settings' }).click();
    await page.getByRole('group', { name: 'Figure settings' }).locator('input[name=label]').fill('fig:five');
    check('a circuit’s new label: its histogram is still its histogram', await until(page, (hs) => hs[0]?.from === 'fig:five'), JSON.stringify(await histograms(page)));
    const t2 = await tex(page);
    check('and the caption’s \\ref follows', t2.includes('% begin histogram fig:grover-3q-counts from fig:five ') && t2.includes('for Figure~\\ref{fig:five}, 1000 shots.'));
  }

  // ---- Opening a file with histograms ----------------------------------------------------
  {
    await open(page, 'histograms.tex');
    await page.waitForTimeout(3000);
    const hs = await histograms(page);
    check('histograms.tex opens with 7 histogram blocks', hs.length === 7, hs.map((h) => h.marker).join(' '));
    check('none out of date: the worker gives what the file was written from', (await page.locator('.stale-note').count()) === 0, (await page.locator('.stale-note').allInnerTexts()).join(' / '));
    const kinds = await page.locator('.b-raw[data-kind]').evaluateAll((els) => els.map((e) => e.getAttribute('data-kind')));
    check('the two edited by hand say so; the one with a word it doesn’t know is raw LaTeX', JSON.stringify(kinds) === '["Histogram, edited by hand","Histogram, edited by hand","Raw LaTeX"]', JSON.stringify(kinds));
    const offers = page.getByRole('group', { name: 'Figure edited by hand' });
    check('each edited by hand offers Keep my LaTeX and Rewrite from the counts', (await offers.count()) === 2 && (await offers.first().getByRole('button', { name: 'Rewrite from the counts' }).count()) === 1);
    await shoot(page, 'hand-edited');
    await offers.first().getByRole('button', { name: 'Rewrite from the counts' }).click();
    check('Rewrite from the counts makes it a histogram block again', await until(page, (x) => x.some((h) => h.marker === 'fig:grover-3q-tall')));
    check('written as the app writes it', !(await tex(page)).includes('height=7cm'));

    // Three panes
    await layout(page, 'panes');
    const h4 = await block(page, 'fig:grover-3q-counts');
    await h4.locator('.fig-picture').click();
    await page.getByRole('tab', { name: 'Selected block' }).click();
    await page.waitForTimeout(150);
    const pane = page.getByRole('region', { name: 'Selected block' });
    check('Three panes: the Selected block is the histogram', (await pane.locator('.insp-h').innerText()).replace(/\s+/g, ' ').trim() === 'Histogram Figure 4', await pane.locator('.insp-h').innerText());
    const names = (await pane.locator('.field > span:first-child').allInnerTexts()).join('|');
    check(
      'with Counts of, Shots, Seed, the counts, Caption, Label, Placement, Bars show, Outcomes written, Full width, LaTeX it writes',
      names === 'Counts of|Shots|Seed|Counts, simulated (outcomes read q₂q₁q₀)|Caption|Label|Placement|Bars show|Outcomes written|LaTeX it writes' &&
        (await pane.getByRole('checkbox', { name: /Full width/ }).count()) === 1,
      names,
    );
    check('the counts table has 8 rows', (await pane.locator('.counts-table tr').count()) === 8);
    const before = hs.find((h) => h.marker === 'fig:grover-3q-counts')!.values;
    await pane.locator('input[name=seed]').fill('2');
    await pane.locator('input[name=seed]').press('Enter');
    check(
      'a new seed there gives new counts, still 1000',
      await until(page, (x) => {
        const h = x.find((y) => y.marker === 'fig:grover-3q-counts');
        return !!h && h.seed === 2 && JSON.stringify(h.values) !== JSON.stringify(before) && h.values.reduce((a, b) => a + b) === 1000;
      }),
    );
    check('and its picture is drawn again', await redrawn(h4));
    await shoot(page, 'panes');
    await layout(page, 'page');

    // Counts changed by hand, in the app's own form: out of date in their own words.
    const changed = fixture('histograms.tex').replace('(00,0) (01,0) (10,0) (11,1000)}', '(00,0) (01,12) (10,0) (11,988)}');
    await open(page, 'histograms.tex', changed);
    const h2 = await block(page, 'fig:grover-2q-counts');
    const note = h2.locator('.stale-note');
    await note.waitFor({ timeout: 5000 }).catch(() => {});
    check('counts changed by hand: “aren’t what Figure 1 gives”', (await note.innerText().catch(() => '')).startsWith('These counts aren’t what Figure 1 gives with 1000 shots and seed 1.'), await note.innerText().catch(() => ''));
    await note.getByRole('button', { name: 'Run again' }).click();
    check('Run again there puts back what it gives', await until(page, (x) => JSON.stringify(x.find((h) => h.marker === 'fig:grover-2q-counts')?.values) === '[0,0,0,1000]'));
    await page.waitForTimeout(200);
    check('and the note goes', (await note.count()) === 0);
  }

  // ---- Run on a circuit whose histogram was edited by hand ------------------------------
  {
    const sample = fixture('grover-sample.tex');
    const hist = fixture('histograms.tex').match(/% begin histogram fig:grover-2q-counts[^]*?% end histogram fig:grover-2q-counts\n/)![0].replace('height=5cm', 'height=6cm');
    await open(page, 'grover-sample.tex', sample.replace('\\end{document}', `${hist}\n\\end{document}`));
    const c = await block(page, 'fig:grover-2q');
    await c.locator('.fig-picture').click();
    await page.getByRole('toolbar', { name: 'Circuit block' }).getByRole('button', { name: 'Run', exact: true }).click();
    await page.waitForTimeout(300);
    check(
      'Run says to pick Keep my LaTeX or Rewrite first',
      (await notes(page)).includes('Figure 2, this circuit’s histogram, was changed by hand. Pick Keep my LaTeX or Rewrite from the counts on it first.'),
      JSON.stringify(await notes(page)),
    );
  }
} finally {
  await browser.close();
  await server.close();
}

// ---- What the app wrote, compiled ----------------------------------------------------
const latexmk = '/Library/TeX/texbin/latexmk';
const work = mkdtempSync(join(tmpdir(), 'qutex-histogram-'));
try {
  for (const { name, text } of written) {
    writeFileSync(join(work, `${name}.tex`), text);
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
