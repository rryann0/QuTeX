// Citations beyond \cite{key} (his answer of 2026-12-07): \cite with a note,
// natbib's \citep and \citet, \nocite, read as cite chips and written back;
// natbib's setup from the preamble; and what each chip shows, against what
// pdfLaTeX printed for the fixtures (their .bbl files are BibTeX's own, and
// scripts/compile-fixtures.ts checks the same chips in the compiled PDFs).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { writeInline } from '../src/latex/inline.ts';
import type { Block, Inline, ReferencesData } from '../src/latex/model.ts';
import { printing, styleIn } from '../src/latex/references.ts';
import { authorYear, citeEntries, citeStyle, citeText, natbibSetup, noteText } from '../src/latex/cites.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const doc = (body: string, preamble = '\\documentclass{article}\n') => `${preamble}\\begin{document}\n${body}\n\\end{document}\n`;
const blocks = (body: string) => readDocument(doc(body)).blocks;
const firstRefs = (body: string) => (blocks(body)[0] as Block & { content: Inline[] }).content.filter((n) => n.type === 'ref');

describe('Reading citations', () => {
  it('reads \\cite with a note, \\citep and \\citet with one or two, and \\nocite, as chips', () => {
    expect(firstRefs('See \\cite[p.~3]{a} and \\citep [see] [p.~3] {a,b}, as \\citet{c} says.\\nocite{*}')).toEqual([
      { type: 'ref', command: 'cite', key: 'a', notes: ['p.~3'], marks: [] },
      { type: 'ref', command: 'citep', key: 'a,b', notes: ['see', 'p.~3'], marks: [] },
      { type: 'ref', command: 'citet', key: 'c', marks: [] },
      { type: 'ref', command: 'nocite', key: '*', marks: [] },
    ]);
    // A note may hold braces, and a ] inside them.
    expect(firstRefs('X \\cite[{a]b}]{k}.')[0]).toMatchObject({ notes: ['{a]b}'] });
  });

  it('keeps what it can’t show as raw LaTeX', () => {
    for (const raw of ['\\cite*{a}', '\\citet*{a}', '\\citep[a][b][c]{k}', '\\nocite[x]{k}', '\\cite[p. 3{]{k}', '\\citeauthor{a}'])
      expect(blocks(`See ${raw}.`)[0].kind, raw).toBe('raw');
  });

  it('writes them back as they were, and fresh as LaTeX', () => {
    const text = doc('See \\cite[p.~3]{a, b} and \\citep[see][]{c}.\n\n\\nocite{d}');
    expect(writeDocument(readDocument(text))).toBe(text);
    const fresh = readDocument(text).blocks.map((b) => (b.kind === 'paragraph' ? writeInline(b.content) : ''));
    expect(fresh).toEqual(['See \\cite[p.~3]{a, b} and \\citep[see][]{c}.', '\\nocite{d}']);
  });

  it('shows a note as it prints', () => {
    expect(noteText('p.~3')).toBe('p. 3');
    expect(noteText('\\S 6.6')).toBe('§6.6');
    expect(noteText('pp.~12--14')).toBe('pp. 12–14');
    expect(noteText('Thm.\\,3')).toBe('Thm. 3');
  });
});

