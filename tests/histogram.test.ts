// Histograms in the .tex (docs/SPEC.md, "Histogram"): the marked figure the
// app writes, reading it back, the hand-edit check, and what a run gives.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { HistogramData } from '../src/latex/model.ts';
import {
  beginLine,
  chanceText,
  defaultCaption,
  histogramLatex,
  histogramValues,
  MAX_DECIMALS,
  MAX_HISTOGRAM_BITS,
  pgfplotsCopy,
  readHistogram,
  standaloneHistogram,
} from '../src/latex/histogram.ts';
import { writeInline } from '../src/latex/inline.ts';
import { addPackages, provides } from '../src/latex/preamble.ts';
import { readDocument } from '../src/latex/read.ts';
import { numbering } from '../src/latex/numbering.ts';
import { blockJSON } from '../src/editor/convert.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';
const GROVER_2Q = HEAD + 'qreg q[2];\ncreg c[2];\nh q;\ncz q[0],q[1];\nh q;\nx q;\ncz q[0],q[1];\nx q;\nh q;\nmeasure q -> c;';
const GROVER_3Q = HEAD + 'qreg q[3];\ncreg c[3];\nh q;\nbarrier q;\nx q[2];\nh q[2];\nccx q[0],q[1],q[2];\nh q[2];\nx q[2];\nbarrier q;\nh q;\nx q;\nh q[2];\nccx q[0],q[1],q[2];\nh q[2];\nx q;\nh q;\nmeasure q -> c;';

// docs/SPEC.md's example, as the app writes it.
const SAMPLE = `% begin histogram fig:grover-2q-counts from fig:grover-2q shots=1000 seed=1
\\begin{figure}[ht]
  \\centering
  \\begin{tikzpicture}
    \\begin{axis}[ybar, symbolic x coords={00,01,10,11}, xtick=data,
        xlabel={Outcome ($q_1q_0$)}, ylabel={Counts}, ymin=0,
        width={min(\\linewidth,210pt)}, height=5cm, bar width=13pt,
        axis lines*=left, ymajorgrids, grid style={black!12},
        nodes near coords, nodes near coords style={font=\\footnotesize},
        enlarge x limits=0.25,
        enlarge y limits={upper, value=0.12}]
      \\addplot[fill=black!25, draw=black] coordinates {(00,0) (01,0) (10,0) (11,1000)};
    \\end{axis}
  \\end{tikzpicture}
  \\caption{Simulated measurement counts for Figure~\\ref{fig:grover-2q}, 1000 shots.}
  \\label{fig:grover-2q-counts}
\\end{figure}
% end histogram fig:grover-2q-counts`;

function made(qasm: string, bars: HistogramData['bars'], more: Partial<HistogramData> = {}, shots = 1000, seed = 1): HistogramData {
  const v = histogramValues(qasm, { bars, shots, seed });
  if ('error' in v) throw new Error(v.error);
  return {
    kind: 'histogram',
    marker: 'fig:h',
    from: 'fig:c',
    bars,
    ...(bars !== 'exact' && { shots, seed }),
    ...v,
    reversed: false,
    placement: 'ht',
    wide: false,
    ...more,
  };
}

const read = (source: string, marker = 'fig:grover-2q-counts') => readHistogram(source, marker);

