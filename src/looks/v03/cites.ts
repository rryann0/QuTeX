// Round 1 of v0.3: a \cite chip shows the number LaTeX prints, [3], as the
// PDF does, in place of its key. A document with its own thebibliography
// numbers its \bibitems in order; one with a .bib takes BibTeX's numbers
// from its run on the sample (bib.json, made by make_tex.ts), where the plain
// style sorts by author. Loaded as the page starts, before a document opens.

import type { Node as PMNode } from '@tiptap/pm/model';
import { ROUND, V03 } from './flag.ts';

export const cites = new Map<string, number>();

if (V03)
  void fetch(ROUND + 'bib.json')
    .then((r) => r.json())
    .then((entries: { key: string; number: number }[]) => {
      for (const e of entries) cites.set(e.key, e.number);
    });

// The numbers of a thebibliography written in the document, or null.
const written = new WeakMap<PMNode, Map<string, number> | null>();
export function writtenNumbers(doc: PMNode): Map<string, number> | null {
  if (written.has(doc)) return written.get(doc)!;
  let found: Map<string, number> | null = null;
  for (let i = 0; i < doc.childCount && !found; i++) {
    const node = doc.child(i);
    const latex = node.type.name === 'raw' ? String(node.attrs.latex) : '';
    if (!latex.includes('\\begin{thebibliography}')) continue;
    const keys = [...latex.matchAll(/\\bibitem(?:\[[^\]]*\])?\{([^}]*)\}/g)].map((m) => m[1].trim());
    found = new Map(keys.map((k, n) => [k, n + 1]));
  }
  written.set(doc, found);
  return found;
}

// What a \cite chip shows: [n] once the key's number is known.
export function citeShown(key: string, doc: PMNode): string | null {
  if (!V03) return null;
  const n = (writtenNumbers(doc) ?? cites).get(key);
  return n ? `[${n}]` : null;
}
