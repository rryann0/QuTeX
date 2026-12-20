// What the toolbar, the / menu and the keyboard do to the document.

import type { Editor } from '@tiptap/core';
import type { Node as PMNode, NodeType } from '@tiptap/pm/model';
import { joinTextblockForward } from '@tiptap/pm/commands';
import { AllSelection, NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { liftListItem, sinkListItem, splitListItem } from '@tiptap/pm/schema-list';
import { nextItemLabel } from '../latex/itemLabel.ts';
import { ownLabel, spacingOnly } from '../latex/listLabel.ts';
import { newId } from '../latex/model.ts';
import type { ListStyle } from '../latex/model.ts';
import { currentKey, currentTopPos, startInlineMath, storageOf } from './plugins.ts';
import { insertCircuit } from './circuits.ts';
import { envFor } from '../latex/theorem.ts';
import { insertTheorem, proofEnv, theoremsIn } from './theorems.ts';
import { insertTable } from './tables.ts';
import { FIGURES } from './schema.ts';

export type Style = 'paragraph' | 1 | 2 | 3;

// The style of the text block holding the cursor, when it is a paragraph or
// heading at the top level (the only ones the style menu can change).
export function currentStyle(state: EditorState): Style | null {
  const { $from, $to } = state.selection;
  if ($from.depth !== 1 || !$from.sameParent($to)) return null;
  // Not while typing in an equation or raw LaTeX block.
  if (currentTopPos(state) !== $from.before(1)) return null;
  const node = $from.parent;
  if (node.type.name === 'paragraph') return 'paragraph';
  if (node.type.name === 'heading') return node.attrs.level as 1 | 2 | 3;
  return null;
}

// Is the cursor in text that can be made bold or italic (and not in an
// equation or raw LaTeX block that has the keyboard)?
export function inText(state: EditorState): boolean {
  return state.selection.$from.parent.inlineContent && !currentKey.getState(state)?.focusId;
}

// Inline math at the cursor, as `$` typed makes it: the toolbar's Inline
// math button (his rule of 2026-12-05, a main feature has a button).
export function insertInlineMath(editor: Editor) {
  if (!inText(editor.state)) return;
  const { from, to } = editor.state.selection;
  startInlineMath(editor.view, storageOf(editor.storage), from, to);
}

// New headings and equations are numbered like the nearest one above (or,
// if none, below), so a homework's \section* stays unnumbered.
function numberedLike(doc: PMNode, pos: number, type: string): boolean {
  let above: boolean | null = null;
  let below: boolean | null = null;
  doc.forEach((node, p) => {
    if (node.type.name !== type) return;
    if (p < pos) above = node.attrs.numbered;
    else if (below === null && p > pos) below = node.attrs.numbered;
  });
  return above ?? below ?? true;
}

export function setStyle(editor: Editor, style: Style) {
  const { state, view } = editor;
  if (currentStyle(state) === null) return;
  const { $from } = state.selection;
  const pos = $from.before(1);
  const node = $from.parent;
  const keep = { id: node.attrs.id, before: node.attrs.before };
  const { schema } = state;
  const tr = state.tr;
  if (style === 'paragraph') tr.setNodeMarkup(pos, schema.nodes.paragraph, keep);
  else {
    const numbered = node.type.name === 'heading' ? node.attrs.numbered : numberedLike(state.doc, pos, 'heading');
    tr.setNodeMarkup(pos, schema.nodes.heading, { ...keep, level: style, numbered, label: node.attrs.label ?? null });
    tr.removeMark(pos, pos + node.nodeSize, schema.marks.runIn);
  }
  view.dispatch(tr);
  view.focus();
}

// A theorem by the name it prints ('thm:Lemma'), in the document's own
// environment for that name when it has one; 'proof' as the document's
// proof is written.
export type InsertKind = 'paragraph' | 'equation' | 'list' | 'raw' | 'circuit' | 'image' | 'bloch' | 'table' | 'references' | 'proof' | 'file' | `thm:${string}` | 1 | 2 | 3;

// Inserts a new block after the block holding the cursor, or in place of an
// empty paragraph, and puts the cursor in it. An equation opens for typing
// (holding `latex`, from the |ψ⟩ menu); a circuit opens the circuit editor;
// an image asks which first (the window's Image…); a Bloch sphere opens its
// State panel (the window finds it a file in figures/ first); another file
// is an \input line to type its name in (files.ts).
export function insertBlock(editor: Editor, kind: InsertKind, latex = '') {
  if (kind === 'circuit') return insertCircuit(editor.view);
  if (kind === 'table') return insertTable(editor);
  if (kind === 'image') return void storageOf(editor.storage).images?.pick();
  if (kind === 'bloch') return void storageOf(editor.storage).bloch?.insert();
  if (kind === 'references') return void storageOf(editor.storage).references?.insert();
  if (kind === 'proof') return insertTheorem(editor, proofEnv(theoremsIn(editor.state)));
  if (typeof kind === 'string' && kind.startsWith('thm:')) return insertTheorem(editor, envFor(theoremsIn(editor.state), kind.slice(4)));
  const { state, view } = editor;
  const { schema } = state;
  const sel = state.selection;
  let from: number;
  let to: number;
  if (sel.$from.depth === 0) from = to = sel instanceof NodeSelection ? sel.to : sel.from;
  else if ((kind === 'equation' || kind === 'raw') && itemAt(state)) {
    // In a list's item: after the cursor's line, in the item. An empty line
    // goes, unless it is the item's first, which every item has.
    const d = itemAt(state)!.depth + 1;
    from = to = sel.$from.after(d);
    if (sel.$from.index(d - 1) > 0 && sel.$from.node(d).type.name === 'paragraph' && !sel.$from.node(d).content.size) from = sel.$from.before(d);
  } else {
    const top = sel.$from.node(1);
    const start = sel.$from.before(1);
    if (top.type.name === 'paragraph' && top.content.size === 0) [from, to] = [start, start + top.nodeSize];
    else from = to = sel.$from.after(1);
  }
  const id = newId();
  const above = state.doc.resolve(from).nodeBefore;
  let node: PMNode;
  if (kind === 'equation') {
    // An equation joins the paragraph above it (docs/SPEC.md).
    node = schema.nodes.equation.create({
      id,
      before: above?.type.name === 'paragraph' ? 'join' : 'paragraph',
      numbered: numberedLike(state.doc, from, 'equation'),
      latex,
    });
  } else if (kind === 'raw' || kind === 'file') node = schema.nodes.raw.create({ id, ...(kind === 'file' && { latex: '\\input{}' }) });
  else if (kind === 'paragraph') node = schema.nodes.paragraph.create({ id });
  else if (kind === 'list')
    node = schema.nodes.list.create({ id }, schema.nodes.listItem.create(null, schema.nodes.paragraph.create()));
  else node = schema.nodes.heading.create({ id, level: kind, numbered: numberedLike(state.doc, from, 'heading') });

  const tr = from === to ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  if (node.isAtom) tr.setSelection(NodeSelection.create(tr.doc, from));
  else tr.setSelection(Selection.findFrom(tr.doc.resolve(from), 1, true) ?? Selection.near(tr.doc.resolve(from)));
  if (node.isAtom) storageOf(editor.storage).openOnMount.add(id);
  view.dispatch(tr.scrollIntoView());
  if (!node.isAtom) view.focus();
}

// ---- Lists ------------------------------------------------------------------

// The list holding the cursor, innermost first.
function listAt(state: EditorState): { node: PMNode; pos: number; depth: number } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const node = $from.node(d);
    if (node.type.name === 'list') return { node, pos: $from.before(d), depth: d };
  }
  return null;
}

