// Citations beyond \cite{key} (his answer of 2026-12-07): \cite with a note,
// natbib's \citep, \citet and its other commands, starred and capitalised,
// \nocite, read as cite chips and written back; natbib's setup from the
// preamble or the class (REVTeX, elsarticle); and what each chip shows,
// against what pdfLaTeX printed for the fixtures (their .bbl files are
// BibTeX's own, and scripts/compile-fixtures.ts checks the same chips in the
// compiled PDFs).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { parseInline, writeInline } from '../src/latex/inline.ts';
import type { Block, Inline, ReferencesData } from '../src/latex/model.ts';
import { printing, styleIn } from '../src/latex/references.ts';
import { authorYear, citeEntries, citeStyle, citeText, natbibSetup, noteText } from '../src/latex/cites.ts';
import type { CiteShown } from '../src/latex/cites.ts';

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

  it('reads natbib’s other commands, starred and capitalised, with their notes', () => {
    expect(firstRefs('See \\citealt{a}, \\citeauthor*[see][p.~3]{b}, \\Citet*{c}, \\citenum{d}, \\citeyearpar[p.~3]{e} and \\citet *{f}.')).toEqual([
      { type: 'ref', command: 'citealt', key: 'a', marks: [] },
      { type: 'ref', command: 'citeauthor*', key: 'b', notes: ['see', 'p.~3'], marks: [] },
      { type: 'ref', command: 'Citet*', key: 'c', marks: [] },
      { type: 'ref', command: 'citenum', key: 'd', marks: [] },
      { type: 'ref', command: 'citeyearpar', key: 'e', notes: ['p.~3'], marks: [] },
      // LaTeX takes the star after a space too.
      { type: 'ref', command: 'citet*', key: 'f', marks: [] },
    ]);
  });

  it('keeps what it can’t show as a piece of LaTeX', () => {
    // natbib has no \cite*, \citeyear* or \Citeyear, and \citenum takes no
    // notes; \citetext stays LaTeX, drawn in its brackets.
    for (const raw of [
      '\\cite*{a}',
      '\\citep[a][b][c]{k}',
      '\\nocite[x]{k}',
      '\\citenum[p.~3]{a}',
      '\\citeyear*{a}',
      '\\Citeyear{a}',
      '\\citetext{see}',
      '\\defcitealias{a}{Paper I}',
    ])
      expect(parseInline(`See ${raw}.`), raw).toMatchObject([{ text: 'See ' }, { type: 'tex', latex: raw }, { text: '.' }]);
    expect(blocks('See \\cite[p. 3{]{k}.')[0].kind).toBe('raw'); // braces that don't match
  });

  it('writes them back as they were, and fresh as LaTeX', () => {
    const text = doc('See \\cite[p.~3]{a, b} and \\citep[see][]{c}.\n\n\\nocite{d}\n\nAs \\Citet *[see][]{e} and \\citeauthor*{f}.');
    expect(writeDocument(readDocument(text))).toBe(text);
    const fresh = readDocument(text).blocks.map((b) => (b.kind === 'paragraph' ? writeInline(b.content) : ''));
    expect(fresh).toEqual(['See \\cite[p.~3]{a, b} and \\citep[see][]{c}.', '\\nocite{d}', 'As \\Citet*[see][]{e} and \\citeauthor*{f}.']);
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

  it('reads natbib’s labels: names, date, the year’s letter, and the full author list', () => {
    const bbbv = { name: 'Bennett et al.', date: '1997', numDate: '1997', full: 'Bennett, Bernstein, Brassard, and Vazirani' };
    expect(authorYear('Bennett et~al.(1997)Bennett, Bernstein, Brassard, and Vazirani')).toEqual(bbbv);
    expect(authorYear('Shor(1994{\\natexlab{a}})')).toEqual({ name: 'Shor', date: '1994a', numDate: '1994', full: 'Shor' });
    // REVTeX's styles put the label in one group, names in \citenamefont.
    const revtex = '{\\citenamefont {Bennett}\\ \\emph\n  {et~al.}(1997{\\natexlab{a}})\\citenamefont {Bennett}, \\citenamefont\n  {Bernstein}, \\citenamefont {Brassard},\\ and\\ \\citenamefont\n  {Vazirani}}';
    expect(authorYear(revtex)).toEqual({ ...bbbv, date: '1997a' });
    expect(authorYear('{\\citenamefont {van Dam}(1998)}')).toEqual({ name: 'van Dam', date: '1998', numDate: '1998', full: 'van Dam' });
    expect(authorYear('Gro96')).toBeNull();
    expect(citeEntries([{ key: 's', label: 'Shor(1994{\\natexlab{b}})' }], true).get('s')).toMatchObject({ num: '1', name: 'Shor', year: '1994', exlab: 'b', authorYear: true });
  });
});

