// Citations (v0.3 step 5): the .bib read and changed with the rest of the
// file kept byte for byte, BibTeX's .bbl, the References block in both forms,
// and theorem numbers as pdfLaTeX gives them.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  appendEntries,
  editedEntry,
  matches,
  pastedEntries,
  plainBib,
  readBbl,
  readBib,
  removeEntry,
  replaceEntry,
  shown,
  surnames,
  whoShort,
} from '../src/latex/bib.ts';
import {
  addItem,
  bibData,
  bibFilesText,
  bibNames,
  bibPath,
  changeItem,
  keyProblem,
  listHead,
  listHeading,
  listNumber,
  natbibTwin,
  newBibName,
  printing,
  readBibLines,
  referencesLatex,
  removeItem,
  styleIn,
} from '../src/latex/references.ts';
import { citeEntries, citeText, natbibSetup, revtexOf } from '../src/latex/cites.ts';
import { addPackages } from '../src/latex/preamble.ts';
import { bibPlain } from '../src/latex/bibtext.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import type { Block, ReferencesData } from '../src/latex/model.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const refsOf = (text: string) => readDocument(text).blocks.find((b) => b.kind === 'references') as Block & ReferencesData;

describe('the .bib', () => {
  const bib = fixture('citations.bib');

  it('reads every entry with its fields', () => {
    const entries = readBib(bib);
    expect(entries.map((e) => e.key)).toEqual(['grover1996', 'bennett1997', 'boyer1998', 'nielsen2010', 'kay2018']);
    expect(entries.map((e) => e.type)).toEqual(['inproceedings', 'article', 'article', 'book', 'misc']);
    const boyer = entries[2];
    expect(boyer.fields.get('author')).toBe('Michel Boyer and Gilles Brassard and Peter H{\\o}yer and Alain Tapp');
    expect(bib.slice(boyer.from, boyer.to)).toMatch(/^@article\{boyer1998,[\s\S]*\}$/);
  });

  it('shows authors, year and title as plain text', () => {
    const [grover, bennett, boyer, nielsen, kay] = readBib(bib).map(shown);
    expect(grover).toEqual({ key: 'grover1996', who: 'Grover', year: '1996', title: 'A fast quantum mechanical algorithm for database search' });
    expect(bennett.who).toBe('Bennett and others');
    expect(boyer.who).toBe('Boyer and others');
    expect(nielsen.who).toBe('Nielsen and Chuang');
    expect(kay.title).toBe('Tutorial on the Quantikz package');
    expect(plainBib('Peter H{\\o}yer')).toBe('Peter Høyer');
    expect(plainBib('Erd{\\H o}s and Ko{\\v{s}}ice')).toBe('Erdős and Košice');
    expect(plainBib('{\\"o}ffentlich --- Caf{\\\'e} \\& co')).toBe('öffentlich — Café & co');
    // TeX's quotes as the PDF prints them (IEEEtran's ``title,''), v0.5 step 1.
    expect(plainBib("``A fast quantum mechanical algorithm,'' Grover's")).toBe('“A fast quantum mechanical algorithm,” Grover’s');
  });

  it('finds surnames in either order, braces kept as one name', () => {
    expect(surnames('Nielsen, Michael A. and Chuang, Isaac L.')).toEqual(['Nielsen', 'Chuang']);
    expect(surnames('Johannes {van der Waals}')).toEqual(['van der Waals']);
    expect(surnames('{Barnes and Noble} and Ann Lee')).toEqual(['Barnes and Noble', 'Lee']);
    expect(whoShort('Michael A. Nielsen and others')).toBe('Nielsen and others');
    expect(whoShort('')).toBe('');
  });

  it('searches by author, title, year or key', () => {
    const boyer = shown(readBib(bib)[2]);
    expect(matches(boyer, 'boy')).toBe(true);
    expect(matches(boyer, 'TIGHT')).toBe(true);
    expect(matches(boyer, '1998')).toBe(true);
    expect(matches(boyer, 'grover')).toBe(false);
    expect(matches(boyer, '  ')).toBe(true);
  });

  it('changes one entry and leaves the rest byte for byte', () => {
    const entries = readBib(bib);
    const next = replaceEntry(bib, entries[4], '@misc{kay2018,\n  author = {Alastair Kay},\n  year = {2018}\n}');
    expect(next.slice(0, entries[4].from)).toBe(bib.slice(0, entries[4].from));
    expect(readBib(next).map((e) => e.key)).toEqual(['grover1996', 'bennett1997', 'boyer1998', 'nielsen2010', 'kay2018']);
    expect(readBib(next)[4].fields.has('title')).toBe(false);
  });

  it('takes an entry out with its line, keeping one blank line between its neighbours', () => {
    const entries = readBib(bib);
    const middle = removeEntry(bib, entries[1]);
    expect(middle).toBe(bib.slice(0, entries[1].from) + bib.slice(entries[2].from));
    const first = removeEntry(bib, entries[0]);
    expect(first).toBe(bib.slice(entries[1].from));
    const last = removeEntry(bib, entries[4]);
    expect(last).toBe(bib.slice(0, entries[3].to) + '\n');
    // On a line with something else, only the entry goes.
    expect(removeEntry('x @misc{a, title={A}} y', readBib('x @misc{a, title={A}} y')[0])).toBe('x  y');
  });

  it('adds pasted entries at the end after a blank line', () => {
    expect(appendEntries('', ['@misc{a,\n  year={1}\n}'])).toBe('@misc{a,\n  year={1}\n}\n');
    expect(appendEntries('@misc{a}', ['@misc{b}'])).toBe('@misc{a}\n\n@misc{b}\n');
    expect(appendEntries('@misc{a}\n', ['@misc{b}', '  @misc{c}  '])).toBe('@misc{a}\n\n@misc{b}\n\n@misc{c}\n');
    expect(appendEntries('@misc{a}\r\n\r\n', ['@misc{b,\n x={1}}'])).toBe('@misc{a}\r\n\r\n@misc{b,\r\n x={1}}\r\n');
  });

  it('says why pasted or edited BibTeX can’t go in', () => {
    expect(pastedEntries('@misc{a, title={A}}\n@book{b, title={B}}')).toEqual({
      entries: [
        { key: 'a', text: '@misc{a, title={A}}' },
        { key: 'b', text: '@book{b, title={B}}' },
      ],
    });
    expect(pastedEntries('@misc{a, title={A}')).toEqual({ problem: 'Its braces don’t match, so BibTeX couldn’t read it.' });
    expect(pastedEntries('just some words')).toEqual({ problem: 'It holds no BibTeX entry: one starts like @article{key, …}.' });
    expect(pastedEntries('@misc{a}\n@misc{a}')).toEqual({ problem: 'a is in it twice.' });
    expect(editedEntry('@misc{a, title={A}}')).toEqual({ key: 'a' });
    expect(editedEntry('@misc{a, title={A}} extra')).toEqual({ problem: 'Only the entry itself can be here.' });
    expect(editedEntry('@misc{a}\n@misc{b}')).toEqual({ problem: 'It holds more than one entry. Add the others with Paste BibTeX.' });
    // @string and @comment aren't references.
    expect(readBib('@string{acm = "ACM"}\n@comment{x}\n@misc{k, publisher = acm # " Press"}').map((e) => [e.key, e.fields.get('publisher')])).toEqual([['k', 'acm Press']]);
  });
});