// Null outside a list, and in one whose own label format is none of these.
export function currentListStyle(state: EditorState): ListStyle | null {
  const attrs = listAt(state)?.node.attrs;
  const label = attrs && ownLabel(attrs.options);
  return label === '(\\alph*)' ? 'lettered' : label !== undefined ? null : ((attrs?.style as ListStyle | undefined) ?? null);
}

export function setListStyle(editor: Editor, style: ListStyle) {
  const list = listAt(editor.state);
  if (!list) return;
  if (style !== currentListStyle(editor.state)) {
    const options = spacingOnly(list.node.attrs.options);
    // One of the document's own lists (\newlist) becomes a plain one.
    const to = { env: null, ...(style === 'lettered' && options ? { style: 'numbered', options: `label=(\\alph*),${options}` } : { style, options }) };
    editor.view.dispatch(editor.state.tr.setNodeMarkup(list.pos, undefined, { ...list.node.attrs, ...to }));
  }
  editor.view.focus();
}

const itemType = (state: EditorState): NodeType => state.schema.nodes.listItem;

// Indents the item holding the cursor. A list made this way takes the style
// of the list it sits in (numbers stay numbers; LaTeX letters them itself).
export function indentItem(view: EditorView): boolean {
  const outer = listAt(view.state);
  if (!outer) return false;
  let done = false;
  sinkListItem(itemType(view.state))(view.state, (tr) => {
    const inner = listAt(view.state.apply(tr));
    if (inner && inner.depth > outer.depth && inner.node.childCount === 1) {
      const style = /bullet|described/.test(outer.node.attrs.style) ? 'bullet' : 'numbered';
      tr.setNodeMarkup(tr.mapping.map(inner.pos), undefined, { ...inner.node.attrs, style, env: null, before: 'join' });
    }
    view.dispatch(tr);
    done = true;
  });
  return done;
}

