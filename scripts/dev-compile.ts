// For the checks in scripts/, which run the page in a plain browser: the Vite
// server compiles with latexmk the way the app's back end does
// (src-tauri/src/compile.rs: the same command, settings and build folders,
// here in node_modules/.cache/). The page reaches it through
// devBuilder (src/compile/backend.ts). Never part of the app.

import { execFileSync, spawn } from 'node:child_process';
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { importImage, readImage } from './dev-images.ts';
import * as python from './dev-python.ts';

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

function info() {
  const pdflatex = find('pdflatex');
  let distribution: string | null = null;
  if (pdflatex) {
    const first = execFileSync(pdflatex, ['--version'], { encoding: 'utf8' }).split('\n')[0];
    const m = /\(([^()]*)\)\s*$/.exec(first);
    distribution = m ? m[1].trim() : null;
  }
  return { found: !!pdflatex && !!find('latexmk'), distribution };
}

// Compiles in one build folder take turns, as in the app.
const turns = new Map<string, Promise<unknown>>();

function compile(req: { key: string; name: string; folder: string | null; text: string }, build = buildDir(req.key, req.name)): Promise<object> {
  const turn = (turns.get(build) ?? Promise.resolve()).then(() => compileNow(req, build));
  turns.set(build, turn.catch(() => {}));
  return turn;
}

function compileNow(req: { name: string; folder: string | null; text: string }, build: string): Promise<object> {
  const latexmk = find('latexmk');
  if (!latexmk) return Promise.reject(new Error("TeX isn't installed."));
  mkdirSync(build, { recursive: true });
  const tex = join(build, req.name);
  writeFileSync(tex, req.text);
  const stem = req.name.replace(/\.tex$/, '');
  const printed = join(build, 'latexmk-output.txt');
  const out = openSync(printed, 'w');
  const cwd = req.folder && existsSync(req.folder) && statSync(req.folder).isDirectory() ? req.folder : build;
  const start = performance.now();
  const child = spawn(latexmk, ['-norc', '-pdf', '-interaction=nonstopmode', '-file-line-error', `-outdir=${build}`, tex], {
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
      if (exit === 0 && existsSync(join(build, `${stem}.pdf`))) {
        pdf = join(build, 'view.pdf');
        copyFileSync(join(build, `${stem}.pdf`), pdf);
      }
      const bbl = join(build, `${stem}.bbl`);
      resolve({ exit, timed_out: timedOut, log: read(join(build, `${stem}.log`)), output: read(printed).slice(-4000), pdf, source: tex, seconds, bbl: existsSync(bbl) ? read(bbl) : null });
    });
  });
}

// A circuit's picture, as compile.rs's circuit_picture makes it: compiled in
// a folder of its own, named by the text's hash, and kept.
async function circuitPicture(text: string): Promise<Buffer> {
  let h = 0xcbf29ce484222325n;
  for (const b of Buffer.from(text)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
  const build = join(builds, 'circuits', h.toString(16).padStart(16, '0'));
  const tex = join(build, 'circuit.tex');
  const shown = join(build, 'view.pdf');
  if (existsSync(tex) && readFileSync(tex, 'utf8') === text && existsSync(shown)) return readFileSync(shown);
  const done = (await compile({ key: build, name: 'circuit.tex', folder: null, text }, build)) as { pdf: string | null; log: string; timed_out: boolean };
  if (done.pdf) return readFileSync(done.pdf);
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
    if (url.pathname === '/info') return json(res, info());
    // Only JSON: a page on another site can't send that without the browser
    // asking first, which this server never allows.
    if (url.pathname === '/compile' && req.method === 'POST' && req.headers['content-type'] === 'application/json')
      return json(res, await compile(JSON.parse(await body(req))));
    if (url.pathname === '/circuit' && req.method === 'POST' && req.headers['content-type'] === 'application/json') {
      const { text } = JSON.parse(await body(req)) as { text: string };
      let pdf: Buffer;
      try {
        pdf = await circuitPicture(text);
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
    if (url.pathname.startsWith('/python-') || url.pathname === '/bloch-draw' || url.pathname === '/qiskit-run' || url.pathname === '/free-figure') {
      if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') throw new Error('Send JSON.');
      const r = JSON.parse(await body(req));
      if (url.pathname === '/python-status') return json(res, await python.status(!!r.again));
      if (url.pathname === '/python-pick') return json(res, await python.pick(r.path));
      if (url.pathname === '/python-forget') return json(res, python.forget() ?? null);
      if (url.pathname === '/python-off') return json(res, python.setOff(!!r.on) ?? null);
      if (url.pathname === '/bloch-draw') return json(res, (await python.drawBloch(r.doc, r.figure, r.v)) ?? null);
      if (url.pathname === '/qiskit-run') return json(res, await python.runQiskit(r.code));
      if (url.pathname === '/free-figure') return json(res, python.freeFigure(r.doc, r.stem, r.taken));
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
