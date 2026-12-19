// Footnotes in the page (docs/SPEC.md, "Footnotes"): a number in the line,
// and the text under the block that holds it, typed in like any other text.
//
// The text is the footnote node's content, so the document's undo, copying,
// numbers and the preamble's rules take it in. The line itself shows the
// number only; the text is drawn by a small ProseMirror view of its own (as
// ProseMirror's footnote example does), kept in a list at the block's end.
// While the keyboard is in it, the document's selection is the same spot in
// the node, so the toolbar, the cite picker and the keys work there as in a
// paragraph.

import type { Editor } from '@tiptap/core';
import { Fragment, Node as PMNode, Slice } from '@tiptap/pm/model';
import { EditorState, NodeSelection, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { StepMap } from '@tiptap/pm/transform';
import { Decoration, DecorationSet, EditorView } from '@tiptap/pm/view';
import type { DecorationSource, NodeView, NodeViewConstructor } from '@tiptap/pm/view';
import type { FootnoteShown } from '../latex/footnotes.ts';
import { parseInline } from '../latex/inline.ts';
import { inlineJSON } from './convert.ts';
import { copiesFor } from './copies.ts';
import { latexIn } from './pasteLatex.ts';
import { FIGURES } from './schema.ts';
import { enterNode, openMathOnPress, setFocusBlock, storageOf } from './plugins.ts';

const isNote = (n: PMNode | null | undefined): n is PMNode => n?.type.name === 'footnote';

// The footnote whose text holds the selection.
export function footnoteAt(state: EditorState): { node: PMNode; pos: number } | null {
  const { $from, $to } = state.selection;
  return isNote($from.parent) && $from.sameParent($to) ? { node: $from.parent, pos: $from.before() } : null;
}

// Can a footnote go at the cursor: in a paragraph's text (at the top, in a
// list, a theorem or the abstract), a heading or a caption? Those two are
// written in a form of their own (src/latex/noteForms.ts). LaTeX loses one's
// text in a table's cell.
const HOLD = new Set(['paragraph', 'heading', 'tableCaption', ...FIGURES]);
export const canFootnote = (state: EditorState): boolean => HOLD.has(state.selection.$to.parent.type.name);

// A new footnote after the selected text, with the keyboard in its text.
export function insertFootnote(editor: Editor) {
  const { view } = editor;
  if (!canFootnote(view.state)) return;
  const at = view.state.selection.to;
  const tr = view.state.tr.insert(at, view.state.schema.nodes.footnote.create());
  view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
  view.focus();
}

// Backspace after a footnote's number, or Delete before one, selects it
// first, so one key never takes its text unseen.
export function selectFootnoteBeside(view: EditorView, dir: -1 | 1): boolean {
  const { $from, empty } = view.state.selection;
  const beside = dir < 0 ? $from.nodeBefore : $from.nodeAfter;
  if (!empty || !isNote(beside)) return false;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, dir < 0 ? $from.pos - beside.nodeSize : $from.pos)));
  return true;
}

// ---- A footnote's two places ------------------------------------------------------

const views = new WeakMap<EditorView, Map<Node, FootnoteView>>();

// The view of the footnote at `pos` in the document.
const viewAt = (outer: EditorView, pos: number): FootnoteView | undefined => views.get(outer)?.get(outer.nodeDOM(pos)!);
function inNote(outer: EditorView, pos: number): { view: EditorView; at: number } | null {
  const $pos = outer.state.doc.resolve(pos);
  const note = isNote($pos.parent) ? viewAt(outer, $pos.before()) : undefined;
  return note ? { view: note.inner, at: $pos.parentOffset } : null;
}
// A spot of the document, or a node at it, where the page shows it: in a
// footnote's text too.
export function coordsAt(outer: EditorView, pos: number) {
  const note = inNote(outer, pos);
  return note ? note.view.coordsAtPos(note.at) : outer.coordsAtPos(pos);
}
export function domAt(outer: EditorView, pos: number): Node | null {
  const note = inNote(outer, pos);
  return note ? note.view.nodeDOM(note.at) : outer.nodeDOM(pos);
}

const moved = (doc: PMNode, sel: Selection, by: number): Selection =>
  sel instanceof NodeSelection ? NodeSelection.create(doc, sel.from + by) : TextSelection.create(doc, sel.anchor + by, sel.head + by);

