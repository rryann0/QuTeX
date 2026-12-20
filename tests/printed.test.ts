// LaTeX kept in a table's cell, as the PDF prints it (src/latex/printed.ts,
// src/editor/texCells.ts; docs/SPEC.md, "Table"). The cells are modelled on
// what the 59 such cells in 50 recent arXiv papers hold; siunitx's output
// was checked against pdfLaTeX (TeX Live 2026, siunitx 3).

import { describe, expect, it } from 'vitest';
import katex from 'katex';
import { macrosOf, mathSource, printed } from '../src/latex/printed.ts';
import type { Printed } from '../src/latex/printed.ts';
import { printedHtml } from '../src/editor/texCells.ts';

const THIN = '\u2009';

// What prints, as text: a thin space as U+2009, a wider one as a space,
// ^{…} and _{…} for raised and lowered text, <style>…</style> for a style.
function flat(list: Printed[] | null): string {
  if (list === null) return 'null';
  return list
    .map((p) => {
      if (typeof p === 'string') return p;
      if ('math' in p) return `$${p.math}$`;
      if ('style' in p) return p.style === 'sup' ? `^{${flat(p.children)}}` : p.style === 'sub' ? `_{${flat(p.children)}}` : p.style === 'upright' ? flat(p.children) : `<${p.style}>${flat(p.children)}</${p.style}>`;
      if ('size' in p) return `<${p.size}>${flat(p.children)}</${p.size}>`;
      if ('color' in p) return `<${p.color}>${flat(p.children)}</>`;
      if ('ref' in p) return `[${p.ref}:${p.key}]`;
      if ('lines' in p) return `{${p.lines.map(flat).join(' / ')}}`;
      if ('lap' in p) return `<${p.lap}lap>${flat(p.children)}</${p.lap}lap>`;
      if ('phantom' in p) return `<phantom>${flat(p.phantom)}</phantom>`;
      if ('space' in p) return p.space === '0.1667em' ? THIN : `<${p.space}>`;
      if ('rule' in p) return `|${p.rule.width}×${p.rule.height}@${p.rule.raise}|`;
      return '\n';
    })
    .join('');
}
const show = (latex: string, preamble = '') => flat(printed(latex, macrosOf(preamble)));

