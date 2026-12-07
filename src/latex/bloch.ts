// A Bloch sphere's marked figure (docs/SPEC.md, "Bloch sphere"): an image
// figure of the PDF Qiskit drew, between marker lines that keep where its
// state comes from and the vector the picture shows.
//
//   % begin bloch fig:bloch vector=0.707107,0.707107,0
//   % state (|0> + e^(i pi/4)|1>)/sqrt(2)
//   \begin{figure}[ht]
//     \centering
//     \includegraphics[width=0.45\linewidth]{figures/bloch.pdf}
//     \caption{…}
//     \label{fig:bloch}
//   \end{figure}
//   % end bloch fig:bloch
//
// Taken from a circuit, the begin line names the circuit's marker, the qubit
// and how many of its gates come before, and there is no state line:
//
//   % begin bloch fig:q0 from fig:grover-3q qubit=0 after=23 vector=0.5,0,-0.75
//
// The figure inside is read as any image figure is (image.ts), so its width,
// unit, caption above or below and placement are kept as the file has them.
// Anything else between the marker lines keeps the whole raw LaTeX.

import type { BlochData, BlochState, Vec3 } from './model.ts';
import type { Package } from './preamble.ts';
import { imageLatex, readImage } from './image.ts';
import { findEnvEnd } from './scan.ts';

export const BLOCH_PACKAGES: Package[] = ['graphicx'];

// A new Bloch sphere's width: at 0.45 of the line its labels, drawn at 20,
// are about the size of 11 pt text (checked 2026-12-06).
export const NEW_BLOCH_WIDTH = 0.45;

// A vector kept to six decimals, as the file writes it, without −0.
export const roundVector = (v: Vec3): Vec3 => v.map((x) => Number(x.toFixed(6)) || 0) as Vec3;
export const sameVector = (a: Vec3, b: Vec3) => roundVector(a).every((x, i) => x === roundVector(b)[i]);
const vectorText = (v: Vec3) => roundVector(v).map(String).join(',');

function beginLine(b: Pick<BlochData, 'marker' | 'state' | 'vector'>): string {
  const from = 'from' in b.state ? ` from ${b.state.from} qubit=${b.state.qubit} after=${b.state.after}` : '';
  return `% begin bloch ${b.marker}${from} vector=${vectorText(b.vector)}`;
}

// The LaTeX a Bloch sphere block writes from its data.
export function blochLatex(b: BlochData, nl: string): string {
  const lines = [beginLine(b)];
  if ('typed' in b.state) lines.push(`% state ${b.state.typed}`);
  lines.push(imageLatex({ ...b, kind: 'image' }, nl), `% end bloch ${b.marker}`);
  return lines.join(nl);
}

const NUMBER = /^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/;

// The begin line's words after the marker.
function readBegin(line: string): { from: { from: string; qubit: number; after: number } | null; vector: Vec3 } | null {
  const words = line.trim().split(/\s+/).slice(4);
  let from: { from: string; qubit: number; after: number } | null = null;
  let vector: Vec3 | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w === 'from' && words[i + 1] && !from) {
      const q = /^qubit=(\d+)$/.exec(words[i + 2] ?? '');
      const a = /^after=(\d+)$/.exec(words[i + 3] ?? '');
      if (!q || !a) return null;
      from = { from: words[i + 1], qubit: Number(q[1]), after: Number(a[1]) };
      i += 3;
    } else if (w.startsWith('vector=') && !vector) {
      const parts = w.slice(7).split(',');
      if (parts.length !== 3 || !parts.every((p) => NUMBER.test(p))) return null;
      vector = parts.map(Number) as Vec3;
    } else return null;
  }
  if (!vector || Math.hypot(...vector) > 1 + 1e-5) return null;
  return { from, vector };
}

// A Bloch sphere block from the text between (and including) its marker
// lines, or null when it can't be one.
export function readBloch(source: string, marker: string): BlochData | null {
  const lines = source.split(/\r?\n/);
  if (lines.length < 3) return null;
  const head = readBegin(lines[0]);
  if (!head) return null;
  let at = 1;
  let typed: string | null = null;
  const stateLine = /^\s*%\s?state (.*)$/.exec(lines[1]);
  if (stateLine) {
    typed = stateLine[1].trim();
    at = 2;
  }
  if ((typed === null) === (head.from === null) || typed === '') return null;
  const rest = lines.slice(at, -1).join('\n');
  const start = rest.length - rest.trimStart().length;
  const begin = /^\\begin\{(figure\*?)\}(?:\[([^\]\n]*)\])?/.exec(rest.slice(start));
  if (!begin) return null;
  const env = begin[1] as 'figure' | 'figure*';
  const end = findEnvEnd(rest, start + `\\begin{${env}}`.length, env);
  if (!end || rest.slice(end.end).trim() !== '') return null;
  const image = readImage(env, begin[2] ?? null, rest.slice(start + begin[0].length, end.start));
  if (!image) return null;
  const state: BlochState = head.from ?? { typed: typed! };
  return { ...image, kind: 'bloch', marker, state, vector: head.vector };
}
