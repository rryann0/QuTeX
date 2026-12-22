// The editor's behaviour beyond the schema: block ids, numbers, the selected
// block, what typing a few characters does, and moving into blocks with the
// arrow keys.

import { Extension } from '@tiptap/core';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { newId } from '../latex/model.ts';
import type { Block, Inline, List } from '../latex/model.ts';
import { counting, numbering } from '../latex/numbering.ts';
import type { Counting, Numbers } from '../latex/numbering.ts';
import { aliasesIn, citeStyle, citeText, isCite } from '../latex/cites.ts';
import type { NatbibSetup } from '../latex/cites.ts';
import { footnoteShown } from '../latex/footnotes.ts';
import { printing } from '../latex/references.ts';
import type { Printing } from '../latex/references.ts';
import type { Macros } from '../latex/printed.ts';
import { crossText } from '../latex/crossref.ts';
import type { Marked } from '../latex/crossref.ts';
import { allInline, nodeData } from './convert.ts';
import { enterCaption, pasteQasm } from './circuits.ts';
import { enterTable, tableAt } from './tables.ts';
import { copiedSlice } from './copies.ts';
import { filesPlugin } from './files.ts';
import { pasteLatex } from './pasteLatex.ts';
import { looksLikeQiskit } from '../circuit/qiskit.ts';
import { fileSource } from '../file/images.ts';
import type { ImageSource } from '../file/images.ts';
import type { DropAt } from './images.ts';
import { FIGURES } from './schema.ts';
import { setMathMacros } from './katex.ts';
import { isProof, kindOf, noteIn } from '../latex/theorem.ts';
import { parseInline } from '../latex/inline.ts';
import type { TheoremLook, TheoremStyle } from '../latex/theorem.ts';
import { braketInText, typedInText } from './notation.ts';
import { hangPlugin } from './hang.ts';

// ---- Shared between the plugins and the block views ---------------------------

// What a block view (equation, raw LaTeX, inline math) does when the
// keyboard moves into it.
export interface ViewHandle {
  enter(from: 'start' | 'end'): void;
}

export interface QutexStorage {
  handles: WeakMap<Element, ViewHandle>; // by the view's DOM element
  openOnMount: Set<string>; // ids of new blocks whose editor opens at once
  openInlineAt: number | null; // position of a new inline math node
  // LaTeX the next math field to open puts in at its caret: the |ψ⟩ menu's
  // empty ket or bra.
  openSlot: string | null;
  slashKeys: ((e: KeyboardEvent) => boolean) | null; // the / menu, when open
  // Opens the Document panel at a field (the window sets it): Enter on the
  // selected title block, or a double click on it.
  openDocument: ((field: 'title' | 'author' | 'date') => void) | null;
  // Puts up a notice at the bottom of the window (the window sets it).
  note: ((text: string, problem?: boolean) => void) | null;
  // Makes the file a raw block's \input line names (files.ts sets it).
  makeFile: ((id: string) => void) | null;
  // Image figures (the window sets it): Image… picks a file; pasted images
  // are copied into figures/ and put in at the cursor.
  images: { pick(): void; add(sources: ImageSource[], at: DropAt | null): void } | null;
  // Bloch spheres (the window sets it): a new one at the cursor.
  bloch: { insert(): void } | null;
  // References (the window sets it): the References block from the insert
  // list and the / menu, made or selected, and the References panel opened
  // (Enter on the selected block).
  references: { insert(): void; open(): void } | null;
  // Qiskit code (the window sets it): pasted, a notice asks whether to run
  // it for its circuits (`asText` is set while it pastes as text after all);
  // typed in the toolbar's card, it runs at once, and the answer is null when
  // its circuits went in, else what went wrong.
  qiskit: { offer(text: string): void; run(code: string): Promise<string | null>; choosePython(): void; installPage(): void; asText: boolean } | null;
}

export const storageOf = (editorStorage: unknown): QutexStorage =>
  (editorStorage as { qutex: QutexStorage }).qutex;

// Inline math at `pos` has opened: the next one typed with `$` is another.
export function opened(storage: QutexStorage, pos: number | undefined) {
  if (storage.openInlineAt === pos) storage.openInlineAt = null;
}

// Moves the keyboard into the block view at `pos`, if it has one.
export function enterNode(view: EditorView, pos: number, from: 'start' | 'end', storage: QutexStorage): boolean {
  const dom = view.nodeDOM(pos);
  const handle = dom instanceof Element ? storage.handles.get(dom) : undefined;
  if (!handle) return false;
  handle.enter(from);
  return true;
}

