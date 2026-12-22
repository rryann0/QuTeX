// A table's cell kept as LaTeX, drawn as the PDF prints it while the cursor
// is elsewhere, and showing its LaTeX to edit while the cursor is in it (his
// ask of 2026-12-09; docs/SPEC.md, "Table"). What prints is worked out by
// src/latex/printed.ts; a cell it can't draw keeps showing its LaTeX.

import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { macrosOf, printed } from '../latex/printed.ts';
import type { Macros, Printed } from '../latex/printed.ts';
import type { FramePiece } from '../latex/table.ts';
import { mathHtml } from './katex.ts';
import { blockKey, numbersKey, refText } from './plugins.ts';
import type { NumbersState } from './plugins.ts';
import { eachTable } from './tables.ts';

const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// The HTML for what prints, or null when a piece can't be drawn (math
// KaTeX doesn't know, a \ref with no number to show).
export function printedHtml(list: Printed[], ref: (command: string, key: string) => string | null, math = mathHtml): string | null {
  let out = '';
  for (const p of list) {
    const inner = (children: Printed[]) => printedHtml(children, ref, math);
    let html: string | null;
    if (typeof p === 'string') html = escape(p);
    else if ('math' in p) {
      const m = math(p.math, false);
      html = m === null ? null : `<span class="math">${m}</span>`;
    } else if ('style' in p) {
      const c = inner(p.children);
      html = c === null ? null : p.style === 'sup' ? `<sup>${c}</sup>` : p.style === 'sub' ? `<sub>${c}</sub>` : `<span class="p-${p.style}">${c}</span>`;
    } else if ('size' in p) {
      const c = inner(p.children);
      html = c === null ? null : `<span class="p-size" data-size="${p.size}">${c}</span>`;
    } else if ('color' in p) {
      const c = inner(p.children);
      html = c === null ? null : `<span style="color: ${p.color}">${c}</span>`;
    } else if ('ref' in p) {
      const t = ref(p.ref, p.key);
      html = t === null ? null : escape(t);
    } else if ('lines' in p) {
      const lines = p.lines.map((l) => inner(l));
      html = lines.some((l) => l === null) ? null : `<span class="p-lines" data-align="${p.align}" data-valign="${p.valign}">${lines.map((l) => `<span>${l || '​'}</span>`).join('')}</span>`;
    } else if ('lap' in p) {
      const c = inner(p.children);
      html = c === null ? null : `<span class="p-lap" data-lap="${p.lap}"><span>${c}</span></span>`;
    } else if ('phantom' in p) {
      const c = inner(p.phantom);
      html = c === null ? null : `<span class="p-phantom">${c}</span>`;
    } else if ('space' in p) html = p.space.startsWith('-') ? `<span class="p-space" style="margin-left: ${p.space}"></span>` : `<span class="p-space" style="width: ${p.space}"></span>`;
    else if ('rule' in p) html = `<span class="p-rule" style="width: ${p.rule.width}; height: ${p.rule.height}; vertical-align: ${p.rule.raise}"></span>`;
    else html = '<br>';
    if (html === null) return null;
    out += html;
  }
  return out;
}

// The cell the cursor is typing in, by its position, or null.
function editingCell(state: EditorState): number | null {
  const sel = state.selection;
  if (!(sel instanceof TextSelection)) return null;
  const { $from, $to } = sel;
  for (let d = $from.depth; d > 0; d--)
    if ($from.node(d).type.name === 'tableCell') return $to.pos <= $from.end(d) && $to.pos >= $from.start(d) ? $from.before(d) : null;
  return null;
}

// The preamble's macros and those the table defines for its cells.
function withOwn(macros: Macros | undefined, frame: FramePiece[]): Macros | undefined {
  const own = frame.flatMap((p) => (typeof p === 'object' && /^\\(?:re|provide)?newcommand/.test(p.latex) ? [p.latex] : [])).join('\n');
  if (!own) return macros;
  return new Map([...(macros ?? []), ...[...macrosOf(own)].filter(([name]) => own.includes(`\\${name}`))]);
}

