// Footnotes (docs/SPEC.md, "Footnotes"): read and written, and numbered as
// LaTeX prints them. The fixtures' numbers are checked against their PDFs
// by scripts/compile-fixtures.ts; tests/editor-convert.test.ts takes them
// through the editor and back.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { footnotesOf } from '../src/latex/footnotes.ts';
import { parseInline, writeInline } from '../src/latex/inline.ts';
import type { Inline } from '../src/latex/model.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';
import type { Block } from '../src/latex/model.ts';
import { writeDocument } from '../src/latex/write.ts';

const paper = (body: string, cls = '\\documentclass{article}') => readDocument(`${cls}\n\\begin{document}\n\n${body}\n\n\\end{document}\n`);
const numbers = (body: string, cls?: string) => {
  const d = paper(body, cls);
  return numbering(d.blocks, counting(d.preamble));
};
const footnote = (nodes: Inline[] | null) => nodes?.find((n) => n.type === 'footnote');

describe('a footnote in the text', () => {
  it.each([
    'a\\footnote{One \\emph{word}, $x$ and \\cite{k}.} b',
    'a\\footnote{\\label{fn:a}Text % a comment\non two lines.} b',
    '\\textbf{a\\footnote{Bold.} b}',
    'a\\footnote{} b',
  ])('reads and writes %s the same', (src) => {
    const nodes = parseInline(src);
    expect(footnote(nodes)).toBeDefined();
    expect(writeInline(nodes!)).toBe(src);
  });
  it.each(['a\\footnote[3]{Its own number.} b', 'a\\footnotemark{} b', 'a\\footnotetext{Text.} b'])('leaves %s as LaTeX in its place', (src) => {
    const nodes = parseInline(src);
    expect(footnote(nodes)).toBeUndefined();
    expect(writeInline(nodes!)).toBe(src);
  });
  it('is the paper’s own when it defines \\footnote', () => {
    const d = paper('a\\footnote{x} b', '\\documentclass{article}\n\\renewcommand{\\footnote}[1]{(#1)}');
    expect(d.blocks[0].kind === 'paragraph' && footnote(d.blocks[0].content)).toBeFalsy();
  });
});

describe('its number', () => {
  it('counts every one in order, raw LaTeX and \\footnotemark too', () => {
    const body = 'a\\footnote{1} b\\footnotemark{} c\\footnote[9]{own}\n\n\\begin{center}\nraw\\footnote{3}\n\\end{center}\n\n\\begin{itemize}\n\\item d\\footnote{\\label{fn:d}4}\n\\end{itemize}\n\nSee~\\ref{fn:d}.';
    const n = numbers(body);
    expect(n.footnotes).toEqual([1, 4]);
    expect(n.labels.get('fn:d')).toBe('4');
  });
  it('goes on from a \\setcounter, and past a minipage’s own', () => {
    expect(numbers('a\\footnote{1}\n\n\\setcounter{footnote}{6}\n\nb\\footnote{7}').footnotes).toEqual([1, 7]);
    expect(numbers('a\\footnote{1}\n\n\\begin{minipage}{3cm}\nx\\footnote{a}\n\\end{minipage}\n\nb\\footnote{2}').footnotes).toEqual([1, 2]);
  });
  it('prints as \\thefootnote says', () => {
    expect([1, 2, 3].map(footnotesOf('\\documentclass{article}\n\\renewcommand{\\thefootnote}{\\fnsymbol{footnote}}').print)).toEqual(['∗', '†', '‡']);
    expect([1, 2].map(footnotesOf('\\renewcommand\\thefootnote{\\roman{footnote}}').print)).toEqual(['i', 'ii']);
  });
  it('is the reference list’s in REVTeX, but not in RMP or with nofootinbib', () => {
    const inList = (cls: string) => footnotesOf(`\\documentclass${cls}`).inList;
    expect(inList('[aps,pra]{revtex4-2}')).toBe(true);
    expect(inList('[aps,pra,nofootinbib]{revtex4-2}')).toBe(false);
    expect(inList('[aps,rmp]{revtex4-2}')).toBe(false);
    expect(inList('{article}')).toBe(false);
    expect(inList('{IEEEtran}')).toBe(false);
  });
});