describe('the .bbl', () => {
  it('gives each cited key its number, in BibTeX’s order (plain sorts by author)', () => {
    const printed = readBbl(fixture('citations.bbl'));
    expect(printed.map((p) => p.key)).toEqual(['bennett1997', 'boyer1998', 'grover1996', 'kay2018', 'nielsen2010']);
    expect(printed[1].text).toBe(
      'Michel Boyer, Gilles Brassard, Peter H{\\o}yer, and Alain Tapp.\n\\newblock Tight bounds on quantum searching.\n\\newblock {\\em Fortschritte der Physik}, 46(4--5):493--505, 1998.',
    );
    const p = printing(bibData('citations', 'plain'), fixture('citations.bbl'))!;
    const cite = (key: string) => citeText({ command: 'cite', key }, p.cites, p.style);
    expect(cite('grover1996')).toEqual({ text: '[3]', known: true });
    expect(cite('bennett1997, boyer1998')).toEqual({ text: '[1, 2]', known: true });
    expect(cite('kay2018,unknown')).toEqual({ text: '[4, unknown]', known: false });
    expect(citeText({ command: 'cite', key: 'grover1996' }, null, p.style)).toEqual({ text: '[grover1996]', known: false });
  });

  it('prints natbib’s \\natexlab letter with authors and years, and none with numbers', () => {
    for (const [file, year] of [
      ['natbib-commands', '1994a'],
      ['natbib-commands-numbers', '1994'],
    ]) {
      const d = readDocument(fixture(`${file}.tex`));
      const refs = d.blocks.find((b) => b.kind === 'references') as Block & ReferencesData;
      const p = printing(refs, fixture(`${file}.bbl`), natbibSetup(d.preamble), styleIn(d.preamble))!;
      expect(bibPlain(p.entries.find((e) => e.key === 'shor94a')!.text), file).toBe(`Peter W. Shor. Algorithms for quantum computation. In FOCS, ${year}.`);
    }
  });

  it('numbers only items without a label, as LaTeX does; natbib numbers every item', () => {
    const items = [
      { key: 'a', label: null },
      { key: 'b', label: 'X' },
      { key: 'c', label: null },
    ];
    expect([...citeEntries(items, false)].map(([k, e]) => [k, e.num])).toEqual([
      ['a', '1'],
      ['b', 'X'],
      ['c', '2'],
    ]);
    // pdfLaTeX with natbib printed [1, Lab, 3] for such a list.
    expect([...citeEntries(items, true)].map(([k, e]) => [k, e.num])).toEqual([
      ['a', '1'],
      ['b', 'X'],
      ['c', '3'],
    ]);
  });
});