export class FootnoteView implements NodeView {
  dom = document.createElement('span'); // the number in the line
  body = document.createElement('div'); // the number and the text under the block
  inner: EditorView;
  private number = document.createElement('span');
  private editor: Editor;
  private outer: EditorView;
  private getPos: () => number | undefined;
  private innerDecos: DecorationSource;

  constructor(editor: Editor, node: PMNode, outer: EditorView, getPos: () => number | undefined, decos: readonly Decoration[], innerDecos: DecorationSource) {
    this.editor = editor;
    this.outer = outer;
    this.getPos = getPos;
    this.innerDecos = innerDecos;
    this.dom.className = 'fn-mark';
    this.body.className = 'fn-item';
    this.number.className = 'fn-num';
    this.number.setAttribute('aria-hidden', 'true');
    const text = document.createElement('div');
    this.body.append(this.number, text);
    this.inner = new EditorView({ mount: text }, {
      // As a paragraph, so ProseMirror keeps a line to type on in an empty one.
      state: EditorState.create({ doc: this.asLine(node) }),
      nodeViews: this.pieces(),
      decorations: () => this.innerDecos as DecorationSet,
      attributes: (state) => ({ class: `fn-text${state.doc.content.size ? '' : ' empty'}`, role: 'textbox', 'aria-multiline': 'true', 'aria-label': `Footnote ${this.number.textContent}`, tabindex: '-1' }),
      dispatchTransaction: (tr) => this.changed(tr),
      handleKeyDown: (_, e) => this.key(e),
      handleTextInput: (_, from, to, typed) => {
        const by = this.start();
        return !!outer.someProp('handleTextInput', (f) => f(outer, from + by, to + by, typed, () => outer.state.tr.insertText(typed, from + by, to + by)));
      },
      handlePaste: (_, e, slice) => this.paste(e, slice),
      handleDrop: () => true,
      handleDOMEvents: {
        mousedown: (view, e) => openMathOnPress(view, e, storageOf(editor.storage)),
        focus: () => {
          this.dom.classList.add('on');
          setFocusBlock(outer, null);
          this.push();
          return false;
        },
        blur: () => (this.dom.classList.remove('on'), false),
      },
    });
    this.show(decos);
    if (!views.has(outer)) views.set(outer, new Map());
    views.get(outer)!.set(this.dom, this);
    storageOf(editor.storage).handles.set(this.dom, { enter: () => this.enter() });
    this.dom.addEventListener('mousedown', (e) => {
      if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      this.enter();
    });
  }

  private asLine = (node: PMNode) => node.type.schema.nodes.paragraph.create(null, node.content);
  // Where the text starts in the document.
  private start = () => (this.getPos() ?? 0) + 1;

  // Math, cites and LaTeX in the text are the document's own views, given
  // their places in the document.
  private pieces(): Record<string, NodeViewConstructor> {
    const all = this.editor.extensionManager.nodeViews;
    return Object.fromEntries(
      ['math', 'tex'].map((name) => [
        name,
        (node, _view, getPos, decos, inner) =>
          all[name](node, this.outer, () => {
            const at = getPos();
            return at === undefined || this.getPos() === undefined ? undefined : at + this.start();
          }, decos, inner),
      ]),
    );
  }

  private show(decos: readonly Decoration[]) {
    const shown = decos.map((d) => (d.spec as { footnote?: FootnoteShown }).footnote).find(Boolean) ?? { num: '', raised: true, known: true };
    for (const el of [this.dom, this.number]) {
      el.textContent = shown.num;
      el.classList.toggle('raised', shown.raised);
      el.classList.toggle('unknown', !shown.known);
    }
  }

  // A change made in the text goes to the document, with the selection.
  private changed(tr: Transaction) {
    this.innerDecos = this.innerDecos.map(tr.mapping, tr.doc);
    this.inner.updateState(this.inner.state.apply(tr));
    if (tr.getMeta('fromDocument') || this.getPos() === undefined) return;
    const out = this.outer.state.tr;
    for (const step of tr.steps) out.step(step.map(StepMap.offset(this.start()))!);
    if (tr.docChanged || this.inner.hasFocus()) out.setSelection(moved(out.doc, this.inner.state.selection, this.start()));
    if (tr.storedMarksSet) out.setStoredMarks(tr.storedMarks);
    if (out.docChanged || out.selectionSet || out.storedMarksSet) this.outer.dispatch(out);
  }
  private push() {
    const { doc, selection } = this.outer.state;
    const here = moved(doc, this.inner.state.selection, this.start());
    if (!here.eq(selection)) this.outer.dispatch(this.outer.state.tr.setSelection(here));
  }