describe('writing a histogram', () => {
  it('writes the spec’s example byte for byte', () => {
    const b = made(GROVER_2Q, 'counts', {
      marker: 'fig:grover-2q-counts',
      from: 'fig:grover-2q',
      caption: defaultCaption('counts', 'fig:grover-2q', 1000),
      label: 'fig:grover-2q-counts',
    });
    expect(histogramLatex(b, '\n')).toBe(SAMPLE);
    expect(fixture('histograms.tex')).toContain(SAMPLE);
  });

  it('gives every outcome a bar, zeros included, in Qiskit’s order (his pick of 2026-12-06)', () => {
    const b = made(GROVER_3Q, 'counts');
    const coords = /coordinates \{([^}]*)\}/.exec(histogramLatex(b, '\n'))![1];
    expect(coords.match(/\(([01]+),/g)!.map((c) => c.slice(1, -1))).toEqual(['000', '001', '010', '011', '100', '101', '110', '111']);
    expect(coords).toBe('(000,37) (001,18) (010,30) (011,804) (100,17) (101,37) (110,33) (111,24)');
    expect(histogramLatex(b, '\n')).toContain('xlabel={Outcome ($q_2q_1q_0$)}');
  });

  it('writes the outcomes lowest bit first when reversed', () => {
    const b = made(GROVER_3Q, 'counts', { reversed: true });
    const text = histogramLatex(b, '\n');
    // Qiskit's 011 (q0 = q1 = 1) is 110 read q0q1q2.
    expect(text).toContain('xlabel={Outcome ($q_0q_1q_2$)}');
    expect(text).toContain('(000,37) (001,17) (010,30) (011,33) (100,18) (101,37) (110,804) (111,24)');
    expect(beginLine(b)).toBe('% begin histogram fig:h from fig:c shots=1000 seed=1 reversed');
  });

  it('keeps counts as counts for chances, and pgfplots divides them by the shots', () => {
    const b = made(GROVER_3Q, 'chances', {}, 2000, 7);
    const text = histogramLatex(b, '\n');
    expect(beginLine(b)).toBe('% begin histogram fig:h from fig:c shots=2000 seed=7 chances');
    expect(text).toContain('ylabel={Probability}');
    expect(text).toContain('y filter/.expression={y/2000},');
    expect(text).toContain('nodes near coords style={font=\\footnotesize, /pgf/number format/.cd, fixed, fixed zerofill, precision=2},');
    expect(/coordinates \{\(000,(\d+)\)/.exec(text)).not.toBeNull();
  });

  it('writes exact chances with up to six decimals', () => {
    const b = made(GROVER_3Q, 'exact');
    expect(beginLine(b)).toBe('% begin histogram fig:h from fig:c exact');
    expect(histogramLatex(b, '\n')).toContain('(000,0.03125) (001,0.03125) (010,0.03125) (011,0.78125)');
    expect(chanceText(0.031249999999999934)).toBe('0.03125');
    expect(chanceText(1 / 3)).toBe('0.333333');
    expect(chanceText(0.9999999999)).toBe('1');
    expect(chanceText(0)).toBe('0');
    expect(chanceText(1e-9)).toBe('0');
  });

  it('sets 16 or more bars across the line, labels upright, 8 outcomes to a line of the file', () => {
    const four = HEAD + 'qreg q[4];\ncreg c[4];\nh q;\nmeasure q -> c;';
    const text = histogramLatex(made(four, 'counts'), '\n');
    expect(text).toContain('scale only axis, width=\\linewidth-6em, height=4cm, bar width=9pt,');
    expect(text).toContain('x tick label style={rotate=90, font=\\footnotesize},');
    // Flat, 16 bars' numbers ran together in a two-column page's column.
    expect(text).toContain('nodes near coords style={font=\\scriptsize, rotate=90, anchor=west},');
    expect(text).toContain('symbolic x coords={0000,0001,0010,0011,0100,0101,0110,0111,\n        1000,1001,1010,1011,1100,1101,1110,1111},\n        xtick=data,');
    expect(text).toContain('enlarge x limits=0.05,');
    const six = HEAD + 'qreg q[6];\ncreg c[6];\nh q;\nmeasure q -> c;';
    const big = histogramLatex(made(six, 'counts'), '\n');
    expect(big).not.toContain('nodes near coords');
    expect(big).toContain('xtick={000000,000100,001000,001100,010000,010100,011000,011100,');
  });

  it('shows the decimals the setting asks for on chance bars, 2 unless set (his pick of 2026-12-06)', () => {
    const at = (bars: HistogramData['bars'], decimals?: number) =>
      /nodes near coords style=\{([^}]*)\}/.exec(histogramLatex(made(GROVER_3Q, bars, decimals === undefined ? {} : { decimals }), '\n'))![1];
    expect(at('chances')).toBe('font=\\footnotesize, /pgf/number format/.cd, fixed, fixed zerofill, precision=2');
    expect(at('exact', 1)).toBe('font=\\footnotesize, /pgf/number format/.cd, fixed, fixed zerofill, precision=1');
    // From 3 decimals, 8 bars' numbers turn upright to fit.
    expect(at('chances', 3)).toBe('font=\\footnotesize, rotate=90, anchor=west, /pgf/number format/.cd, fixed, fixed zerofill, precision=3');
    expect(at('exact', 4)).toContain('rotate=90, anchor=west');
    // Counts have no decimals, whatever the setting.
    expect(at('counts', 3)).toBe('font=\\footnotesize');
    expect(MAX_DECIMALS).toBe(4);
  });

  it('turns 8 bars’ counts upright from 2000 shots, decided by the shots and not the counts', () => {
    const style = (shots: number) => /nodes near coords style=\{([^}]*)\}/.exec(histogramLatex(made(GROVER_3Q, 'counts', {}, shots), '\n'))![1];
    expect(style(1999)).toBe('font=\\footnotesize');
    expect(style(2000)).toBe('font=\\footnotesize, rotate=90, anchor=west');
    const two = HEAD + 'qreg q[2];\ncreg c[2];\nh q;\nmeasure q -> c;';
    expect(histogramLatex(made(two, 'counts', {}, 1000000), '\n')).toContain('nodes near coords style={font=\\footnotesize},');
  });

  it('writes plain numbers on the axis for 10,000 counts and more', () => {
    const one = HEAD + 'qreg q[1];\ncreg c[1];\nh q[0];\nmeasure q -> c;';
    expect(histogramLatex(made(one, 'counts', {}, 9999), '\n')).not.toContain('scaled y ticks');
    expect(histogramLatex(made(one, 'counts', {}, 100000), '\n')).toContain('scaled y ticks=false,');
  });

  it('writes figure*, and a figure with no placement, caption or label', () => {
    const text = histogramLatex(made(GROVER_2Q, 'counts', { wide: true, placement: null }), '\n');
    expect(text.split('\n')[1]).toBe('\\begin{figure*}');
    expect(text).not.toContain('\\caption');
    expect(text).not.toContain('\\label');
  });

  it('starts with a caption saying what the bars are', () => {
    expect(writeInline(defaultCaption('counts', 'fig:g', 1000))).toBe('Simulated measurement counts for Figure~\\ref{fig:g}, 1000 shots.');
    expect(writeInline(defaultCaption('chances', 'fig:g', 500))).toBe('Simulated measurement probabilities for Figure~\\ref{fig:g}, from 500 shots.');
    expect(writeInline(defaultCaption('exact', 'fig:g', 1000))).toBe('Exact measurement probabilities for Figure~\\ref{fig:g}.');
    expect(writeInline(defaultCaption('counts', undefined, 1000))).toBe('Simulated measurement counts, 1000 shots.');
    expect(writeInline(defaultCaption('counts', undefined, 1))).toBe('Simulated measurement counts, 1 shot.');
    expect(writeInline(defaultCaption('counts', undefined, 100000))).toBe('Simulated measurement counts, 100,000 shots.');
  });

  it('copies the tikzpicture alone, and draws it on a page of its own', () => {
    const b = made(GROVER_2Q, 'counts');
    const copy = pgfplotsCopy(b);
    expect(copy.split('\n')[0]).toBe('% Needs \\usepackage{pgfplots} and \\pgfplotsset{compat=1.18} in the preamble.');
    expect(copy.split('\n')[1]).toBe('\\begin{tikzpicture}');
    expect(copy.trimEnd().endsWith('\\end{tikzpicture}')).toBe(true);
    expect(standaloneHistogram(b)).toContain('\\documentclass[border=2pt]{standalone}');
  });
});