// Puts the cursor next to the block at `pos` (`dir` 1: the block below, -1:
// the block above), moving into a raw LaTeX block if that is what is there.
export function leaveNode(view: EditorView, pos: number, dir: 1 | -1, storage: QutexStorage) {
  const { state } = view;
  const node = state.doc.nodeAt(pos);
  if (!node) return;
  const edge = dir > 0 ? pos + node.nodeSize : pos;
  const $edge = state.doc.resolve(edge);
  const next = dir > 0 ? $edge.nodeAfter : $edge.nodeBefore;
  if (next?.type.name === 'raw' && $edge.depth === 0) {
    if (enterNode(view, dir > 0 ? edge : edge - next.nodeSize, dir > 0 ? 'start' : 'end', storage)) return;
  }
  const sel = Selection.findFrom($edge, dir) ?? NodeSelection.create(state.doc, pos);
  view.dispatch(state.tr.setSelection(sel).scrollIntoView());
  view.focus();
}

// ---- Block ids ------------------------------------------------------------

// Every top-level block, and every block in a theorem or a list's item, has
// an id of its own. A block made by splitting another (Enter in the middle of a
// paragraph) or pasted gets a new one.
const uniqueIds = new Plugin({
  key: new PluginKey('uniqueIds'),
  appendTransaction(trs, _old, state) {
    if (!trs.some((t) => t.docChanged)) return null;
    const seen = new Set<string>();
    let tr: Transaction | null = null;
    eachBlock(state.doc, (node, pos) => {
      const id = node.attrs.id as string | null | undefined;
      if (id === undefined) return;
      if (id && !seen.has(id)) {
        seen.add(id);
        return;
      }
      const fresh = newId();
      seen.add(fresh);
      tr ??= state.tr;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, id: fresh, ...(id ? { before: 'paragraph' } : {}) });
    });
    return tr;
  },
});

// ---- Numbers ----------------------------------------------------------------

// What numbering needs from outside the document: what the preamble says
// about counting (\newtheorem, \numberwithin), and the last compile's .bbl,
// which gives the numbers BibTeX's style prints for a .bib's references;
// and for citations, natbib as the preamble loads it and a
// \bibliographystyle there. The window sets it (setNumbering) when any
// changes.
export interface NumberingContext {
  counting: Counting;
  bbl: string | null;
  natbib?: NatbibSetup | null;
  bst?: string | null; // the preamble's \bibliographystyle
  // The preamble's own macros, for drawing LaTeX kept in a table's cell or
  // in a line of text.
  macros?: Macros;
  ownTex?: boolean; // QuTeX's own TeX compiles it, whose \cref has other names
}

export interface NumbersState {
  numbers: Numbers;
  // The document's References block as the PDF prints it: its own
  // thebibliography, or the .bbl for a .bib; null without one, or until a
  // .bbl is there.
  printing: Printing | null;
  decos: DecorationSet;
  ctx: NumberingContext;
  kept: Map<string, unknown>; // the values in `decos`, by what they hold
}

export const numbersKey = new PluginKey<NumbersState>('numbers');

// What a \ref, an \eqref or a cite prints: the label's number, or the cite
// as the list and the style print it (a theorem's note, a table's cell).
export function refText(ns: Pick<NumbersState, 'numbers' | 'printing' | 'ctx'>, command: string, key: string, notes: string[] = []): string {
  if (isCite(command)) return citeText({ command, key, notes }, ns.printing?.cites ?? null, ns.printing?.style ?? citeStyle(ns.ctx.natbib ?? null, null, null)).text;
  const { labels, counters, kinds } = ns.numbers;
  if (command === 'cref' || command === 'Cref' || command === 'autoref') {
    const { names, thms } = ns.ctx.counting;
    const marked = (label: string): Marked | undefined => {
      if (!labels.has(label)) return undefined;
      const kind = kinds.get(label);
      const own = kind === undefined ? undefined : thms.kinds.get(kind);
      return {
        n: labels.get(label)!,
        counter: counters.get(label) ?? '',
        kind: ns.ctx.ownTex || own?.made ? kind : undefined,
        auto: own?.made && (own.made === 'thmtools' ? own.title : own.title.toLowerCase()),
      };
    };
    const order = [...labels.keys()];
    return crossText(command, key, marked, (label) => order.indexOf(label), names, (counter) => kindOf(thms, counter)?.title.toLowerCase() ?? counter);
  }
  const n = labels.get(key) ?? '??';
  return command === 'eqref' ? `(${n})` : n;
}

// What drawing a piece of LaTeX needs from outside it (TexView.tsx): what each
// \ref and \cite in it prints, by command and key, and the preamble's macros.
export interface PieceContext {
  refs: Record<string, string>;
  macros?: Macros;
}
const REFS_IN = /\\([A-Za-z]+)\s*\{([^{}\\%]*)\}/g;

