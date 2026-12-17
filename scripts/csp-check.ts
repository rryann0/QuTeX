// Loads the built page (dist/, from `vite build`) in Playwright's WebKit
// under the app's own Content-Security-Policy (src-tauri/tauri.conf.json),
// and checks that it draws with nothing blocked. A policy that blocks a
// script, style or font would leave the app's window blank.
//
// Then it loads the page again as the app runs it, with Tauri's calls
// answered in the page (no Rust behind them): the sample, opened from the
// home screen, compiles to a real PDF, made here with the installed TeX,
// which pdf.js (and its worker) must draw in Three panes under the same
// policy, and its circuit block's picture, a PDF of its own, must draw too.
// The circuit editor opens on it, its gate list drawn by KaTeX, and takes a
// gate typed in its grid; its Outcomes column has the chances from the
// simulator's Web Worker, and runs the circuit into a histogram.
//
//   npx vite build && node scripts/csp-check.ts

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { webkit } from 'playwright';
import { standaloneTex } from '../src/latex/circuit.ts';

// A PDF made with latexmk as the app makes it, in node_modules/.cache/ (not
// in git). Null without TeX.
function texPdf(name: string, text: string | Buffer): Buffer | null {
  const dir = fileURLToPath(new URL('../node_modules/.cache/qutex-csp-check/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}${name}.tex`, text);
  const path = ['/Library/TeX/texbin', '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH ?? ''].join(':');
  const run = spawnSync('latexmk', ['-norc', '-pdf', '-interaction=nonstopmode', `-outdir=${dir}`, `${dir}${name}.tex`], {
    cwd: dir,
    env: { ...process.env, PATH: path },
    stdio: 'ignore',
  });
  return run.status === 0 && existsSync(`${dir}${name}.pdf`) ? readFileSync(`${dir}${name}.pdf`) : null;
}
const samplePdf = () => texPdf('grover-sample', readFileSync(new URL('../tests/fixtures/grover-sample.tex', import.meta.url)));
const circuitPdf = () => texPdf('circuit', standaloneTex('OPENQASM 2.0;\ninclude "qelib1.inc";\nqreg q[2];\nh q[0];\ncx q[0],q[1];'));

// Runs in the page before its own scripts: Tauri's side of the calls the app
// makes, enough to start at the home screen, open the sample and compile it.
function fakeTauri([pdfBase64, circuitBase64]: [string, string]) {
  const callbacks = new Map<number, (data: unknown) => void>();
  let next = 1;
  const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
  const circuit = Uint8Array.from(atob(circuitBase64), (c) => c.charCodeAt(0));
  const answers: Record<string, (args: Record<string, unknown>) => unknown> = {
    autosave_setting: () => true,
    window_start: () => ({ kind: 'first' }),
    window_shows: () => true,
    recoveries: () => [],
    recent_files: () => [],
    remember_recent: () => null,
    layout_setting: () => 'document',
    layout_for: () => null,
    tex_info: () => ({ found: true, distribution: 'TeX Live 2026' }),
    compile: () => ({ exit: 0, timed_out: false, log: '', output: '', pdf: '/cache/builds/sample/view.pdf', source: '/cache/builds/sample/grover-sample.tex', seconds: 0.5, bbl: null }),
    read_pdf: () => bytes.slice().buffer,
    compile_circuit: () => circuit.slice().buffer,
    'plugin:event|listen': () => next++,
  };
  const w = window as unknown as Record<string, unknown>;
  w.isTauri = true;
  w.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'doc-1' }, currentWebview: { label: 'doc-1', windowLabel: 'doc-1' } },
    transformCallback: (cb: (data: unknown) => void) => {
      const id = next++;
      callbacks.set(id, cb);
      return id;
    },
    unregisterCallback: (id: number) => callbacks.delete(id),
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => (answers[cmd] ? answers[cmd](args) : null),
    convertFileSrc: (p: string) => p,
  };
  w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
}

