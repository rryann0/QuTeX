// The numbers shown before compiling must be the ones LaTeX prints.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { alignRows, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';

const doc = (f: string) => readDocument(readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8'));

describe('numbering', () => {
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

  it('splits align rows only at \\\\ outside matrices', () => {
    expect(alignRows('A &= \\begin{pmatrix} 1 \\\\ 2 \\end{pmatrix} \\\\ B &= 0')).toHaveLength(2);
    expect(alignRows('a \\\\ b \\\\')).toHaveLength(2);
  });
});