export function setNumbering(view: EditorView, ctx: NumberingContext) {
  setMathMacros(ctx.macros);
  view.dispatch(view.state.tr.setMeta(numbersKey, ctx).setMeta('addToHistory', false));
}

// A figure's caption, as far as numbering asks: whether it has one, as LaTeX
// numbers a figure at its \caption (his pick of 2026-12-06).
const captioned = (node: PMNode): Inline[] | undefined => (node.content.size ? (hasFootnote(node) ? allInline(node) : [{ type: 'text', text: node.textContent, marks: [] }]) : undefined);
function hasFootnote(node: PMNode): boolean {
  let has = false;
  node.descendants((n) => ((has ||= n.type.name === 'footnote'), !has));
  return has;
}

// The document's first References block, as data.
export function referencesNode(doc: PMNode): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  doc.forEach((node, pos) => {
    if (!found && node.type.name === 'references') found = { node, pos };
  });
  return found;
}

// A theorem block's heading as the document prints it ("Theorem 1
// (Grover)."): the look, from the preamble's packages and class; the kind's
// name and amsthm style, from its \newtheorem line; its number.
export interface TheoremHeading {
  look: TheoremLook;
  proof: boolean;
  title: string;
  style: TheoremStyle;
  number: string;
  note: string | null; // its LaTeX, less thmtools' and keytheorems' options
  // What each \ref and \cite in its note prints, by command and key
  // ("ref:lem:rotation" -> "2"): "Proof of Lemma~\ref{lem:rotation}".
  refs: Record<string, string>;
}

// Every block in order: each of the document's, and after it those inside it
// (a theorem's, and those after the first paragraph of a list's item).
export function eachBlock(parent: PMNode, f: (node: PMNode, pos: number) => void, start = 0) {
  parent.forEach((node, at, i) => {
    const name = node.type.name;
    if (name !== 'listItem' && !(i === 0 && parent.type.name === 'listItem')) f(node, start + at);
    if (name === 'theorem' || name === 'list' || name === 'listItem') eachBlock(node, f, start + at + 1);
  });
}

// What a block's numbers are kept under.
export const blockKey = (node: PMNode, pos: number): string => node.attrs.id ?? `at${pos}`;

// ProseMirror draws a block again when a value in its decoration is another
// object, even an equal one. So each value equal to one of the last time
// (`before`, made with the same context) is given that object, and a letter
// typed draws again only the blocks whose numbers it changed.
function keeper(before: Map<string, unknown> | null) {
  const kept = new Map<string, unknown>();
  const keep = <T>(key: string, make: () => T): T => {
    const v = (kept.get(key) ?? before?.get(key) ?? make()) as T;
    kept.set(key, v);
    return v;
  };
  const same = <T>(v: T): T => keep(JSON.stringify(v, (_, x: unknown) => (x instanceof Map ? [...x] : x)), () => v);
  return { kept, keep, same };
}