describe('siunitx', () => {
  it('prints a number and its unit with a thin space, prefixes as letters', () => {
    expect(show('\\SI{133.9}{\\micro\\second}')).toBe(`133.9${THIN}µs`);
    expect(show('\\qty{24.0}{\\nano\\second}')).toBe(`24.0${THIN}ns`);
    expect(show('\\SI{2}{kW.cm^{-2}}')).toBe(`2${THIN}kW${THIN}cm^{−2}`);
    expect(show('\\SI{9.8}{\\metre\\per\\second\\squared}')).toBe(`9.8${THIN}m${THIN}s^{−2}`);
    expect(show('\\si{\\square\\metre}')).toBe('m^{2}');
  });
  it("knows siunitx's short names", () => {
    expect(show('\\SI{5.2}{\\GHz}')).toBe(`5.2${THIN}GHz`);
    expect(show('\\SI{-120}{\\dB}')).toBe(`−120${THIN}dB`);
    expect(show('\\SI{3}{\\us}, \\SI{1}{\\ml}, \\SI{50}{\\kohm}')).toBe(`3${THIN}µs, 1${THIN}mL, 50${THIN}kΩ`);
  });
  it('groups five or more digits in threes, either side of the point', () => {
    expect(show('\\SI{0.004342}{}')).toBe(`0.004${THIN}342`);
    expect(show('\\num{12345.678}')).toBe(`12${THIN}345.678`);
    expect(show('\\num{1234}')).toBe('1234');
  });
  it('prints signs, exponents and uncertainties as siunitx does', () => {
    expect(show('\\num{-0.5}')).toBe('−0.5');
    expect(show('\\num{.5}')).toBe('0.5');
    expect(show('\\num{1.2e-3}')).toBe('1.2<0.2222em>×<0.2222em>10^{−3}');
    expect(show('\\num{1.23(4)}')).toBe('1.23(4)');
    expect(show('\\num{1.2+-0.3}')).toBe('1.2(3)');
    expect(show('\\num{1.2 \\pm 0.03}')).toBe('1.2<0.2222em>±<0.2222em>0.03');
  });
  it('puts a degree straight after the number, a per cent after a thin space', () => {
    expect(show('\\SI{3}{\\degree}')).toBe('3°');
    expect(show('\\qty{5}{\\percent}')).toBe(`5${THIN}%`);
    expect(show('\\ang{12;3;4}')).toBe('12°3′4″');
    expect(show('\\SIrange{10}{20}{\\nano\\second}')).toBe(`10${THIN}ns to 20${THIN}ns`);
  });
  // Against pdfLaTeX's PDF of the same lines (2026-12-19); two are from an arXiv paper.
  it('knows the units a paper declares', () => {
    const own = String.raw`\DeclareSIUnit{\fluxquantum}{\ensuremath{\Phi_0}}
\DeclareSIUnit{\microfluxPerRtHz}{\ensuremath{\upmu\Phi_0/\sqrt{\mathrm{Hz}}}}
\DeclareSIUnit\shot{shot}\DeclareSIUnit\rootHz{\hertz\tothe{0.5}}\DeclareSIUnit\kms{\kilo\metre\per\second}`;
    expect(show('\\SI{3}{\\fluxquantum}', own)).toBe(`3${THIN}$\\Phi_0$`);
    expect(show('\\qty{5}{\\micro\\fluxquantum}', own)).toBe(`5${THIN}µ$\\Phi_0$`);
    expect(show('\\qty{5}{\\per\\kilo\\shot}', own)).toBe(`5${THIN}kshot^{−1}`);
    expect(show('\\qty{5}{\\nano\\volt\\per\\rootHz}', own)).toBe(`5${THIN}nV${THIN}Hz^{−0.5}`);
    expect(show('\\qty{5}{\\kms}', own)).toBe(`5${THIN}km${THIN}s^{−1}`);
    const math = mathSource('\\SI{2}{\\microfluxPerRtHz}', macrosOf(own));
    expect(() => katex.renderToString(mathSource(math, new Map()), { throwOnError: true, strict: 'ignore' })).not.toThrow();
  });
  it("gives up on what it doesn't know", () => {
    expect(show('\\SI{1}{\\furlong}')).toBe('null');
    expect(show('\\num{twelve}')).toBe('null');
  });
});

describe('text', () => {
  it('prints accents, quotes, dashes and named letters', () => {
    expect(show("Pad\\'{e} and M\\=oller, \\\"o, \\c{c}, \\'\\i")).toBe('Padé and Mōller, ö, ç, í');
    expect(show("``quoted'' -- Bob's --- end")).toBe('“quoted” – Bob’s — end');
    expect(show('$R$ (\\AA)')).toBe('$R$ (Å)');
    expect(show('$P_{\\mathrm{sat}}$ (\\textmu W)')).toBe('$P_{\\mathrm{sat}}$ (µW)');
    expect(show('Width\\,(qubits)')).toBe(`Width${THIN}(qubits)`);
  });
  it('prints styles, declarations scoped to their group, and sizes', () => {
    expect(show('\\texttt{solve\\_x} (Sec.~\\ref{sec:a})')).toBe('<tt>solve_x</tt> (Sec.\u00a0[ref:sec:a])');
    expect(show('{\\bfseries Total} and \\emph{this}')).toBe('<bold>Total</bold> and <italic>this</italic>');
    expect(show('\\small x \\textsc{y}')).toBe('<small>x <sc>y</sc></small>');
    expect(show('\\textcolor{red}{x}')).toBe('<#ff0000>x</>');
    expect(show('\\textcolor{red!50}{x}')).toBe('null');
  });
  it('keeps a strut, spaces, laps and line breaks', () => {
    expect(show('\\rule[-1ex]{0pt}{2.5ex} Key sent')).toBe('|0pt×2.5ex@-1ex| Key sent');
    expect(show('\\llap{$-$}174')).toBe('<llap>$-$</llap>174');
    expect(show('\\hspace{2pt}x')).toBe('<1.993pt>x');
    expect(show('Before\\newline after')).toBe('Before\nafter');
    expect(show('\\phantom{0}5')).toBe('<phantom>0</phantom>5');
  });
  it('shows the paragraph Pandoc puts a header cell in', () => {
    expect(show('\\begin{minipage}[b]{\\linewidth}\\raggedright\nGate \\textbf{used}\n\\end{minipage}')).toBe(show('Gate \\textbf{used}'));
    expect(show('\\begin{minipage}{3cm}Gate\\end{minipage}')).toBe(show('\\foo'));
  });
  it('stacks the lines of a one-column tabular, \\shortstack and \\makecell', () => {
    expect(show('\\begin{tabular}[c]{@{}c@{}}Bits sent \\\\by Bob\\end{tabular}')).toBe('{Bits sent / by Bob}');
    expect(show('\\shortstack{Power\\\\(kW\\,cm$^{-2}$)}')).toBe(`{Power / (kW${THIN}cm$^{-2}$)}`);
    expect(show('\\makecell[l]{a\\\\b}')).toBe('{a / b}');
    expect(show('\\begin{tabular}{cc}a & b\\end{tabular}')).toBe('null');
  });
  it('takes refs and cites for the editor to number', () => {
    expect(show('see \\cite[p.~2]{grover}')).toBe('see [cite:grover]');
    expect(show('\\eqref{eq:x}')).toBe('[eqref:eq:x]');
  });
  it("gives up on a comment, an unknown command or merged cells' kin", () => {
    expect(show('a % b')).toBe('null');
    expect(show('\\foo{x}')).toBe('null');
    expect(show('\\multicolumn{2}{c}{x}')).toBe('null');
    expect(show('x^2')).toBe('null');
  });
});

