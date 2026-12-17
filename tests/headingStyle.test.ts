// Headings shown as printed (2026-12-17): which levels a preamble restyles.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { restyledHeadings, unnumberedHeadings } from '../src/latex/headingStyle.ts';

const levels = (preamble: string) => [...restyledHeadings(preamble)].sort();

describe('restyledHeadings', () => {
  it('reads titlesec’s \\titleformat in the resume layout as the section level', () => {
    const resume = readFileSync(new URL('../scripts/looks/raw/resume-layout.tex', import.meta.url), 'utf8');
    expect(levels(resume.split('\\begin{document}')[0])).toEqual([1]);
  });
  it('takes titlesec with options, or \\allsectionsfont, as every level', () => {
    expect(levels('\\usepackage[sc]{titlesec}')).toEqual([1, 2, 3]);
    expect(levels('\\usepackage{sectsty}\n\\allsectionsfont{\\sffamily}')).toEqual([1, 2, 3]);
  });
  it('reads sectsty’s fonts and a heading command defined anew, level by level', () => {
    expect(levels('\\usepackage{sectsty}\n\\subsectionfont{\\itshape}')).toEqual([2]);
    expect(levels('\\renewcommand{\\section}{\\@startsection{section}{1}{0pt}{1ex}{1ex}{\\large}}')).toEqual([1]);
    expect(levels('\\renewcommand\\subsubsection{x}\n\\titleformat*{\\subsection}{\\bfseries}')).toEqual([2, 3]);
  });
  it('leaves out spacing alone, comments and plain preambles', () => {
    expect(levels('\\usepackage{titlesec}\n\\titlespacing{\\section}{0pt}{1ex}{1ex}')).toEqual([]);
    expect(levels('% \\titleformat{\\section}{\\scshape}{}{0em}{}\n\\usepackage{amsmath}')).toEqual([]);
    expect(levels('\\documentclass{article}\n\\usepackage{graphicx}\n\\newcommand{\\sectionmark}{}')).toEqual([]);
  });
});

describe('unnumberedHeadings', () => {
  const levels = (preamble: string) => [...unnumberedHeadings(preamble)].sort();
  it('reads an empty label in titlesec’s long form as no number', () => {
    const resume = readFileSync(new URL('../scripts/looks/raw/resume-layout.tex', import.meta.url), 'utf8');
    expect(levels(resume.split('\\begin{document}')[0])).toEqual([1]);
    expect(levels('\\titleformat{\\subsection}[runin]{\\bfseries}{}{0pt}{}')).toEqual([2]);
  });
  it('keeps the number when the label prints one, in the short form, and in comments', () => {
    expect(levels('\\titleformat{\\section}{\\bfseries}{\\thesection}{1em}{}')).toEqual([]);
    expect(levels('\\titleformat*{\\section}{\\bfseries}')).toEqual([]);
    expect(levels('% \\titleformat{\\section}{\\bfseries}{}{0em}{}')).toEqual([]);
  });
});
