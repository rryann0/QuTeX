// SyncTeX's record of a compile (v0.5 step 3): where each piece of the PDF
// came from in the file TeX read. pdfLaTeX writes it with -synctex=1 and
// Tectonic with --synctex, in the same form (Jérôme Laurens's synctex_parser.c
// reads it for TeX Live's `synctex` program; this file reads only what the
// app uses):
//
//   Input:1:/path/paper.tex          a file TeX read, by its number (tag)
//   {1 … }1                          a page
//   [tag,line:h,v:W,H,D … ]          a vertical box and what is in it
//   (tag,line:h,v:W,H,D … )          a horizontal box (a line of text is one)
//   vtag,line:h,v:W,H,D              an empty vertical box
//   htag,line:h,v:W,H,D              an empty horizontal box
//   ktag,line:h,v:W                  a kern
//   gtag,line:h,v  $tag,line:h,v     glue, the edge of inline math
//   xtag,line:h,v                    a boundary
//   rtag,line:h,v:W,H,D              a rule
//
// h and v are a point's place on the page from its top-left corner, in TeX's
// scaled points times the header's Unit; v is the baseline. Here they are
// turned into PDF points (1/72 inch) from the top-left, as pdf.js draws.
//
// A line of a paragraph is a box tagged with the line TeX was reading when
// it broke the paragraph into lines: usually the blank line after it, or the
// line where a displayed equation starts. The glue and kerns inside carry
// the lines their words came from, so a box belongs to the line most of them
// came from (`owner`), and a point is placed by the glue or kern next to it.

export interface SyncNode {
  type: string; // '[' '(' 'v' 'h' 'k' 'g' '$' 'x' 'r'
  tag: number;
  line: number;
  x: number; // PDF points from the page's left edge
  y: number; // PDF points from the page's top edge, on the baseline
  w: number;
  h: number; // above the baseline
  d: number; // below it
  kids: SyncNode[] | null; // boxes only
  parent: SyncNode | null;
  owner: number; // boxes: the line it belongs to (see above); others: their line
  ownerTag: number;
  scaled: boolean; // boxes: it or a box around it was scaled (see below)
}

export interface SyncPage {
  page: number; // 1 for the first
  boxes: SyncNode[]; // every horizontal box and every empty box with a size, in the order TeX wrote them
  roots: SyncNode[];
}

export interface Synctex {
  inputs: Map<number, string>;
  pages: Map<number, SyncPage>;
}

