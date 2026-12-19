// A block's piece of the PDF, cut out of the page (raw LaTeX shown as
// printed, 2026-12-17). Each piece is as wide as the page's lines, or its
// column's on a page of two, so every piece has one scale and lines up with
// the others.

import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageRect, SyncNode, Synctex } from './synctex.ts';

const SCALE = 3; // pixels per PDF point: sharp on a Retina screen at the page's width
const PAD = 2; // points above and below the block's boxes, less where another line is that close
// Points left and right of the lines: punctuation TeX hangs into the margin,
// and a sign set just past a line's end (a '+' in the Grover sample).
export const SIDES = { left: 3, right: 12 };

// Where the file's lines run on a page: from the leftmost line's start to
// the rightmost line's end. Only the long lines say where they start: a
// theorem's heading is a short box that begins a little before them.
export function lineSpan(sync: Synctex, tag: number, page: number): { x: number; w: number } | null {
  const lines = (sync.pages.get(page)?.boxes ?? []).filter((b) => b.ownerTag === tag && b.type === '(' && b.w > 0);
  if (!lines.length) return null;
  const widest = Math.max(...lines.map((b) => b.w));
  const x = Math.min(...lines.filter((b) => b.w > widest / 3).map((b) => b.x));
  return { x, w: Math.max(...lines.map((b) => b.x + b.w)) - x };
}

// Boxes as wide as a line of text, the innermost of them: a page's two
// columns sit in one wide box.
const textLines = (sync: Synctex, tag: number, page: number): SyncNode[] => {
  const all = (sync.pages.get(page)?.boxes ?? []).filter((b) => b.ownerTag === tag && b.type === '(' && b.w > 0 && !b.scaled);
  const long = new Set(all.filter((b) => b.w > Math.max(...all.map((l) => l.w)) / 4));
  for (const b of [...long]) for (let a = b.parent; a; a = a.parent) long.delete(a);
  return [...long];
};

interface Span {
  x: number;
  w: number;
}

// The page's two columns, when most of its lines lie on one side or the
// other of a gap between them; null on a page of one column.
export function columnsOf(lines: SyncNode[]): [Span, Span] | null {
  let best: [SyncNode[], SyncNode[]] | null = null;
  for (const end of new Set(lines.map((b) => Math.round(b.x + b.w)))) {
    const left = lines.filter((b) => b.x + b.w <= end + 1);
    const right = lines.filter((b) => b.x > end + 1);
    if (!right.length || left.length + right.length < (lines.length * 2) / 3) continue;
    if (!best || Math.min(left.length, right.length) > Math.min(best[0].length, best[1].length)) best = [left, right];
  }
  if (!best) return null;
  const span = (side: SyncNode[]) => {
    const x = Math.min(...side.map((b) => b.x));
    return { x, w: Math.max(...side.map((b) => b.x + b.w)) - x };
  };
  return [span(best[0]), span(best[1])];
}

const APART = 72; // points: boxes this far from each other are pieces of their own

export interface Piece extends PageRect {
  from: number; // where the lines around it start
  column: boolean; // in one of two columns
}

// The pieces of the pages a block's boxes make, page by page: one for each
// run of boxes in a column with no other line of the file between them. A
// footnote's text at the page's foot, or a figure TeX set elsewhere, is a
// piece of its own. What lies outside the page's text area is left out.
export function piecesOf(sync: Synctex, tag: number, rects: PageRect[]): Piece[] {
  const out: Piece[] = [];
  for (const n of new Set(rects.map((r) => r.page))) {
    const text = textArea(sync, n);
    const on = rects.filter((r) => r.page === n && (!text || (r.y + r.h / 2 > text.top && r.y + r.h / 2 < text.bottom)));
    const lines = textLines(sync, tag, n);
    const columns = columnsOf(lines);
    const columnAt = (r: PageRect) => (!columns ? null : r.x + r.w <= columns[1].x ? columns[0] : r.x >= columns[0].x + columns[0].w ? columns[1] : null);
    const others = lines.filter((b) => !on.some((r) => b.x >= r.x - 1 && b.x + b.w <= r.x + r.w + 1 && b.y - b.h >= r.y - 1 && b.y + b.d <= r.y + r.h + 1));
    const runs: { column: Span | null; x: number; y: number; right: number; bottom: number }[] = [];
    for (const r of on) {
      const column = columnAt(r);
      const run = runs[runs.length - 1];
      const x = Math.min(run?.x ?? r.x, r.x);
      const right = Math.max(run?.right ?? 0, r.x + r.w);
      const near = () => {
        const [from, to] = r.y >= run.bottom ? [run.bottom, r.y] : [r.y + r.h, run.y];
        return to <= from || (to - from <= APART && !others.some((b) => b.x < right && b.x + b.w > x && b.y - b.h / 2 > from && b.y - b.h / 2 < to));
      };
      if (run && run.column === column && near()) Object.assign(run, { x, right, y: Math.min(run.y, r.y), bottom: Math.max(run.bottom, r.y + r.h) });
      else runs.push({ column, x: r.x, right: r.x + r.w, y: r.y, bottom: r.y + r.h });
    }
    for (const run of runs) {
      const span = run.column ?? lineSpan(sync, tag, n) ?? { x: run.x, w: run.right - run.x };
      // Past a first column's lines only as far as the second one's.
      const past = columns && run.column === columns[0] ? Math.min(SIDES.right, columns[1].x - columns[0].x - columns[0].w - 1) : SIDES.right;
      const x = Math.min(span.x, run.x) - SIDES.left;
      const w = Math.max(span.x + span.w, run.right) + past - x;
      // A footnote's lines touch the next one's.
      const beside = others.filter((b) => b.x < x + w && b.x + b.w > x);
      const y = Math.min(run.y, Math.max(run.y - PAD, ...beside.map((b) => b.y + b.d).filter((end) => end < run.y + 1)));
      const bottom = Math.max(run.bottom, Math.min(run.bottom + PAD, ...beside.map((b) => b.y - b.h).filter((top) => top > run.bottom - 1)));
      out.push({ page: n, x, w, y, h: bottom - y, from: span.x, column: !!run.column });
    }
  }
  return out;
}

