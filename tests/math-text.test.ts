// What the math views do to LaTeX typed in MathLive.

import { describe, expect, it } from 'vitest';
import { needsAlign, tidyLatex, unwrapAlign, wrapAlign } from '../src/editor/mathText.ts';

describe('tidyLatex', () => {
  it('drops braces around one letter or digit after ^ and _', () => {
    expect(tidyLatex('x^{n}+a_{i}')).toBe('x^n+a_i');
    expect(tidyLatex('\\sum_{k}^{N}')).toBe('\\sum_k^N');
  });
  it('keeps braces around more than one character or a command', () => {
    expect(tidyLatex('x^{10}+a_{ij}')).toBe('x^{10}+a_{ij}');
    expect(tidyLatex('e^{\\pi}')).toBe('e^{\\pi}');
    expect(tidyLatex('\\frac{a}{b}')).toBe('\\frac{a}{b}');
  });
});

describe('needsAlign', () => {
  it('sees rows and columns outside braces and environments', () => {
    expect(needsAlign('a &= b \\\\ c &= d')).toBe(true);
    expect(needsAlign('a &= b')).toBe(true);
    expect(needsAlign('a = b')).toBe(false);
  });
  it('ignores those inside a matrix or braces', () => {
    expect(needsAlign('\\begin{pmatrix} 1 & 0 \\\\ 0 & 1 \\end{pmatrix}')).toBe(false);
    expect(needsAlign('\\text{a \\& b}')).toBe(false);
    expect(needsAlign('\\{ x \\}')).toBe(false);
  });
});

describe('aligned rows', () => {
  it('come back from MathLive one row per line', () => {
    const latex = 'a &= b \\\\\nc &= d';
    expect(unwrapAlign(wrapAlign(latex))).toBe(latex);
    expect(unwrapAlign('\\begin{aligned}a&=b\\\\ c&=d\\end{aligned}')).toBe('a&=b\\\\\nc&=d');
  });
});
