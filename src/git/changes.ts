// Git sync (v0.5 step 6): the blocks that differ between two versions of a
// document, in words. Each commit's message is written from them (his pick
// of 2026-12-15), and so is the notice of what a sync brought in, whose
// blocks get a "Changed on Overleaf" tag in the margin.
//
// Both versions are read as blocks; blocks whose text is the same in both
// are matched in order (the longest common run), and what lies between two
// matches is a change: as many blocks changed as both sides have there, the
// rest added or removed. A block is named as the window shows it: "the
// heading “Setup”", "a paragraph in “One iteration”", "equation (2)",
// "Figure 1", "Table 2", "the preamble".

import { mainText } from '../latex/inputs.ts';
import { readDocument } from '../latex/read.ts';
import { counting, numbering } from '../latex/numbering.ts';
import { plainText } from '../latex/inline.ts';
import type { Block, TexDocument } from '../latex/model.ts';

export type Verb = 'changed' | 'added' | 'removed';

export interface Change {
  verb: Verb;
  name: string; // "a paragraph in “One iteration”"
  kind: string; // "paragraph", for counting several
  at: number | null; // the block's place in the newer version; null for one removed or the preamble
}

const blockText = (b: Block): string => b.source ?? JSON.stringify({ ...b, id: '', sourceBefore: '' });

// For each block of `a`, the index of its match in `b`, or -1 (the longest
// common run; also used by the merge, merge.ts).
export function matches(a: string[], b: string[]): number[] {
  const n = a.length;
  const m = b.length;
  const len: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i][j] = a[i] === b[j] ? len[i + 1][j + 1] + 1 : Math.max(len[i + 1][j], len[i][j + 1]);
  const out = new Array<number>(n).fill(-1);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out[i] = j;
      i++;
      j++;
    } else if (len[i + 1][j] >= len[i][j + 1]) i++;
    else j++;
  }
  return out;
}

const article = (word: string) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);

// Each block's name, with the heading it sits under.
export function names(doc: TexDocument): { name: string; kind: string }[] {
  const nums = numbering(doc.blocks, counting(doc.preamble));
  let section: string | null = null;
  return doc.blocks.map((b) => {
    const under = (what: string) => (section ? `${article(what)} in “${section}”` : article(what));
    switch (b.kind) {
      case 'heading': {
        const title = plainText(b.content).trim();
        section = title || section;
        return { name: title ? `the heading “${title}”` : 'a heading', kind: 'heading' };
      }
      case 'title':
      case 'front':
        return { name: 'the title block', kind: 'title block' };
      case 'abstract':
        return { name: b.env === 'IEEEkeywords' ? 'the keywords' : b.env?.startsWith('ack') ? 'the acknowledgments' : 'the abstract', kind: 'abstract' };
      case 'paragraph':
        return { name: under('paragraph'), kind: 'paragraph' };
      case 'equation': {
        const n = nums.equation.get(b.id)?.find((x) => x !== null);
        return { name: n ? `equation (${n})` : under('equation'), kind: 'equation' };
      }
      case 'list':
        return { name: under('list'), kind: 'list' };
      case 'image':
      case 'bloch':
      case 'circuit':
      case 'histogram': {
        const n = nums.figure.get(b.id);
        return { name: n ? `Figure ${n}` : under('figure'), kind: 'figure' };
      }
      case 'table': {
        const n = nums.table.get(b.id);
        return { name: n ? `Table ${n}` : under('table'), kind: 'table' };
      }
      case 'theorem': {
        const n = nums.theorem.get(b.id);
        const env = b.env.replace(/\*$/, '');
        return { name: n ? `${env} ${n}` : under(env), kind: env };
      }
      case 'references':
        return { name: 'the references', kind: 'references' };
      case 'raw':
        return { name: section ? `some LaTeX in “${section}”` : 'some LaTeX', kind: 'LaTeX' };
    }
    return { name: 'a block', kind: 'block' };
  });
}

// The blocks changed from `before` to `after`, in the order they come: the
// document's own .tex, not the files it brings in.
export function blockChanges(before: string, after: string): Change[] {
  const a = readDocument(mainText(before));
  const b = readDocument(mainText(after));
  const out: Change[] = [];
  if ((a.preamble ?? '') !== (b.preamble ?? '')) out.push({ verb: 'changed', name: 'the preamble', kind: 'preamble', at: null });
  const at = a.blocks.map(blockText);
  const bt = b.blocks.map(blockText);
  const match = matches(at, bt);
  const an = names(a);
  const bn = names(b);
  let i = 0;
  let j = 0;
  const gap = (iEnd: number, jEnd: number) => {
    const removed = iEnd - i;
    const added = jEnd - j;
    const both = Math.min(removed, added);
    for (let k = 0; k < both; k++) out.push({ verb: 'changed', ...bn[j + k], at: j + k });
    for (let k = both; k < added; k++) out.push({ verb: 'added', ...bn[j + k], at: j + k });
    for (let k = both; k < removed; k++) out.push({ verb: 'removed', ...an[i + k], at: null });
  };
  for (let k = 0; k < a.blocks.length; k++) {
    if (match[k] < 0) continue;
    gap(k, match[k]);
    i = k + 1;
    j = match[k] + 1;
  }
  gap(a.blocks.length, b.blocks.length);
  return out;
}

const PLURAL: Record<string, string> = { 'title block': 'title blocks', LaTeX: 'pieces of LaTeX', references: 'references', abstract: 'abstracts', preamble: 'preambles' };
const plural = (kind: string) => PLURAL[kind] ?? `${kind}s`;

// "a, b and c".
export const listed = (items: string[]): string => (items.length < 2 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

// Up to four changes by name; more, counted by kind: "4 paragraphs and
// Figure 1" reads worse than "4 paragraphs and a figure".
function named(changes: Change[]): string {
  if (changes.length <= 4) return listed(changes.map((c) => c.name));
  const by = new Map<string, number>();
  for (const c of changes) by.set(c.kind, (by.get(c.kind) ?? 0) + 1);
  return listed([...by].map(([kind, n]) => (n === 1 ? article(kind) : `${n} ${plural(kind)}`)));
}

// A commit's message: "Changed a paragraph in “One iteration”; added
// Figure 2". Empty when no block changed (the back end then names the other
// files).
export function commitMessage(changes: Change[]): string {
  const parts: string[] = [];
  for (const verb of ['changed', 'added', 'removed'] as const) {
    const these = changes.filter((c) => c.verb === verb);
    if (these.length) parts.push(`${verb} ${named(these)}`);
  }
  const text = parts.join('; ');
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

// "Started paper.tex", for the first commit of a document.
export const startMessage = (name: string) => `Started ${name}`;

// What a sync brought in, as the notice says it after "Synced with
// Overleaf.": the document's blocks, then other files.
export function cameText(changes: Change[], files: string[]): string {
  const parts: string[] = [];
  if (changes.length) parts.push(named(changes));
  if (files.length) parts.push(files.length <= 3 ? listed(files) : `${files.length} other files`);
  return listed(parts);
}
