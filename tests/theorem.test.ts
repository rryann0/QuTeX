// Theorem blocks (docs/SPEC.md, "Theorem"): what a preamble says about them,
// an environment's note and label, the lines the app adds, their numbers,
// and an edit inside one leaving the rest of it byte for byte.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { addTheoremLines, headLatex, kindOf, noteFits, noteIn, readHead, theoremsOf, withNote } from '../src/latex/theorem.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import type { Block, TheoremData } from '../src/latex/model.ts';
import { equationShown } from '../src/editor/katex.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

describe('the preamble', () => {
  it('gives the look: amsthm, plain LaTeX or IEEEtran', () => {
    expect(theoremsOf('\\documentclass{article}\n\\usepackage{amsthm}\n').look).toBe('amsthm');
    expect(theoremsOf('\\documentclass{article}\n\\usepackage{thmtools}\n').look).toBe('amsthm');
    expect(theoremsOf('\\documentclass{amsart}\n').look).toBe('amsthm');
    expect(theoremsOf('\\documentclass[aps,pra]{revtex4-2}\n').look).toBe('latex');
    expect(theoremsOf('\\documentclass[conference]{IEEEtran}\n').look).toBe('ieee');
    expect(theoremsOf('\\documentclass[conference]{IEEEtran}\n\\usepackage{amsthm}\n').look).toBe('amsthm');
    // A commented-out package doesn't count.
    expect(theoremsOf('\\documentclass{article}\n%\\usepackage{amsthm}\n').look).toBe('latex');
  });

  it('reads each \\newtheorem: its name, amsthm style and counter', () => {
    const t = theoremsOf(fixture('theorems-amsthm.tex').split('\\begin{document}')[0]);
    expect(kindOf(t, 'theorem')).toEqual({ env: 'theorem', title: 'Theorem', style: 'plain', counter: 'theorem', within: 'section' });
    expect(kindOf(t, 'lemma')?.counter).toBe('theorem');
    expect(kindOf(t, 'claim')?.counter).toBeNull(); // \newtheorem*
    expect(kindOf(t, 'definition')?.style).toBe('definition');
    expect(kindOf(t, 'remark')?.style).toBe('remark');
    // Not in the preamble: a common name is still a kind; anything else isn't.
    expect(kindOf(t, 'conjecture')?.title).toBe('Conjecture');
    expect(kindOf(t, 'center')).toBeNull();
  });

  it('prints every kind in plain style without amsthm', () => {
    const t = theoremsOf('\\documentclass{article}\n\\theoremstyle{definition}\n\\newtheorem{definition}{Definition}\n');
    expect(kindOf(t, 'definition')?.style).toBe('plain');
  });
});

// Against the PDFs of both packages, 2026-12-19.
describe('thmtools and keytheorems', () => {
  const thmtools = theoremsOf(String.raw`\documentclass{article}\usepackage{amsthm,thmtools}
\declaretheorem{theorem}\declaretheorem[sibling=theorem]{lemma}\declaretheorem[name=Claim,numberwithin=section]{clm}
\declaretheorem[style=remark,numbered=no]{rmk}\declaretheorem[numberlike=clm,name={Main result}]{main,mainb}`);
  const key = theoremsOf('\\documentclass{article}\\usepackage{keytheorems}\n\\newkeytheorem{theorem}[parent=section]\\newkeytheorem{fact}[sibling=theorem]\\newkeytheorem{example}[style=definition, parent=section]');

  it('reads the lines that make their kinds', () => {
    expect([...thmtools.kinds.values()].map(({ made, ...k }) => (expect(made).toBe('thmtools'), k))).toEqual([
      { env: 'theorem', title: 'Theorem', style: 'plain', counter: 'theorem' },
      { env: 'lemma', title: 'Lemma', style: 'plain', counter: 'theorem' },
      { env: 'clm', title: 'Claim', style: 'plain', counter: 'clm', within: 'section' },
      { env: 'rmk', title: 'Rmk', style: 'remark', counter: null },
      { env: 'main', title: 'Main result', style: 'plain', counter: 'clm' },
      { env: 'mainb', title: 'Main result', style: 'plain', counter: 'clm' },
    ]);
    expect([...key.kinds.values()].map((k) => [k.title, k.counter, k.within, k.style].join())).toEqual(['Theorem,theorem,section,plain', 'Fact,theorem,,plain', 'Example,example,section,definition']);
  });
  it('shows the note among the options, and only where there are options', () => {
    const note = (s: string, t = key) => noteIn(s, t);
    expect(note("note=OAI's main step, store=oai-main")).toEqual({ note: "OAI's main step" });
    expect(note('note={Ancilla compression},restate=AncillaCompression,label=t1')).toEqual({ note: 'Ancilla compression', label: 't1' });
    expect(note('restate=SizeDep')).toEqual({ note: null });
    for (const t of [key, thmtools]) expect(note('The case $A=B=0$', t)).toEqual({ note: 'The case $A=B=0$' });
    expect(note('name=Named,label=t2', thmtools)).toEqual({ note: 'Named', label: 't2' });
    // thmtools has no note option: printed as it stands.
    expect(note('note=A, store=b', thmtools)).toEqual({ note: 'note=A, store=b' });
    expect(note('name=A', theoremsOf('\\usepackage{amsthm}'))).toEqual({ note: 'name=A' });
  });
  it('changes the note and keeps the other options', () => {
    expect(withNote('note = Old, store=a', 'New', key)).toBe('note = New, store=a');
    expect(withNote('note={Old},restate=A', 'New, longer', key)).toBe('note={New, longer},restate=A');
    expect(withNote('restate=A', 'New', key)).toBe('note=New, restate=A');
    expect(withNote('restate=A', 'New', thmtools)).toBe('name=New, restate=A');
    expect(withNote('note={Old},restate=A', null, key)).toBe('restate=A');
    expect(withNote('name=Old', null, thmtools)).toBeNull();
    expect(withNote('Old', 'New', thmtools)).toBe('New');
  });
  it('a label given as an option is the theorem’s', () => {
    const doc = readDocument('\\documentclass{article}\n\\usepackage{keytheorems}\n\\newkeytheorem{theorem}[parent=section]\n\\begin{document}\n\\section{A}\n\n\\begin{theorem}[note=N,label=t1]\nx\n\\end{theorem}\n\\end{document}\n');
    expect(numbering(doc.blocks, counting(doc.preamble)).labels.get('t1')).toBe('1.1');
  });
});

