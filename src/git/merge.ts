// Git sync, part b (v0.5 step 6): settling a merge Git couldn't finish line
// by line. Both sides' changes go in wherever they don't touch the same
// thing; what's left is a Part, waiting for the person to pick.
//
// - A .tex is merged block by block: each block as read, with the text
//   before it, so the result is the two files' own text, byte for byte. A
//   block changed on one side takes that side's version; one changed on
//   both is merged line by line, as Git does, and else asked. Blocks added
//   on both sides at the same spot are asked too (his pick of 2026-12-15:
//   Keep yours, Keep theirs, Keep both), and so is a block changed on one
//   side and deleted on the other (Keep it, Delete it). The preamble and the
//   text after the last block are merged line by line.
// - A .bib is merged reference by reference, by key: the references added
//   on either side all go in; one changed on both sides is asked.
// - Any other text file is merged line by line.
// - A file deleted on one side and changed on the other is asked whole.
//
// Until a part is picked, the merged text holds this side's version there
// (or, for something deleted here, theirs), so the file reads whole.

import { readDocument } from '../latex/read.ts';
import { readBib } from '../latex/bib.ts';
import { matches, names } from './changes.ts';

export type PartKind = 'changed' | 'added' | 'deleted-there' | 'deleted-here';
export type Choice = 'yours' | 'theirs' | 'both' | 'keep' | 'delete';

// The choices each kind offers, in the order of their buttons.
export const CHOICES: Record<PartKind, Choice[]> = {
  changed: ['yours', 'theirs'],
  added: ['yours', 'theirs', 'both'],
  'deleted-there': ['keep', 'delete'],
  'deleted-here': ['keep', 'delete'],
};

// Something changed on both sides, waiting for a pick.
export interface Part {
  kind: PartKind;
  yours: string; // this side's text; '' when deleted here
  theirs: string; // the other side's; '' when deleted there
  base: string; // as it was where the two sides parted
  at: number; // where the text left in place starts, in the merged file
  // Which part of the file: a .tex's blocks, its preamble, the text after
  // its last block; or lines of any other file, a .bib's references
  // included. `whole`: the file itself, deleted on one side.
  region: 'blocks' | 'preamble' | 'tail' | 'lines' | 'whole';
  what: string; // "a paragraph in “One iteration”", "the reference grover1996", "lines 4 to 6"
  count: string; // what the status line counts it as: "paragraph", "reference", "passage"
  blocks?: [number, number]; // a .tex's blocks the text left in place spans, in the merged file
}

export interface Merged {
  text: string; // the merged file, with what waits left in place
  parts: Part[];
}

// The text a part leaves in place until it is picked.
export const inPlace = (p: Part): string => (p.kind === 'deleted-here' ? p.theirs : p.yours);

// ---- Three sequences ------------------------------------------------------------

type Seg = { take: string[] } | { clash: { kind: PartKind; base: string[]; yours: string[]; theirs: string[] } };

