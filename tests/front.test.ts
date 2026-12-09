// The front matter (src/latex/front.ts): the class and how it prints, the
// title block's lines after \begin{document}, and the authors in each of the
// five forms, read and written back byte for byte.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { asJournal, authorForm, bibStyleFor, documentClass, frontArgument, frontRunEnd, lookOf, readAuthors, setAuthors, setClassOption, writeAuthors } from '../src/latex/front.ts';
import type { Author } from '../src/latex/front.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import type { Block } from '../src/latex/model.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('the class', () => {
  it('reads the three templates’ classes and layouts', () => {
    expect(lookOf(fixture('template-arxiv.tex'))).toEqual({ cls: 'article', sections: 'arabic' });
    expect(lookOf(fixture('template-ieee.tex'))).toEqual({ cls: 'ieee', ieee: 'conference', sections: 'ieee' });
    expect(lookOf(fixture('template-aps.tex'))).toEqual({ cls: 'revtex', society: 'aps', layout: 'reprint', journal: 'prl', sections: 'none' });
  });

  it('takes IEEE’s journal and REVTeX’s PRA when none is named', () => {
    expect(lookOf('\\documentclass{IEEEtran}').ieee).toBe('journal');
    expect(lookOf('\\documentclass[aps,preprint]{revtex4-2}')).toEqual({ cls: 'revtex', society: 'aps', layout: 'preprint', journal: 'pra', sections: 'revtex' });
    expect(lookOf(null).cls).toBe('article');
    expect(documentClass('% \\documentclass{IEEEtran}\n\\documentclass[11pt]{article}')).toEqual({ kind: 'article', name: 'article', options: ['11pt'] });
  });

  // As their PDFs print (checked 2026-12-08): AIP's journals in one column
  // unless reprint is named, with no APS journal; APS's with the reprint's
  // headings unless preprint is named.
  it('tells AIP’s journals from APS’s', () => {
    expect(lookOf(fixture('revtex-aip.tex'))).toEqual({ cls: 'revtex', society: 'aip', layout: 'preprint', sections: 'revtex' });
    expect(lookOf('\\documentclass[aip,jcp,reprint]{revtex4-2}')).toEqual({ cls: 'revtex', society: 'aip', layout: 'reprint', sections: 'revtex' });
    expect(lookOf(fixture('revtex-rmp.tex'))).toEqual({ cls: 'revtex', society: 'aps', layout: 'reprint', journal: 'rmp', sections: 'revtex' });
    expect(lookOf('\\documentclass[aps,pra]{revtex4-2}').layout).toBe('reprint');
    expect(lookOf('\\documentclass[osa,twocolumn]{revtex4-2}')).toEqual({ cls: 'revtex', society: 'other', layout: 'reprint', sections: 'revtex' });
  });

  it('changes one option and leaves the rest of the line', () => {
    const pre = '\\documentclass[aps,prl,reprint,amsmath,amssymb]{revtex4-2}\n\\usepackage{x}\n';
    expect(setClassOption(pre, ['reprint', 'preprint'], 'preprint')).toBe('\\documentclass[aps,prl,preprint,amsmath,amssymb]{revtex4-2}\n\\usepackage{x}\n');
    expect(setClassOption(pre, ['prl', 'pra'], 'pra')).toBe(pre.replace('prl', 'pra'));
    expect(setClassOption('\\documentclass[conference]{IEEEtran}', ['conference', 'journal'], 'journal')).toBe('\\documentclass[journal]{IEEEtran}');
    expect(setClassOption('\\documentclass{IEEEtran}', ['conference', 'journal'], 'conference')).toBe('\\documentclass[conference]{IEEEtran}');
    // Spaces around an option stay.
    expect(setClassOption('\\documentclass[ aps, prl ]{revtex4-2}', ['prl', 'prb'], 'prb')).toBe('\\documentclass[ aps, prb ]{revtex4-2}');
  });

  it('gives a References block the class’s style', () => {
    expect(bibStyleFor('ieee')).toBe('IEEEtran');
    expect(bibStyleFor('revtex')).toBeNull();
    expect(bibStyleFor('article')).toBe('plain');
  });
});