describe('a histogram read back', () => {
  it('reads the spec’s example into its parts', () => {
    const b = read(SAMPLE)!;
    expect(b).toMatchObject({
      kind: 'histogram',
      marker: 'fig:grover-2q-counts',
      from: 'fig:grover-2q',
      bars: 'counts',
      shots: 1000,
      seed: 1,
      bits: ['q_1', 'q_0'],
      values: [0, 0, 0, 1000],
      reversed: false,
      label: 'fig:grover-2q-counts',
      placement: 'ht',
      wide: false,
    });
    expect(b.handEdited).toBeUndefined();
    expect(writeInline(b.caption!)).toBe('Simulated measurement counts for Figure~\\ref{fig:grover-2q}, 1000 shots.');
    expect(histogramLatex(b, '\n')).toBe(SAMPLE);
  });

  it('reads every kind back as written, reversed outcomes into Qiskit’s order', () => {
    for (const b of [
      made(GROVER_3Q, 'counts', { reversed: true }),
      made(GROVER_3Q, 'chances', {}, 2000, 7),
      made(GROVER_3Q, 'exact'),
      made(GROVER_3Q, 'chances', { decimals: 3 }),
      made(GROVER_3Q, 'exact', { decimals: 4, reversed: true }),
      made(HEAD + 'qreg q[4];\ncreg c[4];\nh q;\nmeasure q -> c;', 'counts', { wide: true }),
      made(HEAD + 'qreg q[6];\ncreg c[6];\nh q;\nmeasure q -> c;', 'counts', { placement: null }),
    ]) {
      const back = read(histogramLatex(b, '\n'), b.marker)!;
      expect(back.handEdited).toBeUndefined();
      expect(back).toEqual(b);
    }
  });

  it('ignores spaces and line breaks', () => {
    const b = read(SAMPLE.replace('xtick=data,\n', 'xtick=data,\n\n   ').replace('(10,0) (11,1000)', '(10,0)\n        (11,1000)'))!;
    expect(b.handEdited).toBeUndefined();
  });

  it('takes counts changed by hand as the counts', () => {
    const b = read(SAMPLE.replace('(11,1000)', '(11,999)').replace('(00,0)', '(00,1)'))!;
    expect(b.handEdited).toBeUndefined();
    expect(b.values).toEqual([1, 0, 0, 999]);
  });

  it('takes the decimals changed by hand as the setting, from 1 to 4', () => {
    const chances = histogramLatex(made(GROVER_3Q, 'chances', { marker: 'fig:grover-2q-counts' }), '\n');
    expect(read(chances)!.decimals).toBeUndefined();
    // Upright too, as the app would write 3 decimals: read as the setting.
    const three = read(chances.replace('precision=2', 'precision=3').replace('font=\\footnotesize,', 'font=\\footnotesize, rotate=90, anchor=west,'))!;
    expect(three.decimals).toBe(3);
    expect(three.handEdited).toBeUndefined();
    // Flat with 3 decimals isn't what the app writes.
    expect(read(chances.replace('precision=2', 'precision=3'))!.handEdited).toBe(true);
    const one = read(chances.replace('precision=2', 'precision=1'))!;
    expect(one.decimals).toBe(1);
    expect(one.handEdited).toBeUndefined();
    for (const n of ['0', '5']) expect(read(chances.replace('precision=2', `precision=${n}`))!.handEdited).toBe(true);
  });

  it('notices the figure edited by hand', () => {
    expect(read(SAMPLE.replace('height=5cm', 'height=6cm'))!.handEdited).toBe(true);
    expect(read(SAMPLE.replace(' (01,0)', ''))!.handEdited).toBe(true);
    expect(read(SAMPLE.replace('\\centering', '\\centering\n  \\small'))!.handEdited).toBe(true);
    // The shots on the begin line no longer what pgfplots divides by.
    const chances = histogramLatex(made(GROVER_2Q, 'chances', { marker: 'fig:grover-2q-counts' }), '\n');
    expect(read(chances)!.handEdited).toBeUndefined();
    expect(read(chances.replace('shots=1000', 'shots=2000'))!.handEdited).toBe(true);
  });

  it('leaves as raw LaTeX what can’t be a histogram block', () => {
    expect(read(SAMPLE.replace(' from fig:grover-2q', ''))).toBeNull();
    expect(read(SAMPLE.replace(' seed=1', ''))).toBeNull();
    expect(read(SAMPLE.replace('seed=1', 'seed=1 sideways'))).toBeNull();
    expect(read(SAMPLE.replace('(10,0)', '(1O,0)'))).toBeNull();
    expect(read(SAMPLE.replace('(10,0)', '(10,1.5)'))).toBeNull();
    expect(read(SAMPLE.replace('($q_1q_0$)', '($q_1$)'))).toBeNull();
    expect(read(SAMPLE.replace('Outcome ($q_1q_0$)', 'Outcome'))).toBeNull();
    expect(read(SAMPLE.replace('\\caption{', '\\caption[short]{'))).toBeNull();
    expect(read(SAMPLE.replace('\\begin{figure}[ht]', '\\begin{center}').replace('\\end{figure}', '\\end{center}'))).toBeNull();
  });

  it('reads names of qubits from 10 up and of classical bits', () => {
    const b = { ...made(GROVER_2Q, 'counts'), bits: ['q_{10}', '\\mathrm{meas}_{3}'] };
    expect(read(histogramLatex(b, '\n'), b.marker)).toEqual(b);
  });

  it('opens a file with histograms, and gives each with a caption the next figure number', () => {
    const doc = readDocument(fixture('histograms.tex'));
    const n = numbering(doc.blocks);
    const figures = doc.blocks.filter((b) => b.kind === 'circuit' || b.kind === 'histogram').map((b) => n.figure.get(b.id));
    // The tenth has no caption, so LaTeX gives it no number.
    expect(figures).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', undefined, '10', '11']);
    expect(n.labels.get('fig:grover-2q-counts')).toBe('2');
    expect(n.labels.get('fig:four-counts')).toBe('9');
  });

  it('shows in the editor as a histogram block, or as its LaTeX with the offer when edited by hand', () => {
    const doc = readDocument(fixture('histograms.tex'));
    const hs = doc.blocks.filter((b) => b.kind === 'histogram');
    expect(hs.some((h) => h.handEdited)).toBe(true);
    for (const h of hs)
      if (h.handEdited) expect(blockJSON(h)).toMatchObject({ type: 'raw', attrs: { latex: h.source, histogram: { marker: h.marker } } });
      else expect(blockJSON(h)).toMatchObject({ type: 'histogram', attrs: { marker: h.marker, values: h.values } });
  });
});

