// A circuit block's marked figure (docs/SPEC.md, "Circuit"): the OpenQASM in
// comment lines, then the figure with the quantikz written from it.
//
//   % begin circuit fig:grover-2q
//   % OPENQASM 2.0;
//   % …
//   \begin{figure}[ht]
//     \centering
//     \begin{adjustbox}{max width=\linewidth}
//     \begin{quantikz}
//       …
//     \end{quantikz}
//     \end{adjustbox}
//     \caption{…}
//     \label{fig:grover-2q}
//   \end{figure}
//   % end circuit fig:grover-2q
//
// Reading one back, the quantikz is written again from the OpenQASM and the
// figure compared with the file's. If they differ, the figure was edited by
// hand (`handEdited`). A figure written before the adjustbox lines were added
// (2026-12-05) counts as the app's own.

import type { CircuitData, Inline } from './model.ts';
import type { Package } from './preamble.ts';
import { parseInline, writeInline } from './inline.ts';
import { findEnvEnd, findToken, matchBrace } from './scan.ts';
import { readQasm } from '../circuit/qasm.ts';
import { toQuantikz } from '../circuit/quantikz.ts';

interface Parts {
  begin: string; // the "% begin circuit …" line
  comments: string[]; // the OpenQASM, as comment lines
  env: 'figure' | 'figure*';
  placement: string | null;
  quantikz: string;
  adjustbox: boolean;
  caption: string | null; // as LaTeX
  label: string | null;
  end: string; // the "% end circuit …" line
}

function marked(p: Parts, nl: string): string {
  const lines = [p.begin, ...p.comments, `\\begin{${p.env}}${p.placement === null ? '' : `[${p.placement}]`}`, '  \\centering'];
  if (p.adjustbox) lines.push('  \\begin{adjustbox}{max width=\\linewidth}');
  lines.push(...p.quantikz.split('\n').map((l) => '  ' + l));
  if (p.adjustbox) lines.push('  \\end{adjustbox}');
  if (p.caption !== null) lines.push(`  \\caption{${p.caption}}`);
  if (p.label !== null) lines.push(`  \\label{${p.label}}`);
  lines.push(`\\end{${p.env}}`, p.end);
  return lines.join(nl);
}

// What a circuit block adds to the preamble when it is added or changed, if
// the preamble doesn't load it yet: adjustbox, for the box that shrinks a wide
// circuit. (TikZ and the quantikz2 library come with the block in the editor.)
export const CIRCUIT_PACKAGES: Package[] = ['adjustbox'];

// The quantikz for a circuit's OpenQASM. A block's OpenQASM always reads: the
// reader and the editor never make a block from OpenQASM that doesn't.
export function quantikzFor(qasm: string): string {
  const r = readQasm(qasm);
  if ('error' in r) throw new Error(r.error);
  return toQuantikz(r.circuit);
}

// The LaTeX a circuit block writes from its data.
export function circuitLatex(b: CircuitData, nl: string): string {
  return marked(
    {
      begin: `% begin circuit ${b.marker}`,
      comments: b.qasm.split('\n').map((l) => (l ? `% ${l}` : '%')),
      env: b.wide ? 'figure*' : 'figure',
      placement: b.placement,
      quantikz: quantikzFor(b.qasm),
      adjustbox: true,
      caption: b.caption ? writeInline(b.caption) : null,
      label: b.label ?? null,
      end: `% end circuit ${b.marker}`,
    },
    nl,
  );
}

// The argument of the first \name{…} in `s`, or undefined when there is none.
// null when it is there but not in that form (\caption[short]{long}).
function argument(s: string, name: string): string | null | undefined {
  const token = '\\' + name;
  for (let at = findToken(s, token); at !== null; at = findToken(s, token, at + 1)) {
    const open = at + token.length;
    if (/[A-Za-z@]/.test(s[open] ?? '')) continue; // a longer command, such as \captionsetup
    if (s[open] !== '{') return null;
    const close = matchBrace(s, open);
    return close === null ? null : s.slice(open + 1, close);
  }
  return undefined;
}

const LABEL = /^[^{}\\%]*$/;
const squeeze = (s: string) => s.replace(/\s+/g, '');

// A circuit block from the text between (and including) its marker lines, or
// null when it can't be one: the OpenQASM doesn't read, there is no figure, or
// the caption holds more than a paragraph's inline markup. Those stay raw LaTeX.
export function readCircuit(source: string, marker: string): CircuitData | null {
  const lines = source.split(/\r?\n/);
  if (lines.length < 3) return null;
  let i = 1;
  const comments: string[] = [];
  while (i < lines.length - 1 && lines[i].trimStart().startsWith('%')) comments.push(lines[i++]);
  const qasm = comments.map((l) => l.trimStart().replace(/^% ?/, '')).join('\n');
  const read = readQasm(qasm);
  if ('error' in read) return null;

  const rest = lines.slice(i, -1).join('\n');
  const start = rest.length - rest.trimStart().length;
  const begin = /^\\begin\{(figure\*?)\}(?:\[([^\]\n]*)\])?/.exec(rest.slice(start));
  if (!begin) return null;
  const env = begin[1] as 'figure' | 'figure*';
  const end = findEnvEnd(rest, start + `\\begin{${env}}`.length, env);
  if (!end) return null;
  const inner = rest.slice(start + begin[0].length, end.start);

  const captionLatex = argument(inner, 'caption');
  const label = argument(inner, 'label');
  if (captionLatex === null || label === null || (label !== undefined && !LABEL.test(label))) return null;
  let caption: Inline[] | undefined;
  if (captionLatex !== undefined) {
    const parsed = parseInline(captionLatex);
    if (!parsed) return null;
    caption = parsed;
  }

  // The figure as the app would write it, with the file's own caption, label
  // and comment lines, compared with the file's leaving out spaces and line
  // breaks.
  const parts: Parts = {
    begin: lines[0],
    comments,
    env,
    placement: begin[2] ?? null,
    quantikz: toQuantikz(read.circuit),
    adjustbox: true,
    caption: captionLatex ?? null,
    label: label ?? null,
    end: lines[lines.length - 1],
  };
  const file = squeeze(source);
  const own = file === squeeze(marked(parts, '\n')) || file === squeeze(marked({ ...parts, adjustbox: false }, '\n'));

  return {
    kind: 'circuit',
    marker,
    qasm,
    ...(caption && { caption }),
    ...(label !== undefined && { label }),
    placement: parts.placement,
    wide: env === 'figure*',
    ...(!own && { handEdited: true as const }),
  };
}