describe('the front block', () => {
  it('reads IEEE’s and APS’s title lines as one block and writes them back', () => {
    for (const f of ['template-ieee.tex', 'template-aps.tex']) {
      const text = fixture(f);
      const d = readDocument(text);
      expect(d.blocks.filter((b) => b.kind === 'front')).toHaveLength(1);
      expect(writeDocument(d)).toBe(text);
    }
  });

  it('takes \\maketitle into IEEE’s run, and starts only at the title or an author', () => {
    const s = '\\title{T}\n\\author{A}\n\n\\maketitle\n\ntext';
    expect(s.slice(0, frontRunEnd(s, 0)!)).toBe('\\title{T}\n\\author{A}\n\n\\maketitle');
    expect(frontRunEnd('\\date{x}\n\\title{T}', 0)).toBeNull();
    expect(frontRunEnd('\\maketitle\n\\title{T}', 0)).toBeNull();
    // Text after a command on its line ends the run before that line.
    const t = '\\title{T}\n\\author{A} and more\n';
    expect(t.slice(0, frontRunEnd(t, 0)!)).toBe('\\title{T}');
  });

  it('finds an argument in a front block or a preamble', () => {
    expect(frontArgument('\\title{[Title]}\n\\author{A}', 'title')).toBe('[Title]');
    expect(frontArgument('\\documentclass{article}\n%\\title{No}\n\\title{Yes {x}}\n', 'title')).toBe('Yes {x}');
  });
});

const roundTrips = (text: string, form: ReturnType<typeof authorForm>) => {
  const read = readAuthors(text, form);
  expect(read).not.toBeNull();
  expect(setAuthors(text, form, read!.authors)).toBe(text);
  return read!.authors;
};

