// The files a document brings in, in the page (docs/SPEC.md, "Files a
// document brings in"; src/latex/inputs.ts): each one's blocks stand between
// its two edges, blocks of their own. A change that would leave one edge
// without the other, or run two files into each other, isn't made, since
// blocks would then be saved in the wrong file.

import type { Editor } from '@tiptap/core';
import { closeHistory } from '@tiptap/pm/history';
import { NodeSelection, Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { Node as PMNode } from '@tiptap/pm/model';
import { bringIn, inputPath, namesOn } from '../latex/inputs.ts';
import type { FileText } from '../latex/inputs.ts';
import type { TexDocument } from '../latex/model.ts';
import { INPUT_LINE } from '../latex/read.ts';
import { adoptBlocks, blockJSON, fromEditor } from './convert.ts';
import { storageOf } from './plugins.ts';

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

// The folder where TeX looks first for the files and pictures a block at
// `pos` names: that of the \subfile chapter it is in, '' outside one.
export function folderAt(doc: PMNode, pos: number): string {
  const open: string[] = [];
  doc.forEach((node, at) => {
    if (at >= pos || !isEdge(node)) return;
    const path = node.attrs.path as string;
    if (node.attrs.edge === 'end') open.pop();
    else open.push(/^\s*\\subfile/.test(node.attrs.latex as string) ? path.slice(0, path.lastIndexOf('/') + 1) : (open.at(-1) ?? ''));
  });
  return open.at(-1) ?? '';
}

// The files a name in an \input at `pos` may mean, first the one TeX tries first.
function pathsFor(doc: PMNode, pos: number, name: string): string[] {
  const path = inputPath(name);
  const folder = path === null ? '' : folderAt(doc, pos);
  return path === null ? [] : folder ? [folder + path, path] : [path];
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

// The lines that bring in a file the page shows already, above or below.
export function againLines(doc: PMNode): { pos: number; size: number; path: string }[] {
  const shown = new Set(edges(doc).map((n) => n.attrs.path as string));
  const out: { pos: number; size: number; path: string }[] = [];
  if (shown.size)
    doc.forEach((node, pos) => {
      const name = node.type.name === 'raw' ? INPUT_LINE.exec(node.attrs.latex as string)?.[1] : undefined;
      const path = name && pathsFor(doc, pos, name).find((p) => shown.has(p));
      if (path) out.push({ pos, size: node.nodeSize, path });
    });
  return out;
}

// The lines that bring in one file that isn't there (`missing`: its path), or
// name none yet ('').
function missingLines(doc: PMNode, gone: Set<string>): { pos: number; size: number; missing: string }[] {
  const out: { pos: number; size: number; missing: string }[] = [];
  doc.forEach((node, pos) => {
    const name = node.type.name === 'raw' ? INPUT_LINE.exec(node.attrs.latex as string)?.[1] : undefined;
    const path = name === undefined ? undefined : name.trim() ? pathsFor(doc, pos, name)[0] : '';
    if (path === '' || (path && gone.has(path))) out.push({ pos, size: node.nodeSize, missing: path });
  });
  return out;
}

// The paths of the files lines bring in that aren't there yet.
const filesKey = new PluginKey<Set<string>>('files');

export const filesPlugin = (note: () => ((text: string) => void) | null) =>
  new Plugin<Set<string>>({
    key: filesKey,
    state: { init: () => new Set(), apply: (tr, was) => (tr.getMeta(filesKey) as Set<string> | undefined) ?? was },
    filterTransaction(tr) {
      if (!tr.docChanged || edges(tr.doc).length + edges(tr.before).length === 0) return true;
      const path = brokenFile(tr.doc);
      if (path === null) return true;
      note()?.(`That would cut into ${path}, a file of its own. To take the file out of the document, use its ⋯ menu.`);
      return false;
    },
    props: {
      decorations: (state) => {
        const { doc } = state;
        return DecorationSet.create(doc, [
          ...outerFiles(doc).map((f) => Decoration.node(f.pos, f.pos + f.size, { 'data-in': f.text })),
          ...againLines(doc).map((f) => Decoration.node(f.pos, f.pos + f.size, { 'data-again': '', style: `--again: "${f.path}"` })),
          ...missingLines(doc, filesKey.getState(state)!).map((f) => Decoration.node(f.pos, f.pos + f.size, {}, { missing: f.missing })),
        ]);
      },
    },
  });

// What the window does for the lines that bring files in.
export interface InputFiles {
  bring: (name: string) => Promise<FileText[]>; // a file, with those it brings in
  missing: (name: string) => Promise<boolean>; // is there none by that name yet?
  make: (name: string) => Promise<FileText[]>; // a new, empty one, as `bring` gives it
}

// Lines typed or pasted in the page that bring files in show their blocks
// once the keyboard has left them: one step, so ⌘Z gives the lines back. One
// whose file isn't there yet offers to make it (RawView). Returns what ends it.
export function watchInputs(editor: Editor, doc: TexDocument, files: InputFiles, preamble: () => string | null): () => void {
  const lines = () => {
    const out: { pos: number; node: PMNode; key: string; names: string[] }[] = [];
    editor.state.doc.forEach((node, pos) => {
      const names = node.type.name === 'raw' ? namesOn(node.attrs.latex as string) : [];
      if (names.length) out.push({ pos, node, key: `${node.attrs.id} ${node.attrs.latex}`, names });
    });
    return out;
  };
  const isShown = (path: string) => edges(editor.state.doc).some((n) => n.attrs.path === path);
  // The files a name means where its line is; the first of them there is.
  const paths = (line: { pos: number }, name: string) => pathsFor(editor.state.doc, line.pos, name);
  const bring = async (tried: string[]) => {
    for (const path of tried) {
      const got = await files.bring(path);
      if (got.length) return got;
    }
    return [];
  };
  const asked = new Set(lines().map((l) => l.key)); // those left as lines when it was opened

  const offer = async () => {
    const tried = lines().flatMap((l) => (l.names.length === 1 ? [paths(l, l.names[0])] : [])).filter((of) => of.length && !of.some(isShown));
    const gone = (await Promise.all(tried.map(async (of) => ((await Promise.all(of.map(files.missing))).every(Boolean) ? [of[0]] : [])))).flat();
    if (editor.isDestroyed || gone.join() === [...filesKey.getState(editor.state)!].join()) return;
    editor.view.dispatch(editor.state.tr.setMeta(filesKey, new Set(gone)).setMeta('addToHistory', false));
  };
  // The files' blocks in the place of their line; `enter`: with the cursor in
  // the first, a new file's empty line.
  const show = (key: string, got: FileText[], enter = false) => {
    const at = editor.isDestroyed ? undefined : lines().find((l) => l.key === key);
    const line = at && fromEditor(editor.state.doc, doc, preamble()).blocks.find((b) => b.id === at.node.attrs.id);
    const blocks = line && bringIn(doc, line, got, new Set(edges(editor.state.doc).map((n) => n.attrs.path as string)), preamble(), folderAt(editor.state.doc, at.pos));
    if (at && blocks) {
      adoptBlocks(doc, blocks);
      const { state } = editor;
      const nodes = blocks.map((b) => PMNode.fromJSON(state.schema, blockJSON(b)));
      const tr = state.tr.replaceWith(at.pos, at.pos + at.node.nodeSize, nodes);
      if (enter) tr.setSelection(TextSelection.create(tr.doc, at.pos + nodes[0].nodeSize + 1)).scrollIntoView();
      else if (state.selection instanceof NodeSelection && state.selection.from === at.pos) tr.setSelection(NodeSelection.create(tr.doc, at.pos));
      editor.view.dispatch(closeHistory(tr));
      if (enter) editor.view.focus();
    }
    void offer();
  };
  const look = () => {
    if (editor.isDestroyed) return;
    for (const { pos, key, names } of lines()) {
      if (asked.has(key) || editor.view.nodeDOM(pos)?.contains(document.activeElement)) continue;
      asked.add(key);
      // One shown already isn't read again: what another app did to it is the
      // session's to ask about.
      const wanted = names.map((n) => paths({ pos }, n)).filter((of) => of.length && !isShown(of[0]));
      if (wanted.length || names.length > 1) void Promise.all(wanted.map(bring)).then((got) => show(key, got.flat()));
    }
  };
  storageOf(editor.storage).makeFile = (id) => {
    const line = lines().find((l) => l.node.attrs.id === id);
    if (line)
      files.make(paths(line, line.names[0])[0] ?? line.names[0]).then(
        (got) => got.length && show(line.key, got, true),
        (why: unknown) => (storageOf(editor.storage).note?.(String(why), true), offer()),
      );
  };
  void offer();
  // Once the new place has the keyboard.
  const soon = () => void setTimeout(look);
  const { dom } = editor.view;
  editor.on('update', look);
  dom.addEventListener('focusout', soon);
  return () => {
    editor.off('update', look);
    dom.removeEventListener('focusout', soon);
    storageOf(editor.storage).makeFile = null;
  };
}
