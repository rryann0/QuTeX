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
    ['display math', '$$x$$'],
    ['an unclosed $', 'a $x'],
    ['a bare special character', 'a & b'],
    ['a blank line', 'a\n\nb'],
    ['a comment inside math', '$x % y\n$'],
    ['an environment', 'a \\begin{x}b\\end{x}'],
    ['a paragraph break by name', 'a \\par b'],
    ['a definition', '\\newcommand{\\x}{y} a'],
    ['an open group', 'a {\\bf b'],
  ])('refuses %s', (_name, src) => {
    expect(parseInline(src)).toBeNull();
  });
});

describe('pieces of LaTeX in text', () => {
  const tex = (latex: string, ...marks: ('bold' | 'italic' | 'emph')[]): Inline => ({ type: 'tex', latex, marks });

  it.each<[string, Inline[]]>([
    ['a \\footnote{An \\emph{x}.} b', [text('a '), { type: 'footnote', content: [text('An '), text('x', 'emph'), text('.')], marks: [] }, text(' b')]],
    ['of \\SI[a=b]{5}{\\micro\\second}.', [text('of '), tex('\\SI[a=b]{5}{\\micro\\second}'), text('.')]],
    ['\\LaTeX{} and \\foo bar', [tex('\\LaTeX{}'), text(' and '), tex('\\foo '), text('bar')]],
    ['e.g.\\ this \\\\ b', [text('e.g.'), tex('\\ '), text('this '), tex('\\\\ '), text('b')]],
    ['\\emph{a \\emph{b}}', [text('a ', 'emph'), tex('\\emph{b}', 'emph')]],
    ['{\\bf (a)} one', [tex('{\\bf (a)}'), text(' one')]],
    ['\\label{sec:a}See it.', [tex('\\label{sec:a}'), text('See it.')]],
  ])('keeps %s as text around its pieces, and writes it the same', (src, nodes) => {
    expect(parseInline(src)).toEqual(nodes);
    expect(writeInline(nodes)).toBe(src);
  });

  it('keeps a comment with its line’s end, and the text after it out of it', () => {
    const nodes = parseInline('one % a note\n  two')!;
    expect(nodes).toEqual([text('one '), tex('% a note\n'), text('two')]);
    expect(writeInline(nodes)).toBe('one % a note\ntwo');
    expect(writeInline(nodes, '\r\n')).toBe('one % a note\r\ntwo');
  });

  it('reads accents, thin spaces and soft hyphens as their characters', () => {
    expect(parseInline('Schr\\"{o}dinger, Erd\\H{o}s, \\\'Eva, \\v Cech, na\\"{\\i}ve, \\ss{} \\o re')).toEqual([text('Schrödinger, Erdős, Éva, Čech, naïve, ß øre')]);
    expect(parseInline('5\\,nm co\\-herent {grouped} text')).toEqual([text('5\u2009nm co\u00adherent grouped text')]);
    expect(writeInline([text('5\u2009nm co\u00adherent')])).toBe('5\\,nm co\\-herent');
  });

  it('keeps a piece apart from what is typed after it', () => {
    expect(writeInline([tex('\\foo'), text('bar')])).toBe('\\foo bar');
    expect(writeInline([tex('\\foo'), text(' bar')])).toBe('\\foo{} bar');
    expect(writeInline([tex('\\SI{5}{\\m}'), text('[a]')])).toBe('\\SI{5}{\\m}{}[a]');
    // TeX skips the spaces after a forced one, at a line's end too.
    expect(parseInline('et al.\\ \n [a]')).toEqual([text('et al.'), tex('\\ '), text('[a]')]);
    expect(writeInline([tex('\\ '), text('a')])).toBe('\\ a');
  });

  it('keeps every argument a command may have, past spaces and a comment too', () => {
    for (const latex of ['\\SI{5} {\\m} x', '\\foo [opt]{x} y', '\\foo{a}%\n{b c}', '\\foo\\bar {b c}', '\\S{atom} x', '\\\\ [2pt] x', '\\noindent * x']) expect(writeInline(parseInline(latex)!)).toBe(latex);
    expect(parseInline('\\vspace {1cm}')).toEqual([tex('\\vspace {1cm}')]);
    // A bracket typed after a piece stays text when the file is read again.
    const typed = [tex('\\foo{a}'), text('[0, 1) and [b]')];
    expect(parseInline(writeInline(typed))).toEqual(typed);
    expect(writeInline([tex('\\\\'), text(' [a]')])).toBe('\\\\{} [a]');
  });

  it('leaves a name the file defines itself to the file', () => {
    const body = (pre: string) => readDocument(`\\documentclass{article}\n${pre}\n\\begin{document}\nA \\v{E} and \\P.\n\\end{document}\n`).blocks[0];
    expect(body('% \\def\\v{}')).toMatchObject({ content: [text('A Ě and ¶.')] });
    expect(body('\\newcommand{\\x}{} \\renewcommand{\\v}[1]{\\mathbf{#1}}\\def\\P{P}')).toMatchObject({ content: [text('A '), tex('\\v{E}'), text(' and '), tex('\\P'), text('.')] });
  });

  it('refuses them all in a table’s cell, which is kept whole', () => {
    for (const src of ['\\footnote{x}', 'a % b', '{x}', '\\"o']) expect(parseInline(src, 'strict'), src).toBeNull();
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

  it('reads sizes only in title fields', () => {
    expect(parseInline('\\small A')).toEqual([{ type: 'tex', latex: '\\small ', marks: [] }, text('A')]);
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

describe('letters in a file of another encoding', () => {
  // pdfLaTeX printed a typed ö as Ã˝u in a paper with \\UseRawInputEncoding.
  const edited = (preamble: string | null) => {
    const doc = readDocument(preamble === null ? 'Schr\\"{o}dinger.\n' : `\\documentclass{article}\n${preamble}\n\\begin{document}\nSchr\\"{o}dinger.\n\\end{document}\n`);
    const p = doc.blocks[0];
    if (p.kind !== 'paragraph') throw new Error();
    p.source = undefined;
    p.content = [text('Schrödinger, Pinós, naïve, Čech, Łódź, ß § … '), { type: 'ref', command: 'ref', key: 'sec:é', marks: [] }];
    return writeDocument(doc);
  };
  const commands = `Schr\\"{o}dinger, Pin\\'{o}s, na\\"{\\i}ve, \\v{C}ech, \\L{}\\'{o}d\\'{z}, \\ss{} \\S{} \\ldots{} \\ref{sec:é}`;

  it('writes them as commands there, and in a chapter’s own file', () => {
    for (const p of ['\\UseRawInputEncoding', '\\usepackage[latin1]{inputenc}', null]) expect(edited(p), String(p)).toContain(commands);
  });

  it('writes them as typed in UTF-8', () => {
    for (const p of ['', '\\usepackage[utf8]{inputenc}', '%\\UseRawInputEncoding']) expect(edited(p), p).toContain('Schrödinger, Pinós');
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

it('reads \\P and \\S as signs, but as the complexity package’s classes where it is loaded', () => {
  const first = (pre: string) => {
    const b = readDocument(`\\documentclass{article}\n${pre}\n\\begin{document}\n\nIn \\P now.\n\n\\end{document}\n`).blocks[0];
    return b.kind === 'paragraph' ? b.content.map((n) => (n.type === 'text' ? n.text : n.type)) : b.kind;
  };
  expect(first('')).toEqual(['In ¶now.']);
  expect(first('\\usepackage{complexity}')).toEqual(['In ', 'tex', 'now.']);
  expect(first('\\usepackage[disableredefinitions]{complexity}')).toEqual(['In ¶now.']);
});

it('writes an accent before a quote without a {}, and two quotes after a line break with one', () => {
  for (const text of ["x \\``a\\'' y", "x \\\\`{}`a"]) expect(writeInline(parseInline(text)!)).toBe(text);
});
