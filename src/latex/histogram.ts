// A histogram block's marked figure (docs/SPEC.md, "Histogram"): a circuit's
// outcomes drawn by TeX with pgfplots, the numbers in the .tex as text.
//
//   % begin histogram fig:grover-2q-counts from fig:grover-2q shots=1000 seed=1
//   \begin{figure}[ht]
//     \centering
//     \begin{tikzpicture}
//       \begin{axis}[…]
//         \addplot[fill=black!25, draw=black] coordinates {(00,0) (01,0) (10,0) (11,1000)};
//       \end{axis}
//     \end{tikzpicture}
//     \caption{…}
//     \label{fig:grover-2q-counts}
//   \end{figure}
//   % end histogram fig:grover-2q-counts
//
// The begin line names the circuit it was run from, then shots=… seed=… for
// a run, and the words "chances" (a run's counts over its shots), "exact"
// (exact chances, no run) and "reversed" (outcomes written lowest bit first).
// Counts stay counts in the file in both run forms; for chances pgfplots
// divides them by the shots. Reading one back, the figure is written again
// from what was read and compared with the file's: if they differ, it was
// edited by hand (`handEdited`), as for a circuit.

import type { HistogramData, Inline } from './model.ts';
import type { Package } from './preamble.ts';
import { parseInline, writeInline } from './inline.ts';
import { commandArgument, findEnvEnd } from './scan.ts';
import { LABEL } from './circuit.ts';
import { readQasm } from '../circuit/qasm.ts';
import { chancesOf, drawShots, MAX_SHOTS } from '../sim/run.ts';
import type { SimError } from '../sim/run.ts';
import { MAX_SEED } from '../sim/random.ts';

// What a histogram adds to the preamble when it is added, if the preamble
// doesn't load it yet: pgfplots, with its compat line (preamble.ts).
export const HISTOGRAM_PACKAGES: Package[] = ['pgfplots'];

// The most qubits a histogram can show the outcomes of: every outcome gets a
// bar, 2^6 = 64 bars across the line (his picks of 2026-12-06, the limit
// with step 1's pictures).
export const MAX_HISTOGRAM_BITS = 6;

// Digits after the point on chance bars: a setting, 2 unless changed (his
// pick of 2026-12-06). Exact chances are kept to six; more than 4 don't fit
// over a bar.
export const DEFAULT_DECIMALS = 2;
export const MAX_DECIMALS = 4;

// ---- Writing ---------------------------------------------------------------------

// How the axis is set for a number of outcome bits: up to 8 bars as round 1's
// style B; 16 and 32 across the whole line with smaller labels, the outcomes
// and the numbers on the bars turned upright (flat, 16 bars' numbers ran
// together in a two-column page's column); 64 with no number on each bar and
// every fourth outcome named. Up to 8 bars the figure is 210pt wide, or the
// line's width if that is less (0.6 of the line ran 8 bars and their labels
// together in a two-column page's column). Bar widths stay in points:
// pgfplots reads a bare number as an outcome when outcomes are names. At
// every size the axis ends three quarters of a bar's space from the first and
// last bar (given as a share of the axis, as pgfplots takes no absolute
// margin with outcomes as names); left to pgfplots, the last of 4 bars
// touched the axis's end. From 16 bars the size is the axis's own, leaving
// 6em of the line for the labels at its left: pgfplots' guess at their room
// ran 8pt past the line with 20,000 on it.
type Look = { size: string; barWidth: string; ticks: string | null; nodes: string | null; every: number; ends: string };
function look(m: number): Look {
  const ends = `enlarge x limits=${Number((0.75 / (2 ** m - 1)).toFixed(3))}`;
  if (m <= 3) return { size: 'width={min(\\linewidth,210pt)}, height=5cm', barWidth: '13pt', ticks: null, nodes: 'font=\\footnotesize', every: 1, ends };
  const size = 'scale only axis, width=\\linewidth-6em, height=4cm';
  if (m === 4) return { size, barWidth: '9pt', ticks: 'rotate=90, font=\\footnotesize', nodes: 'font=\\scriptsize, rotate=90, anchor=west', every: 1, ends };
  if (m === 5) return { size, barWidth: '5pt', ticks: 'rotate=90, font=\\scriptsize', nodes: 'font=\\tiny, rotate=90, anchor=west', every: 1, ends };
  return { size, barWidth: '3pt', ticks: 'rotate=90, font=\\scriptsize', nodes: null, every: 4, ends };
}