describe('the head', () => {
  it('reads a note on the \\begin line and a label on it or the next', () => {
    expect(readHead('[Grover]\\label{thm:g}\nText')).toEqual({ note: 'Grover', label: 'thm:g', bodyStart: 21 });
    expect(readHead('\n\\label{lem:b}\nText')).toEqual({ label: 'lem:b', bodyStart: 14 });
    expect(readHead('[Proof of Lemma~\\ref{a}]\nText')?.note).toBe('Proof of Lemma~\\ref{a}');
    expect(readHead('[{a]b}]\nText')?.note).toBe('{a]b}');
    expect(readHead('\nText')).toEqual({ bodyStart: 0 });
  });

  it('keeps a note that doesn’t close, or holds a paragraph break or %, out', () => {
    expect(readHead('[open\nText')).toBeNull();
    expect(readHead('[a\n\nb]\nText')).toBeNull();
    expect(readHead('[a % b]\nText')).toBeNull();
  });

  it('writes the \\begin line, and refuses a note that can’t go in brackets', () => {
    expect(headLatex('lemma', 'Key', 'lem:k')).toBe('\\begin{lemma}[Key]\\label{lem:k}');
    expect(headLatex('proof', undefined, undefined)).toBe('\\begin{proof}');
    expect(noteFits('see [3]')).toBe(false);
    expect(noteFits('see {[3]}')).toBe(true);
    expect(noteFits('a}b{')).toBe(false);
  });
});