describe('a footnote in a heading or a caption', () => {
  const REVTEX = '\\documentclass[aps,prl]{revtex4-2}';
  const IMAGE = (caption: string) => `\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=\\linewidth]{a.pdf}\n  ${caption}\n  \\label{fig:a}\n\\end{figure}`;
  const TABLE = (caption: string) => `\\begin{table}\n  \\centering\n  ${caption}\n  \\begin{tabular}{l}\n    x\n  \\end{tabular}\n\\end{table}`;
  const CIRCUIT = (caption: string) =>
    readFileSync(new URL('fixtures/circuits.tex', import.meta.url), 'utf8')
      .match(/% begin circuit[^]*?% end circuit.*/)![0]
      .replace(/\\caption\{.*\}/, () => caption);
  // As the app holds it, and as it is written for article and for REVTeX.
  const forms: [string, string, string, string][] = [
    ['a section', '\\section{A title\\footnote{Its $x$ note.}}\\label{sec:a}', '\\section[A title]{A title\\protect\\footnote{Its $x$ note.}}\\label{sec:a}', '\\section{A title\\protect\\NoCaseChange{\\protect\\footnote{Its $x$ note.}}}\\label{sec:a}'],
    ['a title with a ]', '\\section{On $[0,1]$\\footnote{N.}}', '\\section[{On $[0,1]$}]{On $[0,1]$\\protect\\footnote{N.}}', '\\section{On $[0,1]$\\protect\\NoCaseChange{\\protect\\footnote{N.}}}'],
    ['a section without a number', '\\subsection*{A title\\footnote{N.}}', '\\subsection*{A title\\protect\\footnote{N.}}', '\\subsection*{A title\\protect\\NoCaseChange{\\protect\\footnote{N.}}}'],
    [
      'an image',
      IMAGE('\\caption{One\\footnote{First.} and two.\\footnote{Second, \\emph{here}.}}'),
      `${IMAGE('\\addtocounter{footnote}{2}\n  \\caption[One and two.]{One\\footnotemark[\\numexpr\\value{footnote}-1\\relax] and two.\\footnotemark[\\value{footnote}]}')}\n\\footnotetext[\\numexpr\\value{footnote}-1\\relax]{First.}\n\\footnotetext[\\value{footnote}]{Second, \\emph{here}.}`,
      IMAGE('\\caption{One\\protect\\footnotemark[1] and two.\\protect\\footnotemark[2]}').replace('\\end{figure}', '  \\footnotetext[1]{First.}\n  \\footnotetext[2]{Second, \\emph{here}.}\n\\end{figure}'),
    ],
    [
      'a table',
      TABLE('\\caption{One.\\footnote{N.}}'),
      `${TABLE('\\addtocounter{footnote}{1}\n  \\caption[One.]{One.\\footnotemark[\\value{footnote}]}')}\n\\footnotetext[\\value{footnote}]{N.}`,
      TABLE('\\caption{One.\\protect\\footnotemark[1]}').replace('\\end{table}', '  \\footnotetext[1]{N.}\n\\end{table}'),
    ],
    [
      'a circuit',
      CIRCUIT('\\caption{One.\\footnote{N.}}'),
      `${CIRCUIT('\\addtocounter{footnote}{1}\n  \\caption[One.]{One.\\footnotemark[\\value{footnote}]}')}\n\\footnotetext[\\value{footnote}]{N.}`,
      CIRCUIT('\\caption{One.\\protect\\footnotemark[1]}').replace('\\end{figure}', '  \\footnotetext[1]{N.}\n\\end{figure}'),
    ],
  ];
  const fresh = (d: ReturnType<typeof paper>) => writeDocument({ ...d, blocks: d.blocks.map((b) => ({ ...b, source: undefined }) as Block) });
  const bare = (b: Block) => ({ ...b, id: '', source: '', sourceBefore: '', before: '' });
  it.each(forms)('in %s is written as LaTeX needs it, and read back', (_, plain, article, revtex) => {
    for (const [cls, written] of [[undefined, article], [REVTEX, revtex]] as const) {
      const d = paper(`Before.\n\n${plain}\n\nAfter.`, cls);
      expect(d.blocks.map((b) => b.kind)).not.toContain('raw');
      const text = fresh(d);
      expect(text).toContain(`\n\n${written}\n\nAfter.`);
      const again = readDocument(text);
      expect(again.blocks.map(bare)).toEqual(d.blocks.map(bare));
      expect(writeDocument(again)).toBe(text);
      expect(fresh(again)).toBe(text);
    }
  });
  it.each([
    '\\section[Short]{A title\\protect\\footnote{N.}}',
    IMAGE('\\addtocounter{footnote}{2}\n  \\caption[One.]{One.\\footnotemark[\\value{footnote}]}'),
    `${IMAGE('\\addtocounter{footnote}{1}\n  \\caption[One.]{One.\\footnotemark[\\value{footnote}]}')}\n\\footnotetext[\\value{footnote}]{N.} And more text.`,
  ])('is left alone in another form: %s', (src) => {
    const d = paper(`${src}\n\nAfter.`);
    expect(d.blocks[0].kind).toBe('raw');
    expect(writeDocument(d)).toContain(src);
  });
  it('is numbered with the rest, but by letter in each of REVTeX’s floats', () => {
    const body = `a\\footnote{1}\n\n\\section{T\\footnote{2}}\n\n${IMAGE('\\caption{One\\footnote{3} two\\footnote{4}}')}\n\n${TABLE('\\caption{One\\footnote{5}}')}\n\nb\\footnote{6}`;
    expect(numbers(body).footnotes).toEqual([1, 2, 3, 4, 5, 6]);
    expect(numbers(body, REVTEX).footnotes).toEqual([1, 2, 'a', 'b', 'a', 3]);
  });
});