describe('authors', () => {
  it('reads and writes article’s plain \\author', () => {
    const text = '\\author{Ada Lovelace \\\\ Analytical Engines Ltd \\\\ \\texttt{ada@example.org} \\and Charles Babbage \\\\ {[Affiliation]}}';
    expect(authorForm('article', text)).toBe('plain');
    expect(roundTrips(text, 'plain')).toEqual([
      { name: 'Ada Lovelace', affiliations: ['Analytical Engines Ltd'], email: 'ada@example.org' },
      { name: 'Charles Babbage', affiliations: ['[Affiliation]'], email: '' },
    ]);
  });

  it('reads and writes IEEE’s author blocks', () => {
    const front = readDocument(fixture('template-ieee.tex')).blocks.find((b) => b.kind === 'front');
    const latex = front?.kind === 'front' ? front.latex : '';
    const at = latex.indexOf('\\author');
    const text = latex.slice(at, latex.indexOf('\\maketitle')).trimEnd();
    expect(authorForm('ieee', text)).toBe('ieee');
    expect(roundTrips(text, 'ieee')).toEqual([{ name: '[Author]', affiliations: ['[Affiliation]'], email: '[Email]' }]);
    const two: Author[] = [
      { name: 'A', affiliations: ['Dept', 'City'], email: 'a@x.org' },
      { name: 'B', affiliations: [], email: '' },
    ];
    const written = writeAuthors(two, 'ieee');
    expect(written).toBe('\\author{\\IEEEauthorblockN{A}\n\\IEEEauthorblockA{Dept\\\\\nCity\\\\\na@x.org}\n\\and\n\\IEEEauthorblockN{B}}');
    expect(readAuthors(written, 'ieee')!.authors).toEqual(two);
  });

  it('reads and writes IEEE’s journal form: names in a line, each affiliation and email a footnote', () => {
    const text = '\\author{Ada Lovelace\\thanks{Analytical Engines Ltd, London (e-mail: ada@example.org).}, Charles Babbage\\thanks{e-mail: cb@example.org.}, and Mary Somerville}';
    expect(authorForm('ieee', text)).toBe('ieeejournal');
    expect(roundTrips(text, 'ieeejournal')).toEqual([
      { name: 'Ada Lovelace', affiliations: ['Analytical Engines Ltd, London'], email: 'ada@example.org' },
      { name: 'Charles Babbage', affiliations: [], email: 'cb@example.org' },
      { name: 'Mary Somerville', affiliations: [], email: '' },
    ]);
    expect(roundTrips('\\author{A\\thanks{X.} and B}', 'ieeejournal')).toEqual([
      { name: 'A', affiliations: ['X'], email: '' },
      { name: 'B', affiliations: [], email: '' },
    ]);
    // A name still to be typed is written {}, as an empty argument.
    const blank = writeAuthors([{ name: '', affiliations: ['X'], email: '' }], 'ieeejournal');
    expect(blank).toBe('\\author{{}\\thanks{X.}}');
    expect(readAuthors(blank, 'ieeejournal')!.authors).toEqual([{ name: '', affiliations: ['X'], email: '' }]);
    // \IEEEmembership and line breaks stay as LaTeX.
    expect(readAuthors('\\author{A,~\\IEEEmembership{Member,~IEEE}}', 'ieeejournal')).toBeNull();
    expect(readAuthors('\\author{A \\\\ X}', 'ieeejournal')).toBeNull();
    // Accents are part of a name.
    expect(readAuthors('\\author{Fran\\c{c}ois and B}', 'ieeejournal')!.authors.map((a) => a.name)).toEqual(['Fran\\c{c}ois', 'B']);
  });

  it('turns IEEE’s author blocks into the journal form and back', () => {
    const two: Author[] = [
      { name: 'A', affiliations: ['Dept', 'City'], email: 'a@x.org' },
      { name: 'B', affiliations: [], email: '' },
    ];
    const blocks = `\\title{T}\n${writeAuthors(two, 'ieee')}\n\n\\maketitle`;
    const journal = setAuthors(blocks, 'ieee', two, '\n', 'ieeejournal')!;
    expect(journal).toBe('\\title{T}\n\\author{A\\thanks{Dept, City (e-mail: a@x.org).} and B}\n\n\\maketitle');
    expect(readAuthors(journal, 'ieeejournal')!.authors).toEqual(asJournal(two));
    const back = setAuthors(journal, 'ieeejournal', asJournal(two), '\n', 'ieee')!;
    expect(back).toBe('\\title{T}\n\\author{\\IEEEauthorblockN{A}\n\\IEEEauthorblockA{Dept, City\\\\\na@x.org}\n\\and\n\\IEEEauthorblockN{B}}\n\n\\maketitle');
    expect(authorForm('ieee', back)).toBe('ieee');
  });

  it('reads REVTeX’s groups: an affiliation belongs to every author since the last one', () => {
    const text = '\\author{A}\n\\email{a@x.org}\n\\author{B}\n\\affiliation{X}\n\\author{C}\n\\affiliation{Y}\n\\affiliation{Z}';
    expect(roundTrips(text, 'revtex')).toEqual([
      { name: 'A', affiliations: ['X'], email: 'a@x.org' },
      { name: 'B', affiliations: ['X'], email: '' },
      { name: 'C', affiliations: ['Y', 'Z'], email: '' },
    ]);
    // The APS template's front block, and the title and date around the authors keep their bytes.
    const front = readDocument(fixture('template-aps.tex')).blocks.find((b) => b.kind === 'front');
    const latex = front?.kind === 'front' ? front.latex : '';
    const authors = roundTrips(latex, 'revtex');
    expect(authors).toEqual([{ name: '[Author]', affiliations: ['[Affiliation]'], email: '[Email]' }]);
    const next = setAuthors(latex, 'revtex', [...authors, { name: 'B', affiliations: ['[Affiliation]'], email: '' }])!;
    expect(next).toBe(latex.replace('\\author{[Author]}\n\\email{[Email]}\n', '\\author{[Author]}\n\\email{[Email]}\n\\author{B}\n'));
  });

  it('reads authblk with and without marks, and writes marks only when affiliations differ', () => {
    const marked = '\\author[1]{A}\n\\author[1,2]{B}\n\\affil[1]{X}\n\\affil[2]{Y}';
    expect(roundTrips(marked, 'authblk')).toEqual([
      { name: 'A', affiliations: ['X'], email: '' },
      { name: 'B', affiliations: ['X', 'Y'], email: '' },
    ]);
    const plain = '\\author{A}\n\\author{B}\n\\affil{X}';
    expect(roundTrips(plain, 'authblk')).toEqual([
      { name: 'A', affiliations: ['X'], email: '' },
      { name: 'B', affiliations: ['X'], email: '' },
    ]);
    expect(authorForm('article', fixture('template-arxiv.tex'))).toBe('authblk');
  });

  it('reads a preamble’s authors only when their lines sit together', () => {
    const pre = '\\documentclass{article}\n\\usepackage{authblk}\n\\title{T}\n\\author{A}\n\\affil{X}\n\\date{}\n';
    const read = readAuthors(pre, 'authblk')!;
    expect(pre.slice(read.from, read.to)).toBe('\\author{A}\n\\affil{X}');
    expect(readAuthors('\\author{A}\n\\usepackage{x}\n\\affil{X}\n', 'authblk')).toBeNull();
    expect(readAuthors('\\author{A}\n%\\affil{X}\n\\affil{Y}\n', 'authblk')).toBeNull();
  });

  it('leaves alone what the list can’t keep', () => {
    expect(readAuthors('\\author[x]{A}', 'plain')).toBeNull();
    expect(readAuthors('\\author{\\IEEEauthorblockN{A} \\textbf{B}}', 'ieee')).toBeNull();
    expect(readAuthors('\\author[1]{A}\n\\affil[2]{X}', 'authblk')).toBeNull();
  });
});