// The page's text area, top to bottom: the tallest of the boxes the page is
// made of (header, text, footer). TeX ships a page while reading some line
// of the file, and the record gives that line the header and footer too,
// so a block running onto the next page would take the page number along.
export function textArea(sync: Synctex, page: number): { top: number; bottom: number } | null {
  let n: SyncNode | undefined = sync.pages.get(page)?.roots.find((r) => r.type === '[');
  while (n) {
    const kids = (n.kids ?? []).filter((k) => k.h + k.d > 0); // not the empty marks (hyperref's)
    const boxes = kids.filter((k) => k.type === '[');
    if (boxes.length === 1 && kids.length === 1) n = boxes[0];
    else {
      const body = boxes.length ? boxes.reduce((a, b) => (b.h + b.d > a.h + a.d ? b : a)) : n;
      return { top: body.y - body.h, bottom: body.y + body.d };
    }
  }
  return null;
}

export interface Part {
  url: string; // a PNG, as an object URL
  x: number; // where it starts, from the lines' start: PDF points, as w and h
  w: number; // PDF points
  h: number;
  column: boolean; // cut from one of a page's two columns
}

// Every block's pieces, drawn. Each page is drawn once and its pieces cut
// from it. A block with none prints nothing.
export async function cutOut(doc: PDFDocumentProxy, blocks: Map<string, PageRect[]>, sync: Synctex, tag: number): Promise<Map<string, Part[]>> {
  const pieces = [...blocks].map(([id, rects]) => ({ id, pieces: piecesOf(sync, tag, rects), parts: [] as Part[] }));
  for (const n of new Set(pieces.flatMap((b) => b.pieces.map((p) => p.page)))) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: SCALE });
    const whole = document.createElement('canvas');
    whole.width = Math.ceil(viewport.width);
    whole.height = Math.ceil(viewport.height);
    await page.render({ canvas: whole, viewport }).promise;
    for (const block of pieces)
      for (const [i, p] of block.pieces.entries()) {
        if (p.page !== n) continue;
        // Within the page: WebKit draws nothing for a source past its edge.
        const x = Math.max(0, Math.floor(p.x * SCALE));
        // To the nearest pixel: footnotes' lines touch, and one more row shows the next one's.
        const y = Math.max(0, Math.round(p.y * SCALE));
        const w = Math.min(whole.width, Math.ceil((p.x + p.w) * SCALE)) - x;
        const h = Math.min(whole.height, Math.round((p.y + p.h) * SCALE)) - y;
        if (w <= 0 || h <= 0) continue;
        const piece = document.createElement('canvas');
        piece.width = w;
        piece.height = h;
        piece.getContext('2d')!.drawImage(whole, x, y, w, h, 0, 0, w, h);
        const blob = await new Promise<Blob | null>((done) => piece.toBlob(done, 'image/png'));
        if (blob) block.parts[i] = { url: URL.createObjectURL(blob), x: x / SCALE - p.from, w: w / SCALE, h: h / SCALE, column: p.column };
      }
  }
  return new Map(pieces.map((b) => [b.id, b.parts.filter(Boolean)]));
}
