// An image figure (docs/SPEC.md, "Figure"): one picture from a file, with its
// caption and label.
//
//   \begin{figure}[ht]
//     \centering
//     \includegraphics[width=0.8\linewidth]{figures/setup.pdf}
//     \caption{…}
//     \label{fig:setup}
//   \end{figure}
//
// It has no marker lines: any figure holding only these (in this order, or
// with the caption and label above the image, and \centering optional) reads
// as one, so the figures in papers written elsewhere become image blocks. The
// width may be a share of \linewidth, \textwidth or \columnwidth, or left out;
// scale= is kept, and a label in the caption is the figure's. Anything more (a
// second image, options the editor doesn't draw, as a turned or cropped image,
// a comment, a blank line, a \label before its \caption) keeps the figure raw
// LaTeX, so writing it fresh never changes what the PDF shows.

import type { Edges, ImageData, Inline, WidthUnit } from './model.ts';
import type { Package } from './preamble.ts';
import { edgesOf, parseInline, withEdges, writeInline } from './inline.ts';
import { matchBrace } from './scan.ts';
import { LABEL_IN_CAPTION } from './table.ts';

export const IMAGE_PACKAGES: Package[] = ['graphicx'];

// The widths in the toolbar (his pick, look A of v0.3's round 1).
export const WIDTHS: { value: number; label: string }[] = [
  { value: 0.5, label: 'Half' },
  { value: 0.8, label: '80%' },
  { value: 1, label: 'Full' },
];
export const NEW_IMAGE_WIDTH = 0.8;

// 0.8 as "0.8", 1 as "", a share kept to three places.
function factor(width: number): string {
  const w = Math.round(width * 1000) / 1000;
  return w === 1 ? '' : String(w);
}

export const widthLatex = (width: number, unit: WidthUnit) => `${factor(width)}\\${unit}`;

// The LaTeX an image block writes from its data.
export function imageLatex(b: ImageData, nl: string): string {
  const env = `${b.float ?? 'figure'}${b.wide ? '*' : ''}`;
  const lines = [`\\begin{${env}}${b.placement === null ? '' : `[${b.placement}]`}`];
  if (b.centered) lines.push('  \\centering');
  const options = [...(b.width === null ? [] : [`width=${widthLatex(b.width, b.unit)}`]), ...(b.options ? [b.options] : [])].join(',');
  const graphic = `  \\includegraphics${options && `[${options}]`}{${b.path}}`;
  const below: string[] = [];
  if (b.caption?.length) below.push(`  \\caption{${withEdges(writeInline(b.caption, nl), b.captionEdges)}}`);
  if (b.label !== undefined) below.push(`  \\label{${b.label}}`);
  lines.push(...(b.captionAbove ? [...below, graphic] : [graphic, ...below]));
  lines.push(`\\end{${env}}`);
  return lines.join(nl);
}

const WIDTH = /^\s*width\s*=\s*(\d*\.?\d+)?\s*\\(linewidth|textwidth|columnwidth)\s*$/;
const SCALE = /^scale\s*=\s*(\d*\.?\d+)$/;
// A height the picture keeps its shape under (with keepaspectratio): kept as
// written, the picture drawn by its width.
const HEIGHT = /^height\s*=\s*\d*\.?\d+\s*(?:\\(?:textheight|linewidth|textwidth|columnwidth)|pt|cm|mm|in)$/;
const PATH = /^[^\\{}%\n]+$/;
const LABEL = /^[^{}\\%]*$/;

type Piece = 'centering' | 'graphic' | 'caption' | 'label';