describe('natbib, as the preamble sets it', () => {
  const setup = (pre: string) => natbibSetup(`\\documentclass{article}\n${pre}\n`);

  it('is there only when loaded, comments aside', () => {
    expect(setup('\\usepackage{amsmath}')).toBeNull();
    expect(setup('% \\usepackage{natbib}')).toBeNull();
    expect(setup('\\usepackage{amsmath, natbib}')).not.toBeNull();
  });

  it('takes the options in natbib’s order, not as written', () => {
    expect(setup('\\usepackage{natbib}')).toMatchObject({ punct: { open: '(', close: ')', sep: ';', numbers: false }, bibstyle: true });
    expect(setup('\\usepackage[numbers]{natbib}')).toMatchObject({ punct: { open: '[', close: ']', sep: ',', numbers: true }, bibstyle: false });
    // authoryear sets round and semicolons; square, declared after it, wins either way.
    for (const opts of ['authoryear,square', 'square,authoryear'])
      expect(setup(`\\usepackage[${opts}]{natbib}`)).toMatchObject({ punct: { open: '[', close: ']', sep: ';', numbers: false }, bibstyle: false });
    expect(setup('\\usepackage[super]{natbib}')).toMatchObject({ punct: { open: '', close: '', numbers: true, superscript: true } });
    expect(setup('\\usepackage[sort&compress]{natbib}')).toMatchObject({ sort: true, compress: true, bibstyle: true });
  });

  it('follows \\setcitestyle, \\bibpunct and \\citestyle after it', () => {
    expect(setup('\\usepackage{natbib}\n\\setcitestyle{square,citesep={;},aysep={},notesep={: }}')).toMatchObject({
      punct: { open: '[', close: ']', sep: ';', aysep: '', notesep: ': ' },
      bibstyle: false,
    });
    expect(setup('\\usepackage{natbib}\n\\bibpunct[; ]{(}{)}{,}{n}{}{,}')).toMatchObject({ punct: { open: '(', sep: ',', notesep: '; ', numbers: true }, bibstyle: false });
    expect(setup('\\usepackage{natbib}\n\\citestyle{aa}')).toMatchObject({ punct: { open: '(', sep: ';', aysep: '' }, bibstyle: false });
  });

  it('lets the bibliography style set the punctuation unless an option came first', () => {
    expect(citeStyle(setup('\\usepackage{natbib}'), 'plainnat', null).punct).toMatchObject({ open: '[', sep: ',', numbers: false });
    expect(citeStyle(setup('\\usepackage{natbib}'), 'unsrt', null).punct).toMatchObject({ open: '[', numbers: true });
    expect(citeStyle(setup('\\usepackage[round]{natbib}'), 'plainnat', null).punct).toMatchObject({ open: '(', sep: ';' });
  });

  it('reads natbib’s labels: names, date, and the year’s letter', () => {
    expect(authorYear('Bennett et~al.(1997)Bennett, Bernstein, Brassard, and Vazirani')).toEqual({ name: 'Bennett et al.', date: '1997' });
    expect(authorYear('Shor(1994{\\natexlab{a}})')).toEqual({ name: 'Shor', date: '1994a' });
    expect(authorYear('Gro96')).toBeNull();
    expect(citeEntries([{ key: 's', label: 'Shor(1994{\\natexlab{b}})' }], true).get('s')).toMatchObject({ num: '1', name: 'Shor', year: '1994', exlab: 'b', authorYear: true });
  });
});

// What each paragraph of a fixture shows, its chips as citeText draws them.
function shownParagraphs(file: string): string[] {
  const d = readDocument(fixture(`${file}.tex`));
  const refs = d.blocks.find((b) => b.kind === 'references') as Block & ReferencesData;
  const p = printing(refs, fixture(`${file}.bbl`), natbibSetup(d.preamble), refs.style ?? styleIn(d.preamble))!;
  return d.blocks.flatMap((b) => (b.kind === 'paragraph' ? [b.content.map((n) => (n.type === 'ref' ? citeText(n, p.cites, p.style).text : n.type === 'text' ? n.text : '$')).join('')] : []));
}

// What pdfLaTeX printed for the 24 cites of the natbib fixtures (TeX Live 2026, natbib 8.31b).
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWX'.split('');
const expectPrinted = (file: string, printed: string[]) => expect(shownParagraphs(file)).toEqual(printed.map((t, i) => `${LETTERS[i]}: ${t}.`));