// The numbers LaTeX will give, from the blocks that take part in numbering.
function computeNumbers(doc: PMNode, ctx: NumberingContext, before: Map<string, unknown> | null = null): NumbersState {
  const { kept, keep, same } = keeper(before);
  // What text holds that counts: a \label or \footnotemark kept as a piece of
  // it, or a footnote.
  const counts = (text: PMNode): boolean => {
    let found = false;
    text.descendants((n) => void (found ||= n.type.name === 'footnote' || (n.type.name === 'tex' && /\\(label\{|footnote)/.test(n.attrs.latex))));
    return found;
  };
  // The blocks that take part, a theorem's own and those after the first
  // paragraph of a list's item included.
  const collect = (parent: PMNode, offset: number, from = 0): Block[] => {
    const blocks: Block[] = [];
    parent.forEach((node, at, i) => {
      if (i < from) return;
      const pos = offset + at;
      const a = node.attrs;
      const id = blockKey(node, pos);
      const label = typeof a.label === 'string' ? a.label : undefined;
      if (node.type.name === 'theorem')
        blocks.push({ id, before: 'paragraph', kind: 'theorem', env: a.env, note: a.note ?? undefined, label, blocks: collect(node, pos + 1) });
      else if (node.type.name === 'heading')
        blocks.push({ id, before: 'paragraph', kind: 'heading', level: a.level, numbered: a.numbered, content: hasFootnote(node) ? allInline(node) : [], label });
      else if (node.type.name === 'equation')
        blocks.push({ id, before: 'paragraph', kind: 'equation', env: a.env, numbered: a.numbered, latex: a.latex, label });
      else if (node.type.name === 'raw') blocks.push({ id, before: 'paragraph', kind: 'raw', latex: a.latex });
      else if (node.type.name === 'paragraph' || node.type.name === 'abstract') {
        const data = counts(node) ? nodeData(node) : null;
        if (data) blocks.push({ id, before: 'paragraph', ...data } as Block);
      } else if (node.type.name === 'list') {
        const items: List['items'] = [];
        node.forEach((item, there) => {
          const text = item.child(0);
          items.push({ label: item.attrs.label ?? undefined, content: counts(text) ? allInline(text) : [], blocks: collect(item, pos + there + 2, 1) });
        });
        blocks.push({ id, before: 'paragraph', kind: 'list', list: { style: a.style, options: a.options ?? undefined, env: a.env ?? undefined, items } });
      }
      else if (node.type.name === 'circuit')
        blocks.push({ id, before: 'paragraph', kind: 'circuit', marker: a.marker, qasm: '', placement: null, wide: false, label, caption: captioned(node) });
      else if (node.type.name === 'histogram')
        blocks.push({ id, before: 'paragraph', kind: 'histogram', marker: a.marker, from: '', bars: 'counts', bits: [], values: [], reversed: false, placement: null, wide: false, label, caption: captioned(node) });
      else if (node.type.name === 'image')
        blocks.push({ id, before: 'paragraph', kind: 'image', path: '', width: null, unit: 'linewidth', centered: true, captionAbove: false, placement: null, wide: false, label, caption: captioned(node), ...(a.float && { float: a.float }) });
      else if (node.type.name === 'bloch')
        blocks.push({ id, before: 'paragraph', kind: 'bloch', marker: a.marker, state: a.state, vector: a.vector, path: '', width: null, unit: 'linewidth', centered: true, captionAbove: false, placement: null, wide: false, label, caption: captioned(node) });
      else if (node.type.name === 'table') {
        let caption: Inline[] | undefined;
        node.forEach((c) => void (c.type.name === 'tableCaption' && (caption = captioned(c))));
        blocks.push({ id, before: 'paragraph', kind: 'table', placement: null, wide: false, frame: [], ruled: false, columns: [], seps: [], rows: [], rules: [], label, caption });
      }
    });
    return blocks;
  };
  const numbers = numbering(collect(doc, 0), ctx.counting);
  const refs = referencesNode(doc);
  const data = refs ? nodeData(refs.node) : null;
  const refsData = data?.kind === 'references' ? data : null;
  const natbib = ctx.natbib ?? null;
  const fresh = printing(refsData, ctx.bbl, natbib, refsData?.style ?? ctx.bst ?? null);
  const style = fresh?.style ?? citeStyle(natbib, null, null);
  // The names \defcitealias gives references, in the text too.
  if (natbib) doc.descendants((n) => void ((n.type.name === 'tex' || n.type.name === 'raw') && aliasesIn(n.attrs.latex as string).forEach((text, key) => style.aliases.set(key, text))));
  const printed = same(fresh);
  // \citetext{…} is in the brackets natbib's cites have; \defcitealias prints nothing.
  const macros: Macros | undefined = natbib
    ? keep(`macros ${style.punct.open} ${style.punct.close}`, () => new Map([...(ctx.macros ?? []), ['citetext', { args: 1, body: `${style.punct.open}#1${style.punct.close}` }], ['defcitealias', { args: 2, body: '' }]]))
    : ctx.macros;
  const decos: Decoration[] = [];
  const thms = ctx.counting.thms;
  eachBlock(doc, (node, pos) => {
    const id = blockKey(node, pos);
    if (node.type.name === 'theorem') {
      // Its heading as the document prints it (TheoremView), and its kind's
      // name for the selected block's tag.
      const env = node.attrs.env as string;
      const kind = kindOf(thms, env);
      const heading: TheoremHeading = {
        look: thms.look,
        proof: isProof(env),
        title: isProof(env) ? 'Proof' : (kind?.title ?? env),
        style: isProof(env) ? 'remark' : (kind?.style ?? 'plain'),
        number: numbers.theorem.get(id) ?? '',
        note: noteIn(node.attrs.note, thms).note,
        refs: {},
      };
      for (const n of heading.note ? (parseInline(heading.note) ?? []) : []) {
        if (n.type !== 'ref') continue;
        heading.refs[`${n.command}:${n.key}`] = refText({ numbers, printing: printed, ctx }, n.command, n.key, n.notes);
      }
      const attrs: Record<string, string> = { 'data-kind': heading.title, 'data-look': heading.look, 'data-style': heading.style };
      if (heading.proof) attrs['data-proof'] = '';
      decos.push(Decoration.node(pos, pos + node.nodeSize, attrs, { theorem: same(heading) }));
    } else if (node.type.name === 'heading') {
      const n = numbers.heading.get(id);
      if (n) decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-num': n }));
    } else if (node.type.name === 'equation') {
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { nums: same(numbers.equation.get(id) ?? []), macros: ctx.macros }));
    } else if (node.type.name === 'title' || node.type.name === 'front') {
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { macros: ctx.macros })); // drawn again when they change
    } else if (FIGURES.has(node.type.name)) {
      // A picture in a table float has a table's number.
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { figure: (node.attrs.float === 'table' ? numbers.table : numbers.figure).get(id) ?? '' }));
    } else if (node.type.name === 'table') {
      // "Table 1:" before its caption, by the class (styles.css), and the
      // hint while it is empty.
      const n = numbers.table.get(id);
      node.forEach((c, offset) => {
        if (c.type.name !== 'tableCaption') return;
        const at = pos + 1 + offset;
        decos.push(Decoration.node(at, at + c.nodeSize, { ...(n && { 'data-num': n }), ...(c.content.size === 0 && { 'data-empty': '' }) }));
      });
    } else if (node.type.name === 'references') {
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { printing: printed }));
    }
  });
  let nth = 0;
  doc.descendants((node, pos) => {
    if (node.type.name === 'footnote') {
      const n = numbers.footnotes[nth++];
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { footnote: same(footnoteShown(n, ctx.counting.footnotes, refsData, printed, style)) }));
      return;
    }
    if (node.type.name === 'tex') {
      const refs: Record<string, string> = {};
      for (const [, command, key] of (node.attrs.latex as string).matchAll(REFS_IN))
        if (/^(ref|eqref|cref|Cref|autoref)$/.test(command) || isCite(command)) refs[`${command}:${key.trim()}`] = refText({ numbers, printing: printed, ctx }, command, key.trim());
      // `macros` is kept by the citation style's brackets, so they name it.
      decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { piece: keep(`piece ${style.punct.open} ${style.punct.close} ${JSON.stringify(refs)}`, (): PieceContext => ({ refs, macros })) }));
      return;
    }
    if (node.type.name === 'math' && ctx.macros?.size) decos.push(Decoration.node(pos, pos + node.nodeSize, {}, { macros: ctx.macros }));
    if (node.type.name !== 'ref') return;
    const { command, key: label } = node.attrs;
    // What LaTeX prints: the number, ?? for an unknown label; a cite's
    // numbers once known ([1, 2], or natbib's Grover [1996]), else its keys.
    if (isCite(command)) {
      const shown = citeText(node.attrs as { command: string; key: string; notes: string[] }, printed?.cites ?? null, style);
      const attrs: Record<string, string> = { 'data-num': shown.text };
      if (!shown.known) attrs['data-unknown'] = '';
      if (shown.superscript) {
        attrs['data-super'] = '';
        // A raised cite takes the space before it away (natbib's and
        // REVTeX's \unskip), so "algorithm \cite{x}" prints algorithm¹.
        if (/^[ \u00a0]$/.test(doc.textBetween(Math.max(0, pos - 1), pos, '', ''))) attrs['data-unskip'] = '';
      }
      decos.push(Decoration.node(pos, pos + node.nodeSize, attrs));
      return;
    }
    const n = refText({ numbers, printing: printed, ctx }, command, label);
    // A \ref to what has no number (a section in PRL) prints nothing; the
    // editor marks the place (his pick of 2026-12-08).
    const empty = n === '' && command === 'ref' ? { 'data-empty': '', title: `${label}: prints nothing in the PDF, as what this label marks has no number` } : {};
    decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-num': n, ...empty }));
  });
  return { numbers, printing: printed, decos: DecorationSet.create(doc, decos), ctx, kept };
}