describe('the References block', () => {
  it('reads \\bibliographystyle and \\bibliography lines in either order, or \\bibliography alone', () => {
    expect(readBibLines('\\bibliographystyle{plain}', '\\bibliography{refs}')?.data).toMatchObject({ form: 'bib', name: 'refs', style: 'plain', styleAfter: false });
    expect(readBibLines('\\bibliography{refs}', '\\bibliographystyle{unsrt}')).toMatchObject({ lines: 2, data: { style: 'unsrt', styleAfter: true } });
    expect(readBibLines('\\bibliography{refs}', 'Text.')).toMatchObject({ lines: 1, data: { style: null } });
    // Two files, his answer of 2026-12-07; one naming no file stays raw LaTeX.
    expect(readBibLines('\\bibliography{a, b}', null)?.data).toMatchObject({ form: 'bib', name: 'a, b' });
    expect(bibNames('a, b')).toEqual(['a', 'b']);
    expect(bibFilesText(['a', 'b.bib', 'c'])).toBe('a.bib, b.bib and c.bib');
    expect(bibFilesText(['refs', 'more'])).toBe('refs.bib and more.bib');
    expect(readBibLines('\\bibliography{,}', null)).toBeNull();
    expect(readBibLines('\\bibliographystyle{plain}', 'Text.')).toBeNull();
    expect(readBibLines('\\bibliography{refs} % mine', null)).toBeNull();
  });

  it('reads the .bib form from a file and writes it again', () => {
    const text = fixture('citations.tex');
    const refs = refsOf(text);
    expect(refs).toMatchObject({ form: 'bib', name: 'citations', style: 'plain' });
    expect(referencesLatex(refs)).toBe('\\bibliographystyle{plain}\n\\bibliography{citations}');
    expect(referencesLatex({ ...refs, style: 'unsrt' }, '\r\n')).toBe('\\bibliographystyle{unsrt}\r\n\\bibliography{citations}');
    expect(referencesLatex({ ...refs, styleAfter: true })).toBe('\\bibliography{citations}\n\\bibliographystyle{plain}');
    expect(referencesLatex({ ...refs, style: null })).toBe('\\bibliography{citations}');
  });

  it('reads a thebibliography in a group that sets its size: items, labels, a commented-out item left as text', () => {
    const refs = refsOf(fixture('references-list.tex'));
    expect(refs.form).toBe('list');
    expect(refs.head).toBe('{\\small\n\\begin{thebibliography}{9}\\setlength{\\itemsep}{0pt}\n\n');
    expect(refs.end).toBe('\\end{thebibliography}\n}');
    expect(refs.items.map((it) => [it.key, it.label])).toEqual([
      ['nc2000', null],
      ['grover1996', 'G96'],
      ['boyer1998', null],
    ]);
    expect(refs.items[1].text).toMatch(/^L\. K\. Grover,[\s\S]*pp\.~212--219\.\n\n% \\bibitem\{left-out\} A commented-out item\.$/);
    expect(refs.items.map((it) => JSON.stringify(it.gap))).toEqual(['"\\n\\n"', '"\\n"', '"\\n\\n"']);
    expect([...printing(refs, null)!.labels]).toEqual([
      ['nc2000', '1'],
      ['grover1996', 'G96'],
      ['boyer1998', '2'],
    ]);
  });

  it('changes, adds and takes out items, keeping the others and their line breaks', () => {
    const text = fixture('references-list.tex');
    const doc = readDocument(text);
    const refs = doc.blocks.find((b) => b.kind === 'references') as Block & ReferencesData;
    const write = (items: ReferencesData['items']) =>
      writeDocument({ ...doc, blocks: doc.blocks.map((b) => (b === refs ? { ...refs, items, source: undefined } : b)) });

    // Unchanged items, written fresh, are the same bytes.
    expect(write(refs.items)).toBe(text);

    const changed = write(changeItem(refs.items, 0, { text: 'M. A. Nielsen and I. L. Chuang, \\emph{QCQI}, 2010.' }));
    expect(changed).toBe(
      text.replace(
        '\\bibitem{nc2000} M. A. Nielsen and I. L. Chuang,\n  \\emph{Quantum Computation and Quantum Information},\n  Cambridge University Press, 2000.',
        '\\bibitem{nc2000} M. A. Nielsen and I. L. Chuang, \\emph{QCQI}, 2010.',
      ),
    );

    const added = write(addItem(refs.items, 'kay2018', 'A. Kay, Tutorial on the Quantikz package, 2018.'));
    expect(added).toBe(text.replace('46 (1998), 493--505.\n\n\\end', '46 (1998), 493--505.\n\n\\bibitem{kay2018} A. Kay, Tutorial on the Quantikz package, 2018.\n\n\\end'));

    const lastOut = write(removeItem(refs.items, 2));
    expect(lastOut).toMatch(/A commented-out item\.\n\n\\end\{thebibliography\}/);
    const firstOut = write(removeItem(refs.items, 0));
    expect(firstOut).toContain('{9}\\setlength{\\itemsep}{0pt}\n\n\\bibitem[G96]{grover1996}');

    // Into an empty list.
    expect(addItem([], 'a', 'A.')).toEqual([{ key: 'a', label: null, text: 'A.', gap: '\n' }]);
  });

  it('refuses keys \\cite can’t use', () => {
    expect(keyProblem('grover1996', [])).toBeNull();
    expect(keyProblem('', [])).toMatch(/needs a key/);
    expect(keyProblem('a b', [])).toMatch(/spaces, commas/);
    expect(keyProblem('a,b', [])).toMatch(/spaces, commas/);
    expect(keyProblem('nc2000', ['nc2000'])).toBe('nc2000 is already a key here.');
  });

  it('names the .bib and the heading', () => {
    expect(bibPath('/Users/r/paper/main.tex', 'refs')).toBe('/Users/r/paper/refs.bib');
    expect(bibPath('/Users/r/paper/main.tex', '../shared/all.bib')).toBe('/Users/r/paper/../shared/all.bib');
    expect(newBibName('/Users/r/My Paper.tex')).toBe('My-Paper');
    expect(listHeading('\\documentclass{article}')).toBe('References');
    expect(listHeading('\\documentclass[11pt]{report}')).toBe('Bibliography');
  });

  // v0.4 step 1, his pick of 2026-12-07: as the PDFs of the REVTeX fixtures
  // print it (checked with pdfLaTeX): APS's journals put a short rule where
  // the heading would be, RMP and AIP's a heading.
  it('has no heading over REVTeX APS lists, only a rule', () => {
    expect(listHead(fixture('revtex-aps.tex'))).toEqual({ rule: 72 / 246 });
    expect(listHead(fixture('revtex41-aps.tex'))).toEqual({ rule: 245.5 / 510 });
    expect(listHead(fixture('revtex41-prb.tex'))).toEqual({ rule: 245.5 / 510 });
    expect(listHead('\\documentclass{revtex4-2}')).toEqual({ rule: 245.5 / 510 });
    expect(listHead(fixture('revtex-rmp.tex'))).toEqual({ text: 'References' });
    expect(listHead(fixture('revtex-aip.tex'))).toEqual({ text: 'References' });
    expect(listHead(fixture('revtex-jor.tex'))).toEqual({ text: 'References' });
    // AIP's reprint prints the list under no heading (checked 2026-12-08).
    expect(listHead('\\documentclass[aip,jcp,reprint]{revtex4-2}')).toBeNull();
    // The list's numbers as REVTeX's styles print them (v0.5 step 1).
    expect(listNumber(fixture('revtex-aip.tex'))).toBe('raised');
    expect(listNumber('\\documentclass[aip,cp]{revtex4-2}')).toBe('dot');
    expect(listNumber(fixture('revtex-aps.tex'))).toBe('brackets');
    expect(listNumber(fixture('revtex41-prb.tex'))).toBe('raised');
    expect(listNumber('\\documentclass[aps,pra,superbib]{revtex4-2}')).toBe('raised');
    expect(listNumber('\\documentclass{article}')).toBe('brackets');
    expect(listHead('% \\documentclass[aps,prl]{revtex4-2}\n\\documentclass{article}')).toEqual({ text: 'References' });
    expect(revtexOf('\\documentclass[osa,twocolumn]{revtex4-2}')).toEqual({ cls: 'revtex4-2', society: 'osa', journal: null });
    expect(revtexOf('\\documentclass[twocolumn]{revtex4-1}')).toEqual({ cls: 'revtex4-1', society: 'aps', journal: 'pra' });
  });

  // The cite popup's Use natbib (his pick of 2026-12-07).
  it('loads natbib with numbers and names natbib\'s version of a style', () => {
    expect(natbibTwin('plain')).toBe('plainnat');
    expect(natbibTwin('unsrt')).toBe('unsrtnat');
    expect(natbibTwin('abbrv')).toBe('abbrvnat');
    expect(natbibTwin('alpha')).toBeNull();
    expect(natbibTwin(null)).toBeNull();
    expect(addPackages('\\documentclass{article}\n\\usepackage{amsmath}\n\\title{x}', ['natbib'])).toBe('\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage[numbers]{natbib}\n\\title{x}');
    const pre = addPackages('\\documentclass{article}\n', ['natbib']);
    expect(natbibSetup(pre)?.punct.numbers).toBe(true);
  });
});