describe('What a cite chip shows, as pdfLaTeX printed it', () => {
  it('natbib with authors and years (plainnat): [ ] and commas, notes, one author’s years run together', () => {
    expectPrinted('natbib-authoryear', [
      'Nielsen and Chuang [2010]',
      '[Nielsen and Chuang, 2010, p. 3]',
      '[Nielsen and Chuang, 2010]',
      'Nielsen and Chuang [2010]',
      '[Nielsen and Chuang, 2010, p. 3]',
      '[see Nielsen and Chuang, 2010]',
      '[see Nielsen and Chuang, 2010, p. 3]',
      'Nielsen and Chuang [2010, p. 3]',
      '[Nielsen and Chuang, 2010, Grover, 1996]',
      '[Grover, 1996, 1997]',
      '[Shor, 1994a,b]',
      'Nielsen and Chuang [2010], Grover [1996]',
      'Bennett et al. [1997]',
      '[Bennett et al., 1997, Nielsen and Chuang, 2010]',
      'Grover [1996, 1997], Shor [1994a]',
      'Grover [1996, 1997]',
      '[e.g. Grover, 1996, 1997]',
      'Nielsen and Chuang [2010], Grover [1996]',
      '[see Nielsen and Chuang, 2010, Grover, 1996, p. 3]',
      'Nielsen and Chuang [see 2010], Grover [see 1996, p. 3]',
      'Grover [1996, 1997, p. 3]',
      '[Grover, 1996, 1997, Shor, 1994a,b, p. 3]',
      '[Deutsch, 1985, Shor, 1994a,b, Grover, 1996]',
      '[Nielsen and Chuang, 2010]',
    ]);
  });

  it('natbib with numbers, sorted and compressed (unsrtnat)', () => {
    expectPrinted('natbib-numbers', [
      '[1]',
      '[1, p. 3]',
      '[1]',
      'Nielsen and Chuang [1]',
      '[1, p. 3]',
      '[see 1]',
      '[see 1, p. 3]',
      'Nielsen and Chuang [1, p. 3]',
      '[1, 2]',
      '[2, 3]',
      '[4, 5]',
      'Nielsen and Chuang [1], Grover [2]',
      'Bennett et al. [6]',
      '[1, 6]',
      '[2–4]',
      'Grover [2, 3]',
      '[e.g. 2, 3]',
      '[1, 2]',
      '[see 1, 2, p. 3]',
      'Nielsen and Chuang [see 1], Grover [see 2, p. 3]',
      'Grover [2, 3, p. 3]',
      '[2–5, p. 3]',
      '[2, 4, 5, 7]',
      '[1]',
    ]);
  });

  it('natbib with a numbered style of its own (plain): \\citet has no author to print', () => {
    expectPrinted('natbib-plain', [
      '[5]',
      '[5, p. 3]',
      '[5]',
      '(author?) [5]',
      '[5, p. 3]',
      '[see 5]',
      '[see 5, p. 3]',
      '(author?) [5, p. 3]',
      '[5, 3]',
      '[3, 4]',
      '[6, 7]',
      '(author?) [5, 3]',
      '(author?) [1]',
      '[1, 5]',
      '[3, 4, 6]',
      '(author?) [3, 4]',
      '[e.g. 3, 4]',
      '[5, 3]',
      '[see 5, 3, p. 3]',
      '(author?) [see 5, see 3, p. 3]',
      '(author?) [3, 4, p. 3]',
      '[3, 4, 6, 7, p. 3]',
      '[2, 6, 7, 3]',
      '[5]',
    ]);
  });

  it('natbib set in the preamble: round, semicolons, no comma before the year', () => {
    expectPrinted('natbib-setcitestyle', [
      'Nielsen and Chuang (2010)',
      '(Nielsen and Chuang 2010, p. 3)',
      '(Nielsen and Chuang 2010)',
      'Nielsen and Chuang (2010)',
      '(Nielsen and Chuang 2010, p. 3)',
      '(see Nielsen and Chuang 2010)',
      '(see Nielsen and Chuang 2010, p. 3)',
      'Nielsen and Chuang (2010, p. 3)',
      '(Nielsen and Chuang 2010; Grover 1996)',
      '(Grover 1996; 1997)',
      '(Shor 1994a;b)',
      'Nielsen and Chuang (2010); Grover (1996)',
      'Bennett et al. (1997)',
      '(Bennett et al. 1997; Nielsen and Chuang 2010)',
      'Grover (1996; 1997); Shor (1994a)',
      'Grover (1996; 1997)',
      '(e.g. Grover 1996; 1997)',
      'Nielsen and Chuang (2010); Grover (1996)',
      '(see Nielsen and Chuang 2010; Grover 1996, p. 3)',
      'Nielsen and Chuang (see 2010); Grover (see 1996, p. 3)',
      'Grover (1996; 1997, p. 3)',
      '(Grover 1996; 1997; Shor 1994a;b, p. 3)',
      '(Deutsch 1985; Shor 1994a;b; Grover 1996)',
      '(Nielsen and Chuang 2010)',
    ]);
  });

  it('LaTeX’s own \\cite with a note, \\nocite, and two .bib files', () => {
    expect(shownParagraphs('cite-notes')).toEqual([
      // ~ is a no-break space.
      'Grover’s search\u00a0[1, p. 212] needs about $ queries.',
      'No algorithm does better\u00a0[2, 3, Thm. 3], as the textbook shows\u00a0[4, §6.6].',
      'The circuits follow quantikz\u00a0[5, ].listed: deutsch',
      'listed: shor94a, shor94b',
    ]);
  });

  it('shows keys in grey for what LaTeX can’t print, and natbib’s super numbers raised', () => {
    const plain = citeStyle(null, 'plain', null);
    const entries = citeEntries([{ key: 'a', label: null }], false);
    // \citep without natbib is an error in LaTeX.
    expect(citeText({ command: 'citep', key: 'a' }, entries, plain)).toEqual({ text: '[a]', known: false });
    expect(citeText({ command: 'cite', key: 'a', notes: ['x', 'y'] }, entries, plain)).toEqual({ text: '[a, x, y]', known: false });
    expect(citeText({ command: 'nocite', key: '*' }, entries, plain)).toEqual({ text: 'lists every reference', known: true });
    const sup = citeStyle(natbibSetup('\\usepackage[super]{natbib}'), 'plainnat', null);
    const two = citeEntries(
      [
        { key: 'a', label: 'A(2000)' },
        { key: 'b', label: 'B(2001)' },
      ],
      true,
    );
    expect(citeText({ command: 'cite', key: 'b,a' }, two, sup)).toEqual({ text: '2;1', known: true, superscript: true });
  });
});