describe("the preamble's own macros", () => {
  const preamble = [
    '\\newcommand{\\qb}[1]{\\textbf{Q#1}}',
    '\\newcommand\\data{\\textsc{sv}-data\\xspace}',
    '\\def\\tick{\\ding{51}}',
    '\\DeclareMathOperator{\\Tr}{Tr}',
    '\\newcommand{\\pair}[2][a]{(#1,#2)}',
    '% \\newcommand{\\gone}{x}',
    '\\newcommand{\\again}{\\again x}',
  ].join('\n');
  it('are read from \\newcommand, \\def and \\DeclareMathOperator, comments left out', () => {
    expect([...macrosOf(preamble).keys()]).toEqual(['qb', 'data', 'tick', 'Tr', 'pair', 'again']);
  });
  it('are put in, arguments and all', () => {
    expect(show('\\qb{2}', preamble)).toBe('<bold>Q2</bold>');
    expect(show('\\data, more', preamble)).toBe('<sc>sv</sc>-data, more');
    expect(show('\\tick', preamble)).toBe('✓');
    expect(show('$\\Tr\\rho$', preamble)).toBe('$\\operatorname{Tr}\\rho$');
    expect(show('\\pair{b} \\pair[c]{d}', preamble)).toBe('(a,b) (c,d)');
  });
  it('give up when one calls itself', () => {
    expect(show('\\again', preamble)).toBe('null');
  });
});

describe('the HTML drawn', () => {
  const math = (latex: string) => (latex === 'bad' ? null : `<m>${latex}</m>`);
  const ref = (command: string, key: string) => (key === 'none' ? null : command === 'eqref' ? '(2)' : '1');
  const html = (latex: string) => printedHtml(printed(latex)!, ref, math);
  it('escapes text and draws styles, math and refs', () => {
    expect(html('a \\textless{} b')).toBe('a &lt; b');
    expect(html('\\textbf{x} $y$ \\ref{t}')).toBe('<span class="p-bold">x</span> <span class="math"><m>y</m></span> 1');
    expect(html('\\SI{5}{\\percent}')).toBe('5<span class="p-space" style="width: 0.1667em"></span><span class="p-upright">%</span>');
  });
  it('is null when math or a ref can\u2019t be drawn', () => {
    expect(html('$bad$')).toBeNull();
    expect(html('\\ref{none}')).toBeNull();
  });
});

