// Compiles the templates (Paper, Homework, arXiv, IEEE and APS) with the installed TeX (latexmk
// -pdf, pdfLaTeX) into the PDFs the home screen's tiles show
// (src/assets/templates/). Build files go to a temporary folder, deleted
// unless something failed. Run it after changing a template:
//
//   node scripts/templates.ts
//
// Where a template prints \today, its tile says "Today's date".

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const latexmk = '/Library/TeX/texbin/latexmk';
const out = fileURLToPath(new URL('../src/assets/templates/', import.meta.url));
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'qutex-templates-'));
let failed = false;
for (const name of ['paper', 'homework', 'arxiv', 'ieee', 'aps']) {
  writeFileSync(join(work, `${name}.tex`), readFileSync(new URL(`../tests/fixtures/template-${name}.tex`, import.meta.url), 'utf8').replace('\\begin{document}', "\\def\\today{Today's date}\n\\begin{document}"));
  try {
    execFileSync(latexmk, ['-norc', '-pdf', '-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
      cwd: work,
      stdio: 'pipe',
      env: { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` },
    });
    copyFileSync(join(work, `${name}.pdf`), join(out, `${name}.pdf`));
    console.log(`wrote ${join(out, `${name}.pdf`)}`);
  } catch {
    failed = true;
    console.log(`FAIL  ${name}.tex: see ${join(work, `${name}.log`)}`);
  }
}
if (!failed) rmSync(work, { recursive: true, force: true });
process.exitCode = failed ? 1 : 0;
