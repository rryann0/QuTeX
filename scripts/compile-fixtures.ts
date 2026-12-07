// Compiles, with the installed TeX (latexmk -pdf, pdfLaTeX), every .tex the
// round-trip tests write: each sample file saved unchanged, and saved with
// every block written fresh from its data (and, as the app does for a changed
// circuit or histogram, \usepackage{adjustbox} or pgfplots added when one
// needs it, graphicx for an image or a Bloch sphere). Build files go to a temporary folder,
// with a copy of the fixtures' figures/ for the image figures and their .bib
// files for BibTeX.
//
// Then the numbers: every \label pdfLaTeX wrote in the .aux must have the
// number the app shows for it (src/latex/numbering.ts), and every \bibcite
// the label the app shows in a cite chip (the file's thebibliography, or
// BibTeX's .bbl for a .bib).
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
import { counting, numbering } from '../src/latex/numbering.ts';
import { printing } from '../src/latex/references.ts';
import { existsSync } from 'node:fs';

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
for (const bib of readdirSync(fixtures).filter((f) => f.endsWith('.bib'))) cpSync(new URL(bib, fixtures), join(work, bib));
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

// The labels and cites pdfLaTeX wrote: \newlabel{key}{{number}{page}…}
// and \bibcite{key}{label}, one brace taken off a number like {*}.
function auxNumbers(aux: string): { labels: Map<string, string>; cites: Map<string, string> } {
  const unbrace = (s: string) => (/^\{[^{}]*\}$/.test(s) ? s.slice(1, -1) : s);
  const labels = new Map<string, string>();
  for (const m of aux.matchAll(/\\newlabel\{([^{}@]*)\}\{\{((?:[^{}]|\{[^{}]*\})*)\}/g)) labels.set(m[1], unbrace(m[2]));
  const cites = new Map<string, string>();
  for (const m of aux.matchAll(/\\bibcite\{([^{}]*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g)) cites.set(m[1], unbrace(m[2]));
  return { labels, cites };
}

// Where the app's numbers differ from pdfLaTeX's for a file just compiled.
function numberProblems(doc: TexDocument, main: string): string[] {
  const aux = join(work, `${main}.aux`);
  if (!existsSync(aux)) return [];
  const tex = auxNumbers(readFileSync(aux, 'utf8'));
  const ours = numbering(doc.blocks, counting(doc.preamble)).labels;
  const problems: string[] = [];
  compared.labels += tex.labels.size;
  compared.cites += tex.cites.size;
  for (const [key, n] of tex.labels) if (ours.get(key) !== n) problems.push(`\\ref{${key}}: pdfLaTeX ${n}, QuTeX ${ours.get(key) ?? '??'}`);
  const refs = doc.blocks.find((b) => b.kind === 'references') ?? null;
  const bbl = join(work, `${main}.bbl`);
  const printed = refs && printing(refs, existsSync(bbl) ? readFileSync(bbl, 'utf8') : null);
  for (const [key, n] of tex.cites) if (printed?.labels.get(key) !== n) problems.push(`\\cite{${key}}: pdfLaTeX ${n}, QuTeX ${printed?.labels.get(key) ?? 'its key'}`);
  return problems;
}

let passed = 0;
const compared = { labels: 0, cites: 0 };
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
      const problems = numberProblems(doc, main);
      if (problems.length) {
        failed.push(`${name} (numbers)`);
        for (const p of problems) console.log(`FAIL  ${name}.tex: ${p}`);
      }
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
console.log(`numbers compared with pdfLaTeX's .aux: ${compared.labels} labels and ${compared.cites} cites`);
process.exitCode = failed.length ? 1 : 0;