// A chance as the file writes it: up to six decimals, no trailing zeros.
export const chanceText = (p: number): string => p.toFixed(6).replace(/\.?0+$/, '') || '0';

const binary = (i: number, m: number) => (m ? i.toString(2).padStart(m, '0') : '');
const reverse = (s: string) => [...s].reverse().join('');

// The outcomes in the order the figure lists them, each as written and with
// its place in `values`. Reversed, 011 is written 110 and sorted as that.
function written(b: HistogramData): [string, number][] {
  const m = b.bits.length;
  const list = b.values.map((_, i): [string, number] => [b.reversed ? reverse(binary(i, m)) : binary(i, m), i]);
  return list.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
}

// Lists of more than 8 go 8 to a line, each line ending with its separator
// (a line break before a comma would put a space into the next outcome) and
// the next indented 4 more than the line it continues.
const MORE = '    ';
function wrap(items: string[], separator: string): string {
  if (items.length <= 8) return items.join(separator);
  const lines: string[] = [];
  for (let k = 0; k < items.length; k += 8) lines.push(items.slice(k, k + 8).join(separator));
  return lines.join(separator.trimEnd() + '\n' + MORE);
}

export function beginLine(b: Pick<HistogramData, 'marker' | 'from' | 'bars' | 'shots' | 'seed' | 'reversed'>): string {
  const words = ['% begin histogram', b.marker, 'from', b.from];
  if (b.bars !== 'exact') words.push(`shots=${b.shots}`, `seed=${b.seed}`);
  if (b.bars !== 'counts') words.push(b.bars);
  if (b.reversed) words.push('reversed');
  return words.join(' ');
}

// The tikzpicture, as its lines (without the figure's indent).
export function pgfplotsLines(b: HistogramData): string[] {
  const m = b.bits.length;
  const L = look(m);
  const outcomes = written(b);
  const names = b.reversed ? [...b.bits].reverse() : b.bits;
  const chance = b.bars !== 'counts';
  const decimals = b.decimals ?? DEFAULT_DECIMALS;
  const number = chance ? `, /pgf/number format/.cd, fixed, fixed zerofill, precision=${decimals}` : '';
  // 8 bars have about 19pt each: a number wider than 4 digits (0.031, or
  // 1,000 beside 1,000) turns upright. Decided from the settings, never the
  // counts, so a count changed by hand doesn't turn them.
  const upright = m === 3 && (chance ? decimals >= 3 : (b.shots ?? 0) >= 2000);
  const nodes = L.nodes && upright ? `${L.nodes}, rotate=90, anchor=west` : L.nodes;
  const value = (i: number) => (b.bars === 'exact' ? chanceText(b.values[i]) : String(b.values[i]));
  const named = outcomes.filter((_, k) => k % L.every === 0).map(([o]) => o);
  const options = [
    `ybar, symbolic x coords={${wrap(
      outcomes.map(([o]) => o),
      ',',
    )}},`,
    L.every === 1 ? 'xtick=data,' : `xtick={${wrap(named, ',')}},`,
    `xlabel={Outcome ($${names.join('')}$)}, ylabel={${chance ? 'Probability' : 'Counts'}}, ymin=0,`,
    `${L.size}, bar width=${L.barWidth},`,
    ...(L.ticks ? [`x tick label style={${L.ticks}},`] : []),
    'axis lines*=left, ymajorgrids, grid style={black!12},',
    // pgfplots writes 10,000 and up as a factor of 10^4 at the axis's top.
    ...(b.bars !== 'exact' && Math.max(...b.values) >= 10000 ? ['scaled y ticks=false,'] : []),
    ...(nodes ? [`nodes near coords, nodes near coords style={${nodes}${number}},`] : []),
    ...(b.bars === 'chances' ? [`y filter/.expression={y/${b.shots}},`] : []),
    `${L.ends},`,
    'enlarge y limits={upper, value=0.12}]',
  ];
  const coords = wrap(
    outcomes.map(([o, i]) => `(${o},${value(i)})`),
    ' ',
  );
  // Each piece's continuation lines get the piece's indent too.
  const indent = (text: string, by: string) => text.split('\n').map((l) => by + l);
  // The first two options share the first line when they fit, as in the
  // spec's example.
  const shared = !options[0].includes('\n') && !options[1].includes('\n');
  return [
    '\\begin{tikzpicture}',
    ...indent(`\\begin{axis}[${options[0]}${shared ? ` ${options[1]}` : ''}`, '  '),
    ...options.slice(shared ? 2 : 1).flatMap((o) => indent(o, '      ')),
    ...indent(`\\addplot[fill=black!25, draw=black] coordinates {${coords}};`, '    '),
    '  \\end{axis}',
    '\\end{tikzpicture}',
  ];
}