  update(node: PMNode, decos: readonly Decoration[], innerDecos: DecorationSource): boolean {
    if (!isNote(node)) return false;
    this.show(decos);
    this.innerDecos = innerDecos;
    const { state } = this.inner;
    const start = node.content.findDiffStart(state.doc.content);
    if (start === null) {
      this.inner.updateState(state); // its numbers may have changed
      return true;
    }
    let { a, b } = node.content.findDiffEnd(state.doc.content)!;
    const overlap = start - Math.min(a, b);
    if (overlap > 0) [a, b] = [a + overlap, b + overlap];
    this.inner.dispatch(state.tr.replace(start, b, new Slice(node.content.cut(start, a), 0, 0)).setMeta('fromDocument', true));
    this.innerDecos = innerDecos;
    this.inner.updateState(this.inner.state);
    return true;
  }

  // The document's selection, when it is in this text, here too.
  follow() {
    const at = footnoteAt(this.outer.state);
    if (!at || at.pos !== this.getPos()) return;
    const { doc, selection, tr } = this.inner.state;
    const want = moved(doc, this.outer.state.selection, -this.start());
    const marks = this.outer.state.storedMarks;
    const sameMarks = (marks ?? []).join() === (this.inner.state.storedMarks ?? []).join();
    if (want.eq(selection) && sameMarks) return;
    if (!want.eq(selection)) tr.setSelection(want);
    this.inner.dispatch(tr.setStoredMarks(marks).setMeta('fromDocument', true));
  }
  // ProseMirror puts the document's selection in the page: in here, with the
  // keyboard.
  setSelection() {
    this.follow();
    this.inner.focus();
  }

  private enter() {
    const { state } = this.outer;
    this.outer.dispatch(state.tr.setSelection(TextSelection.create(state.doc, this.start())));
    this.follow();
    this.inner.focus();
  }
  // Back to the line: after the number, or before it. One with no text goes.
  private leave(side: 1 | -1) {
    const pos = this.getPos();
    if (pos === undefined) return;
    const { state } = this.outer;
    const node = state.doc.nodeAt(pos)!;
    const tr = state.tr;
    if (!node.content.size) tr.delete(pos, pos + node.nodeSize);
    const at = node.content.size && side > 0 ? pos + node.nodeSize : pos;
    this.outer.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).scrollIntoView());
    this.outer.focus();
  }

  private key(e: KeyboardEvent): boolean {
    const storage = storageOf(this.editor.storage);
    if (storage.slashKeys?.(e)) return true;
    const { state } = this.inner;
    const sel = state.selection;
    const size = state.doc.content.size;
    const go = (f: () => void) => (e.preventDefault(), f(), true);
    if (e.metaKey && !e.ctrlKey && e.key.length === 1) {
      // ⌘A takes this text first, then the document.
      if (e.key === 'a' && (sel.from > 0 || sel.to < size)) return go(() => this.inner.dispatch(state.tr.setSelection(TextSelection.create(state.doc, 0, size))));
      const took = !!this.outer.someProp('handleKeyDown', (f) => f(this.outer, e));
      if (took && !footnoteAt(this.outer.state)) this.outer.focus();
      return took;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'Enter' && sel instanceof NodeSelection && enterNode(this.inner, sel.from, 'start', storage)) return go(() => {});
    if (e.key === 'Enter' || e.key === 'Escape') return go(() => this.leave(1));
    if (e.shiftKey) return false;
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (!sel.empty) return go(() => this.inner.dispatch(state.tr.deleteSelection()));
      if (!size) return go(() => this.leave(1));
      return sel.from === (e.key === 'Backspace' ? 0 : size);
    }
    if (!sel.empty) return false;
    if (e.key === 'ArrowLeft' && sel.from === 0) return go(() => this.leave(-1));
    if (e.key === 'ArrowRight' && sel.from === size) return go(() => this.leave(1));
    const dir = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (!dir || !this.inner.endOfTextblock(dir > 0 ? 'down' : 'up')) return false;
    return go(() => this.beside(dir));
  }
  // ↑ and ↓ out of the text: to the next footnote here, the line above, or
  // the block below.
  private beside(dir: 1 | -1) {
    const next = dir > 0 ? this.body.nextElementSibling : this.body.previousElementSibling;
    const note = [...(views.get(this.outer)?.values() ?? [])].find((v) => v.body === next);
    if (note) return note.enter();
    if (dir < 0) return this.leave(1);
    const { state } = this.outer;
    const $here = state.doc.resolve(this.start());
    this.outer.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve($here.after(1)), 1)).scrollIntoView());
    this.outer.focus();
  }

  // What is pasted goes in as one run of text, its LaTeX read.
  private paste(e: ClipboardEvent, slice: Slice): boolean {
    const { schema } = this.outer.state;
    const nodes: PMNode[] = [];
    if (e.clipboardData?.getData('text/html').includes('data-pm-slice')) {
      const take = (content: Fragment) =>
        content.forEach((n) => {
          if (n.isBlock) take(n.content);
          else if (!isNote(n)) nodes.push(n);
        });
      take(slice.content);
    } else {
      const words = (e.clipboardData?.getData('text/plain') ?? '').replace(/\s+/g, ' ');
      const latex = latexIn(words);
      const read = latex === null ? null : parseInline(latex);
      if (read) {
        // Reading drops the spaces around it.
        if (/^\s/.test(words)) nodes.push(schema.text(' '));
        nodes.push(...inlineJSON(read.filter((n) => n.type !== 'footnote')).map((n) => PMNode.fromJSON(schema, n)));
        if (/\s$/.test(words)) nodes.push(schema.text(' '));
      } else if (words) nodes.push(schema.text(words));
    }
    if (nodes.length) this.inner.dispatch(this.inner.state.tr.replaceSelection(new Slice(copiesFor(this.outer.state, Fragment.from(nodes)), 0, 0)).scrollIntoView());
    return true;
  }

  stopEvent = (e: Event) => e.type === 'mousedown';
  ignoreMutation = () => true;
  destroy() {
    views.get(this.outer)?.delete(this.dom);
    this.inner.destroy();
    this.body.remove();
  }
}