export const outdentItem = (view: EditorView): boolean => liftListItem(itemType(view.state))(view.state, view.dispatch);

// ↩ in an item: what follows the cursor is the next item, with the next label
// when this one has its own. On an empty line after something else in the
// item (an equation), that line is the next item.
export function splitItem(view: EditorView): boolean {
  const { state } = view;
  const item = itemAt(state);
  const label = item?.node.attrs.label as string | null | undefined;
  const term = listAt(state)?.node.attrs.style === 'described';
  const attrs = label == null ? undefined : { label: term ? null : nextItemLabel(label, item!.above) };
  const { $from, empty } = state.selection;
  if (item && empty && $from.depth === item.depth + 1 && $from.parent.content.size === 0 && $from.index(-1) > 0 && $from.indexAfter(-1) === item.node.childCount) {
    view.dispatch(state.tr.split($from.before(), 1, [{ type: itemType(state), attrs }]).scrollIntoView());
    return true;
  }
  return splitListItem(itemType(state), attrs)(state, view.dispatch);
}

// The item holding the cursor, and the label of the one above it.
function itemAt(state: EditorState): { node: PMNode; pos: number; depth: number; above: string | null } | null {
  const { $from } = state.selection;
  for (let d = $from.depth; d > 0; d--) {
    if ($from.node(d).type.name !== 'listItem') continue;
    const i = $from.index(d - 1);
    return { node: $from.node(d), pos: $from.before(d), depth: d, above: i ? $from.node(d - 1).child(i - 1).attrs.label : null };
  }
  return null;
}
// null outside a list; '' for an item LaTeX numbers or marks itself.
export const currentItemLabel = (state: EditorState): string | null => {
  const item = itemAt(state);
  return item && ((item.node.attrs.label as string | null) ?? '');
};
export function setItemLabel(editor: Editor, label: string) {
  const item = itemAt(editor.state);
  if (item) editor.view.dispatch(editor.state.tr.setNodeMarkup(item.pos, undefined, { label: label || null }));
}
export const inList = (state: EditorState) => listAt(state) !== null;

// ↩ on an empty last line of a theorem or an abstract leaves it, as ↩ on an
// empty item ends a list: the line goes after the block, or the cursor onto
// the empty line already there. An abstract's line goes past what LaTeX
// keeps with it, REVTeX's \maketitle after it and IEEE's keywords: text
// before REVTeX's \maketitle prints above the title. A block's only line
// stays in it (each holds a line at least), and the cursor just goes below.
export function leaveBlock(view: EditorView): boolean {
  const { state } = view;
  const { $from, empty } = state.selection;
  if (!empty || $from.depth !== 2) return false;
  const block = $from.node(1);
  if (block.type.name !== 'theorem' && block.type.name !== 'abstract') return false;
  if ($from.parent.type.name !== 'paragraph' || $from.parent.content.size > 0 || $from.index(1) !== block.childCount - 1) return false;
  const tr = state.tr;
  if (block.childCount > 1) tr.delete($from.before(2), $from.after(2));
  let after = tr.mapping.map($from.after(1));
  const keptWith = (n: PMNode | null | undefined) => n?.type.name === 'title' || (n?.type.name === 'abstract' && n.attrs.env === 'IEEEkeywords');
  if (block.type.name === 'abstract') for (let n = tr.doc.resolve(after).nodeAfter; keptWith(n); n = tr.doc.resolve(after).nodeAfter) after += n!.nodeSize;
  const next = tr.doc.resolve(after).nodeAfter;
  if (next?.type.name !== 'paragraph' || next.content.size > 0) tr.insert(after, state.schema.nodes.paragraph.create({ id: newId() }));
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Backspace or Delete with everything selected (⌘A) leaves one empty line.
export function deleteAll(view: EditorView): boolean {
  const { doc, selection, schema } = view.state;
  if (!(selection instanceof AllSelection)) return false;
  const tr = view.state.tr.replaceWith(0, doc.content.size, schema.nodes.paragraph.create({ id: newId() }));
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, 1)).scrollIntoView());
  return true;
}

