// For the checks in scripts/, which run the page in a plain browser: the Vite
// server compiles with latexmk the way the app's back end does
// (src-tauri/src/compile.rs: the same command, settings and build folders,
// here in node_modules/.cache/), and since v0.4 step 2 with the Tectonic
// the app ships (src-tauri/src/tectonic.rs), as Settings' TeX choice says.
// The page reaches it through devBuilder (src/compile/backend.ts). Never
// part of the app.

import { execFileSync, spawn } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { importImage, readImage } from './dev-images.ts';
import * as python from './dev-python.ts';
import * as git from './dev-git.ts';
import { cacheReady as ready, devCache, prepareCache as prepareTectonic, binaryPath as tectonicPath, VERSION as TECTONIC_VERSION } from './tectonic.ts';

const TEX_DIRS = ['/Library/TeX/texbin', '/opt/homebrew/bin', '/usr/local/bin', '/usr/texbin'];
const TIME_LIMIT_MS = 120_000;
const builds = fileURLToPath(new URL('../node_modules/.cache/qutex-dev-builds', import.meta.url));

const searchPath = () => [...new Set([...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...TEX_DIRS])];
const find = (program: string) => searchPath().map((d) => join(d, program)).find((p) => existsSync(p)) ?? null;

function buildDir(key: string, name: string): string {
  let h = 0xcbf29ce484222325n;
  for (const b of Buffer.from(key)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
  const stem = name.replace(/\.tex$/, '').replace(/[^\p{L}\p{N}-]/gu, '_').slice(0, 40);
  return join(builds, `${stem}-${h.toString(16).padStart(16, '0')}`);
}

// ---- Which TeX (compile.rs: engine, info) ----

type Engine = 'pdflatex' | 'tectonic';
const installed = () => !!find('pdflatex') && !!find('latexmk');
const own = () => existsSync(tectonicPath);

function engineFor(choice: string | null | undefined): Engine | null {
  if (choice === 'installed') return installed() ? 'pdflatex' : null;
  if (choice === 'tectonic') return own() ? 'tectonic' : null;
  return installed() ? 'pdflatex' : own() ? 'tectonic' : null;
}

// Tectonic's cache: one that lasts, or for the checks and pictures a fresh
// one (its first compile, as a new user's) and no internet (a proxy that
// isn't there), set by POST /__qutex/tex-test.
const lastingRoot = devCache;
let tectonicRoot = lastingRoot;
let offline = false;
let freshCount = 0;

// keep: the same cache as before, only the internet set.
function setTexTest(r: { fresh?: boolean; offline?: boolean; keep?: boolean }) {
  offline = !!r.offline;
  if (r.keep) return;
  if (tectonicRoot !== lastingRoot) rmSync(tectonicRoot, { recursive: true, force: true });
  tectonicRoot = r.fresh ? join(builds, `tectonic-fresh-${++freshCount}`) : lastingRoot;
  // One left by a server that stopped before it took it away.
  if (r.fresh) rmSync(tectonicRoot, { recursive: true, force: true });
}


function info(choice: string | null) {
  const pdflatex = find('pdflatex');
  let named: string | null = null;
  if (pdflatex) {
    const first = execFileSync(pdflatex, ['--version'], { encoding: 'utf8' }).split('\n')[0];
    const m = /\(([^()]*)\)\s*$/.exec(first);
    named = m ? m[1].trim() : null;
  }
  const c = ['auto', 'installed', 'tectonic'].includes(choice ?? '') ? choice! : 'auto';
  const engine = engineFor(c);
  return {
    found: engine !== null,
    distribution: engine === 'tectonic' ? `Tectonic ${TECTONIC_VERSION}` : engine ? named : null,
    engine,
    ready: engine === 'tectonic' ? ready(tectonicRoot) : engine !== null,
    installed: installed() ? (named ?? 'TeX') : null,
    choice: c,
    own: own(),
  };
}

// Compiles in one build folder take turns, as in the app.
const turns = new Map<string, Promise<unknown>>();

type Request = { key: string; name: string; folder: string | null; text: string; files?: { path: string; text: string }[]; choice?: string };

function compile(req: Request, build = buildDir(req.key, req.name)): Promise<object> {
  const engine = engineFor(req.choice);
  if (!engine) return Promise.reject(new Error("TeX isn’t installed."));
  const turn = (turns.get(build) ?? Promise.resolve()).then(() => (engine === 'tectonic' ? compileTectonic(req, build) : compileNow(req, build)));
  turns.set(build, turn.catch(() => {}));
  return turn;
}

// The files the document brings in, as the page has them (compile.rs:
// write_files).
function writeFiles(build: string, name: string, files: { path: string; text: string }[] = []) {
  const list = join(build, 'qutex-files.txt');
  const below = (p: string) => p.endsWith('.tex') && p !== name && p.split('/').every((s) => s && s !== '.' && s !== '..');
  const old = existsSync(list) ? readFileSync(list, 'utf8').split('\n') : [];
  for (const p of old) if (below(p)) rmSync(join(build, p), { force: true });
  const kept = files.filter((f) => below(f.path));
  writeFileSync(list, kept.map((f) => f.path).join('\n'));
  for (const f of kept) {
    mkdirSync(dirname(join(build, f.path)), { recursive: true });
    writeFileSync(join(build, f.path), f.text);
  }
}

// ---- Tectonic (tectonic.rs) ----

// How many TeX files the compile running for each key has fetched, for
// GET /__qutex/fetching.
const fetchingNow = new Map<string, number>();
// The first run fetches every file; a second at once would fetch them again.
let setup: Promise<unknown> = Promise.resolve();

function compileTectonic(req: Request, build: string): Promise<object> {
  const root = tectonicRoot;
  const run = () => tectonicRun(req, build, root);
  if (ready(root)) return run();
  const turn = setup.then(run);
  setup = turn.catch(() => {});
  return turn;
}

function tectonicRun(req: Request, build: string, root: string): Promise<object> {
  mkdirSync(build, { recursive: true });
  const tex = join(build, req.name);
  writeFileSync(tex, req.text);
  writeFiles(build, req.name, req.files);
  const stem = req.name.replace(/\.tex$/, '');
  for (const ext of ['log', 'pdf', 'bbl', 'synctex.gz']) if (existsSync(join(build, `${stem}.${ext}`))) unlinkSync(join(build, `${stem}.${ext}`));
  const extra = prepareTectonic(root);
  const folder = req.folder && existsSync(req.folder) && statSync(req.folder).isDirectory() ? req.folder : null;
  const search = [...(folder ? [folder] : []), extra].flatMap((d) => ['-Z', `search-path=${d}`]);
  const env = { ...process.env, TECTONIC_CACHE_DIR: root, ...(offline ? { HTTPS_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9' } : {}) };
  const start = performance.now();
  const child = spawn(tectonicPath, ['-X', 'compile', '--synctex', '--keep-logs', '--keep-intermediates', '-Z', 'continue-on-errors', ...search, '--outdir', build, tex], {
    cwd: folder ?? build,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: true,
  });
  const key = (req as { key?: string }).key ?? build;
  let notes = '';
  let diagnostics = '';
  let fetched = 0;
  let last = performance.now();
  fetchingNow.set(key, 0);
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    notes += chunk;
    for (const line of chunk.split('\n')) {
      const files = line.startsWith('note: downloading ') ? 1 : Number(/^note: prefetching (\d+) /.exec(line)?.[1] ?? 0);
      if (files) {
        fetched += files;
        last = performance.now();
        fetchingNow.set(key, fetched);
      }
    }
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => (diagnostics += chunk));
  return new Promise((resolve) => {
    let timedOut = false;
    const timer = setInterval(() => {
      if (performance.now() - last > TIME_LIMIT_MS) {
        timedOut = true;
        process.kill(-child.pid!, 'SIGKILL');
      }
    }, 100);
    child.on('close', (code) => {
      clearInterval(timer);
      fetchingNow.delete(key);
      const seconds = (performance.now() - start) / 1000;
      const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
      const notFetched = (() => {
        if (/couldn't get it from the internet|this bundle isn't cached/.test(diagnostics)) return [];
        const names = [...new Set([...diagnostics.matchAll(/^warning: failure fetching "([^"]+)"/gm)].map((m) => m[1]))];
        return names.length ? names : null;
      })();
      const texErrors = diagnostics.split('\n').some((l) => l.startsWith('warning: errors were issued by the TeX engine') || /^error: .+?:\d+: /.test(l));
      const exit = timedOut ? null : notFetched ? 1 : texErrors ? 12 : code;
      let pdf: string | null = null;
      if (exit === 0) pdf = show(build, stem);
      const kept = diagnostics
        .split('\n')
        .filter((l) => l.startsWith('error: ') || l.startsWith('warning: '))
        .join('\n')
        .slice(0, 60_000);
      const bbl = join(build, `${stem}.bbl`);
      resolve({
        exit,
        timed_out: timedOut,
        log: read(join(build, `${stem}.log`)),
        output: (notes + diagnostics).slice(-4000),
        pdf,
        source: tex,
        seconds,
        bbl: existsSync(bbl) ? read(bbl) : null,
        engine: 'tectonic',
        diagnostics: kept,
        not_fetched: notFetched,
        fetched,
      });
    });
  });
}

// The PDF a run made without errors becomes the one shown, with its SyncTeX
// record beside it, as compile.rs's show does.
function show(build: string, stem: string): string | null {
  if (!existsSync(join(build, `${stem}.pdf`))) return null;
  const pdf = join(build, 'view.pdf');
  copyFileSync(join(build, `${stem}.pdf`), pdf);
  const synctex = join(build, `${stem}.synctex.gz`);
  if (existsSync(synctex)) copyFileSync(synctex, join(build, 'view.synctex.gz'));
  else rmSync(join(build, 'view.synctex.gz'), { force: true });
  return pdf;
}

// ---- latexmk ----

function compileNow(req: Pick<Request, 'name' | 'folder' | 'text' | 'files'>, build: string): Promise<object> {
  const latexmk = find('latexmk');
  if (!latexmk) return Promise.reject(new Error("TeX isn’t installed."));
  mkdirSync(build, { recursive: true });
  const tex = join(build, req.name);
  writeFileSync(tex, req.text);
  writeFiles(build, req.name, req.files);
  const stem = req.name.replace(/\.tex$/, '');
  const printed = join(build, 'latexmk-output.txt');
  const out = openSync(printed, 'w');
  const cwd = req.folder && existsSync(req.folder) && statSync(req.folder).isDirectory() ? req.folder : build;
  const start = performance.now();
  // A build folder from before SyncTeX was turned on has a PDF latexmk
  // thinks up to date: -g makes it run TeX for the record (compile.rs).
  const again = existsSync(join(build, `${stem}.synctex.gz`)) ? [] : ['-g'];
  const child = spawn(latexmk, ['-norc', '-pdf', '-synctex=1', ...again, '-interaction=nonstopmode', '-file-line-error', `-outdir=${build}`, tex], {
    cwd,
    env: { ...process.env, PATH: searchPath().join(delimiter), max_print_line: '10000', error_line: '254', half_error_line: '238' },
    stdio: ['ignore', out, out],
    detached: true, // its own process group, so a stop reaches pdflatex too
  });
  return new Promise((resolve) => {
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      process.kill(-child.pid!, 'SIGKILL');
    }, TIME_LIMIT_MS);
    child.on('exit', (code) => {
      clearTimeout(timer);
      closeSync(out);
      const seconds = (performance.now() - start) / 1000;
      const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
      const exit = timedOut ? null : code;
      let pdf: string | null = null;
      if (exit === 0) pdf = show(build, stem);
      const bbl = join(build, `${stem}.bbl`);
      resolve({ exit, timed_out: timedOut, log: read(join(build, `${stem}.log`)), output: read(printed).slice(-4000), pdf, source: tex, seconds, bbl: existsSync(bbl) ? read(bbl) : null, engine: 'pdflatex', diagnostics: '', not_fetched: null, fetched: 0 });
    });
  });
}

// A circuit's picture, as compile.rs's circuit_picture makes it: compiled in
// a folder of its own, named by the text's hash, and kept.
async function circuitPicture(text: string, choice: string | undefined): Promise<Buffer> {
  const engine = engineFor(choice);
  let h = 0xcbf29ce484222325n;
  for (const b of Buffer.from(engine === 'tectonic' ? `tectonic\n${text}` : text)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
  const build = join(builds, 'circuits', h.toString(16).padStart(16, '0'));
  const tex = join(build, 'circuit.tex');
  const shown = join(build, 'view.pdf');
  if (existsSync(tex) && readFileSync(tex, 'utf8') === text && existsSync(shown)) return readFileSync(shown);
  const done = (await compile({ key: build, name: 'circuit.tex', folder: null, text, choice }, build)) as { pdf: string | null; log: string; timed_out: boolean; not_fetched?: string[] | null };
  if (done.pdf) return readFileSync(done.pdf);
  if (done.not_fetched) throw new Error('QuTeX couldn’t get TeX’s files: it needs the internet the first time.');
  const line = done.log.split('\n').find((l) => l.startsWith('! ') || /\.tex:\d+: /.test(l)) ?? '';
  throw new Error(done.timed_out ? 'TeX took too long to draw the circuit.' : line.replace(/^! /, '').replace(/^.*\.tex:\d+: /, '').trim() || 'TeX stopped without saying why.');
}

async function body(req: IncomingMessage): Promise<string> {
  let s = '';
  for await (const chunk of req) s += chunk;
  return s;
}

async function bytes(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (url.pathname === '/info') return json(res, info(url.searchParams.get('choice')));
    if (url.pathname === '/fetching') return json(res, fetchingNow.get(url.searchParams.get('key') ?? '') ?? 0);
    if (url.pathname === '/tex-test' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
      setTexTest(JSON.parse(await body(req)));
      return json(res, null);
    }
    // Only JSON: a page on another site can't send that without the browser
    // asking first, which this server never allows.
    if (url.pathname === '/compile' && req.method === 'POST' && req.headers['content-type'] === 'application/json')
      return json(res, await compile(JSON.parse(await body(req))));
    if (url.pathname === '/circuit' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
      const { text, choice } = JSON.parse(await body(req)) as { text: string; choice?: string };
      let pdf: Buffer;
      try {
        pdf = await circuitPicture(text, choice);
      } catch (e) {
        res.statusCode = 422;
        return res.end(String(e instanceof Error ? e.message : e));
      }
      res.setHeader('content-type', 'application/pdf');
      return res.end(pdf);
    }
    // Image figures' files (dev-images.ts). Reading answers only images; the
    // two that write take JSON or raw bytes, never a form.
    if (url.pathname === '/image') {
      const q = url.searchParams;
      let image: Buffer;
      try {
        image = readImage(q.get('doc') ?? '', q.get('path') ?? '', JSON.parse(q.get('search') ?? '[]'));
      } catch (e) {
        res.statusCode = 404;
        return res.end(String(e instanceof Error ? e.message : e));
      }
      res.setHeader('content-type', 'application/octet-stream');
      return res.end(image);
    }
    if (url.pathname === '/image-import' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
      const r = JSON.parse(await body(req)) as { doc: string; from: string; stem: string; ext: string };
      return json(res, importImage(r.doc, { file: r.from }, r.stem, r.ext, false));
    }
    if (url.pathname === '/image-save' && req.method === 'POST' && req.headers['content-type'] === 'application/octet-stream') {
      const h = (name: string) => decodeURIComponent(String(req.headers[name] ?? ''));
      return json(res, importImage(h('x-doc'), { bytes: await bytes(req), kind: h('x-kind') }, h('x-stem'), h('x-ext'), h('x-numbered') === 'yes'));
    }
    // The user's Python (dev-python.ts): JSON in, JSON out.
    if (url.pathname.startsWith('/python-') || url.pathname.startsWith('/own-python-') || url.pathname === '/bloch-draw' || url.pathname === '/qiskit-run' || url.pathname === '/free-figure') {
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') throw new Error('Send JSON.');
      const r = JSON.parse(await body(req));
      if (url.pathname === '/python-status') return json(res, await python.status(!!r.again));
      if (url.pathname === '/python-pick') return json(res, await python.pick(r.path));
      if (url.pathname === '/python-forget') return json(res, python.forget() ?? null);
      if (url.pathname === '/python-off') return json(res, python.setOff(!!r.on) ?? null);
      if (url.pathname === '/python-choice') return json(res, python.setChoice(r.choice) ?? null);
      if (url.pathname === '/own-python-download') return json(res, python.ownDownload() ?? null);
      if (url.pathname === '/own-python-stop') return json(res, python.ownStop() ?? null);
      if (url.pathname === '/own-python-remove') return json(res, (await python.ownRemove()) ?? null);
      if (url.pathname === '/own-python-test') return json(res, (await python.ownTest(r)) ?? null);
      if (url.pathname === '/bloch-draw') return json(res, (await python.drawBloch(r.doc, r.figure, r.v)) ?? null);
      if (url.pathname === '/qiskit-run') return json(res, await python.runQiskit(r.code));
      if (url.pathname === '/free-figure') return json(res, python.freeFigure(r.doc, r.stem, r.taken));
    }
    // Git sync (dev-git.ts): the app's own Rust, through a Cargo example.
    if (url.pathname === '/git-got') return json(res, git.progress());
    if (url.pathname === '/git' || url.pathname === '/git-file' || url.pathname === '/git-test') {
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') throw new Error('Send JSON.');
      const r = JSON.parse(await body(req));
      if (url.pathname === '/git') return json(res, await git.call(r));
      if (url.pathname === '/git-file') return json(res, git.file(r));
      return json(res, git.test(r));
    }
    // The .bib beside a document (src/file/bib.ts): read and written on the
    // real disk, as BibTeX reads it there. Only .bib files, by full path.
    if (url.pathname === '/bib') {
      const path = req.method === 'POST' ? null : (url.searchParams.get('path') ?? '');
      if (req.method === 'POST') {
        if (req.headers['content-type'] !== 'application/json') throw new Error('Send JSON.');
        const r = JSON.parse(await body(req)) as { path: string; text: string };
        if (!r.path.startsWith('/') || !r.path.endsWith('.bib')) throw new Error('Only a .bib, by its full path.');
        writeFileSync(r.path, r.text);
        return json(res, null);
      }
      if (!path!.startsWith('/') || !path!.endsWith('.bib')) throw new Error('Only a .bib, by its full path.');
      if (!existsSync(path!)) {
        res.statusCode = 404;
        return res.end('no such file');
      }
      res.setHeader('content-type', 'text/plain; charset=utf-8');
      return res.end(readFileSync(path!, 'utf8'));
    }
    if (url.pathname === '/pdf') {
      const path = url.searchParams.get('path') ?? '';
      if (!path.startsWith(builds + '/') || !path.endsWith('/view.pdf') || dirname(dirname(path)) !== builds) throw new Error('Not a PDF QuTeX made.');
      res.setHeader('content-type', 'application/pdf');
      return res.end(readFileSync(path));
    }
    // A shown PDF's SyncTeX record, gzipped (read_synctex in lib.rs).
    if (url.pathname === '/synctex') {
      const path = url.searchParams.get('pdf') ?? '';
      if (!path.startsWith(builds + '/') || !path.endsWith('/view.pdf') || dirname(dirname(path)) !== builds) throw new Error('Not a PDF QuTeX made.');
      const record = join(dirname(path), 'view.synctex.gz');
      if (!existsSync(record)) throw new Error('This PDF has no SyncTeX record.');
      res.setHeader('content-type', 'application/gzip');
      return res.end(readFileSync(record));
    }
    res.statusCode = 404;
    res.end('no such thing');
  } catch (e) {
    res.statusCode = 500;
    res.end(String(e instanceof Error ? e.message : e));
  }
}

function json(res: ServerResponse, value: unknown) {
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify(value));
}

export function devCompile(): Plugin {
  return {
    name: 'qutex-dev-compile',
    configureServer(server) {
      server.middlewares.use('/__qutex', (req, res) => void handle(req, res));
    },
  };
}