export const numbersPlugin = new Plugin<NumbersState>({
  key: numbersKey,
  state: {
    init: (_, state) => computeNumbers(state.doc, { counting: counting(null), bbl: null }),
    apply: (tr, value) => {
      const ctx = tr.getMeta(numbersKey) as NumberingContext | undefined;
      if (ctx) return computeNumbers(tr.doc, ctx);
      return tr.docChanged ? computeNumbers(tr.doc, value.ctx, value.kept) : value;
    },
  },
  props: { decorations: (state) => numbersKey.getState(state)!.decos },
});

// ---- The selected block -------------------------------------------------------

// The block holding the cursor gets a thin blue outline and its kind in the
// left margin (docs/SPEC.md). A block view with its own editor (raw LaTeX,
// equation) says so when it takes the keyboard: `focusId`. Nothing is
// outlined before the document is first clicked or tabbed into.
interface Current {
  active: boolean;
  focusId: string | null;
}
export const currentKey = new PluginKey<Current>('current');

// Focus can arrive in the middle of another change (a command that focuses
// the editor), so the outline moves once that change is done.
export function setFocusBlock(view: EditorView, focusId: string | null) {
  queueMicrotask(() => {
    if (view.isDestroyed) return;
    const cur = currentKey.getState(view.state)!;
    if (cur.active && cur.focusId === focusId) return;
    const tr = view.state.tr.setMeta(currentKey, { active: true, focusId }).setMeta('addToHistory', false);
    // The document's selection goes to the block whose own field has the
    // keyboard: a block inserted then goes after it, and undo comes back to it.
    // ProseMirror leaves the field's own cursor alone while it lacks focus.
    if (focusId)
      tr.doc.descendants((node, pos) => {
        if (node.attrs.id !== focusId) return !node.isTextblock;
        if (!(tr.selection instanceof NodeSelection && tr.selection.from === pos)) tr.setSelection(NodeSelection.create(tr.doc, pos));
        return false;
      });
    view.dispatch(tr);
  });
}