interface Frame {
  begin: string;
  env: 'figure' | 'figure*';
  placement: string | null;
  caption: string | null; // as LaTeX
  label: string | null;
  end: string;
}

function marked(b: HistogramData, f: Frame, nl: string): string {
  const lines = [f.begin, `\\begin{${f.env}}${f.placement === null ? '' : `[${f.placement}]`}`, '  \\centering', ...pgfplotsLines(b).map((l) => '  ' + l)];
  if (f.caption !== null) lines.push(`  \\caption{${f.caption}}`);
  if (f.label !== null) lines.push(`  \\label{${f.label}}`);
  lines.push(`\\end{${f.env}}`, f.end);
  return lines.join(nl);
}

// The LaTeX a histogram block writes from its data.
export function histogramLatex(b: HistogramData, nl: string): string {
  return marked(
    b,
    {
      begin: beginLine(b),
      env: b.wide ? 'figure*' : 'figure',
      placement: b.placement,
      caption: b.caption?.length ? writeInline(b.caption, nl) : null,
      label: b.label ?? null,
      end: `% end histogram ${b.marker}`,
    },
    nl,
  );
}

// ---- Reading ---------------------------------------------------------------------

const squeeze = (s: string) => s.replace(/\s+/g, '');

// The begin line's words after the marker.
function readBegin(line: string): Pick<HistogramData, 'from' | 'bars' | 'shots' | 'seed' | 'reversed'> | null {
  const words = line.trim().split(/\s+/).slice(4);
  if (words[0] !== 'from' || !words[1]) return null;
  const out: Pick<HistogramData, 'from' | 'bars' | 'shots' | 'seed' | 'reversed'> = { from: words[1], bars: 'counts', reversed: false };
  for (const w of words.slice(2)) {
    const kv = /^(shots|seed)=(\d+)$/.exec(w);
    if (kv) out[kv[1] as 'shots' | 'seed'] = Number(kv[2]);
    else if (w === 'chances' || w === 'exact') out.bars = w;
    else if (w === 'reversed') out.reversed = true;
    else return null;
  }
  if (out.bars !== 'exact' && (out.shots === undefined || out.seed === undefined)) return null;
  return out;
}

// The names in "Outcome ($q_1q_0$)": q_1, q_0.
function readNames(xlabel: string): string[] | null {
  const m = /^Outcome \(\$(.*)\$\)$/.exec(xlabel);
  if (!m) return null;
  const re = /(\\mathrm\{[^{}]*\}|[A-Za-z])_(\d|\{\d+\})/y;
  const names: string[] = [];
  let at = 0;
  while (at < m[1].length) {
    re.lastIndex = at;
    const t = re.exec(m[1]);
    if (!t) return null;
    names.push(t[0]);
    at = re.lastIndex;
  }
  return names;
}