// Goes to the block at `pos` from a list beside the page (the outline, the
// errors): a figure, a table or a block with nothing to type in is selected
// whole, as a caption could be empty.
export function goTo(editor: Editor, pos: number) {
  const { view } = editor;
  const node = view.state.doc.nodeAt(pos);
  if (!node) return;
  // The keyboard first: WebKit brings the old cursor back, and scrolls to it,
  // when the editor takes it.
  view.focus();
  const { doc, tr } = view.state;
  const whole = node.isAtom || FIGURES.has(node.type.name) || node.type.name === 'table';
  view.dispatch(tr.setSelection(whole ? NodeSelection.create(doc, pos) : TextSelection.near(doc.resolve(pos + 1))));
  (view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'center' });
}

// Backspace at the start of a line, or Delete at its end, beside a block with
// nothing to type in (an equation, raw LaTeX, the title from \maketitle):
// selects that block first, as for figures, so one key never takes it unseen.
export function selectAtomBeside(view: EditorView, dir: -1 | 1): boolean {
  const { $from, empty } = view.state.selection;
  if (!empty || !$from.parent.isTextblock || $from.parentOffset !== (dir < 0 ? 0 : $from.parent.content.size)) return false;
  for (let d = $from.depth; d > 0; d--) {
    const parent = $from.node(d - 1);
    const i = $from.index(d - 1) + dir;
    if (i < 0 || i >= parent.childCount) continue; // at its parent's edge: look one level up
    const beside = parent.child(i);
    if (!beside.isAtom || beside.isInline) return false;
    const pos = dir < 0 ? $from.before(d) - beside.nodeSize : $from.after(d);
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos)).scrollIntoView());
    return true;
  }
  return false;
}

// ⌘⌫ in a figure's caption: deletes back to the start of the line, through
// the document. WebKit's own ⌘⌫ there changed the page where ProseMirror
// didn't see it: the caption went from view and stayed in the file.
export function deleteLineInCaption(view: EditorView): boolean {
  const { $from, empty } = view.state.selection;
  if (!empty || !FIGURES.has($from.parent.type.name) || $from.parentOffset === 0) return false;
  const dom = getSelection();
  if (!dom) return false;
  dom.modify('extend', 'backward', 'lineboundary');
  const from = dom.focusNode ? view.posAtDOM(dom.focusNode, dom.focusOffset) : -1;
  const start = $from.start();
  view.dispatch(view.state.tr.delete(from >= start && from < $from.pos ? from : start, $from.pos).scrollIntoView());
  return true;
}

// Delete at the end of an item's text joins the next item's text to it, as
// in Word, where ProseMirror would nest the next item.
export function deleteInItem(view: EditorView): boolean {
  const { $from, empty } = view.state.selection;
  if (!empty || $from.depth < 2 || $from.node(-1).type.name !== 'listItem' || $from.parentOffset !== $from.parent.content.size) return false;
  return joinTextblockForward(view.state, view.dispatch);
}

// Backspace at the start of an item's text outdents it.
export function backspaceInItem(view: EditorView): boolean {
  const { $from, empty } = view.state.selection;
  if (!empty || $from.parentOffset !== 0 || $from.depth < 2) return false;
  if ($from.node(-1).type.name !== 'listItem' || $from.index(-1) !== 0) return false;
  return outdentItem(view);
}

// ---- Text styles ------------------------------------------------------------

// Italic writes \emph, as papers do; text read as \textit counts as italic too.
export function toggleItalic(editor: Editor) {
  if (editor.isActive('emph') || editor.isActive('italic')) editor.chain().focus().unsetMark('emph').unsetMark('italic').run();
  else editor.chain().focus().setMark('emph').run();
}

export const isItalic = (editor: Editor) => editor.isActive('emph') || editor.isActive('italic');

export { TextSelection };