// The position of the top-level block holding the selection.
export function currentTopPos(state: EditorState): number | null {
  const cur = currentKey.getState(state);
  if (cur?.focusId) {
    // An equation or raw LaTeX block in a theorem or a list: that is the block.
    let found: number | null = null;
    eachBlock(state.doc, (node, pos) => void (node.attrs.id === cur.focusId && (found = pos)));
    if (found !== null) return state.doc.resolve(found).depth ? state.doc.resolve(found).before(1) : found;
  }
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.$from.depth === 0) return sel.from;
  if (sel.$from.depth >= 1 && sel.$from.sameParent(sel.$to)) return sel.$from.before(1);
  if (sel.$from.depth >= 1) return sel.$from.before(1);
  return null;
}

// The table the cursor is in, when it sits inside the block at `top` (a
// list or a theorem) rather than being that block.
export function nestedTable(state: EditorState, top: number) {
  const t = tableAt(state);
  return t && t.pos > top && t.pos < top + state.doc.nodeAt(top)!.nodeSize ? t : null;
}

const currentPlugin = new Plugin<Current>({
  key: currentKey,
  state: {
    init: () => ({ active: false, focusId: null }),
    apply: (tr, value) => {
      const meta = tr.getMeta(currentKey) as Current | undefined;
      if (meta) return meta;
      // Moving the selection in the document hands the keyboard back to it.
      if (tr.selectionSet && value.focusId && !tr.getMeta('fromView')) return { ...value, focusId: null };
      return value;
    },
  },
  props: {
    decorations(state) {
      if (!currentKey.getState(state)!.active) return null;
      const pos = currentTopPos(state);
      if (pos === null) return null;
      const node = state.doc.nodeAt(pos)!;
      const marks = [Decoration.node(pos, pos + node.nodeSize, { class: 'selected' }, { current: true })];
      // A table in a list or a theorem is current too, so it shows its toolbar.
      const t = nestedTable(state, pos);
      if (t) marks.push(Decoration.node(t.pos, t.pos + t.node.nodeSize, {}, { current: true }));
      return DecorationSet.create(state.doc, marks);
    },
    handleDOMEvents: {
      focus(view) {
        setFocusBlock(view, null);
        return false;
      },
    },
  },
});

// ---- Typing -----------------------------------------------------------------