// A histogram block from the text between (and including) its marker lines,
// or null when it can't be one: the begin line, the outcomes, their names or
// the caption don't read. Those stay raw LaTeX.
export function readHistogram(source: string, marker: string): HistogramData | null {
  const lines = source.split(/\r?\n/);
  if (lines.length < 3) return null;
  const head = readBegin(lines[0]);
  if (!head) return null;

  const rest = lines.slice(1, -1).join('\n');
  const start = rest.length - rest.trimStart().length;
  const begin = /^\\begin\{(figure\*?)\}(?:\[([^\]\n]*)\])?/.exec(rest.slice(start));
  if (!begin) return null;
  const env = begin[1] as 'figure' | 'figure*';
  const end = findEnvEnd(rest, start + `\\begin{${env}}`.length, env);
  if (!end) return null;
  const inner = rest.slice(start + begin[0].length, end.start);

  const coords = /\\addplot\[[^\]]*\]\s*coordinates\s*\{([^{}]*)\}/.exec(inner);
  const xlabel = commandArgument(inner.replace(/xlabel=/, '\\xlabel'), 'xlabel');
  if (!coords || !xlabel) return null;
  const pairs = [...coords[1].matchAll(/\(([01]*),([0-9.eE+-]+)\)/g)];
  if (!pairs.length || squeeze(coords[1]) !== pairs.map((p) => p[0]).join('')) return null;
  const m = pairs[0][1].length;
  const names = readNames(xlabel);
  if (!names || names.length !== m || m > MAX_HISTOGRAM_BITS || pairs.some((p) => p[1].length !== m)) return null;
  const values = new Array<number>(2 ** m).fill(0);
  for (const [, o, v] of pairs) {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0 || (head.bars !== 'exact' && !Number.isInteger(n))) return null;
    values[parseInt(head.reversed ? reverse(o) : o, 2) || 0] = n;
  }

  const captionLatex = commandArgument(inner, 'caption');
  const label = commandArgument(inner, 'label');
  if (captionLatex === null || label === null || (label !== undefined && !LABEL.test(label))) return null;
  let caption: Inline[] | undefined;
  if (captionLatex !== undefined) {
    const parsed = parseInline(captionLatex);
    if (!parsed) return null;
    caption = parsed;
  }

  // The decimals on chance bars are read from pgfplots' own option, so a
  // number changed there by hand is the setting, not an edit by hand.
  const precision = /precision=(\d+)/.exec(inner);
  const decimals = precision && head.bars !== 'counts' ? Number(precision[1]) : DEFAULT_DECIMALS;

  const data: HistogramData = {
    kind: 'histogram',
    marker,
    ...head,
    bits: head.reversed ? names.reverse() : names,
    values,
    ...(decimals !== DEFAULT_DECIMALS && decimals >= 1 && decimals <= MAX_DECIMALS && { decimals }),
    ...(caption && { caption }),
    ...(label !== undefined && { label }),
    placement: begin[2] ?? null,
    wide: env === 'figure*',
  };
  // The figure as the app would write it, with the file's own caption and
  // label, compared with the file's leaving out spaces and line breaks.
  const own =
    squeeze(source) ===
    squeeze(
      marked(
        data,
        { begin: beginLine(data), env, placement: data.placement, caption: captionLatex ?? null, label: label ?? null, end: `% end histogram ${marker}` },
        '\n',
      ),
    );
  return own ? data : { ...data, handEdited: true };
}

// ---- A run ---------------------------------------------------------------------

// What each place of an outcome is: the qubit measured into it, or, when
// measurements of different qubits write it, the classical bit (c_2, or
// \mathrm{meas}_{2} for a longer register name).
function bitNames(qasm: string, clbits: number[], from: (number | null)[]): string[] {
  const sub = (k: number) => (k < 10 ? String(k) : `{${k}}`);
  const cregs = readQasm(qasm);
  const regs = 'error' in cregs ? [] : (cregs.circuit.frame?.cregs ?? []);
  return clbits.map((c, k) => {
    const q = from[k];
    if (q !== null) return `q_${sub(q)}`;
    let first = 0;
    for (const r of regs) {
      if (c < first + r.size) return `${r.name.length === 1 ? r.name : `\\mathrm{${r.name.replace(/_/g, '\\_')}}`}_${sub(c - first)}`;
      first += r.size;
    }
    return `c_${sub(c)}`;
  });
}