describe('the lines added', () => {
  it('adds amsthm and a \\newtheorem line to a file with no kinds', () => {
    const pre = '\\documentclass{article}\n\\usepackage{amsmath}\n\n\\title{T}\n';
    const r = addTheoremLines(pre, ['theorem']);
    expect(r.amsthm).toBe(true);
    expect(r.added).toEqual(['\\newtheorem{theorem}{Theorem}']);
    expect(r.preamble).toBe('\\documentclass{article}\n\\usepackage{amsmath}\n\\newtheorem{theorem}{Theorem}\n\n\\title{T}\n');
  });

  it('numbers a new kind as the file’s own lines are, after the last of them', () => {
    const pre = fixture('theorems-amsthm.tex').split('\\begin{document}')[0];
    const r = addTheoremLines(pre, ['proposition', 'definition', 'proof']);
    expect(r.amsthm).toBe(false);
    // The lines go after \newtheorem{remark}, in remark style there.
    expect(r.preamble).toContain('\\newtheorem{remark}{Remark}\n\\theoremstyle{plain}\n\\newtheorem{proposition}[theorem]{Proposition}\n');
    expect(r.added).toEqual(['\\newtheorem{proposition}[theorem]{Proposition}']); // definition is there already
  });

  it('gives each kind its own counter when the file’s lines share none', () => {
    const pre = '\\documentclass{article}\n\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}\n\\newtheorem{lemma}{Lemma}\n';
    const r = addTheoremLines(pre, ['definition']);
    expect(r.preamble).toBe(`${pre}\\theoremstyle{definition}\n\\newtheorem{definition}{Definition}\n`);
  });

  it('writes Example and Remark in the styles the arXiv papers give them, where amsthm has styles', () => {
    const pre = '\\documentclass{article}\n\\usepackage{amsthm}\n\\newtheorem{theorem}{Theorem}[section]\n\\newtheorem{lemma}[theorem]{Lemma}\n';
    const r = addTheoremLines(pre, ['example', 'remark']);
    expect(r.preamble).toBe(`${pre}\\theoremstyle{definition}\n\\newtheorem{example}[theorem]{Example}\n\\theoremstyle{remark}\n\\newtheorem{remark}[theorem]{Remark}\n`);
    const kinds = theoremsOf(r.preamble).kinds;
    expect([kinds.get('example')?.style, kinds.get('remark')?.style]).toEqual(['definition', 'remark']);
    // Plain LaTeX has no \theoremstyle: its lines alone, printed in its one style.
    const revtex = fixture('theorems-revtex.tex').split('\\begin{document}')[0];
    expect(addTheoremLines(revtex, ['remark']).added).toEqual(['\\newtheorem{remark}{Remark}']);
    expect(addTheoremLines(revtex, ['remark']).preamble).not.toContain('\\theoremstyle');
  });

  it('wants amsthm for a proof in plain LaTeX, not in IEEEtran or with the file’s own proof', () => {
    const revtex = fixture('theorems-revtex.tex').split('\\begin{document}')[0];
    expect(addTheoremLines(revtex, ['proof'])).toEqual({ preamble: revtex, amsthm: true, added: [] });
    const ieee = fixture('theorems-ieee.tex').split('\\begin{document}')[0];
    expect(addTheoremLines(ieee, ['IEEEproof']).amsthm).toBe(false);
    const own = `${revtex}\\newenvironment{proof}{\\textit{Proof.}}{}\n`;
    expect(addTheoremLines(own, ['proof']).amsthm).toBe(false);
  });

  it('keeps Windows line endings', () => {
    const pre = '\\documentclass{article}\r\n\\usepackage{amsthm}\r\n\\newtheorem{theorem}{Theorem}\r\n';
    expect(addTheoremLines(pre, ['lemma']).preamble).toBe(`${pre}\\newtheorem{lemma}{Lemma}\r\n`);
  });
});

describe('reading and numbering', () => {
  const doc = readDocument(fixture('theorems-amsthm.tex'));
  const thms = doc.blocks.filter((b): b is TheoremData & Block => b.kind === 'theorem');

  it('reads each environment as a theorem block holding its own blocks', () => {
    expect(thms.map((t) => t.env)).toEqual(['definition', 'theorem', 'lemma', 'proof', 'corollary', 'proof', 'remark', 'claim']);
    const lemma = thms[2];
    expect(lemma.blocks.map((b) => b.kind)).toEqual(['paragraph', 'equation']);
    expect(thms[5].note).toBe('Proof of Corollary~\\ref{cor:queries}');
  });

  it('numbers them as pdfLaTeX did (its .aux)', () => {
    const n = numbering(doc.blocks, counting(doc.preamble));
    expect(Object.fromEntries(n.labels)).toEqual({ 'def:oracle': '1', 'thm:grover': '1.1', 'lem:rotation': '2.1', 'eq:angle': '1', 'cor:queries': '2.2' });
    expect(thms.map((t) => n.theorem.get(t.id) ?? '')).toEqual(['1', '1.1', '2.1', '', '2.2', '', '1', '']);
  });

  it('writes an edit inside one fresh and keeps every other byte', () => {
    const text = fixture('theorems-amsthm.tex');
    const d = readDocument(text);
    const lemma = d.blocks.find((b) => b.kind === 'theorem' && b.env === 'lemma') as TheoremData & Block;
    const p = lemma.blocks[0];
    if (p.kind !== 'paragraph') throw new Error('expected a paragraph');
    p.content = [{ type: 'text', text: 'Each iteration turns the state.', marks: [] }];
    p.source = undefined;
    lemma.source = undefined;
    const out = writeDocument(d);
    const before = text.slice(0, text.indexOf('Each iteration turns'));
    expect(out.startsWith(before)).toBe(true);
    expect(out).toContain('\\begin{lemma}\\label{lem:rotation}\nEach iteration turns the state.\n\\begin{equation}\\label{eq:angle}\n  \\sin\\theta = \\frac{1}{\\sqrt{N}}.\n\\end{equation}\n\\end{lemma}');
    expect(out.slice(out.indexOf('\\end{lemma}'))).toBe(text.slice(text.indexOf('\\end{lemma}')));
  });
});

describe('drawing', () => {
  it('leaves \\qedhere out of what KaTeX draws', () => {
    expect(equationShown('equation', true, 'x = 1 \\qedhere \\label{eq:x}', ['1']).shown).toBe('x = 1  ');
  });
});
