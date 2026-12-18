// A block's piece of the PDF, cut out of the page (raw LaTeX shown as
// printed, 2026-12-17). Each piece is as wide as the page's lines, so
// every piece has one scale and lines up with the others.

import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { PageRect, SyncNode, Synctex } from './synctex.ts';

const SCALE = 3; // pixels per PDF point: sharp on a Retina screen at the page's width
const PAD = 2; // points above and below the block's boxes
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
}

// Every block's pieces, one per page it is on, in page order. Each page is
// drawn once and its pieces cut from it; what lies outside the page's text
// area is left out. A block with nothing left gets no pieces.
export async function cutOut(
  doc: PDFDocumentProxy,
  blocks: Map<string, PageRect[]>,
  span: (page: number) => { x: number; w: number } | null,
  area: (page: number) => { top: number; bottom: number } | null,
): Promise<Map<string, Part[]>> {
  const wanted = new Map<number, { id: string; from: number; left: number; top: number; right: number; bottom: number }[]>();
  for (const [id, rects] of blocks) {
    for (const n of new Set(rects.map((r) => r.page))) {
      const text = area(n);
      const on = rects.filter((r) => r.page === n && (!text || (r.y >= text.top - 1 && r.y + r.h <= text.bottom + 1)));
      if (!on.length) continue;
      const lines = span(n);
      const left = Math.min(lines?.x ?? Infinity, ...on.map((r) => r.x)) - SIDES.left;
      const right = Math.max(lines ? lines.x + lines.w : -Infinity, ...on.map((r) => r.x + r.w)) + SIDES.right;
      const top = Math.min(...on.map((r) => r.y)) - PAD;
      const bottom = Math.max(...on.map((r) => r.y + r.h)) + PAD;
      wanted.set(n, [...(wanted.get(n) ?? []), { id, from: lines?.x ?? left, left, top, right, bottom }]);
    }
  }
  const out = new Map<string, Part[]>([...blocks.keys()].map((id) => [id, []]));
  for (const n of [...wanted.keys()].sort((a, b) => a - b)) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: SCALE });
    const whole = document.createElement('canvas');
    whole.width = Math.ceil(viewport.width);
    whole.height = Math.ceil(viewport.height);
    await page.render({ canvas: whole, viewport }).promise;
    for (const p of wanted.get(n)!) {
      // Within the page: WebKit draws nothing for a source past its edge.
      const x = Math.max(0, Math.floor(p.left * SCALE));
      const y = Math.max(0, Math.floor(p.top * SCALE));
      const w = Math.min(whole.width, Math.ceil(p.right * SCALE)) - x;
      const h = Math.min(whole.height, Math.ceil(p.bottom * SCALE)) - y;
      if (w <= 0 || h <= 0) continue;
      const piece = document.createElement('canvas');
      piece.width = w;
      piece.height = h;
      piece.getContext('2d')!.drawImage(whole, x, y, w, h, 0, 0, w, h);
      const blob = await new Promise<Blob | null>((done) => piece.toBlob(done, 'image/png'));
      if (blob) out.get(p.id)!.push({ url: URL.createObjectURL(blob), x: x / SCALE - p.from, w: w / SCALE, h: h / SCALE });
    }
  }
  return out;
}
