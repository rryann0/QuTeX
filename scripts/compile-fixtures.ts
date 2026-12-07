// Compiles, with the installed TeX (latexmk -pdf, pdfLaTeX), every .tex the
// round-trip tests write: each sample file saved unchanged, and saved with
// every block written fresh from its data (and, as the app does for a changed
// circuit or histogram, \usepackage{adjustbox} or pgfplots added when one
// needs it, graphicx for an image or a Bloch sphere). Build files go to a temporary folder,
// with a copy of the fixtures' figures/ for the image figures.
//
//   node scripts/compile-fixtures.ts

import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TexDocument } from '../src/latex/model.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { CIRCUIT_PACKAGES } from '../src/latex/circuit.ts';
import { HISTOGRAM_PACKAGES } from '../src/latex/histogram.ts';
import { IMAGE_PACKAGES } from '../src/latex/image.ts';
import { BLOCH_PACKAGES } from '../src/latex/bloch.ts';
import { addPackages, provides } from '../src/latex/preamble.ts';

// Files that are meant not to compile on their own, and why.
const SKIP: Record<string, string> = {
  'broken.tex': "LaTeX errors on purpose, to test that the reader keeps every byte",
  'errors.tex': 'LaTeX errors on purpose, to test that errors go on their blocks (tests/compile.test.ts)',
  'empty-body.tex': 'an empty body gives no pages, so there is no PDF to make',
};
// Fragments (no \begin{document}) compile through a wrapper that \input's them.
const WRAPPER = '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{braket}\n\\begin{document}\n\\input{%s}\n\\end{document}\n';

const latexmk = '/Library/TeX/texbin/latexmk';
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'qutex-compile-'));
cpSync(new URL('figures/', fixtures), join(work, 'figures'), { recursive: true });
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const allEdited = (doc: TexDocument): TexDocument => {
  const { preamble } = doc;
  const needs = [
    ...(doc.blocks.some((b) => b.kind === 'circuit') ? CIRCUIT_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'histogram') ? HISTOGRAM_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'image') ? IMAGE_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'bloch') ? BLOCH_PACKAGES : []),
  ];
  return {
    ...doc,
    preamble: preamble === null ? null : addPackages(preamble, needs.filter((p) => !provides(preamble, p))),
    blocks: doc.blocks.map((b) => ({ ...b, source: undefined, sourceBefore: undefined })),
  };
};

let passed = 0;
const failed: string[] = [];
for (const file of readdirSync(fixtures).filter((f) => f.endsWith('.tex')).sort()) {
  if (file in SKIP) {
    console.log(`skip  ${file}: ${SKIP[file]}`);
    continue;
  }
  const doc = readDocument(decoder.decode(readFileSync(new URL(file, fixtures))));
  const base = file.replace(/\.tex$/, '');
  for (const [kind, text] of [
    ['unchanged', writeDocument(doc)],
    ['fresh', writeDocument(allEdited(doc))],
  ] as const) {
    const name = `${base}-${kind}`;
    writeFileSync(join(work, `${name}.tex`), text);
    let main = name;
    if (doc.preamble === null) {
      main = `${name}-wrapped`;
      writeFileSync(join(work, `${main}.tex`), WRAPPER.replace('%s', name));
    }
    const started = performance.now();
    try {
      execFileSync(latexmk, ['-pdf', '-interaction=nonstopmode', '-halt-on-error', `${main}.tex`], {
        cwd: work,
        stdio: 'pipe',
        env: { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` },
      });
      passed++;
      console.log(`ok    ${name}.tex (${((performance.now() - started) / 1000).toFixed(1)} s)`);
    } catch {
      failed.push(name);
      console.log(`FAIL  ${name}.tex: see ${join(work, `${main}.log`)}`);
    }
  }
}
// The build folder goes when everything compiled; it stays for its logs
// when something failed.
if (!failed.length) rmSync(work, { recursive: true, force: true });
console.log(
  `\ncompiled: ${passed}, failed: ${failed.length}, skipped: ${Object.keys(SKIP).length} files${failed.length ? ` (logs in ${work})` : ''}`,
);
process.exitCode = failed.length ? 1 : 0;