describe('theorem numbers and labels after displays', () => {
  it('match pdfLaTeX’s .aux for theorems.tex', () => {
    // pdfLaTeX's .aux for tests/fixtures/theorems.tex (TeX Live 2026, 2026-12-07).
    const doc = readDocument(fixture('theorems.tex'));
    const labels = numbering(doc.blocks, counting(doc.preamble)).labels;
    expect(Object.fromEntries(labels)).toEqual({
      'sec:first': '1',
      'thm:a': '1',
      'after:thm': '1',
      'lem:b': '2',
      'prop:c': '1.1',
      'eq:one': '1',
      'after:eq': '1',
      'in:proof': '1',
      'rem:d': '1',
      'prop:e': '2.1',
      'cor:f': '1',
      'eq:in-thm': '2',
      'after:eq-in-thm': '3',
      'eq:row1': '3',
      'eq:tagged': '*',
      'after:unnumbered': '2',
      'eq:gather1': '4',
      'eq:gather2': '5',
      'eq:multline': '6',
      'sec:third': '2.1',
      'prop:g': '2.2',
    });
  });

  it('reads \\newtheorem’s three forms, \\newtheorem* and \\numberwithin', () => {
    const c = counting(
      '\\newtheorem{theorem}{Theorem}\n\\newtheorem{lemma}[theorem]{Lemma}\n\\newtheorem{definition}{Definition}[section]\n\\newtheorem*{claim}{Claim}\n% \\newtheorem{gone}{Gone}\n\\numberwithin{equation}{section}',
    );
    expect(Object.fromEntries(c.theorems)).toEqual({ theorem: 'theorem', lemma: 'theorem', definition: 'definition', claim: null });
    expect(Object.fromEntries(c.within)).toEqual({ definition: 1, equation: 1 });
  });

  it('numbers equations within sections with \\numberwithin', () => {
    const doc = readDocument(
      '\\documentclass{article}\n\\usepackage{amsmath}\n\\numberwithin{equation}{section}\n\\begin{document}\n\\section{A}\n\\begin{equation}\n  x\n  \\label{a}\n\\end{equation}\n\\section{B}\n\\begin{equation}\n  y\n  \\label{b}\n\\end{equation}\n\\end{document}\n',
    );
    const n = numbering(doc.blocks, counting(doc.preamble));
    expect([...n.equation.values()]).toEqual([['1.1'], ['2.1']]);
    expect(n.labels.get('b')).toBe('2.1');
  });
});