// A rectangle on a page, in PDF points from the top-left.
export interface PageRect {
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const SP_PER_BP = 65781.76; // 1 big point (PDF's point) in TeX's scaled points
const BOXES = new Set(['[', '(']);
const LEAVES = new Set(['k', 'g', '$', 'x']); // what carries the line words came from
const RECORD = /^([[(vhkg$xr])(\d+),(\d+)(?:,-?\d+)?:(-?\d+),(-?\d+)(?::(-?\d+)(?:,(-?\d+),(-?\d+))?)?/;

// The record, unzipped (TeX writes it gzipped).
export async function gunzip(bytes: Uint8Array): Promise<string> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export function readSynctex(text: string): Synctex {
  const inputs = new Map<number, string>();
  const pages = new Map<number, SyncPage>();
  let unit = 1;
  let xOff = 0;
  let yOff = 0;
  let content = false;
  let page: SyncPage | null = null;
  const stack: SyncNode[] = [];
  const add = (node: SyncNode) => {
    const parent = stack[stack.length - 1] ?? null;
    node.parent = parent;
    if (parent) parent.kids!.push(node);
    else page?.roots.push(node);
  };
  for (const line of text.split('\n')) {
    if (!line) continue;
    const c = line[0];
    if (line.startsWith('Input:')) {
      const m = /^Input:(\d+):(.*)$/.exec(line);
      if (m) inputs.set(Number(m[1]), m[2]);
      continue;
    }
    if (!content) {
      if (line.startsWith('Unit:')) unit = Number(line.slice(5)) || 1;
      else if (line.startsWith('X Offset:')) xOff = Number(line.slice(9)) || 0;
      else if (line.startsWith('Y Offset:')) yOff = Number(line.slice(9)) || 0;
      else if (line.startsWith('Content:')) content = true;
      continue;
    }
    if (c === '{') {
      page = { page: Number(line.slice(1)), boxes: [], roots: [] };
      pages.set(page.page, page);
      stack.length = 0;
      continue;
    }
    if (c === '}') {
      page = null;
      stack.length = 0;
      continue;
    }
    if (!page) continue;
    if (c === ']' || c === ')') {
      stack.pop();
      continue;
    }
    const m = RECORD.exec(line);
    if (!m) continue; // '!' offsets, forms, anything newer
    const bp = (n: string | undefined, off = 0) => (n === undefined ? 0 : (Number(n) * unit + off) / SP_PER_BP);
    const node: SyncNode = {
      type: m[1],
      tag: Number(m[2]),
      line: Number(m[3]),
      x: bp(m[4], xOff),
      y: bp(m[5], yOff),
      w: bp(m[6]),
      h: bp(m[7]),
      d: bp(m[8]),
      kids: BOXES.has(m[1]) ? [] : null,
      parent: null,
      owner: Number(m[3]),
      ownerTag: Number(m[2]),
      scaled: false,
    };
    add(node);
    if (node.kids) stack.push(node);
    if (node.type === '(' || ((node.type === 'h' || node.type === 'v') && node.w > 0 && node.h + node.d > 0)) page.boxes.push(node);
  }
  for (const p of pages.values()) {
    for (const b of p.boxes) settle(b);
    for (const r of p.roots) markScaled(r, null, null);
  }
  return { inputs, pages };
}

// A box shrunk to fit (\resizebox, adjustbox's max width: a wide circuit)
// is recorded at its size before, as the PDF scales it, which SyncTeX
// doesn't see: it sticks out of the box it is in, over the text around.
// Such a box and everything in it is left out both ways; the box around it
// stands for it. Boxes stick out a little for other reasons (a page's text
// set left of its box, a column's last line), so it takes more than a
// quarter of the box around, and 10pt. `wide` and `tall` are the nearest
// boxes around with a width and with a height.
function markScaled(n: SyncNode, wide: SyncNode | null, tall: SyncNode | null) {
  if (!n.kids && n.type !== 'h' && n.type !== 'v') return;
  const over = (from: number, to: number, outerFrom: number, outerTo: number) => {
    const by = Math.max(0, outerFrom - from) + Math.max(0, to - outerTo);
    return by > 10 && by > (outerTo - outerFrom) / 4;
  };
  const out = (wide !== null && over(n.x, n.x + n.w, wide.x, wide.x + wide.w)) || (tall !== null && over(n.y - n.h, n.y + n.d, tall.y - tall.h, tall.y + tall.d));
  n.scaled = (n.parent?.scaled ?? false) || out;
  for (const k of n.kids ?? []) markScaled(k, n.w > 0 ? n : wide, n.h + n.d > 0 ? n : tall);
}

// The line a box belongs to: the one most of the glue and kerns directly in
// it came from (ties: the earliest), else its own. A paragraph's line is
// tagged with where TeX broke the paragraph, and so are the glue that ends
// the paragraph and any piece of a word TeX rebuilt then: those count only
// when nothing else in the box came from another line.
function settle(box: SyncNode) {
  if (!box.kids) return;
  const counts = new Map<string, number>();
  const own = `${box.tag},${box.line}`;
  for (const k of box.kids) {
    if (!LEAVES.has(k.type)) continue;
    const key = `${k.tag},${k.line}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  if (counts.size > 1) counts.delete(own);
  let best: string | null = null;
  for (const [key, n] of counts) {
    if (best === null || n > counts.get(best)!) best = key;
    else if (n === counts.get(best)!) {
      const [t, l] = key.split(',').map(Number);
      const [bt, bl] = best.split(',').map(Number);
      if (t === bt && l < bl) best = key;
    }
  }
  if (best) {
    const [t, l] = best.split(',').map(Number);
    box.ownerTag = t;
    box.owner = l;
  }
}

// The tag TeX gave the file at `path` (the build copy, as Compiled.source
// names it), or null.
export function tagOf(sync: Synctex, path: string): number | null {
  const clean = (p: string) => p.replace(/\/\.\//g, '/');
  for (const [tag, p] of sync.inputs) if (clean(p) === clean(path)) return tag;
  return null;
}

const inside = (b: SyncNode, x: number, y: number) => x >= b.x && x <= b.x + b.w && y >= b.y - b.h && y <= b.y + b.d;

const depth = (n: SyncNode) => {
  let d = 0;
  for (let p = n.parent; p; p = p.parent) d++;
  return d;
};

// How far a point is from a box: 0 inside it.
function distance(b: SyncNode, x: number, y: number): number {
  const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - b.x - b.w : 0;
  const dy = y < b.y - b.h ? b.y - b.h - y : y > b.y + b.d ? y - b.y - b.d : 0;
  return Math.hypot(dx, dy);
}

// Which lines count: the caller's blocks' lines, so a click in the margin
// finds the nearest text, not the page number (TeX tags it with the line it
// was reading when the page ended, often \end{document}).
export type Keep = (tag: number, line: number) => boolean;

// The file and line a point on a page came from (inverse search): the
// innermost horizontal box at the point, or else the nearest, then the glue
// or kern in it just left of the point; left or right of all of them, the
// line the box belongs to. Null on a page with no box to keep.
export function lineAt(sync: Synctex, page: number, x: number, y: number, keep: Keep = () => true): { tag: number; line: number } | null {
  const p = sync.pages.get(page);
  if (!p) return null;
  const hboxes = p.boxes.filter((b) => b.type === '(' && b.w > 0 && b.h + b.d > 0 && !b.scaled && keep(b.ownerTag, b.owner));
  let best: SyncNode | null = null;
  let bestDepth = -1;
  for (const b of hboxes) {
    if (!inside(b, x, y)) continue;
    const d = depth(b);
    if (d > bestDepth || (d === bestDepth && best && b.w * (b.h + b.d) < best.w * (best.h + best.d))) {
      best = b;
      bestDepth = d;
    }
  }
  if (!best) {
    let far = Infinity;
    for (const b of hboxes) {
      const d = distance(b, x, y);
      if (d < far) {
        far = d;
        best = b;
      }
    }
  }
  if (!best) return null;
  // A line of a paragraph is tagged with where TeX broke the paragraph, and
  // so are the pieces it rebuilt then (a word it tried to hyphenate): when
  // most of the line came from elsewhere, those say nothing.
  // They still mark where the line's text ends.
  const box = best;
  const broke = (k: SyncNode) => (box.owner !== box.line || box.ownerTag !== box.tag) && k.tag === box.tag && k.line === box.line;
  const leaves = (best.kids ?? []).filter((k) => LEAVES.has(k.type) && keep(k.tag, k.line));
  let left: SyncNode | null = null;
  let max = -Infinity;
  for (const k of leaves) {
    max = Math.max(max, k.x);
    if (k.x <= x && !broke(k) && (!left || k.x >= left.x)) left = k;
  }
  return left && x <= max ? { tag: left.tag, line: left.line } : { tag: best.ownerTag, line: best.owner };
}

// Where a line's box starts with its list label, which hangs out of it to the
// left, at most 8 points away (a line number in the margin is further).
const startOf = (box: SyncNode): number => (box.kids ?? []).reduce((x, k) => (k.type === '(' && k.w > 0 && k.x + k.w > box.x - 8 ? Math.min(x, startOf(k)) : x), box.x);

// Where lines `from` to `to` of the file tagged `tag` are in the PDF
// (forward search): every box that belongs to one of them, leaving out
// boxes inside one already counted. Empty when TeX printed nothing from them.
// A box around a column with lines of text from elsewhere in the file isn't
// theirs: TeX files the one around a page's two columns under the line it
// was reading when the page was full.
export function rectsFor(sync: Synctex, tag: number, from: number, to: number): PageRect[] {
  const rects: PageRect[] = [];
  const mixed = (box: SyncNode, wide = box.w / 4): boolean =>
    !!box.kids?.some((k) => (k.type === '(' && k.parent?.type === '[' && k.ownerTag === tag && (k.owner < from || k.owner > to) && k.w > wide) || mixed(k, wide));
  for (const p of [...sync.pages.values()].sort((a, b) => a.page - b.page)) {
    const taken = new Set<SyncNode>();
    for (const b of p.boxes) {
      if (b.ownerTag !== tag || b.owner < from || b.owner > to || b.w <= 0 || b.h + b.d <= 0 || b.scaled) continue;
      let within = false;
      for (let a = b.parent; a && !within; a = a.parent) within = taken.has(a);
      if (within || mixed(b)) continue;
      taken.add(b);
      const x = startOf(b);
      rects.push({ page: p.page, x, y: b.y - b.h, w: b.x + b.w - x, h: b.h + b.d });
    }
  }
  return rects;
}