interface Opts {
  similar?: (a: string, b: string) => boolean; // another version of the same block
  within?: (base: string, ours: string, theirs: string) => string | null; // a piece changed on both sides, merged another way
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

// For each piece of `base`, its piece on `side`: the same text (the longest
// common run), else, between two of those, the first similar one in order;
// -1 for none.
function paired(base: string[], side: string[], similar?: (a: string, b: string) => boolean): number[] {
  const out = matches(base, side);
  if (!similar) return out;
  let from = 0;
  let s = 0;
  for (let k = 0; k <= base.length; k++) {
    if (k < base.length && out[k] < 0) continue;
    const end = k < base.length ? out[k] : side.length;
    for (let b = from; b < k; b++) {
      for (let t = s; t < end; t++) {
        if (similar(base[b], side[t])) {
          out[b] = t;
          s = t + 1;
          break;
        }
      }
    }
    if (k < base.length) {
      s = out[k] + 1;
      from = k + 1;
    }
  }
  return out;
}

// diff3: pieces kept on both sides (by `paired`) hold the two sequences
// together; between them, a side that changed nothing takes the other's.
function merge3(base: string[], ours: string[], theirs: string[], opts: Opts): Seg[] {
  const po = paired(base, ours, opts.similar);
  const pt = paired(base, theirs, opts.similar);
  const segs: Seg[] = [];
  const take = (xs: string[]) => {
    if (!xs.length) return;
    const last = segs[segs.length - 1];
    if (last && 'take' in last) last.take.push(...xs);
    else segs.push({ take: [...xs] });
  };
  const clash = (kind: PartKind, b: string[], o: string[], t: string[]) => segs.push({ clash: { kind, base: b, yours: o, theirs: t } });
  let i = 0;
  let o = 0;
  let t = 0;
  // One side deleted the run from base[i] to base[k]; the other side's
  // pieces there: those it left as they were go, those it changed are
  // asked, new ones stay, unless it also dropped some (then a new piece may
  // be one of those, rewritten: asked).
  const oneSide = (k: number, s: string[], start: number, p: number[], kind: PartKind) => {
    const fromBase = new Map<number, number>();
    let dropped = 0;
    for (let b = i; b < k; b++) {
      if (p[b] >= 0) fromBase.set(p[b], b);
      else dropped++;
    }
    let pending: string[] = [];
    let pendingBase: string[] = [];
    const flush = () => {
      if (pending.length) clash(kind, pendingBase, kind === 'deleted-there' ? pending : [], kind === 'deleted-here' ? pending : []);
      pending = [];
      pendingBase = [];
    };
    s.forEach((piece, j) => {
      const b = fromBase.get(start + j);
      if (b !== undefined && piece === base[b]) flush();
      else if (b !== undefined) {
        pending.push(piece);
        pendingBase.push(base[b]);
      } else if (dropped > 0) pending.push(piece);
      else {
        flush();
        take([piece]);
      }
    });
    flush();
  };
  const gap = (k: number, oEnd: number, tEnd: number) => {
    const B = base.slice(i, k);
    const O = ours.slice(o, oEnd);
    const T = theirs.slice(t, tEnd);
    if (same(O, T)) take(O);
    else if (same(O, B)) take(T);
    else if (same(T, B)) take(O);
    else if (B.length === 0) {
      if (!O.length) take(T);
      else if (!T.length) take(O);
      else clash('added', B, O, T);
    } else if (O.length === 0) oneSide(k, T, t, pt, 'deleted-here');
    else if (T.length === 0) oneSide(k, O, o, po, 'deleted-there');
    else clash('changed', B, O, T);
  };
  for (let k = 0; k < base.length; k++) {
    if (po[k] < 0 || pt[k] < 0) continue;
    gap(k, po[k], pt[k]);
    const [b, x, y] = [base[k], ours[po[k]], theirs[pt[k]]];
    if (x === y || y === b) take([x]);
    else if (x === b) take([y]);
    else {
      const m = opts.within?.(b, x, y) ?? null;
      if (m !== null) take([m]);
      else clash('changed', [b], [x], [y]);
    }
    i = k + 1;
    o = po[k] + 1;
    t = pt[k] + 1;
  }
  gap(base.length, ours.length, theirs.length);
  return segs;
}

// The merged pieces, and each part's pieces left in place.
function assemble(segs: Seg[]): { pieces: string[]; parts: { kind: PartKind; base: string; yours: string; theirs: string; from: number; to: number }[] } {
  const pieces: string[] = [];
  const parts: { kind: PartKind; base: string; yours: string; theirs: string; from: number; to: number }[] = [];
  for (const s of segs) {
    if ('take' in s) {
      pieces.push(...s.take);
      continue;
    }
    const c = s.clash;
    const kept = c.kind === 'deleted-here' ? c.theirs : c.yours;
    parts.push({ kind: c.kind, base: c.base.join(''), yours: c.yours.join(''), theirs: c.theirs.join(''), from: pieces.length, to: pieces.length + kept.length });
    pieces.push(...kept);
  }
  return { pieces, parts };
}

const offsets = (pieces: string[], start: number): number[] => {
  const out = [start];
  for (const p of pieces) out.push(out[out.length - 1] + p.length);
  return out;
};

// ---- Lines ---------------------------------------------------------------------

const lines = (text: string): string[] => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

const lineNo = (text: string, at: number) => text.slice(0, at).split('\n').length;

// Any text, line by line; `start`: where the text starts in its file.
function mergeLinesAt(base: string, ours: string, theirs: string, region: Part['region'], start: number, what: (from: number, to: number) => string, count: string): { text: string; parts: Part[] } {
  const { pieces, parts } = assemble(merge3(lines(base), lines(ours), lines(theirs), {}));
  const at = offsets(pieces, start);
  const text = pieces.join('');
  return {
    text,
    parts: parts.map((p) => ({ kind: p.kind, base: p.base, yours: p.yours, theirs: p.theirs, at: at[p.from], region, what: what(lineNo(text, at[p.from] - start), lineNo(text, Math.max(at[p.from], at[p.to] - 1) - start)), count })),
  };
}

const linesWhat = (a: number, b: number) => (a === b ? `line ${a}` : `lines ${a} to ${b}`);

export function mergeLines(base: string, ours: string, theirs: string): Merged {
  return mergeLinesAt(base, ours, theirs, 'lines', 0, linesWhat, 'passage');
}

// The text changed on both sides merged line by line, or null when lines clash.
function cleanLines(base: string, ours: string, theirs: string): string | null {
  const m = mergeLines(base, ours, theirs);
  return m.parts.length ? null : m.text;
}

// ---- A .tex, block by block --------------------------------------------------------

interface Split {
  head: string; // a byte order mark and the preamble
  pieces: string[]; // each block with the text before it
  tail: string; // after the last block: \end{document} and the rest
}

function splitTex(text: string): Split | null {
  const d = readDocument(text);
  const head = (d.bom ? '﻿' : '') + (d.preamble ?? '');
  const pieces = d.blocks.map((b) => (b.sourceBefore ?? '') + (b.source ?? ''));
  const tail = d.trailing + d.end;
  return head + pieces.join('') + tail === text ? { head, pieces, tail } : null;
}

// What kind of block a piece starts: \section, an environment, a comment,
// another command, or text.
function shape(piece: string): string {
  const s = piece.trimStart();
  const env = /^\\begin\{([^}]*)\}/.exec(s);
  if (env) return `env:${env[1]}`;
  if (/^\\(part|chapter|(sub)*section|paragraph)\*?[{[]/.test(s)) return 'heading';
  if (s.startsWith('%')) return 'comment';
  if (s.startsWith('\\')) return 'command';
  return 'text';
}

const wordSet = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

// Another version of the same block: the same shape, and at least half
// their words shared.
function similarBlocks(a: string, b: string): boolean {
  if (shape(a) !== shape(b)) return false;
  const x = wordSet(a);
  const y = wordSet(b);
  if (x.size + y.size === 0) return true;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return (2 * both) / (x.size + y.size) >= 0.5;
}

export function mergeTex(base: string, ours: string, theirs: string): Merged {
  const [b, o, t] = [splitTex(base), splitTex(ours), splitTex(theirs)];
  if (!b || !o || !t) return mergeLines(base, ours, theirs);
  const head = mergeLinesAt(b.head, o.head, t.head, 'preamble', 0, () => 'the preamble', 'preamble');
  const { pieces, parts } = assemble(merge3(b.pieces, o.pieces, t.pieces, { similar: similarBlocks, within: cleanLines }));
  const at = offsets(pieces, head.text.length);
  const body = pieces.join('');
  const tail = mergeLinesAt(b.tail, o.tail, t.tail, 'tail', head.text.length + body.length, () => 'the end of the document', 'passage');
  const text = head.text + body + tail.text;
  // The blocks as the merged file reads, where each starts and ends.
  const doc = readDocument(text);
  const named = names(doc);
  const spans: [number, number][] = [];
  let off = (doc.bom ? 1 : 0) + (doc.preamble ?? '').length;
  for (const blk of doc.blocks) {
    const from = off + (blk.sourceBefore ?? '').length;
    off = from + (blk.source ?? '').length;
    spans.push([from, off]);
  }
  const blockParts: Part[] = [];
  for (const p of parts) {
    const from = at[p.from];
    const to = at[p.to];
    let first = spans.findIndex(([s, e]) => e > from && s < to);
    if (first < 0) first = Math.max(0, spans.findIndex(([s]) => s >= from));
    let last = first;
    while (last + 1 < spans.length && spans[last + 1][0] < to) last++;
    const n = last - first + 1;
    const name = named[first] ?? { name: 'a block', kind: 'block' };
    const what = n === 1 ? name.name : `${name.name} and the ${n === 2 ? 'block' : `${n - 1} blocks`} after it`;
    blockParts.push({ kind: p.kind, base: p.base, yours: p.yours, theirs: p.theirs, at: from, region: 'blocks', what, count: name.kind, blocks: [first, last + 1] });
  }
  return { text, parts: [...head.parts, ...blockParts, ...tail.parts] };
}

// ---- A .bib, reference by reference ------------------------------------------------------

interface BibSplit {
  pieces: { key: string; text: string }[]; // each reference with the text before it
  tail: string;
}

function splitBib(text: string): BibSplit | null {
  const entries = readBib(text);
  const keys = new Set(entries.map((e) => e.key));
  if (keys.size !== entries.length) return null;
  let from = 0;
  const pieces = entries.map((e) => {
    const p = { key: e.key, text: text.slice(from, e.to) };
    from = e.to;
    return p;
  });
  return { pieces, tail: text.slice(from) };
}

export function mergeBib(base: string, ours: string, theirs: string): Merged {
  const [b, o, t] = [splitBib(base), splitBib(ours), splitBib(theirs)];
  if (!b || !o || !t) return mergeLines(base, ours, theirs);
  const bm = new Map(b.pieces.map((p) => [p.key, p.text]));
  const om = new Map(o.pieces.map((p) => [p.key, p.text]));
  const tm = new Map(t.pieces.map((p) => [p.key, p.text]));
  // This side's order; a reference only there goes after the one before it
  // there, else at the end.
  const order = o.pieces.map((p) => p.key);
  t.pieces.forEach((p, j) => {
    if (om.has(p.key)) return;
    const before = j > 0 ? order.indexOf(t.pieces[j - 1].key) : -1;
    if (before >= 0) order.splice(before + 1, 0, p.key);
    else order.push(p.key);
  });
  let text = '';
  const parts: Part[] = [];
  const ask = (kind: PartKind, key: string, yours: string, theirs: string, base: string) => {
    parts.push({ kind, yours, theirs, base, at: text.length, region: 'lines', what: `the reference ${key}`, count: 'reference' });
    text += kind === 'deleted-here' ? theirs : yours;
  };
  for (const key of order) {
    const [x, y, z] = [om.get(key), tm.get(key), bm.get(key)];
    if (x !== undefined && y !== undefined) {
      if (x === y || y === z) text += x;
      else if (x === z) text += y;
      else if (z === undefined) ask('added', key, x, y, '');
      else {
        const m = cleanLines(z, x, y);
        if (m !== null) text += m;
        else ask('changed', key, x, y, z);
      }
    } else if (x !== undefined) {
      if (z === undefined) text += x;
      else if (x !== z) ask('deleted-there', key, x, '', z);
    } else if (y !== undefined) {
      if (z === undefined) text += y;
      else if (y !== z) ask('deleted-here', key, '', y, z);
    }
  }
  const tail = mergeLinesAt(b.tail, o.tail, t.tail, 'lines', text.length, () => 'the end of the file', 'passage');
  return { text: text + tail.text, parts: [...parts, ...tail.parts] };
}

// ---- Any file --------------------------------------------------------------------------

// A text file changed on both sides (null: not there on that side).
export function mergeFile(path: string, base: string | null, ours: string | null, theirs: string | null): Merged {
  if (ours === null || theirs === null) {
    const kind: PartKind = ours === null ? 'deleted-here' : 'deleted-there';
    return { text: ours ?? theirs ?? '', parts: [{ kind, yours: ours ?? '', theirs: theirs ?? '', base: base ?? '', at: 0, region: 'whole', what: 'the whole file', count: 'file' }] };
  }
  const ext = path.toLowerCase().split('.').pop();
  if (ext === 'tex') return mergeTex(base ?? '', ours, theirs);
  if (ext === 'bib') return mergeBib(base ?? '', ours, theirs);
  return mergeLines(base ?? '', ours, theirs);
}

// ---- Picking ---------------------------------------------------------------------------

// Where `needle` is in `text`, the place nearest `hint`; -1 when it isn't.
export function locate(text: string, needle: string, hint: number): number {
  if (!needle) return -1;
  let best = -1;
  for (let i = text.indexOf(needle); i !== -1; i = text.indexOf(needle, i + 1)) {
    if (best < 0 || Math.abs(i - hint) < Math.abs(best - hint)) best = i;
  }
  return best;
}

// What a choice puts where a part's text is in place.
export function picked(p: Part, choice: Choice): string {
  switch (choice) {
    case 'theirs':
      return p.theirs;
    case 'both':
      return p.theirs + p.yours;
    case 'delete':
      return '';
    default:
      return inPlace(p);
  }
}

// `text` with a part picked; null when its text in place is no longer
// there (changed since).
export function applyPick(text: string, p: Part, choice: Choice): string | null {
  const kept = inPlace(p);
  const at = locate(text, kept, p.at);
  if (at < 0) return null;
  return text.slice(0, at) + picked(p, choice) + text.slice(at + kept.length);
}

// ---- Who changed it there ----------------------------------------------------------------

export interface Touch {
  who: string;
  when: number; // ms
  text: string | null;
}

// The commit there that made a part the way it is there: the oldest of the
// newest run of commits whose file holds their text (for something
// deleted there, whose file lacks it).
export function changedBy(history: Touch[], p: Part): Touch | null {
  if (!history.length) return null;
  const has = (h: Touch, s: string) => h.text !== null && h.text.includes(s);
  const deleted = p.kind === 'deleted-there';
  const needle = deleted ? p.base || p.yours : p.theirs;
  if (!needle) return history[0];
  let found: Touch | null = null;
  for (const h of history) {
    if (deleted ? !has(h, needle) : has(h, needle)) found = h;
    else break;
  }
  return found ?? history[0];
}