const conf = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const csp: string = conf.app.security.csp;
const server = await preview({
  logLevel: 'error',
  preview: { port: 1424, strictPort: true, headers: { 'Content-Security-Policy': csp } },
});
const browser = await webkit.launch();
const problems: string[] = [];
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 780 } });
  page.on('console', (m) => {
    // Here, with no Tauri, the page takes itself for the dev server's and asks
    // its /__qutex/ routes (Python, Git), which the app never calls: not counted.
    if (m.type() === 'error' && !m.text().includes('/__qutex/')) problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(e.message));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) =>
      console.error(`blocked by the policy: ${e.blockedURI} (${e.violatedDirective})`),
    ),
  );
  await page.goto('http://localhost:1424/');
  // The home screen (step 5): the template tiles drawn by pdf.js from the
  // PDFs built into the page, and the wordmark.
  const home = await page
    .waitForFunction(() => document.querySelectorAll('.tpl-canvas canvas[data-rendered="yes"]').length === 5, null, { timeout: 10000 })
    .then(() => page.evaluate(() => ({ tiles: document.querySelectorAll('.tpl-canvas canvas[data-rendered="yes"]').length, wordmark: (document.querySelector('img.wordmark') as HTMLImageElement | null)?.naturalWidth ?? 0 })))
    .catch(() => ({ tiles: 0, wordmark: 0 }));
  console.log(`home screen: ${JSON.stringify(home)}`);
  // Five templates since v0.4 step 3.
  if (home.tiles !== 5 || !home.wordmark) problems.push('the home screen did not draw');
  await page.getByRole('button', { name: /^grover-sample\.tex/ }).click();
  await page.waitForSelector('.blocks', { timeout: 10000 });
  await page.evaluate(() => document.fonts.ready);
  const drawn = await page.evaluate(() => ({
    blocks: document.querySelectorAll('.block').length,
    formulas: document.querySelectorAll('.katex').length,
    codeBoxes: document.querySelectorAll('.cm-editor').length,
    katexFontsLoaded: [...document.fonts].filter((f) => f.family.includes('KaTeX') && f.status === 'loaded').length,
  }));
  console.log(`policy: ${csp}`);
  console.log(`drawn: ${JSON.stringify(drawn)}`);
  if (!drawn.blocks || !drawn.formulas || !drawn.katexFontsLoaded) problems.push('the page did not draw');

  // MathLive's field, opened on an equation and on inline math: it must draw
  // the math (its styles are its own) and take the keyboard.
  const field = async (what: string, open: () => Promise<void>) => {
    await open();
    await page.waitForSelector('math-field', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(300);
    const f = await page.evaluate(() => {
      const mf = document.querySelector('math-field');
      const box = mf?.shadowRoot?.querySelector('.ML__latex')?.getBoundingClientRect();
      return { there: !!mf, focused: document.activeElement === mf, width: box?.width ?? 0, height: box?.height ?? 0 };
    });
    console.log(`MathLive on ${what}: ${JSON.stringify(f)}`);
    if (!f.there || !f.focused || f.width < 10 || f.height < 10) problems.push(`MathLive did not draw on ${what}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
  };
  await field('an equation', () => page.locator('.b-eq-view').first().click());
  await field('inline math', () => page.locator('.m-inline').first().click());

  // The Document panel's code box (CodeMirror) under the policy.
  await page.locator('.titlebar .docname').click();
  const panel = await page
    .waitForSelector('.doc-panel .cm-editor .cm-line', { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  console.log(`Document panel: code box drawn ${panel}`);
  if (!panel) problems.push('the Document panel did not draw');

  // ---- As the app runs it: a PDF drawn by pdf.js ----------------------------
  const pdf = samplePdf();
  const circuit = circuitPdf();
  if (!pdf || !circuit) console.log('PDF: skipped, no TeX found to make one');
  else {
    const app = await browser.newPage({ viewport: { width: 1470, height: 956 } });
    app.on('console', (m) => {
      if (m.type() === 'error' || (m.type() === 'warning' && m.text().includes('simulator'))) problems.push(m.text());
    });
    app.on('pageerror', (e) => problems.push(e.message));
    await app.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', (e) =>
        console.error(`blocked by the policy: ${e.blockedURI} (${e.violatedDirective})`),
      ),
    );
    await app.addInitScript(fakeTauri, [pdf.toString('base64'), circuit.toString('base64')] as [string, string]);
    await app.goto('http://localhost:1424/');
    await app.getByRole('button', { name: /^grover-sample\.tex/ }).click();
    await app.waitForSelector('.blocks', { timeout: 10000 });
    const figure = await app
      .waitForSelector('.b-circuit canvas[data-rendered="yes"]', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    console.log(`circuit picture: drawn ${figure}`);
    if (!figure) problems.push('pdf.js did not draw the circuit’s picture');
    await app.getByRole('radio', { name: 'Panes' }).click();
    const drawn = await app
      .waitForSelector('canvas.pdf-page[data-rendered="yes"]', { timeout: 15000 })
      .then(() => true)
      .catch(() => false);
    const state = await app.locator('.titlebar .compile-state').innerText();
    const pages = await app.locator('canvas.pdf-page').count();
    console.log(`PDF: ${JSON.stringify({ toolbar: state, pagesDrawn: pages, drawn })}`);
    if (!drawn) problems.push('pdf.js did not draw the PDF');
    // The circuit editor, from Selected block's Edit circuit.
    await app.locator('.b-circuit .fig-picture').click();
    await app.getByRole('tab', { name: 'Selected block' }).click();
    await app.getByRole('region', { name: 'Selected block' }).getByRole('button', { name: 'Edit circuit' }).click();
    const dock = app.getByRole('region', { name: 'Circuit editor' });
    const opened = await dock
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false);
    const chips = opened ? await dock.locator('.ce-chip .katex').count() : 0;
    const before = opened ? await dock.locator('.ce-grid .ce-op').count() : 0;
    if (opened) await app.keyboard.press('h');
    await app.waitForTimeout(200);
    const after = opened ? await dock.locator('.ce-grid .ce-op').count() : 0;
    console.log(`circuit editor: ${JSON.stringify({ opened, gatesDrawnByKatex: chips, gateTyped: after === before + 1 })}`);
    if (!opened || chips < 10 || after !== before + 1) problems.push('the circuit editor did not open, draw its gate list or take a gate');
    // v0.3 step 2: the simulator in its Web Worker, under the same policy:
    // the Outcomes column's exact chances, then a run into a histogram.
    const outcomes = dock.locator('.ce-settings.outcomes');
    const bars = await outcomes
      .locator('.outcome-bars li')
      .first()
      .waitFor({ timeout: 10000 })
      .then(() => outcomes.locator('.outcome-bars li').count())
      .catch(() => 0);
    if (opened && bars) await outcomes.getByRole('button', { name: 'Run into a histogram' }).click();
    const histogram = await app
      .waitForSelector('.b-histogram', { timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    console.log(`simulator: ${JSON.stringify({ outcomeBars: bars, histogramMade: histogram })}`);
    if (bars !== 4 || !histogram) problems.push('the simulator’s worker did not give the outcomes or the histogram');
    await app.close();
  }
  console.log(problems.length ? `problems:\n  ${problems.join('\n  ')}` : 'problems: none');
} finally {
  await browser.close();
  server.httpServer.close();
}
process.exitCode = problems.length ? 1 : 0;