describe('natbib, as a class loads it', () => {
  const setup = (cls: string, pre = '') => natbibSetup(`\\documentclass${cls}\n${pre}`);
  const brackets = { open: '[', close: ']', sep: ',', numbers: true, superscript: false };
  const raised = { open: '', close: '', sep: ',', numbers: true, superscript: true };

  it('REVTeX 4.2 and 4.1: numbers in brackets for APS, sorted, compressed and merged', () => {
    for (const cls of ['[aps,prl]{revtex4-2}', '{revtex4-2}', '[aps,prb]{revtex4-2}', '[aps]{revtex4-1}', '[pra,aps]{revtex4-1}'])
      expect(setup(cls), cls).toMatchObject({ punct: brackets, bibstyle: false, sort: true, compress: true, merge: true, revtex: false, citep: false });
    expect(setup('[aps,prl,nomerge]{revtex4-2}')).toMatchObject({ merge: false });
  });

  it('REVTeX: raised numbers for AIP and 4.1’s PRB, authors and years for RMP and J. Rheol.', () => {
    for (const cls of ['[aip,jcp]{revtex4-2}', '[aip]{revtex4-2}', '[aip,apl]{revtex4-1}', '[aps,prb]{revtex4-1}'])
      expect(setup(cls), cls).toMatchObject({ punct: raised, sort: true, compress: true, revtex: true });
    expect(setup('[aps,rmp]{revtex4-2}')).toMatchObject({ punct: { open: '(', close: ')', sep: ';', aysep: ',', numbers: false }, compress: false, merge: false, citep: true });
    expect(setup('[aip,jor]{revtex4-2}')).toMatchObject({ punct: { open: '(', close: ')', sep: '; ', aysep: ',', numbers: false }, sort: false, compress: false, citep: false });
  });

  it('REVTeX: the preamble’s \\setcitestyle still has its say', () => {
    expect(setup('[aps,prl]{revtex4-2}', '\\setcitestyle{round}')).toMatchObject({ punct: { ...brackets, open: '(', close: ')' }, sort: true });
  });

  it('shows as without natbib what isn’t read: J. Math. Phys., author-numerical, other societies, REVTeX 4.0', () => {
    for (const cls of ['[aip,jmp]{revtex4-2}', '[aip,author-numerical]{revtex4-2}', '[sor]{revtex4-2}', '[osa]{revtex4-1}', '{revtex4}']) expect(setup(cls), cls).toBeNull();
  });

  it('elsarticle: numbers, or round authors and years, \\biboptions added; none with nonatbib', () => {
    expect(setup('[preprint]{elsarticle}')).toMatchObject({ punct: brackets, sort: false, compress: false });
    expect(setup('{elsarticle}', '\\biboptions{sort&compress}')).toMatchObject({ punct: brackets, sort: true, compress: true });
    expect(setup('[preprint,authoryear]{elsarticle}')).toMatchObject({ punct: { open: '(', close: ')', sep: ';', numbers: false } });
    expect(setup('[authoryear,numbers]{elsarticle}')).toMatchObject({ punct: brackets });
    expect(setup('[nonatbib]{elsarticle}')).toBeNull();
    expect(setup('[nonatbib]{elsarticle}', '\\usepackage[round]{natbib}')).toMatchObject({ punct: { open: '(' } });
  });
});