// The class's section numbers, checked against IEEEtran's and REVTeX's .aux
// (2026-12-07): IEEE \ref I, I-A, I-A1; REVTeX I, I\,A, I\,A\,1; PRL none.
describe('section numbers by class', () => {
  const blocks: Block[] = [
    { id: 'a', before: 'paragraph', kind: 'heading', level: 1, numbered: true, content: [], label: 's1' },
    { id: 'b', before: 'paragraph', kind: 'heading', level: 2, numbered: true, content: [], label: 's2' },
    { id: 'c', before: 'paragraph', kind: 'heading', level: 3, numbered: true, content: [], label: 's3' },
    { id: 'd', before: 'paragraph', kind: 'heading', level: 1, numbered: true, content: [], label: 's4' },
  ];
  const run = (pre: string) => {
    const n = numbering(blocks, counting(pre));
    return { shown: ['a', 'b', 'c', 'd'].map((id) => n.heading.get(id) ?? ''), labels: ['s1', 's2', 's3', 's4'].map((l) => n.labels.get(l)) };
  };

  it('numbers IEEE’s I. A. 1)', () => {
    expect(run('\\documentclass[conference]{IEEEtran}')).toEqual({ shown: ['I.', 'A.', '1)', 'II.'], labels: ['I', 'I-A', 'I-A1', 'II'] });
  });
  it('numbers REVTeX’s I. A. 1.', () => {
    expect(run('\\documentclass[aps,pra,reprint]{revtex4-2}')).toEqual({ shown: ['I.', 'A.', '1.', 'II.'], labels: ['I', 'I\u2009A', 'I\u2009A\u20091', 'II'] });
  });
  it('numbers no sections in PRL', () => {
    expect(run('\\documentclass[aps,prl,reprint]{revtex4-2}')).toEqual({ shown: ['', '', '', ''], labels: ['', '', '', ''] });
  });
  it('keeps article’s 1, 1.1', () => {
    expect(run('\\documentclass{article}')).toEqual({ shown: ['1', '1.1', '1.1.1', '2'], labels: ['1', '1.1', '1.1.1', '2'] });
  });
});