function build(state: EditorState, editing: number | null, ns: NumbersState | undefined): DecorationSet {
  const decos: Decoration[] = [];
  const macros = ns?.ctx.macros;
  const ref = (command: string, key: string) => (ns ? refText(ns, command, key) : null);
  eachTable(state.doc, (table, at) => {
    const mine = withOwn(macros, table.attrs.frame as FramePiece[]);
    table.descendants((cell, rel) => {
      if (cell.type.name !== 'tableCell') return true;
      const pos = at + 1 + rel;
      if (!cell.attrs.tex || pos === editing || !cell.content.size) return false;
      const pieces = printed(cell.textContent, mine);
      const html = pieces && printedHtml(pieces, ref);
      if (html === null) return false;
      const from = pos + 1;
      const to = from + cell.content.size;
      decos.push(Decoration.node(pos, pos + cell.nodeSize, { 'data-printed': '', title: 'LaTeX, drawn as printed. Click to edit it.' }));
      decos.push(Decoration.inline(from, to, { class: 'tex-src' }));
      decos.push(
        Decoration.widget(
          from,
          () => {
            const el = document.createElement('span');
            el.className = 'tex-printed';
            el.contentEditable = 'false';
            el.innerHTML = html;
            return el;
          },
          { side: -1, key: `tex:${html}`, ignoreSelection: true },
        ),
      );
      return false;
    });
  });
  // A list item's own label, or the one its list gives it, in its number's
  // place (docs/SPEC.md, "List").
  const mark = (item: PMNode, pos: number, given: string | null | undefined) => {
    const label = (item.attrs.label as string | null) ?? given;
    if (label == null) return;
    const pieces = printed(label, macros);
    const html = (pieces && printedHtml(pieces, ref)) ?? `<code>${escape(label)}</code>`;
    const draw = () => {
      const el = document.createElement('span');
      el.className = 'li-label tex-printed';
      el.contentEditable = 'false';
      el.innerHTML = html;
      return el;
    };
    decos.push(Decoration.node(pos, pos + item.nodeSize, { 'data-marked': '' }));
    decos.push(Decoration.widget(pos + 1, draw, { side: -1, key: `item:${html}`, ignoreSelection: true }));
  };
  state.doc.descendants((list, pos) => {
    if (list.type.name !== 'list') return !list.isTextblock;
    const given = ns?.numbers.items.get(blockKey(list, pos));
    list.forEach((item, at, i) => mark(item, pos + 1 + at, given?.[i]));
    return true;
  });
  return DecorationSet.create(state.doc, decos);
}

export const texCellsKey = new PluginKey('texCells');

// WebKit's slip: when the browser's selection before covered a cell
// (everything selected by ⌘A; a selected table no longer spreads it, by
// quietSelection.ts) and the cursor then goes into it, the LaTeX the
// cell starts to show is painted as still selected, until the cell is laid
// out afresh. So the cells showing their LaTeX leave the layout for a moment
// and come back. A style sheet outside the editor does it, so ProseMirror
// sees no change to its page; scroll positions the moment could clamp are
// put back.
let relayout: CSSStyleSheet | null = null;
function layOutAfresh(view: EditorView) {
  const doc = view.dom.ownerDocument;
  if (!relayout) {
    relayout = new CSSStyleSheet();
    relayout.replaceSync('.ProseMirror td[data-tex]:not([data-printed]) { display: none !important; }');
    relayout.disabled = true;
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, relayout];
  }
  const scrolled: [Element, number, number][] = [];
  const note = (el: Element) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([el, el.scrollTop, el.scrollLeft]);
  };
  for (let el: Element | null = view.dom; el; el = el.parentElement) note(el);
  view.dom.querySelectorAll('.tbl-scroll').forEach(note);
  relayout.disabled = false;
  void view.dom.offsetHeight;
  relayout.disabled = true;
  for (const [el, top, left] of scrolled) {
    if (el.scrollTop !== top) el.scrollTop = top;
    if (el.scrollLeft !== left) el.scrollLeft = left;
  }
}

// Worked out again when the document, the cell being typed in, or the
// numbers and macros change.
export function texCellsPlugin(): Plugin {
  let last: { doc: unknown; editing: number | null; ns: unknown; set: DecorationSet } | null = null;
  return new Plugin({
    key: texCellsKey,
    view: () => ({
      update(view, prev) {
        const now = editingCell(view.state);
        if (now === null || prev.selection.empty || now === editingCell(prev) || !view.state.doc.nodeAt(now)?.attrs.tex) return;
        layOutAfresh(view);
      },
    }),
    props: {
      decorations(state) {
        const editing = editingCell(state);
        const ns = numbersKey.getState(state);
        if (!last || last.doc !== state.doc || last.editing !== editing || last.ns !== ns) last = { doc: state.doc, editing, ns, set: build(state, editing, ns) };
        return last.set;
      },
      handleDOMEvents: {
        // A click anywhere in a drawn cell puts the cursor at the cell's end,
        // showing its LaTeX. It's taken here, ahead of the table's own
        // handler (extensions.ts lists this plugin first), because the cell
        // changes size under the held button and the table's handler would
        // take the smallest move as a drag across cells.
        mousedown(view, e) {
          if (e.button !== 0 || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return false;
          const td = e.target instanceof Element ? e.target.closest('td[data-printed]') : null;
          if (!td || !view.dom.contains(td)) return false;
          e.preventDefault();
          const end = view.state.doc.resolve(view.posAtDOM(td, 0)).end();
          view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
          view.focus();
          return true;
        },
      },
    },
  });
}
