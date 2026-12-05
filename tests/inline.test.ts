// Inline markup: what a paragraph may hold (docs/SPEC.md), how it reads into
// text, math and references, and how it is written back.

import { describe, expect, it } from 'vitest';
import type { Inline } from '../src/latex/model.ts';
import { parseInline, parseTitleField, writeInline } from '../src/latex/inline.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';

const text = (t: string, ...marks: ('bold' | 'italic' | 'emph')[]): Inline => ({ type: 'text', text: t, marks });

describe('reading inline markup', () => {
  it('reads text, styles, math and references', () => {
    expect(parseInline('A \\textbf{bold \\emph{and}} $x^2$ see~\\ref{fig:a}.')).toEqual([
      text('A '),
      text('bold ', 'bold'),
      text('and', 'bold', 'emph'),
      text(' '),
      { type: 'math', latex: 'x^2', delim: 'dollar', marks: [] },
      text(' see\u00a0'),
      { type: 'ref', command: 'ref', key: 'fig:a', marks: [] },
      text('.'),
    ]);
  });

  it('turns hard-wrapped lines into one line of text', () => {
    expect(parseInline('  one\n   two\r\n\tthree  ')).toEqual([text('one two three')]);
    expect(parseInline('$a +\n  b$')).toEqual([{ type: 'math', latex: 'a + b', delim: 'dollar', marks: [] }]);
  });

  it('reads escapes, dashes and quotes as the characters they print', () => {
    expect(parseInline('50\\% \\& \\_ \\# \\$ \\{\\}')).toEqual([text('50% & _ # $ {}')]);
    expect(parseInline('\\textasciitilde{} \\textasciicircum{} \\textbackslash{}')).toEqual([text('~ ^ \\')]);
    expect(parseInline('\\textless{} \\textgreater{} \\textbar{}')).toEqual([text('< > |')]);
    expect(parseInline("3--5, a---b, ``q'' it's `x'")).toEqual([text('3–5, a—b, “q” it’s ‘x’')]);
    expect(parseInline('-{}-')).toEqual([text('--')]);
  });

  it('reads \\(…\\), \\eqref and \\cite', () => {
    expect(parseInline('\\(a\\) \\eqref{eq:1} \\cite{a, b}')).toEqual([
      { type: 'math', latex: 'a', delim: 'paren', marks: [] },
      text(' '),
      { type: 'ref', command: 'eqref', key: 'eq:1', marks: [] },
      text(' '),
      { type: 'ref', command: 'cite', key: 'a, b', marks: [] },
    ]);
  });

  it.each([
    ['a comment', 'text % note'],
    ['display math', '$$x$$'],
    ['an unclosed $', 'a $x'],
    ['a line break', 'a \\\\ b'],
    ['a control space', 'e.g.\\ this'],
    ['an unknown command', '\\footnote{x}'],
    ['an optional argument', '\\cite[p.~3]{a}'],
    ['\\ket outside math', '\\ket{0}'],
    ['a bare group', '{x}'],
    ['a bare special character', 'a & b'],
    ['a blank line', 'a\n\nb'],
    ['a comment inside math', '$x % y\n$'],
    ['a style inside the same style', '\\emph{a \\emph{b}}'],
    ['typewriter type outside a title', '\\texttt{x}'],
  ])('refuses %s', (_name, src) => {
    expect(parseInline(src)).toBeNull();
  });
});

describe('reading a title field', () => {
  it('reads typewriter type, line breaks and \\thanks, and leaves out \\vspace', () => {
    expect(parseTitleField('\\vspace{-1em}\\textbf{A title}')).toEqual([text('A title', 'bold')]);
    expect(parseTitleField('A. Author\\thanks{School; \\texttt{a@b.c}}')).toEqual([text('A. Author'), { type: 'thanks' }]);
    expect(parseTitleField('One \\\\[2pt] \\texttt{two}')).toEqual([
      text('One '),
      { type: 'break' },
      { type: 'text', text: 'two', marks: ['typewriter'] },
    ]);
  });

  it('reads sizes, to the end of their group', () => {
    const sized = (t: string, ...marks: string[]) => ({ type: 'text', text: t, marks });
    expect(parseTitleField('\\vspace{-1ex}\\small Spring 2026')).toEqual([sized('Spring 2026', 'small')]);
    expect(parseTitleField('A {\\large B} C')).toEqual([sized('A '), sized('B', 'large'), sized(' C')]);
    expect(parseTitleField('\\Large A \\normalsize B')).toEqual([sized('A ', 'Large'), sized('B')]);
    expect(parseTitleField('\\small\\textbf{x} y')).toEqual([sized('x', 'small', 'bold'), sized(' y', 'small')]);
    expect(parseTitleField('\\small $x$')).toEqual([{ type: 'math', latex: 'x', delim: 'dollar', marks: ['small'] }]);
  });

  it('refuses anything else', () => {
    expect(parseTitleField('A \\and B')).toBeNull();
    expect(parseTitleField('{\\bfseries A}')).toBeNull();
    expect(parseTitleField('{A')).toBeNull();
  });

  it('reads sizes and braces only in title fields', () => {
    expect(parseInline('\\small A')).toBeNull();
    expect(parseInline('{A}')).toBeNull();
  });
});

