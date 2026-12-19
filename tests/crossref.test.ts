// What \cref, \Cref and \autoref show, against the text of pdfLaTeX's PDFs
// for the same document (TeX Live 2026, read on 2026-12-18).

import { describe, expect, it } from 'vitest';
import { refText } from '../src/editor/plugins.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';

const BODY = String.raw`\begin{document}
\section{One}\label{s1}
\subsection{Sub}\label{s11}
\begin{equation}a\label{e1}\end{equation}
\begin{equation}b\label{e2}\end{equation}
\begin{equation}c\label{e3}\end{equation}
\begin{equation}d\label{e4}\end{equation}
\begin{figure}[ht]x\caption{F}\label{f1}\end{figure}
\begin{figure}[ht]x\caption{F}\label{f2}\end{figure}
\begin{table}[ht]x\caption{T}\label{t1}\end{table}
\begin{theorem}\label{th1}x\end{theorem}
\begin{lemma}\label{l2}x\end{lemma}
\begin{claim}\label{c1}x\end{claim}
\appendix
\section{App}\label{a1}
\subsection{Appsub}\label{a11}
\end{document}
`;
const THEOREMS = String.raw`\newtheorem{theorem}{Theorem}\newtheorem{lemma}[theorem]{Lemma}\newtheorem{claim}{Claim}`;

// Every \cref of `keys` as the document with this preamble shows it.
function shown(cls: string, load: string, command: string, keys: string, ownTex = false): string {
  const doc = readDocument(`\\documentclass{${cls}}\n\\usepackage{amsthm,hyperref}\n${load}\n${THEOREMS}\n${BODY}`);
  const ctx = { counting: counting(doc.preamble), ownTex } as Parameters<typeof refText>[0]['ctx'];
  const numbers = numbering(doc.blocks, ctx.counting);
  return keys
    .split(' ')
    .map((k) => refText({ numbers, printing: null, ctx }, command, k).replace(/[\u00a0\u2009]/g, ' '))
    .join('; ');
}

const EACH = 's1 s11 e1 f1 t1 th1 l2 c1 a1';
const LISTS = 'e1,e2 e1,e2,e3 e4,e1,e2 e1,e3 f1,t1 f1,t1,e1 f1,f2,t1 s1,s11 e1,nope';

