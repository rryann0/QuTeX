// Typesets the pieces of QuTeX's logo and app icon with TeX, so every letter
// is TeX's own output: the wordmark (Qu followed by the \TeX logo, whose E is
// lowered) and the kets the icon is built from. Each piece is a `standalone`
// page in Latin Modern, run through latex and dvisvgm into an SVG whose glyphs
// are plain paths (Blender's SVG import reads those).
//
//   node scripts/brand/typeset.ts <out folder>

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export const PIECES: Record<string, string> = {
  'wordmark-roman': 'Qu\\TeX',
  'wordmark-bold': '\\bfseries Qu\\TeX',
  'wordmark-sans': '\\sffamily Qu\\TeX',
  'ket-q-italic': '$\\ket{Q}$',
  'ket-q-upright': '$\\ket{\\mathrm{Q}}$',
  'ket-psi': '$\\ket{\\psi}$',
  // Heavier versions for small sizes: bold math, and TeX's 5 pt design
  // (scriptscript size), whose thin strokes are drawn thicker.
  'ket-q-bold': '{\\boldmath$\\ket{Q}$}',
  'ket-q-5pt': '$\\scriptscriptstyle\\ket{Q}$',
  'ket-q-bold-5pt': '{\\boldmath$\\scriptscriptstyle\\ket{Q}$}',
  'ket-psi-5pt': '$\\scriptscriptstyle\\ket{\\psi}$',
};

const TEX_BIN = '/Library/TeX/texbin';

function texFile(body: string): string {
  return [
    '\\documentclass[border=0pt]{standalone}',
    '\\usepackage[T1]{fontenc}',
    '\\usepackage{lmodern}',
    '\\usepackage{braket}',
    '\\begin{document}',
    body,
    '\\end{document}',
    '',
  ].join('\n');
}

const out = resolve(process.argv[2] ?? 'screens/brand-round-1/svg');
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'qutex-brand-'));
for (const [name, body] of Object.entries(PIECES)) {
  writeFileSync(join(work, `${name}.tex`), texFile(body));
  execFileSync(join(TEX_BIN, 'latex'), ['-interaction=nonstopmode', '-halt-on-error', `${name}.tex`], {
    cwd: work,
    stdio: 'pipe',
  });
  execFileSync(join(TEX_BIN, 'dvisvgm'), ['--no-fonts=1', '--exact-bbox', '--precision=4', '--output=%f.svg', `${name}.dvi`], {
    cwd: work,
    stdio: 'pipe',
  });
  copyFileSync(join(work, `${name}.svg`), join(out, `${name}.svg`));
  console.log(`${name}.svg`);
}
// TeX's files go once every piece is made (a failure above leaves them).
rmSync(work, { recursive: true, force: true });
console.log(`into ${out}`);