export type RunSettings = { bars: HistogramData['bars']; shots: number; seed: number };

// A circuit's outcomes for a histogram: its counts for `shots` shots with
// `seed`, or its exact chances, with each place's name. Refused like a run
// (no measurement, too many qubits), or when it measures more bits than a
// histogram shows.
export function histogramValues(qasm: string, s: RunSettings): Pick<HistogramData, 'bits' | 'values'> | SimError {
  if (s.bars !== 'exact') {
    if (!Number.isInteger(s.shots) || s.shots < 1 || s.shots > MAX_SHOTS) return { error: `Shots must be a whole number from 1 to ${MAX_SHOTS.toLocaleString('en')}.`, why: 'shots' };
    if (!Number.isInteger(s.seed) || s.seed < 0 || s.seed > MAX_SEED) return { error: `The seed must be a whole number from 0 to ${MAX_SEED}.`, why: 'seed' };
  }
  const read = readQasm(qasm);
  if ('error' in read) return { error: read.error, why: 'qasm' };
  const ch = chancesOf(read.circuit);
  if ('error' in ch) return ch;
  const m = ch.clbits.length;
  if (m > MAX_HISTOGRAM_BITS)
    return { error: `The circuit measures ${m} bits, so it has ${2 ** m} outcomes; a histogram shows up to ${MAX_HISTOGRAM_BITS} bits (${2 ** MAX_HISTOGRAM_BITS} bars).`, why: 'too-many-bits' };
  // Exact chances as the file writes them, so the block holds what the file does.
  const values = s.bars === 'exact' ? Array.from(ch.chances, (p) => Number(chanceText(p))) : Array.from(drawShots(ch.chances, s.shots, s.seed));
  return { bits: bitNames(qasm, ch.clbits, ch.from), values };
}

// The caption a new histogram starts with: what the bars are, and which
// figure they are for when the circuit has a label.
export function defaultCaption(bars: HistogramData['bars'], circuitLabel: string | undefined, shots: number): Inline[] {
  const of = circuitLabel ? ` for Figure~\\ref{${circuitLabel}}` : '';
  // Digits grouped from five on (100,000), as the axis groups them; four stay
  // ungrouped (1000), as most journals' styles have it.
  const n = shots >= 10000 ? shots.toLocaleString('en-US') : String(shots);
  const many = `${n} shot${shots === 1 ? '' : 's'}`;
  const latex =
    bars === 'counts'
      ? `Simulated measurement counts${of}, ${many}.`
      : bars === 'chances'
        ? `Simulated measurement probabilities${of}, from ${many}.`
        : `Exact measurement probabilities${of}.`;
  return parseInline(latex)!;
}

// Copy as pgfplots: the tikzpicture, after a line naming what it needs.
export const pgfplotsCopy = (b: HistogramData): string =>
  `% Needs \\usepackage{pgfplots} and \\pgfplotsset{compat=1.18} in the preamble.\n${pgfplotsLines(b).join('\n')}\n`;

// Save as .tex figure: the whole marked figure, after a line naming what it
// needs, for \input{} in a paper written elsewhere.
export const histogramFile = (b: HistogramData): string =>
  `% Needs \\usepackage{pgfplots} and \\pgfplotsset{compat=1.18} in the preamble.\n${histogramLatex(b, '\n')}\n`;

// The histogram on a page of its own, for its picture in the block, at the
// width it has in an 11pt article's text (345pt).
export function standaloneHistogram(b: HistogramData): string {
  return [
    '\\documentclass[border=2pt]{standalone}',
    '\\usepackage{pgfplots}',
    '\\pgfplotsset{compat=1.18}',
    '\\begin{document}',
    '\\setlength{\\linewidth}{345pt}%',
    ...pgfplotsLines(b),
    '\\end{document}',
    '',
  ].join('\n');
}