const BLOCK_ATOMS = new Set(['title', 'equation', 'raw', 'circuit', 'histogram', 'image', 'bloch', 'references', 'file']);
const OPENS_QUOTE = /[\s([{\u00a0\u201c\u2018\u2014\u2013/]/; // space, brackets, opening quotes, dashes

// Inline math holding `latex`, for putting in at `from`: it takes the text's
// bold or italic there, not a run-in title.
export function inlineMath(state: EditorState, from: number, latex: string): PMNode {
  const marks = state.storedMarks ?? state.doc.resolve(from).marks();
  return state.schema.nodes.math.create({ latex, delim: 'dollar' }, null, marks.filter((m) => m.type.name !== 'runIn'));
}

// Empty inline math in place of from–to, opened at once: `$` typed, or the
// toolbar's Inline math button.
export function startInlineMath(view: EditorView, storage: QutexStorage, from: number, to: number) {
  const { state } = view;
  storage.openInlineAt = from;
  view.dispatch(state.tr.replaceWith(from, to, inlineMath(state, from, '')));
}

// The text before a spot in its text block; math and other nodes count as a
// U+FFFC for each place they take.
export function lineBefore($pos: ResolvedPos): string {
  let out = '';
  $pos.parent.forEach((n, at) => void (at < $pos.parentOffset && (out += n.isText ? n.text!.slice(0, $pos.parentOffset - at) : '\ufffc'.repeat(n.nodeSize))));
  return out;
}

// |psi> typed in text becomes the inline math \ket{\psi}, <psi| becomes
// \bra{\psi}, and <a|b> becomes \braket{a|b} (notation.ts; docs/SPEC.md,
// "Notation helpers"). The character goes in as typed first and the ket
// comes as an undo step of its own, so ⌘Z gives back what was typed.
function typeNotation(view: EditorView, from: number, to: number, text: string): boolean {
  if ((text !== '>' && text !== '|') || from !== to) return false;
  const { state } = view;
  const start = state.doc.resolve(from).start();
  const before = lineBefore(state.doc.resolve(from));
  let made: { at: number; latex: string } | null = null;
  const hit = typedInText(before, text);
  if (hit) made = { at: start + hit.start, latex: hit.latex };
  else if (text === '>') {
    // <a| is already \bra{a}: the bra, then a name, then >.
    const m = /\ufffc([^\ufffc]*)$/.exec(before);
    const node = m ? state.doc.nodeAt(start + m.index) : null;
    const latex = node?.type.name === 'math' ? braketInText(node.attrs.latex as string, m![1]) : null;
    if (latex) made = { at: start + m!.index, latex };
  }
  if (!made) return false;
  view.dispatch(state.tr.insertText(text, from, to));
  const typed = view.state;
  view.dispatch(closeHistory(typed.tr.replaceWith(made.at, from + text.length, inlineMath(typed, made.at, made.latex))));
  return true;
}

// `$` starts inline math; |psi> and <psi| become a ket and a bra; quotes
// become LaTeX's curly quotes; -- and --- become dashes, as they print in
// LaTeX.
function textInputPlugin(storage: () => QutexStorage) {
  return new Plugin({
    key: new PluginKey('textInput'),
    props: {
      handleTextInput(view, from, to, text) {
        const { state } = view;
        const sel = state.selection;
        // Typing doesn't replace a selected equation, raw LaTeX or title block.
        if (sel instanceof NodeSelection && BLOCK_ATOMS.has(sel.node.type.name)) return true;
        const $from = state.doc.resolve(from);
        if (!$from.parent.inlineContent) return false;
        const before = from > $from.start() ? state.doc.textBetween(from - 1, from, '\0', '\0') : '';
        if (text === '$') {
          startInlineMath(view, storage(), from, to);
          return true;
        }
        if (typeNotation(view, from, to, text)) return true;
        let out: string | null = null;
        let start = from;
        if (text === '"') out = before === '' || OPENS_QUOTE.test(before) ? '“' : '”';
        else if (text === "'") out = before === '' || OPENS_QUOTE.test(before) ? '‘' : '’';
        else if (text === '-' && before === '-') [out, start] = ['–', from - 1];
        else if (text === '-' && before === '–') [out, start] = ['—', from - 1];
        if (out === null) return false;
        view.dispatch(state.tr.insertText(out, start, to));
        return true;
      },
    },
  });
}

// ---- Keys -------------------------------------------------------------------

// Enter on a selected equation or raw LaTeX block opens it, and on the title
// block opens the Document panel; the arrow keys
// at the edge of a block move into a raw LaTeX block next to it; the / menu
// takes the keys it needs while open.
function keysPlugin(storage: () => QutexStorage) {
  return new Plugin({
    key: new PluginKey('blockKeys'),
    props: {
      handleKeyDown(view, event) {
        const s = storage();
        if (s.slashKeys?.(event)) return true;
        if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false;
        const { state } = view;
        const sel = state.selection;
        if (event.key === 'Enter' && sel instanceof NodeSelection && sel.node.type.name === 'title' && s.openDocument) {
          event.preventDefault();
          s.openDocument('title');
          return true;
        }
        if (event.key === 'Enter' && sel instanceof NodeSelection && sel.node.type.name === 'references' && s.references) {
          event.preventDefault();
          s.references.open();
          return true;
        }
        if (event.key === 'Enter' && sel instanceof NodeSelection && ['equation', 'raw', 'math', 'tex', 'footnote'].includes(sel.node.type.name)) {
          event.preventDefault();
          return enterNode(view, sel.from, 'start', s);
        }
        if (event.key === 'Enter' && sel instanceof NodeSelection && FIGURES.has(sel.node.type.name)) {
          event.preventDefault();
          return enterCaption(view, sel.from);
        }
        if (event.key === 'Enter' && sel instanceof NodeSelection && sel.node.type.name === 'table') {
          event.preventDefault();
          return enterTable(view, sel.from);
        }
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return false;
        const dir = event.key === 'ArrowDown' ? 1 : -1;
        let edge: number | null = null;
        if (sel instanceof NodeSelection && sel.$from.depth === 0) edge = dir > 0 ? sel.to : sel.from;
        else if (sel.empty && sel.$head.depth >= 1 && sel.$head.parent.isTextblock && view.endOfTextblock(dir > 0 ? 'down' : 'up')) {
          const $h = sel.$head;
          const topStart = $h.before(1);
          const topEnd = $h.after(1);
          const next = Selection.findFrom(state.doc.resolve(dir > 0 ? $h.after() : $h.before()), dir, true);
          if (!next || next.from < topStart || next.to > topEnd) edge = dir > 0 ? topEnd : topStart;
        }
        if (edge === null) return false;
        const $edge = state.doc.resolve(edge);
        const target = dir > 0 ? $edge.nodeAfter : $edge.nodeBefore;
        // From one equation to the next, with no stop between them.
        if (target && target.type.name !== 'raw' && target.isAtom && sel instanceof NodeSelection) {
          event.preventDefault();
          view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, dir > 0 ? edge : edge - target.nodeSize)).scrollIntoView());
          return true;
        }
        if (target?.type.name !== 'raw') return false;
        event.preventDefault();
        return enterNode(view, dir > 0 ? edge : edge - target.nodeSize, dir > 0 ? 'start' : 'end', s);
      },
    },
  });
}

