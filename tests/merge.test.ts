// Git sync, part b (v0.5 step 6): the merge that settles what Git's line by
// line merge couldn't, block by block for a .tex, reference by reference for
// a .bib, and what is left to pick.
import { describe, expect, it } from 'vitest';
import { applyPick, changedBy, inPlace, locate, mergeBib, mergeFile, mergeLines, mergeTex } from '../src/git/merge.ts';

const PRE = '\\documentclass{article}\n\\usepackage{amsmath}\n\\begin{document}\n';
const doc = (...blocks: string[]) => `${PRE}${blocks.join('\n\n')}\n\\end{document}\n`;
const ONE = '\\section{One}';
const A = 'We are given N items, one of which is marked.';
const B = 'Grover’s algorithm finds it after about sqrt N queries.';
const TWO = '\\section{Two}';
const C = 'Start from the uniform superposition.';
const EQ = '\\begin{equation}\nD = 2|s><s| - I.\n\\end{equation}';
const BASE = doc(ONE, A, B, TWO, C, EQ);

describe('mergeTex', () => {
  it('takes each side’s changes to different blocks, byte for byte', () => {
    const ours = doc(ONE, A.replace('N items', 'N = 4 items'), B, TWO, C, EQ);
    const theirs = doc(ONE, A, B, TWO, C.replace('uniform', 'equal'), EQ);
    expect(mergeTex(BASE, ours, theirs)).toEqual({ text: doc(ONE, A.replace('N items', 'N = 4 items'), B, TWO, C.replace('uniform', 'equal'), EQ), parts: [] });
  });

  it('merges a block changed on both sides line by line when the lines differ', () => {
    const base = doc(ONE, 'First line\nsecond line\nthird line.');
    const m = mergeTex(base, doc(ONE, 'First line, here\nsecond line\nthird line.'), doc(ONE, 'First line\nsecond line\nthird line, there.'));
    expect(m).toEqual({ text: doc(ONE, 'First line, here\nsecond line\nthird line, there.'), parts: [] });
  });

  it('asks about a block changed on both sides, leaving this side’s in place', () => {
    const mine = A.replace('one of which', 'exactly one of which');
    const theirs = A.replace('marked', 'marked by the oracle');
    const m = mergeTex(BASE, doc(ONE, mine, B, TWO, C, EQ), doc(ONE, theirs, B, TWO, C.replace('uniform', 'equal'), EQ));
    expect(m.text).toBe(doc(ONE, mine, B, TWO, C.replace('uniform', 'equal'), EQ));
    expect(m.parts).toEqual([{ kind: 'changed', yours: `\n\n${mine}`, theirs: `\n\n${theirs}`, base: `\n\n${A}`, at: m.text.indexOf(`\n\n${mine}`), region: 'blocks', what: 'a paragraph in “One”', count: 'paragraph', blocks: [1, 2] }]);
  });

  it('asks about blocks added on both sides at the same spot (his pick)', () => {
    const m = mergeTex(BASE, doc(ONE, A, B, 'Mine, new.', TWO, C, EQ), doc(ONE, A, B, 'Theirs, new.', TWO, C, EQ));
    expect(m.text).toBe(doc(ONE, A, B, 'Mine, new.', TWO, C, EQ));
    expect(m.parts).toMatchObject([{ kind: 'added', yours: '\n\nMine, new.', theirs: '\n\nTheirs, new.', base: '', what: 'a paragraph in “One”', blocks: [3, 4] }]);
  });

  it('asks about a block changed on one side and deleted on the other', () => {
    const rewritten = B.replace('about', 'roughly');
    const here = mergeTex(BASE, doc(ONE, A, rewritten, TWO, C, EQ), doc(ONE, A, TWO, C, EQ));
    expect(here.text).toBe(doc(ONE, A, rewritten, TWO, C, EQ));
    expect(here.parts).toMatchObject([{ kind: 'deleted-there', yours: `\n\n${rewritten}`, theirs: '', base: `\n\n${B}`, blocks: [2, 3] }]);
    const there = mergeTex(BASE, doc(ONE, A, TWO, C, EQ), doc(ONE, A, rewritten, TWO, C, EQ));
    expect(there.text).toBe(doc(ONE, A, rewritten, TWO, C, EQ));
    expect(there.parts).toMatchObject([{ kind: 'deleted-here', yours: '', theirs: `\n\n${rewritten}`, blocks: [2, 3] }]);
    expect(inPlace(there.parts[0])).toBe(`\n\n${rewritten}`);
  });

  it('deletes a block deleted on one side and left alone on the other, keeping what was added beside it', () => {
    const m = mergeTex(BASE, doc(ONE, A, TWO, C, EQ), doc(ONE, A, B, 'Added there.', TWO, C, EQ));
    expect(m).toEqual({ text: doc(ONE, A, 'Added there.', TWO, C, EQ), parts: [] });
  });

  it('merges the preamble line by line, asking when both added there', () => {
    const ours = BASE.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{braket}\n');
    const theirs = BASE.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{tikz}\n');
    const m = mergeTex(BASE, ours, theirs);
    expect(m.text).toBe(ours);
    expect(m.parts).toEqual([{ kind: 'added', yours: '\\usepackage{braket}\n', theirs: '\\usepackage{tikz}\n', base: '', at: ours.indexOf('\\usepackage{braket}'), region: 'preamble', what: 'the preamble', count: 'preamble' }]);
    const both = applyPick(m.text, m.parts[0], 'both')!;
    expect(both).toBe(BASE.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{tikz}\n\\usepackage{braket}\n'));
  });

  it('names a run of blocks and an equation', () => {
    const m = mergeTex(BASE, doc(ONE, A, B, TWO, C, EQ.replace('I.', 'I .')), doc(ONE, A, B, TWO, C, EQ.replace('2|s>', '2 |s>')));
    expect(m.parts).toMatchObject([{ kind: 'changed', what: 'equation (1)', count: 'equation' }]);
  });
});

describe('mergeBib', () => {
  const ref = (key: string, title: string) => `@article{${key},\n  title = {${title}},\n}\n`;
  const BIB = `% refs\n${ref('grover1996', 'A fast quantum search')}\n${ref('nielsen2010', 'Quantum computation')}`;
  it('keeps the references added on either side, wherever they were added', () => {
    const ours = `${BIB}\n${ref('mine2020', 'Mine')}`;
    const theirs = `${BIB}\n${ref('theirs2021', 'Theirs')}`;
    // Theirs right after the reference it follows there, as Keep both puts theirs first.
    expect(mergeBib(BIB, ours, theirs)).toEqual({ text: `${BIB}\n${ref('theirs2021', 'Theirs')}\n${ref('mine2020', 'Mine')}`, parts: [] });
  });
  it('asks about one reference changed on both sides', () => {
    const m = mergeBib(BIB, BIB.replace('A fast quantum search', 'A fast quantum search algorithm'), BIB.replace('A fast quantum search', 'Fast quantum search'));
    expect(m.parts).toMatchObject([{ kind: 'changed', what: 'the reference grover1996', count: 'reference', region: 'lines' }]);
    expect(m.text).toBe(BIB.replace('A fast quantum search', 'A fast quantum search algorithm'));
    expect(applyPick(m.text, m.parts[0], 'theirs')).toBe(BIB.replace('A fast quantum search', 'Fast quantum search'));
  });
  it('asks about a reference deleted here and changed there', () => {
    const ours = `% refs\n${ref('grover1996', 'A fast quantum search')}`;
    const m = mergeBib(BIB, ours, BIB.replace('Quantum computation', 'Quantum computation and quantum information'));
    expect(m.parts).toMatchObject([{ kind: 'deleted-here', what: 'the reference nielsen2010' }]);
    expect(applyPick(m.text, m.parts[0], 'delete')).toBe(ours);
  });
});

describe('mergeLines and mergeFile', () => {
  it('merges other text files line by line, naming the lines that clash', () => {
    const m = mergeLines('a\nb\nc\nd\n', 'a\nB here\nc\nd\n', 'a\nB there\nc\nD\n');
    expect(m.text).toBe('a\nB here\nc\nD\n');
    expect(m.parts).toMatchObject([{ kind: 'changed', yours: 'B here\n', theirs: 'B there\n', what: 'line 2', count: 'passage' }]);
  });
  it('asks about a line deleted on one side and changed on the other', () => {
    const m = mergeLines('a\nb\nc\n', 'a\nc\n', 'a\nB\nc\n');
    expect(m.parts).toMatchObject([{ kind: 'deleted-here', theirs: 'B\n' }]);
  });
  it('asks about a whole file deleted on one side', () => {
    expect(mergeFile('notes.txt', 'x\n', null, 'y\n')).toEqual({ text: 'y\n', parts: [{ kind: 'deleted-here', yours: '', theirs: 'y\n', base: 'x\n', at: 0, region: 'whole', what: 'the whole file', count: 'file' }] });
    expect(mergeFile('refs.bib', '', '@misc{a,}\n', '@misc{b,}\n').parts).toEqual([]);
  });
});

describe('picking', () => {
  it('finds the text in place nearest where it was, and gives up when it was changed since', () => {
    expect(locate('x y x y x', 'x', 5)).toBe(4);
    const m = mergeTex(BASE, doc(ONE, A, B, 'Mine, new.', TWO, C, EQ), doc(ONE, A, B, 'Theirs, new.', TWO, C, EQ));
    const p = m.parts[0];
    expect(applyPick(m.text, p, 'yours')).toBe(m.text);
    expect(applyPick(m.text, p, 'theirs')).toBe(doc(ONE, A, B, 'Theirs, new.', TWO, C, EQ));
    expect(applyPick(m.text, p, 'both')).toBe(doc(ONE, A, B, 'Theirs, new.', 'Mine, new.', TWO, C, EQ));
    expect(applyPick(m.text.replace('Mine, new.', 'Mine, edited.'), p, 'theirs')).toBeNull();
  });
  it('says who changed a part there, and who deleted it', () => {
    const m = mergeTex(BASE, doc(ONE, A.replace('items', 'things'), B, TWO, C, EQ), doc(ONE, A.replace('items', 'objects'), B, TWO, C, EQ));
    const theirs = doc(ONE, A.replace('items', 'objects'), B, TWO, C, EQ);
    const history = [
      { who: 'C. Third', when: 3, text: theirs.replace(C, 'Later.') },
      { who: 'A. Coauthor', when: 2, text: theirs },
      { who: 'B. Other', when: 1, text: BASE },
    ];
    expect(changedBy(history, m.parts[0])?.who).toBe('A. Coauthor');
    const gone = mergeTex(BASE, doc(ONE, A, B.replace('about', 'roughly'), TWO, C, EQ), doc(ONE, A, TWO, C, EQ));
    expect(changedBy([{ who: 'D', when: 2, text: doc(ONE, A, TWO, C, EQ) }, { who: 'E', when: 1, text: BASE }], gone.parts[0])?.who).toBe('D');
    expect(changedBy([], gone.parts[0])).toBeNull();
  });
});
