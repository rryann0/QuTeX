// The text either side of a spot on a PDF page, as pdf.js reads the page's
// text (v0.5 step 3), so the editor can put the cursor on the word clicked
// (src/sync/match.ts). Positions are PDF points from the page's top-left.

import type { PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';

interface Placed {
  str: string;
  start: number; // where it starts in the page's text
  x: number;
  base: number; // its baseline
  w: number;
  h: number;
}

const pages = new WeakMap<PDFPageProxy, Promise<{ text: string; items: Placed[] }>>();

function pageText(page: PDFPageProxy) {
  let got = pages.get(page);
  if (!got) {
    got = page.getTextContent().then((content) => {
      const vp = page.getViewport({ scale: 1 });
      let text = '';
      const items: Placed[] = [];
      for (const it of content.items) {
        if (!('str' in it)) continue;
        const item = it as TextItem;
        const [x, base] = vp.convertToViewportPoint(item.transform[4], item.transform[5]);
        const h = Math.hypot(item.transform[2], item.transform[3]) || item.height;
        items.push({ str: item.str, start: text.length, x, base, w: item.width, h });
        text += item.str + (item.hasEOL ? ' ' : '');
      }
      return { text, items };
    });
    pages.set(page, got);
  }
  return got;
}

// The text whose baseline is in a box of the page, in the PDF's order: the
// words of one line (src/sync/boxes.ts).
export async function textIn(page: PDFPageProxy, r: { x: number; y: number; w: number; h: number }): Promise<string> {
  const { items } = await pageText(page);
  return items
    .filter((it) => it.str.trim() && it.base >= r.y - 0.5 && it.base <= r.y + r.h + 0.5 && it.x < r.x + r.w && it.x + it.w > r.x)
    .map((it) => it.str)
    .join(' ');
}

const AROUND = 48; // characters kept each side

export async function textAround(page: PDFPageProxy, x: number, y: number): Promise<{ before: string; after: string }> {
  const { text, items } = await pageText(page);
  // The nearest piece of text across from the spot: on it, past its end
  // however far (the spot is then the line's end), or before its start only
  // near it, as that side is the margin, or a display's piece reaching up
  // beside the line (a fraction's numerator).
  let best: Placed | null = null;
  let far = Infinity;
  for (const it of items) {
    if (!it.str.trim() || y < it.base - it.h * 1.05 || y > it.base + it.h * 0.35) continue;
    const d = x < it.x ? it.x - x : x > it.x + it.w ? x - it.x - it.w : 0;
    if (x < it.x && d > 40) continue;
    if (d < far) {
      far = d;
      best = it;
    }
  }
  if (!best) return { before: '', after: '' };
  const past = x > best.x + best.w;
  const share = best.w > 0 ? Math.min(1, Math.max(0, (x - best.x) / best.w)) : 0;
  let at = best.start + Math.round(share * best.str.length);
  // On a word, the spot is its start, so the cursor lands before it.
  if (!past) while (at > best.start && /[\p{L}\p{N}]/u.test(text[at - 1] ?? '') && /[\p{L}\p{N}]/u.test(text[at] ?? '')) at--;
  return { before: text.slice(Math.max(0, at - AROUND), at), after: text.slice(at, at + AROUND) };
}