describe('math with the paper’s own commands', () => {
  const math = (latex: string, preamble: string) => mathSource(latex, macrosOf(preamble)).replace(/\s+/g, ' ').trim();
  it('from \\newcommand, \\def with arguments and \\DeclarePairedDelimiter', () => {
    const own = '\\newcommand{\\norm}[1]{\\|#1\\|}\\def\\amp#1#2{a_{#1}^{#2}}\\DeclarePairedDelimiter{\\abs}{\\lvert}{\\rvert}';
    expect(math('\\norm{x}+\\amp{1}{2}', own)).toBe('\\|x\\|+a_{1}^{2}');
    expect(math('\\abs{x}', own)).toBe('\\lvert x \\rvert');
    expect(math('\\abs*{x}', own)).toBe('\\left\\lvert x \\right\\rvert');
    expect(math('\\abs[\\big]{x}', own)).toBe('\\bigl\\lvert x \\bigr\\rvert');
  });
  it('physics, when the preamble loads it, and never over the paper’s own', () => {
    const physics = '\\usepackage{amsmath, physics}';
    expect(math('\\norm{x}', '')).toBe('\\norm{x}');
    expect(math('\\qty(\\frac{a}{(b)})', physics)).toBe('\\left( \\frac{a}{(b)} \\right)');
    expect(math('\\dv[2]{f}{x}', physics)).toBe('\\frac{\\mathrm{d}^{2} f}{\\mathrm{d} x^{2}}');
    expect(math('\\pdv{x}', physics)).toBe('\\frac{\\partial}{\\partial x}');
    expect(math('\\braket{a}{b}', physics)).toBe('\\left\\langle a | b \\right\\rangle');
    expect(math('\\ev{A}{\\psi}', physics)).toBe('\\left\\langle \\psi | A | \\psi \\right\\rangle');
    expect(math('\\Tr x', `${physics}\\newcommand{\\Tr}{T}`)).toBe('T x');
  });
  it('complexity’s names, in the fonts asked for, with the paper’s own', () => {
    const cx = (options = '') => `\\usepackage${options}{complexity}\\newclass{\\QUEEN}{QUEEN}\\newcommand{\\NP}{N}`;
    expect(math('\\QAC^0', cx())).toBe('{\\mathsf{QAC}}^0');
    expect(math('\\co\\BQP, \\AMEXP, \\QUEEN', cx())).toBe('{\\mathsf{co} {\\mathsf{BQP}}}, {\\mathsf{AM\\text{-}EXP}}, {\\mathsf{QUEEN}}');
    expect(math('\\QMA, \\poly', cx('[bold,funcfont=roman]'))).toBe('{\\mathbf{QMA}}, {\\mathrm{poly}}');
    expect(math('\\NP', cx())).toBe('N');
    expect(math('\\BQP \\PPAD', cx('[basic]'))).toBe('{\\mathsf{BQP}}\\PPAD');
    expect(math('\\BQP', '')).toBe('\\BQP');
    const all = macrosOf(cx());
    for (const name of all.keys()) expect(() => katex.renderToString(mathSource(`\\${name}{x}`, all), { throwOnError: true, strict: 'ignore' }), name).not.toThrow();
  });
  it('siunitx’s numbers and units in math', () => {
    expect(math('t=\\SI{20}{\\nano\\second}', '')).toBe('t={20\\,\\text{ns}}');
    expect(math('\\qty{5}{\\metre\\per\\second\\squared}', '\\usepackage{physics}')).toContain('\\text{m}');
  });
  it('all of it is LaTeX KaTeX draws', () => {
    const all = '\\qty[x] \\qty{x} \\qty|x| \\abs{x} \\norm{x} \\order{x} \\comm{a}{b} \\acomm{a}{b} \\vb{x} \\va{x} \\vu{x} \\dd{x} \\dd[3]{x} \\dv{f}{x} \\pdv{f}{x}{y} \\ket{a} \\bra{a} \\braket{a} \\ev{A} \\mel{a}{B}{c} \\dyad{a} \\dyad{a}{b} \\Tr \\tr \\rank \\Res \\grad \\laplacian \\mathds{1} \\mathbbm{1} \\openone \\ensuremath{x} \\SI{1.5e3}{\\micro\\metre} \\ang{90} \\num{1.2(3)}';
    expect(() => katex.renderToString(math(all, '\\usepackage{physics}'), { throwOnError: true, strict: 'ignore' })).not.toThrow();
  });

  it('keeps a command apart from the letter that comes after it', () => {
    const m = macrosOf('\\newcommand{\\ket}[1]{\\lvert#1\\rangle}\\newcommand{\\g}{\\gamma}\\newcommand{\\h}[1]{#1x}');
    expect(mathSource('\\ket{j}V', m)).toBe('\\lvert j\\rangle V');
    expect(mathSource('\\ket{0}1 \\bf\\h{\\g}', m)).toBe('\\lvert0\\rangle1 \\bf\\gamma x');
  });
});