// The image block for a figure environment's contents (between its \begin
// line's placement and \end), or null when the figure holds anything else. A
// table float may hold a picture too.
export function readImage(env: 'figure' | 'figure*' | 'table' | 'table*', placement: string | null, inner: string): ImageData | null {
  const order: Piece[] = [];
  let path = '';
  let width: number | null = null;
  let unit: WidthUnit = 'linewidth';
  let options = '';
  let captionLatex: string | null = null;
  let captionEdges: Edges | undefined;
  let label: string | undefined;
  let i = 0;
  const argument = (open: number): { text: string; next: number } | null => {
    if (inner[open] !== '{') return null;
    const close = matchBrace(inner, open);
    return close === null ? null : { text: inner.slice(open + 1, close), next: close + 1 };
  };
  for (;;) {
    // Spaces and single line breaks between the pieces; a blank line is a \par.
    const space = /^[ \t]*(?:\r?\n[ \t]*)?/.exec(inner.slice(i))![0];
    i += space.length;
    if (/^\r?\n/.test(inner.slice(i))) return null;
    if (i >= inner.length) break;
    const rest = inner.slice(i);
    const word = /^\\([A-Za-z]+)(?![A-Za-z@])/.exec(rest);
    if (!word) return null;
    const name = word[1];
    let at = i + word[0].length;
    if (name === 'centering') {
      if (order.length) return null;
      order.push('centering');
      i = at;
    } else if (name === 'includegraphics') {
      if (order.includes('graphic')) return null;
      if (inner[at] === '[') {
        const close = inner.indexOf(']', at);
        if (close < 0) return null;
        const given = inner.slice(at + 1, close);
        const rest: string[] = [];
        for (const o of given.split(',').map((x) => x.trim()).filter(Boolean)) {
          const m: RegExpExecArray | null = width === null ? WIDTH.exec(o) : null;
          if (m) {
            width = m[1] === undefined ? 1 : Number(m[1]);
            unit = m[2] as WidthUnit;
            if (!(width > 0)) return null;
          } else if (SCALE.test(o) || o === 'keepaspectratio' || HEIGHT.test(o)) rest.push(o);
          else return null;
        }
        if (rest.some((o) => HEIGHT.test(o)) && !rest.includes('keepaspectratio')) return null;
        options = rest.join(',');
        at = close + 1;
      }
      const arg = argument(at);
      if (!arg || !PATH.test(arg.text) || arg.text.trim() !== arg.text) return null;
      path = arg.text;
      order.push('graphic');
      i = arg.next;
    } else if (name === 'caption') {
      if (order.includes('caption') || order.includes('label')) return null;
      const arg = argument(at);
      if (!arg) return null;
      captionLatex = arg.text;
      captionEdges = edgesOf(arg.text);
      order.push('caption');
      const inside = LABEL_IN_CAPTION.exec(captionLatex);
      if (inside) {
        captionLatex = captionLatex.slice(0, inside.index) + captionLatex.slice(inside.index + inside[0].length);
        if (/\\label(?![A-Za-z@])/.test(captionLatex)) return null;
        label = inside[1] ?? inside[2];
        order.push('label');
      }
      i = arg.next;
    } else if (name === 'label') {
      if (order.includes('label')) return null;
      const arg = argument(at);
      if (!arg || !LABEL.test(arg.text)) return null;
      label = arg.text;
      order.push('label');
      i = arg.next;
    } else return null;
  }
  // The image, then caption and label; or caption and label, then the image.
  const rest = order.filter((p) => p !== 'centering');
  const g = rest.indexOf('graphic');
  if (g < 0) return null;
  const captionAbove = g > 0;
  if (captionAbove && g !== rest.length - 1) return null;
  let caption: Inline[] | undefined;
  if (captionLatex !== null) {
    const parsed = parseInline(captionLatex);
    if (!parsed) return null;
    caption = parsed;
  }
  return {
    kind: 'image',
    path,
    width,
    unit,
    ...(options && { options }),
    centered: order[0] === 'centering',
    captionAbove,
    ...(caption?.length && { caption }),
    ...(caption?.length && captionEdges && { captionEdges }),
    ...(label !== undefined && { label }),
    ...(env.startsWith('table') && { float: 'table' as const }),
    placement,
    wide: env.endsWith('*'),
  };
}

// How much \includegraphics' own scale= makes the image of its natural size.
export const imageScale = (options: string | null | undefined): number => Number((options ?? '').split(',').map((o) => SCALE.exec(o.trim())?.[1]).find(Boolean) ?? 1);

// ---- Files ------------------------------------------------------------------------

// What Image… does with each kind of file (his pick of 2026-12-06): pdfLaTeX
// takes PDF, PNG and JPG as they are; macOS's sips turns the other photo
// kinds into a PNG; SVG is refused.
export type ImageFileKind = 'as-is' | 'convert' | 'svg' | 'other';
const AS_IS = new Set(['pdf', 'png', 'jpg', 'jpeg']);
const CONVERT = new Set(['heic', 'heif', 'tif', 'tiff', 'gif', 'bmp', 'webp']);

export const extensionOf = (name: string): string => /\.([^./\\]+)$/.exec(name)?.[1].toLowerCase() ?? '';

export function imageFileKind(name: string): ImageFileKind {
  const ext = extensionOf(name);
  if (AS_IS.has(ext)) return 'as-is';
  if (CONVERT.has(ext)) return 'convert';
  return ext === 'svg' ? 'svg' : 'other';
}

// For the Open dialog's list of files.
export const PICKABLE = [...AS_IS, ...CONVERT];

// The extension the copy in figures/ has.
export function copyExtension(name: string): string {
  const ext = extensionOf(name);
  return CONVERT.has(ext) ? 'png' : ext === 'jpeg' ? 'jpeg' : ext;
}

// The name a copy keeps, tidied (his pick of 2026-12-06): lower case, every
// run of anything but letters and digits made one "-". "Screenshot
// 2026-12-06 at 9.41.03 PM.png" gives "screenshot-2026-12-06-at-9-41-03-pm".
export function tidyStem(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? name;
  const stem = base.replace(/\.[^.]*$/, '');
  const tidy = stem
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return tidy || 'image';
}

// Why a file can't be put in, or null when it can.
export function refusal(name: string): string | null {
  const kind = imageFileKind(name);
  if (kind === 'svg') return `${name.split(/[\\/]/).pop()} is an SVG, which pdfLaTeX can’t put in a paper. Export it as PDF from the app that made it, then put that in.`;
  if (kind === 'other') return `${name.split(/[\\/]/).pop()} isn’t an image QuTeX can put in. Use a PDF, PNG or JPG (or HEIC, TIFF, GIF, BMP or WebP, made into a PNG).`;
  return null;
}

// A figure's new label, from its image's name: fig:grover-success.
export function imageLabel(path: string, taken: Set<string>): string {
  const base = `fig:${tidyStem(path)}`;
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// The folders \graphicspath{{a/}{b/}} names, in order.
export function graphicsPath(preamble: string | null): string[] {
  const m = preamble && /\\graphicspath\s*\{((?:\s*\{[^{}]*\})*)\s*\}/.exec(preamble.replace(/(^|[^\\])%[^\n]*/g, '$1'));
  return m ? [...m[1].matchAll(/\{([^{}]*)\}/g)].map((x) => x[1]).filter(Boolean) : [];
}