describe('writing inline markup', () => {
  it('escapes what LaTeX treats specially', () => {
    expect(writeInline([text('50% & _ # $ { } ~ ^ \\')])).toBe(
      '50\\% \\& \\_ \\# \\$ \\{ \\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{}',
    );
  });

  it('writes < > | so that pdfLaTeX’s default fonts print them', () => {
    expect(writeInline([text('a < b > c | d')])).toBe('a \\textless{} b \\textgreater{} c \\textbar{} d');
  });

  it('writes dashes, quotes and no-break spaces as LaTeX', () => {
    expect(writeInline([text('3–5 a—b “q” ‘s’ it’s Figure\u00a0')])).toBe("3--5 a---b ``q'' `s' it's Figure~");
  });

  it('keeps characters apart that TeX would join', () => {
    expect(writeInline([text('--')])).toBe('-{}-');
    expect(writeInline([text('-–')])).toBe('-{}--');
    expect(writeInline([text('’”')])).toBe("'{}''");
    expect(writeInline([text('’’')])).toBe("'{}'");
  });

  it('nests styles the way they were read', () => {
    const src = '\\textbf{a \\emph{b} c}\\emph{\\textbf{d}}e';
    expect(writeInline(parseInline(src)!)).toBe(src);
  });

  it('reads back what it writes', () => {
    const nodes: Inline[] = [
      text('All of \\ { } % & # _ $ ~ ^ < > | and – — “ ” ‘ ’ and\u00a0'),
      { type: 'math', latex: '\\frac{1}{2}', delim: 'dollar', marks: ['italic'] },
      text(' -- '),
      { type: 'ref', command: 'eqref', key: 'eq:x', marks: [] },
    ];
    expect(parseInline(writeInline(nodes))).toEqual(nodes);
  });
});

describe('writing a new document', () => {
  it('writes the blocks of docs/SPEC.md', () => {
    const doc = readDocument('\\begin{document}\n\n\\end{document}\n');
    doc.blocks = [
      { id: 'a', before: 'paragraph', kind: 'heading', level: 2, numbered: false, content: [text('A note')] },
      { id: 'b', before: 'paragraph', kind: 'paragraph', content: [text('Start from')] },
      { id: 'c', before: 'join', kind: 'equation', env: 'equation', numbered: true, latex: 'x = 1.', label: 'eq:x' },
      {
        id: 'd',
        before: 'join',
        kind: 'list',
        list: { style: 'lettered', items: [{ content: [text('One.')] }, { content: [text('Two.')] }] },
      },
    ];
    expect(writeDocument(doc)).toBe(
      [
        '\\begin{document}',
        '',
        '\\subsection*{A note}',
        '',
        'Start from',
        '\\begin{equation}',
        '  x = 1.',
        '  \\label{eq:x}',
        '\\end{equation}',
        '\\begin{enumerate}[label=(\\alph*)]',
        '  \\item One.',
        '  \\item Two.',
        '\\end{enumerate}',
        '',
        '\\end{document}',
        '',
      ].join('\n'),
    );
  });

  it('uses the file’s own line breaks for new text', () => {
    const doc = readDocument('\\begin{document}\r\n\r\n\\end{document}\r\n');
    doc.blocks = [{ id: 'a', before: 'paragraph', kind: 'equation', env: 'align', numbered: false, latex: 'a &= b \\\\\nc &= d' }];
    expect(writeDocument(doc)).toBe(
      '\\begin{document}\r\n\r\n\\begin{align*}\r\n  a &= b \\\\\r\n  c &= d\r\n\\end{align*}\r\n\r\n\\end{document}\r\n',
    );
    expect(blockLatex(doc.blocks[0])).toContain('\n  c &= d');
  });
});