describe('cleveref and hyperref', () => {
  const plain = String.raw`\usepackage{cleveref}`;

  it('\\cref: the short names, one label and several', () => {
    expect(shown('article', plain, 'cref', `${EACH} a11`)).toBe('section 1; section 1.1; eq. (1); fig. 1; table 1; theorem 1; theorem 2; claim 1; section A; section A.1');
    expect(shown('article', plain, 'cref', LISTS)).toBe(
      'eqs. (1) and (2); eqs. (1) to (3); eqs. (1), (2) and (4); eqs. (1) and (3); fig. 1 and table 1; fig. 1, table 1, and eq. (1); figs. 1 and 2 and table 1; sections 1 and 1.1; eq. (1) and ??',
    );
  });

  it('\\Cref: whole names with a capital on the first', () => {
    expect(shown('article', plain, 'Cref', EACH)).toBe('Section 1; Section 1.1; Equation (1); Figure 1; Table 1; Theorem 1; Theorem 2; Claim 1; Section A');
    expect(shown('article', plain, 'Cref', 'e1,e2 f1,t1')).toBe('Equations (1) and (2); Figure 1 and table 1');
  });

  it('the options capitalise and noabbrev', () => {
    const caps = String.raw`\usepackage[capitalise]{cleveref}`;
    expect(shown('article', caps, 'cref', EACH)).toBe('Section 1; Section 1.1; Eq. (1); Fig. 1; Table 1; Theorem 1; Theorem 2; Claim 1; Section A');
    expect(shown('article', caps, 'Cref', 'e1 f1,t1')).toBe('Equation (1); Figure 1 and Table 1');
    expect(shown('article', String.raw`\usepackage[noabbrev]{cleveref}`, 'cref', 'e1 e1,e2 f1,f2,t1')).toBe('equation (1); equations (1) and (2); figures 1 and 2 and table 1');
  });

  it('\\crefname, which \\Cref takes too', () => {
    const named = String.raw`\usepackage{cleveref}\crefname{equation}{Eq.}{Eqs.}`;
    expect(shown('article', named, 'cref', 'e1 e1,e2')).toBe('Eq. (1); Eqs. (1) and (2)');
    expect(shown('article', named, 'Cref', 'e1 f1')).toBe('Eq. (1); Figure 1');
  });

  it('\\autoref, with its own names and a \\...autorefname', () => {
    expect(shown('article', '', 'autoref', `${EACH} a11`)).toBe('section 1; subsection 1.1; Equation 1; Figure 1; Table 1; Theorem 1; Theorem 2; 1; Appendix A; subsection A.1');
    expect(shown('article', String.raw`\renewcommand{\sectionautorefname}{Section}`, 'autoref', 's1 s11')).toBe('Section 1; subsection 1.1');
    expect(shown('article', '', 'autoref', 'nope')).toBe('??');
  });

  it('QuTeX’s own TeX names an appendix and a kind on another’s counter by what they are', () => {
    const own = (cls: string, load: string, command: string, keys: string) => shown(cls, load, command, keys, true);
    expect(own('article', plain, 'cref', `${EACH} a11 th1,l2 s1,a1 a1,a11`)).toBe(
      'section 1; section 1.1; eq. (1); fig. 1; table 1; theorem 1; lemma 2; claim 1; appendix A; appendix A.1; theorem 1 and lemma 2; section 1 and appendix A; appendices A and A.1',
    );
    expect(own('article', String.raw`\usepackage[capitalise]{cleveref}`, 'cref', 'l2 a1 th1,l2')).toBe('Lemma 2; Appendix A; Theorem 1 and Lemma 2');
    expect(own('article', String.raw`\usepackage{cleveref}\crefname{lemma}{lem.}{lems.}\crefname{appendix}{app.}{apps.}`, 'Cref', 'l2 th1,l2 a1 a1,a11 s1,a1')).toBe('Lem. 2; Theorem 1 and lem. 2; App. A; Apps. A and A.1; Section 1 and app. A');
    expect(own('article', '', 'autoref', 'l2 a1 a11')).toBe('Theorem 2; Appendix A; subsection A.1');
    expect(own('revtex4-2', plain, 'cref', 'a11 l2')).toBe('appendix A 1; lemma 2');
  });

  it('thmtools and keytheorems do so in any TeX, and an item is an item', () => {
    const text = (load: string, command: string, keys: string) => {
      const doc = readDocument(`\\documentclass{article}\n${load}\n\\begin{document}\n\\begin{theorem}\\label{t}a\\end{theorem}\n\n\\begin{lemma}\\label{l}a\\end{lemma}\n\n\\begin{lemma}\\label{m}a\\end{lemma}\n\n\\begin{enumerate}\\item\\label{i} x\\end{enumerate}\n\\end{document}\n`);
      const ctx = { counting: counting(doc.preamble) } as Parameters<typeof refText>[0]['ctx'];
      const numbers = numbering(doc.blocks, ctx.counting);
      return keys.split(' ').map((k) => refText({ numbers, printing: null, ctx }, command, k).replace(/\u00a0/g, ' ')).join('; ');
    };
    const kv = String.raw`\usepackage{amsthm,thmtools,hyperref,cleveref}\declaretheorem{theorem}\declaretheorem[sibling=theorem]{lemma}`;
    const key = String.raw`\usepackage{keytheorems,hyperref,cleveref}\newkeytheorem{theorem}\newkeytheorem{lemma}[sibling=theorem]`;
    for (const load of [kv, key]) expect(text(load, 'cref', 't l l,m t,l i')).toBe('theorem 1; lemma 2; lemmas 2 and 3; theorem 1 and lemma 2; item 1');
    expect(text(kv, 'autoref', 'l t i')).toBe('Lemma 2; Theorem 1; item 1');
    expect(text(key, 'autoref', 'l t')).toBe('lemma 2; theorem 1');
  });

  it('REVTeX’s numbers and names', () => {
    expect(shown('revtex4-2', plain, 'cref', `${EACH} a11`)).toBe('section I; section I A; eq. (1); fig. 1; table I; theorem 1; theorem 2; claim 1; section A; section A 1');
    expect(shown('revtex4-2', plain, 'autoref', `${EACH} a11`)).toBe('section I; section I A; Equation 1; Figure 1; Table I; Theorem 1; Theorem 2; 1; section A; section A 1');
  });
});