// What each paragraph of a fixture shows, its chips as citeText draws them,
// raised ones as ^{…}.
function shownParagraphs(file: string): string[] {
  const d = readDocument(fixture(`${file}.tex`));
  const refs = d.blocks.find((b) => b.kind === 'references') as Block & ReferencesData;
  const p = printing(refs, fixture(`${file}.bbl`), natbibSetup(d.preamble), refs.style ?? styleIn(d.preamble))!;
  const chip = (c: CiteShown) => (c.superscript ? `^{${c.text}}` : c.text);
  return d.blocks.flatMap((b) => (b.kind === 'paragraph' ? [b.content.map((n) => (n.type === 'ref' ? chip(citeText(n, p.cites, p.style)) : n.type === 'text' ? n.text : '$')).join('')] : []));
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

  // natbib-commands.tex and natbib-commands-numbers.tex: the same 40
  // cites with plainnat, by authors and years and by numbers.
  const numbered = (file: string, printed: string[]) => expect(shownParagraphs(file)).toEqual(printed.map((t, i) => `${i + 1}: ${t}.`));

  it('natbib’s names for references, \\defcitealias in the preamble or the text', () => {
    numbered('natbib-aliases', ['Book I', '[Book I]', '[see Book I, p. 3]', 'Book I, Paper II, p. 3', '[Book I, Paper II]', '$', 'Nielsen and Chuang [2010]']); // $: \citetext, a piece of LaTeX
  });

  it('natbib’s other commands with authors and years: \\citealt to \\citenum, starred for the full list, capitalised', () => {
    numbered('natbib-commands', [
      'Nielsen and Chuang 2010',
      'Nielsen and Chuang 2010, Grover 1996',
      'Shor 1994a,b',
      'Nielsen and Chuang 2010, p. 3',
      'Nielsen and Chuang see 2010, p. 3',
      'Nielsen and Chuang see 2010, Grover see 1996',
      'Nielsen and Chuang, 2010',
      'Grover, 1996, 1997',
      'Nielsen and Chuang, 2010, p. 3',
      'see Nielsen and Chuang, 2010, Bennett et al., 1997, p. 3',
      'Nielsen and Chuang',
      'Nielsen and Chuang, Grover',
      // \citeauthor names each reference, the same author twice.
      'Grover, Grover',
      'Nielsen and Chuang, p. 3',
      '2010',
      '1994a, 1994b',
      '2010, p. 3',
      '[1996, 1997]',
      '[see 2010, 1996, p. 3]',
      // \citenum prints the number even here.
      '4',
      '2, 3, 5',
      'Bennett, Bernstein, Brassard, and Vazirani',
      'Nielsen and Chuang, Bennett, Bernstein, Brassard, and Vazirani, p. 3',
      'Bennett, Bernstein, Brassard, and Vazirani [1997]',
      'Bennett, Bernstein, Brassard, and Vazirani [see 1997, p. 3]',
      '[Bennett, Bernstein, Brassard, and Vazirani, 1997]',
      '[see Bennett, Bernstein, Brassard, and Vazirani, 1997, Nielsen and Chuang, 2010, p. 3]',
      'Bennett, Bernstein, Brassard, and Vazirani 1997',
      'Bennett, Bernstein, Brassard, and Vazirani, 1997, p. 3',
      'Bennett, Bernstein, Brassard, and Vazirani',
      'Van Dam [1998]',
      'Van Dam [see 1998], Nielsen and Chuang [see 2010, p. 3]',
      '[Van Dam, 1998]',
      'Van Dam 1998',
      'Van Dam, 1998, p. 3',
      'Van Dam',
      'Van Dam [1998]',
      '[see Van Dam, 1998]',
      'Van Dam',
      'van Dam [1998]',
    ]);
  });

  it('natbib’s other commands with numbers: sorted, no capitals, notes only on the cites', () => {
    numbered('natbib-commands-numbers', [
      'Nielsen and Chuang 4',
      'Grover 2, Nielsen and Chuang 4',
      'Shor 5, 6',
      'Nielsen and Chuang 4, p. 3',
      'Nielsen and Chuang see 4, p. 3',
      'Grover see 2, Nielsen and Chuang see 4',
      '4',
      '2, 3',
      '4, p. 3',
      'see 1, 4, p. 3',
      'Nielsen and Chuang',
      'Grover, Nielsen and Chuang',
      'Grover, Grover',
      'Nielsen and Chuang',
      '2010',
      // In numbers the year has no letter.
      '1994, 1994',
      '2010',
      '[1996, 1997]',
      '[see 1996, 2010, p. 3]',
      '4',
      '2, 3, 5',
      'Bennett, Bernstein, Brassard, and Vazirani',
      'Bennett, Bernstein, Brassard, and Vazirani, Nielsen and Chuang',
      'Bennett, Bernstein, Brassard, and Vazirani [1]',
      'Bennett, Bernstein, Brassard, and Vazirani [see 1, p. 3]',
      '[1]',
      '[see 1, 4, p. 3]',
      'Bennett, Bernstein, Brassard, and Vazirani 1',
      '1, p. 3',
      'Bennett, Bernstein, Brassard, and Vazirani',
      'van Dam [7]',
      'Nielsen and Chuang [see 4], van Dam [see 7, p. 3]',
      '[7]',
      'van Dam 7',
      '7, p. 3',
      'van Dam',
      'van Dam [7]',
      '[see 7]',
      'van Dam',
      'van Dam [7]',
    ]);
  });

  // The class fixtures: the same cites, then \nocite{*}, with natbib.bib
  // and citations.bib, which has Grover's of 1996, Bennett et al. of 1997
  // and Nielsen and Chuang's of 2010 again: hence 1996a, 1997a and 2010a.
  const byClass = (files: string[], printed: string[]) => {
    for (const file of files) expect(shownParagraphs(file), file).toEqual([...printed.map((t, i) => `${LETTERS[i]}: ${t}.`), 'lists every reference']);
  };

  it('REVTeX 4.2 and 4.1 for APS journals: numbers in brackets, sorted, compressed, a number cited twice printed once', () => {
    byClass(
      ['revtex-aps', 'revtex41-aps'],
      [
        '[1]',
        '[1, 2]',
        '[2–4]',
        '[1, p. 3]',
        '[see 1, p. 3]',
        '[2–5]',
        'Grover [2, 3]',
        'Nielsen and Chuang [see 1, p. 3]',
        'Shor 4, 6',
        '1, p. 3',
        'Bennett et al.',
        'Bennett, Bernstein, Brassard, and Vazirani',
        '1994, 1994',
        '[1996]',
        '2–4',
        'Bennett, Bernstein, Brassard, and Vazirani [5] showed it',
        'van Dam [7]',
        '[1]',
        'Ref.\u00a01; Refs.\u00a02–4',
        'Ref.\u00a01, p. 3',
      ],
    );
  });

  it('REVTeX for AIP journals and 4.1’s PRB: raised numbers, no prenote, the postnote in ( )', () => {
    byClass(
      ['revtex-aip', 'revtex41-prb'],
      [
        '^{1}',
        '^{1,2}',
        '^{2–4}',
        '^{1 (p. 3)}',
        '^{1 (p. 3)}',
        '^{2–5}',
        // \citet and \citealt print their numbers on the line.
        'Grover 2,3',
        'Nielsen and Chuang see 1, p. 3',
        'Shor 4,6',
        '^{1 (p. 3)}',
        'Bennett et al.',
        'Bennett, Bernstein, Brassard, and Vazirani',
        '1994, 1994',
        '1996',
        '2–4',
        'Bennett, Bernstein, Brassard, and Vazirani 5 showed it',
        'van Dam 7',
        '^{1}',
        'Ref.\u00a01; Refs.\u00a02–4', // \onlinecite
        'Ref.\u00a01, p. 3',
      ],
    );
  });

  it('REVTeX for Reviews of Modern Physics: authors and years, \\cite as \\citep, sorted', () => {
    byClass(
      ['revtex-rmp'],
      [
        '(Nielsen and Chuang, 2010a)',
        '(Grover, 1996a; Nielsen and Chuang, 2010a)',
        '(Grover, 1996a, 1997; Shor, 1994a)',
        '(Nielsen and Chuang, 2010a, p. 3)',
        '(see Nielsen and Chuang, 2010a, p. 3)',
        '(Bennett et al., 1997a; Grover, 1996a, 1997; Shor, 1994a)',
        'Grover (1996a, 1997)',
        'Nielsen and Chuang (see 2010a, p. 3)',
        'Shor 1994a,b',
        'Nielsen and Chuang, 2010a, p. 3',
        'Bennett et al.',
        'Bennett, Bernstein, Brassard, and Vazirani',
        '1994a; 1994b',
        '(1996a)',
        '6; 8; 12',
        'Bennett, Bernstein, Brassard, and Vazirani (1997a) showed it',
        'Van Dam (1998)',
        '(Nielsen and Chuang, 2010a,a)',
      ],
    );
  });

  it('REVTeX for the Journal of Rheology, and elsarticle’s authoryear: authors and years, unsorted', () => {
    const printed = (and: string) => [
      'Nielsen and Chuang (2010a)',
      'Nielsen and Chuang (2010a); Grover (1996a)',
      'Grover (1996a, 1997); Shor (1994a)',
      '(Nielsen and Chuang, 2010a, p. 3)',
      '(see Nielsen and Chuang, 2010a, p. 3)',
      '(Grover, 1996a, 1997; Shor, 1994a; Bennett et al., 1997a)',
      'Grover (1996a, 1997)',
      'Nielsen and Chuang (see 2010a, p. 3)',
      'Shor 1994a,b',
      'Nielsen and Chuang, 2010a, p. 3',
      'Bennett et al.',
      `Bennett, Bernstein, Brassard${and}Vazirani`,
      '1994a; 1994b',
      '(1996a)',
      '6; 8; 12',
      `Bennett, Bernstein, Brassard${and}Vazirani (1997a) showed it`,
      'Van Dam (1998)',
      'Nielsen and Chuang (2010a,a)',
    ];
    // The styles differ only in the comma before "and".
    byClass(['revtex-jor'], printed(', and '));
    byClass(['elsarticle-harv'], printed(' and '));
  });

  it('elsarticle with numbers: its style has no authors for \\citet, as plain’s', () => {
    byClass(
      ['elsarticle-num'],
      [
        '[1]',
        '[1, 2]',
        '[2–4]',
        '[1, p. 3]',
        '[see 1, p. 3]',
        '[2–5]',
        '(author?) [2, 3]',
        '(author?) [see 1, p. 3]',
        '(author?) 4, 6',
        '1, p. 3',
        '(author?)',
        '(author?)',
        '(year?), (year?)',
        '[(year?)]',
        '2–4',
        '(author?) [5] showed it',
        '(author?) [7]',
        // natbib alone doesn't merge a number cited twice.
        '[1, 1]',
      ],
    );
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
    // \citep and natbib's other commands are errors in LaTeX without natbib.
    for (const command of ['citep', 'citealt', 'citeauthor*', 'Citet', 'citenum']) expect(citeText({ command, key: 'a' }, entries, plain), command).toEqual({ text: '[a]', known: false });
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
