// The numbers shown before compiling must be the ones LaTeX prints.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alignRows, counting, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';

const doc = (f: string) => readDocument(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

describe('numbering', () => {
  it('shows no section number where titlesec prints none, but \\ref keeps it', () => {
    const text = '\\documentclass{article}\n\\usepackage{titlesec}\n\\titleformat{\\section}{\\scshape}{}{0em}{}[\\titlerule]\n\\begin{document}\n\\section{A}\n\\subsection{B}\\label{sec:b}\n\\end{document}\n';
    const d = readDocument(text);
    const n = numbering(d.blocks, counting(d.preamble));
    expect([...n.heading.values()]).toEqual(['1.1']);
    expect(n.labels.get('sec:b')).toBe('1.1');
  });

  it('numbers sections, equations and figures as LaTeX does', () => {
    const d = doc('grover-sample.tex');
    const n = numbering(d.blocks);
    expect([...n.heading.values()]).toEqual(['1', '2']);
    expect(n.labels.get('eq:uniform')).toBe('1');
    expect(n.labels.get('eq:diffusion')).toBe('2');
    expect(n.labels.get('fig:grover-2q')).toBe('1'); // in the raw circuit block
  });

  it('numbers align rows, skipping \\nonumber, and labels after headings', () => {
    const d = doc('hand-written.tex');
    const n = numbering(d.blocks);
    const align = d.blocks.find((b) => b.kind === 'equation' && b.env === 'align')!;
    expect(n.equation.get(align.id)).toEqual(['1', null, '2']);
    expect(n.labels.get('eq:xy')).toBe('1');
    expect(n.labels.get('eq:zx')).toBe('2');
    expect(n.labels.get('sec:defs')).toBe('1'); // \label on the line after \section
    expect(n.labels.get('eq:hadamard')).toBe('3');
    expect(n.labels.get('tab:pauli')).toBe('1');
    expect([...n.heading.values()]).toEqual(['1', '1.1', '2']);
  });

  it('numbers a float at its caption and gives labels outside it the number from before it, as pdfLaTeX did', () => {
    // pdfLaTeX's .aux for this file (2026-12-06): a=2, b=1, c=2, d=2, e=1.
    const d = readDocument(
      [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\section{A}',
        '\\section{B}',
        '\\begin{figure}',
        '\\label{a}',
        '\\caption{x}',
        '\\label{b}',
        '\\end{figure}',
        'Text.\\label{c}',
        '\\begin{figure}',
        '\\label{d}',
        '\\end{figure}',
        '\\begin{table}',
        '\\caption{t}\\label{e}',
        '\\end{table}',
        '\\end{document}',
        '',
      ].join('\n'),
    );
    const n = numbering(d.blocks);
    expect(Object.fromEntries(n.labels)).toEqual({ a: '2', b: '1', c: '2', d: '2', e: '1' });
  });

  it('splits align rows only at \\\\ outside matrices', () => {
    expect(alignRows('A &= \\begin{pmatrix} 1 \\\\ 2 \\end{pmatrix} \\\\ B &= 0')).toHaveLength(2);
    expect(alignRows('a \\\\ b \\\\')).toHaveLength(2);
  });
});