// ---- Opening math with the pointer -----------------------------------------------

// An equation or inline math opens on the press of a click, before the
// document's selection moves. Moving it can move the page: an equation that
// joins the paragraph above stands apart from it while either is selected
// (styles.css), so a block lower down moved by the time the button came up,
// and the click that opens it landed beside it.
export function openMathOnPress(view: EditorView, event: MouseEvent, storage: QutexStorage): boolean {
  if (event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target as HTMLElement | null;
  if (!target || target.closest('.editing, .block-toolbar')) return false;
  const math = target.closest<HTMLElement>('.b-eq-view, .m-inline, .tex-piece');
  const dom = math?.closest<HTMLElement>('.react-renderer');
  const handle = dom && view.dom.contains(dom) ? storage.handles.get(dom) : undefined;
  if (!handle) return false;
  event.preventDefault();
  handle.enter('end');
  return true;
}
const openOnPress = (storage: () => QutexStorage) =>
  new Plugin({
    key: new PluginKey('openOnPress'),
    props: { handleDOMEvents: { mousedown: (view, event) => openMathOnPress(view, event, storage()) } },
  });

// ---- Pasting ------------------------------------------------------------------

// A copied image pasted into the document goes into figures/ as a new file
// and into a figure (his pick of 2026-12-06; the window does the copying).
// OpenQASM pasted becomes circuit blocks (circuits.ts); Qiskit code pasted
// asks first whether to run it for its circuits (the window asks). Text with
// LaTeX in it is read as LaTeX (pasteLatex.ts).
function pastePlugin(storage: () => QutexStorage) {
  return new Plugin({
    key: new PluginKey('pasteQasm'),
    props: {
      handlePaste(view, event) {
        const files = Array.from(event.clipboardData?.files ?? []);
        const images = storage().images;
        if (files.length && images) {
          void Promise.all(files.map((f) => fileSource(f, true))).then((sources) => images.add(sources, null));
          return true;
        }
        const text = event.clipboardData?.getData('text/plain');
        if (!text) return false;
        // Qiskit code asks first: run it for its circuits, or paste it as text.
        const qiskit = storage().qiskit;
        if (qiskit && !qiskit.asText && looksLikeQiskit(text)) {
          qiskit.offer(text);
          return true;
        }
        if (pasteQasm(view, text, storage().note)) return true;
        // Copied in QuTeX: the blocks themselves come along.
        if (event.clipboardData?.getData('text/html').includes('data-pm-slice')) return false;
        return pasteLatex(view, text, storage().note);
      },
      // A block moved by dragging is still the one block.
      transformPasted: (slice, view) => (view.dragging?.move ? slice : copiedSlice(view.state, slice)),
    },
  });
}

export const QutexPlugins = Extension.create<object, QutexStorage>({
  name: 'qutex',
  addStorage: () => ({ handles: new WeakMap(), openOnMount: new Set(), openInlineAt: null, openSlot: null, slashKeys: null, openDocument: null, note: null, makeFile: null, images: null, bloch: null, references: null, qiskit: null }),
  addProseMirrorPlugins() {
    const storage = () => this.storage;
    return [uniqueIds, numbersPlugin, currentPlugin, textInputPlugin(storage), keysPlugin(storage), openOnPress(storage), pastePlugin(storage), hangPlugin, filesPlugin(() => storage().note)];
  },
});

export { TextSelection };