describe('a run for a histogram', () => {
  it('names each place by the qubit measured into it', () => {
    const permuted = HEAD + 'qreg q[3];\ncreg c[3];\nmeasure q[0] -> c[2];\nmeasure q[1] -> c[0];\nmeasure q[2] -> c[1];';
    expect(made(permuted, 'counts').bits).toEqual(['q_0', 'q_2', 'q_1']);
    const many = HEAD + 'qreg q[12];\ncreg c[2];\nmeasure q[11] -> c[1];\nmeasure q[10] -> c[0];';
    expect(made(many, 'counts').bits).toEqual(['q_{11}', 'q_{10}']);
  });

  it('names a place by its classical bit when measurements of different qubits write it', () => {
    const twice = HEAD + 'qreg q[2];\ncreg c[1];\ncreg meas[2];\nmeasure q[0] -> c[0];\nmeasure q[1] -> c[0];\nmeasure q[0] -> meas[1];';
    expect(made(twice, 'counts').bits).toEqual(['q_0', 'c_0']);
    const both = twice + '\nmeasure q[1] -> meas[1];';
    expect(made(both, 'counts').bits).toEqual(['\\mathrm{meas}_1', 'c_0']);
  });

  it('refuses more than the histogram’s limit of measured bits', () => {
    expect(MAX_HISTOGRAM_BITS).toBe(6);
    const seven = HEAD + 'qreg q[7];\ncreg c[7];\nmeasure q -> c;';
    expect(histogramValues(seven, { bars: 'counts', shots: 10, seed: 1 })).toEqual({
      error: 'The circuit measures 7 bits, so it has 128 outcomes; a histogram shows up to 6 bits (64 bars).',
      why: 'too-many-bits',
    });
  });

  it('refuses a circuit with no measurement, and shots or seeds out of range', () => {
    expect(histogramValues(HEAD + 'qreg q[1];\nh q[0];', { bars: 'counts', shots: 10, seed: 1 })).toMatchObject({ why: 'no-measure' });
    expect(histogramValues(GROVER_2Q, { bars: 'counts', shots: 0, seed: 1 })).toMatchObject({ why: 'shots' });
    expect(histogramValues(GROVER_2Q, { bars: 'chances', shots: 10, seed: -2 })).toMatchObject({ why: 'seed' });
    // Exact chances take no shots.
    expect(histogramValues(GROVER_2Q, { bars: 'exact', shots: 0, seed: -2 })).not.toHaveProperty('error');
  });
});

describe('the preamble a histogram needs', () => {
  it('adds pgfplots with its compat line, in the file’s line endings', () => {
    const p = '\\documentclass{article}\n\\usepackage{amsmath}\n';
    expect(addPackages(p, ['pgfplots'])).toBe('\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{pgfplots}\n\\pgfplotsset{compat=1.18}\n');
    const crlf = '\\documentclass{article}\r\n\\usepackage{amsmath}\r\n';
    expect(addPackages(crlf, ['pgfplots'])).toBe('\\documentclass{article}\r\n\\usepackage{amsmath}\r\n\\usepackage{pgfplots}\r\n\\pgfplotsset{compat=1.18}\r\n');
    expect(provides('\\usepackage{pgfplots}', 'pgfplots')).toBe(true);
    expect(provides('\\usepackage{tikz}', 'pgfplots')).toBe(false);
  });
});
