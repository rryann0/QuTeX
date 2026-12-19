// The files a document brings in, in the page (docs/SPEC.md, "Files a
// document brings in"; src/latex/inputs.ts): each one's blocks stand between
// its two edges, blocks of their own. A change that would leave one edge
// without the other, or run two files into each other, isn't made, since
// blocks would then be saved in the wrong file.

import { Plugin } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';

const isEdge = (n: PMNode | null | undefined) => n?.type.name === 'file';

// The edges in order; and the first file whose two edges don't pair up, or
// null when all do.
const edges = (doc: PMNode) => doc.children.filter(isEdge);
export function brokenFile(doc: PMNode): string | null {
  const open: string[] = [];
  const seen = new Set<string>();
  for (const { attrs } of edges(doc)) {
    const path = attrs.path as string;
    if (attrs.edge === 'start') {
      if (seen.has(path)) return path;
      seen.add(path);
      open.push(path);
    } else if (open.pop() !== path) return path;
  }
  return open.pop() ?? null;
}

// The top-level blocks that move and go as one with block `index`: for a
// file's edge the whole file, as indexes first to last.
export function unitAt(doc: PMNode, index: number): [number, number] {
  const node = doc.child(index);
  if (!isEdge(node)) return [index, index];
  const of = (edge: string) => doc.children.findIndex((n) => isEdge(n) && n.attrs.edge === edge && n.attrs.path === node.attrs.path);
  return [of('start'), of('end')];
}

// The blocks of the document's own .tex, as reading it alone gives them: a
// file it brings in counts as its one \input line.
export function ownBlocks(doc: PMNode): PMNode[] {
  const out: PMNode[] = [];
  for (let i = 0; i < doc.childCount; i++) {
    out.push(doc.child(i));
    i = unitAt(doc, i)[1];
  }
  return out;
}

// What the line of a file inside another file says of it (data-in, drawn by
// styles.css): at its start every file it is in, at its end the one that goes on.
export function outerFiles(doc: PMNode): { pos: number; size: number; text: string }[] {
  const out: { pos: number; size: number; text: string }[] = [];
  const open: string[] = [];
  doc.forEach((node, pos) => {
    if (!isEdge(node)) return;
    const start = node.attrs.edge === 'start';
    if (!start) open.pop();
    if (open.length) out.push({ pos, size: node.nodeSize, text: start ? open.join(' › ') : open.at(-1)! });
    if (start) open.push(node.attrs.path as string);
  });
  return out;
}

export const filesPlugin = (note: () => ((text: string) => void) | null) =>
  new Plugin({
    filterTransaction(tr) {
      if (!tr.docChanged || edges(tr.doc).length + edges(tr.before).length === 0) return true;
      const path = brokenFile(tr.doc);
      if (path === null) return true;
      note()?.(`That would cut into ${path}, a file of its own. To take the file out of the document, use its ⋯ menu.`);
      return false;
    },
    props: {
      decorations: ({ doc }) => DecorationSet.create(doc, outerFiles(doc).map((f) => Decoration.node(f.pos, f.pos + f.size, { 'data-in': f.text }))),
    },
  });