// ---- The lists under the blocks --------------------------------------------------

interface Held {
  pos: number; // a top-level block
  notes: number[]; // its footnotes' positions
}
const key = new PluginKey<{ held: Held[]; decos: DecorationSet }>('footnotes');

function heldIn(doc: PMNode) {
  const held: Held[] = [];
  doc.forEach((block, pos) => {
    const notes: number[] = [];
    if (!block.isAtom) block.descendants((n, at) => (isNote(n) ? (notes.push(pos + 1 + at), false) : true));
    if (notes.length) held.push({ pos, notes });
  });
  const list = () => {
    const el = document.createElement('div');
    el.className = 'fn-list';
    el.contentEditable = 'false';
    return el;
  };
  const decos = held.map(({ pos }) => Decoration.widget(pos + doc.nodeAt(pos)!.nodeSize - 1, list, { side: 1, key: 'footnotes', ignoreSelection: true, stopEvent: () => true }));
  return { held, decos: DecorationSet.create(doc, decos) };
}

export const footnotesPlugin = new Plugin({
  key,
  state: { init: (_, state) => heldIn(state.doc), apply: (tr, was) => (tr.docChanged ? heldIn(tr.doc) : was) },
  props: { decorations: (state) => key.getState(state)!.decos },
  view: (outer) => {
    const place = () => {
      for (const { pos, notes } of key.getState(outer.state)!.held) {
        const block = outer.nodeDOM(pos);
        const list = block instanceof HTMLElement ? block.querySelector('.fn-list') : null;
        if (!list) continue;
        const bodies = notes.flatMap((at) => viewAt(outer, at)?.body ?? []);
        // Only those out of place move: one that moves loses the keyboard.
        bodies.forEach((b, i) => list.children[i] !== b && list.insertBefore(b, list.children[i] ?? null));
        while (list.children.length > bodies.length) list.lastElementChild!.remove();
      }
      const at = footnoteAt(outer.state);
      if (at) viewAt(outer, at.pos)?.follow();
    };
    place();
    return { update: place };
  },
});
