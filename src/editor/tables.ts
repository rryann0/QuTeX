// Tables in the editor (docs/SPEC.md, "Table"; v0.5 step 4): finding the
// table and cell holding the cursor, the changes the block's controls make
// (rows, columns, alignment, lines, the caption's side, the settings), the
// keys in a cell, and how the grid is drawn as the PDF prints it (each
// cell's alignment and rules, as decorations).
//
// Each change rebuilds the table from its data (convert.ts) in one step of
// the document's undo and puts the cursor back in the cell it was in, or the
// one that took its place. A table with merged cells stays raw LaTeX, so a
// row is always a plain list of cells.

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { CellSelection } from '@tiptap/pm/tables';
import { newId } from '../latex/model.ts';
import { setAttrs } from './attrs.ts';
import { lineStyleOf, newTable, rulesFor, sepsFor } from '../latex/table.ts';
import type { ColumnAlign, FramePiece, LineStyle, TableData, TableRule } from '../latex/table.ts';
import { tableFrom, tableNodeJSON } from './convert.ts';

// ---- Where the cursor is ------------------------------------------------------

export interface TableSpot {
  node: PMNode; // the table block
  pos: number;
  row: number | null; // the cell holding the cursor, or the first of a cell selection
  col: number | null;
  inCaption: boolean;
}

// The table holding the selection (or selected whole), and the cell.
export function tableAt(state: EditorState): TableSpot | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'table') return { node: sel.node, pos: sel.from, row: null, col: null, inCaption: false };
  const $at = sel instanceof CellSelection ? sel.$anchorCell : sel.$from;
  for (let d = $at.depth; d > 0; d--) {
    if ($at.node(d).type.name !== 'table') continue;
    const spot: TableSpot = { node: $at.node(d), pos: $at.before(d), row: null, col: null, inCaption: false };
    if ($at.depth > d && $at.node(d + 1).type.name === 'tableCaption') spot.inCaption = true;
    else if ($at.depth >= d + 2) {
      spot.row = $at.index(d + 1);
      if ($at.depth >= d + 2) spot.col = $at.index(d + 2);
    }
    return spot;
  }
  return null;
}

export const inTableCell = (state: EditorState) => {
  const t = tableAt(state);
  return t !== null && t.row !== null && t.col !== null;
};

// The table block with this id and where it is.
export function tableById(state: EditorState, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  state.doc.forEach((node, pos) => {
    if (node.type.name === 'table' && node.attrs.id === id) found = { node, pos };
  });
  return found;
}

// Where the text of cell (row, col) starts in a table at `pos`.
function cellStart(table: PMNode, pos: number, row: number, col: number): number | null {
  let at = pos + 1;
  let found: number | null = null;
  table.forEach((child, offset) => {
    if (child.type.name !== 'tableGrid') return;
    at = pos + 1 + offset + 1;
    child.forEach((r, rOff, ri) => {
      if (ri !== row) return;
      r.forEach((_c, cOff, ci) => {
        if (ci === col) found = at + rOff + 1 + cOff + 1;
      });
    });
  });
  return found;
}

// ---- Changing a table -----------------------------------------------------------

// Replaces the table at `pos` with one made from `f` of its data, in one step
// of the undo, and puts the cursor at the end of cell (row, col) when given
// (else where it was, as near as the new table allows).
export function changeTable(view: EditorView, pos: number, f: (t: TableData) => TableData, cell?: { row: number; col: number } | 'caption') {
  const { state } = view;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return;
  const before = tableAt(state);
  const data = f(tableFrom(node));
  const fresh = state.schema.nodeFromJSON(tableNodeJSON(data, { id: node.attrs.id, before: node.attrs.before }));
  const tr = state.tr.replaceWith(pos, pos + node.nodeSize, fresh);
  const want = cell ?? (before?.inCaption ? 'caption' : before?.row != null ? { row: before.row, col: before.col ?? 0 } : null);
  placeIn(tr, pos, want);
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

function placeIn(tr: Transaction, pos: number, want: { row: number; col: number } | 'caption' | null) {
  const table = tr.doc.nodeAt(pos)!;
  if (want === 'caption') {
    table.forEach((child, offset) => {
      if (child.type.name === 'tableCaption') tr.setSelection(TextSelection.create(tr.doc, pos + 1 + offset + 1 + child.content.size));
    });
  } else if (want) {
    const grid = gridOf(table);
    const row = Math.max(0, Math.min(want.row, grid.childCount - 1));
    const col = Math.max(0, Math.min(want.col, grid.child(row).childCount - 1));
    const start = cellStart(table, pos, row, col)!;
    tr.setSelection(TextSelection.create(tr.doc, start + grid.child(row).child(col).content.size));
  } else tr.setSelection(NodeSelection.create(tr.doc, pos));
}

const gridOf = (table: PMNode): PMNode => {
  let grid: PMNode | null = null;
  table.forEach((c) => void (c.type.name === 'tableGrid' && (grid = c)));
  return grid!;
};

// Shifts \cline and \cmidrule spans when a column goes in at `at` (from 0),
// or comes out (`by` -1), dropping one whose columns all went.
function shiftSpans(rules: TableRule[][], at: number, by: 1 | -1): TableRule[][] {
  const col = at + 1;
  return rules.map((g) =>
    g.flatMap((r) => {
      if (!r.span) return [r];
      let [a, b] = r.span;
      if (by === 1) {
        if (col <= a) [a, b] = [a + 1, b + 1];
        else if (col <= b) b++;
      } else {
        if (a === col && b === col) return [];
        if (col < a) [a, b] = [a - 1, b - 1];
        else if (col <= b) b--;
      }
      return [{ ...r, span: [a, b] as [number, number] }];
    }),
  );
}

// The rules again after the rows changed: a table in one of the Lines
// menu's styles keeps it (booktabs' bottom rule stays under the last row).
const restyle = (t: TableData, style: LineStyle | null): TableData => (style ? { ...t, rules: rulesFor(style, t.rows.length) } : t);

export function addRow(view: EditorView, pos: number, row: number, side: 'above' | 'below') {
  changeTable(
    view,
    pos,
    (t) => {
      const style = lineStyleOf(t);
      const at = side === 'above' ? row : row + 1;
      const rows = [...t.rows];
      rows.splice(at, 0, { cells: t.columns.map(() => ({ content: [] })) });
      const rules = [...t.rules];
      // The rules above the row stay above it; the new row comes after them.
      rules.splice(side === 'above' ? row + 1 : at, 0, []);
      return restyle({ ...t, rows, rules }, style);
    },
    { row: side === 'above' ? row : row + 1, col: 0 },
  );
}

export function deleteRow(view: EditorView, pos: number, row: number) {
  changeTable(
    view,
    pos,
    (t) => {
      if (t.rows.length < 2) return t;
      const style = lineStyleOf(t);
      const rows = t.rows.filter((_, i) => i !== row);
      const rules = [...t.rules];
      // The rule under the last row stays; elsewhere the one under the row goes.
      rules.splice(row === t.rows.length - 1 ? row : row + 1, 1);
      return restyle({ ...t, rows, rules }, style);
    },
    { row, col: 0 },
  );
}

export function addColumn(view: EditorView, pos: number, col: number, side: 'left' | 'right') {
  const at = side === 'left' ? col : col + 1;
  changeTable(
    view,
    pos,
    (t) => {
      const n = t.columns.length;
      const style = lineStyleOf(t);
      const columns = [...t.columns];
      columns.splice(at, 0, { align: t.columns[col].align === 'p' ? 'l' : t.columns[col].align });
      // The new line between columns is the one the table already has inside.
      const inner = n > 1 ? t.seps[at === 0 ? 1 : at === n ? n - 1 : at] : '';
      const seps = [...t.seps];
      seps.splice(at === 0 ? 1 : at === n ? n : at + 1, 0, inner);
      const rows = t.rows.map((r) => {
        const cells = [...r.cells];
        cells.splice(at, 0, { content: [] });
        return { ...r, cells };
      });
      return { ...t, columns, seps: style === 'grid' ? sepsFor('grid', n + 1) : seps, rows, rules: shiftSpans(t.rules, at, 1) };
    },
    { row: tableAt(view.state)?.row ?? 0, col: at },
  );
}

export function deleteColumn(view: EditorView, pos: number, col: number) {
  changeTable(
    view,
    pos,
    (t) => {
      const n = t.columns.length;
      if (n < 2) return t;
      const seps = [...t.seps];
      seps.splice(col === 0 ? 1 : col === n - 1 ? n - 1 : col + 1, 1);
      return {
        ...t,
        columns: t.columns.filter((_, i) => i !== col),
        seps,
        rows: t.rows.map((r) => ({ ...r, cells: r.cells.filter((_, i) => i !== col) })),
        rules: shiftSpans(t.rules, col, -1),
      };
    },
    { row: tableAt(view.state)?.row ?? 0, col: Math.max(0, col - 1) },
  );
}

export function alignColumn(view: EditorView, pos: number, col: number, align: ColumnAlign) {
  changeTable(view, pos, (t) => ({ ...t, columns: t.columns.map((c, i) => (i === col ? { align } : c)) }));
}

// The Lines menu: the rules (and, for Grid, the | between columns) of a style.
export function setLines(view: EditorView, pos: number, style: LineStyle) {
  changeTable(view, pos, (t) => ({
    ...t,
    rules: rulesFor(style, t.rows.length),
    seps: style === 'grid' ? sepsFor('grid', t.columns.length) : t.seps.map((s) => s.replace(/\|/g, '')),
  }));
}

export function moveCaption(view: EditorView, pos: number, above: boolean) {
  changeTable(view, pos, (t) => {
    const frame: FramePiece[] = t.frame.filter((p) => p !== 'caption' && p !== 'label');
    const at = frame.indexOf('tabular') + (above ? 0 : 1);
    const pieces: FramePiece[] = ['caption', ...(t.label !== undefined ? (['label'] as const) : [])];
    frame.splice(at, 0, ...pieces);
    return { ...t, frame };
  });
}

// Label, placement and Full width, from the block's Settings.
export function setTableSettings(view: EditorView, id: string, change: Partial<{ label: string | null; placement: string | null; wide: boolean }>) {
  const at = tableById(view.state, id);
  if (!at) return;
  const attrs = { ...at.node.attrs, ...change };
  if (JSON.stringify(attrs) === JSON.stringify(at.node.attrs)) return;
  view.dispatch(setAttrs(view.state.tr, at.pos, attrs));
}

// ---- A new table -------------------------------------------------------------------

// Puts a new table after the block holding the cursor, or in place of an
// empty paragraph, with the cursor in its first cell.
export function insertTable(editor: Editor) {
  const { state, view } = editor;
  const sel = state.selection;
  let from: number;
  let to: number;
  if (sel.$from.depth === 0) from = to = sel instanceof NodeSelection ? sel.to : sel.from;
  else {
    const top = sel.$from.node(1);
    const start = sel.$from.before(1);
    if (top.type.name === 'paragraph' && top.content.size === 0) [from, to] = [start, start + top.nodeSize];
    else from = to = sel.$from.after(1);
  }
  const node = state.schema.nodeFromJSON(tableNodeJSON(newTable(), { id: newId(), before: 'paragraph' }));
  const tr = from === to ? state.tr.insert(from, node) : state.tr.replaceWith(from, to, node);
  placeIn(tr, from, { row: 0, col: 0 });
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

// ---- Keys in a cell ----------------------------------------------------------------

// Tab: the next cell, a new row after the last; Shift-Tab: the cell before.
export function tabInTable(view: EditorView, dir: 1 | -1): boolean {
  const t = tableAt(view.state);
  if (!t || t.row === null || t.col === null) return false;
  const grid = gridOf(t.node);
  const cols = grid.child(0).childCount;
  let row = t.row;
  let col = t.col + dir;
  if (col >= cols) [row, col] = [row + 1, 0];
  if (col < 0) [row, col] = [row - 1, cols - 1];
  if (row < 0) return true;
  if (row >= grid.childCount) {
    addRow(view, t.pos, t.row, 'below');
    return true;
  }
  const start = cellStart(t.node, t.pos, row, col)!;
  const cell = grid.child(row).child(col);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, start + cell.content.size)).scrollIntoView());
  return true;
}

// Return: the cell below; from the last row, the line after the table.
// In a caption above the grid, the first cell; below it, the line after.
export function enterInTable(view: EditorView): boolean {
  const t = tableAt(view.state);
  if (!t || (t.row === null && !t.inCaption)) return false;
  const grid = gridOf(t.node);
  const captionFirst = t.node.firstChild?.type.name === 'tableCaption';
  if (t.inCaption && captionFirst) {
    const start = cellStart(t.node, t.pos, 0, 0)!;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start)).scrollIntoView());
    return true;
  }
  if (t.row !== null && t.row + 1 < grid.childCount) {
    const start = cellStart(t.node, t.pos, t.row + 1, t.col ?? 0)!;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start + grid.child(t.row + 1).child(t.col ?? 0).content.size)).scrollIntoView());
    return true;
  }
  const after = t.pos + t.node.nodeSize;
  const next = view.state.doc.resolve(after).nodeAfter;
  const tr = view.state.tr;
  if (next?.type.name !== 'paragraph' || next.content.size > 0) tr.insert(after, view.state.schema.nodes.paragraph.create({ id: newId() }));
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  view.dispatch(tr.scrollIntoView());
  return true;
}

// Esc in a cell or the caption selects the whole table.
export function selectTable(view: EditorView): boolean {
  const t = tableAt(view.state);
  if (!t || view.state.selection instanceof NodeSelection) return false;
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, t.pos)));
  return true;
}

// Return on a selected table: the cursor into its first cell.
export function enterTable(view: EditorView, pos: number): boolean {
  const node = view.state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return false;
  const start = cellStart(node, pos, 0, 0)!;
  view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(start))).scrollIntoView());
  view.focus();
  return true;
}

// ---- Drawing the grid as the PDF prints it --------------------------------------------

// What a rule above or under a row draws: booktabs' heavy top and bottom
// rules, its lighter mid rules, LaTeX's \hline, or two of them.
function ruleLook(g: TableRule[], col: number): { line: string | null; space: boolean } {
  const full = g.filter((r) => !r.span);
  const part = g.filter((r) => r.span && col + 1 >= r.span[0] && col + 1 <= r.span[1]);
  const space = g.some((r) => r.kind === 'addlinespace');
  const lines = [...full, ...part].filter((r) => r.kind !== 'addlinespace');
  if (!lines.length) return { line: null, space };
  if (lines.length > 1) return { line: 'double', space };
  const k = lines[0].kind;
  const trim = lines[0].kind === 'cmidrule' && lines[0].trim ? lines[0].trim.replace(/\{[^}]*\}/g, '') : '';
  return { line: k === 'toprule' || k === 'bottomrule' ? 'heavy' : k === 'midrule' ? 'mid' : k === 'cmidrule' ? `cmid${trim}` : 'thin', space };
}

const SIZES = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge']);

// A table's own look: its size, \tabcolsep and \arraystretch from the lines
// before the tabular, and REVTeX's ruledtabular.
export function frameLook(frame: FramePiece[]): { size: string | null; colsep: string | null; stretch: string | null } {
  let size: string | null = null;
  let colsep: string | null = null;
  let stretch: string | null = null;
  for (const p of frame) {
    if (typeof p !== 'object') continue;
    const s = /^\\([A-Za-z]+)$/.exec(p.latex)?.[1];
    if (s && SIZES.has(s)) size = s;
    const sep = /tabcolsep\s*\}?\s*\{([^}]*)\}/.exec(p.latex);
    if (sep) colsep = sep[1].trim();
    const st = /arraystretch\s*\}?\s*\{([^}]*)\}/.exec(p.latex);
    if (st) stretch = st[1].trim();
  }
  return { size, colsep, stretch };
}

// A TeX length as CSS, in the page's em (10 pt): 4pt, 0.5cm, 1em, 0.3\linewidth.
export function cssLength(tex: string): string | null {
  const m = /^\s*(-?\d*\.?\d+)\s*(pt|bp|mm|cm|in|em|ex|pc)?\s*$/.exec(tex);
  if (m) {
    const pt = { pt: 1, bp: 1.00375, mm: 2.84528, cm: 28.4528, in: 72.27, pc: 12, em: 10, ex: 4.3 }[(m[2] ?? 'pt') as 'pt'] * Number(m[1]);
    return `${(pt / 10).toFixed(3)}em`;
  }
  const share = /^\s*(\d*\.?\d+)?\s*\\(linewidth|textwidth|columnwidth|hsize)\s*$/.exec(tex);
  if (share) return `${((share[1] === undefined ? 1 : Number(share[1])) * 100).toFixed(1)}%`;
  return null;
}

function tableDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  doc.forEach((table, pos) => {
    if (table.type.name !== 'table') return;
    const a = table.attrs;
    const rules = a.rules as TableRule[][];
    const seps = a.seps as string[];
    const columns = a.columns as TableData['columns'];
    const look = frameLook(a.frame as FramePiece[]);
    const style: string[] = [];
    if (look.colsep && cssLength(look.colsep)) style.push(`--tbl-colsep: ${cssLength(look.colsep)}`);
    if (look.stretch && Number(look.stretch) > 0) style.push(`--tbl-stretch: ${Number(look.stretch)}`);
    decos.push(
      Decoration.node(pos, pos + table.nodeSize, {
        ...(look.size && { 'data-size': look.size }),
        ...(a.ruled && { 'data-ruled': '' }),
        ...(style.length && { style: style.join('; ') }),
      }),
    );
    table.forEach((grid, gOff) => {
      if (grid.type.name !== 'tableGrid') return;
      const rows = grid.childCount;
      grid.forEach((row, rOff, r) => {
        row.forEach((cell, cOff, c) => {
          const at = pos + 1 + gOff + 1 + rOff + 1 + cOff;
          const col = columns[c] ?? { align: 'l' };
          const attrs: Record<string, string> = { 'data-a': col.align };
          const css: string[] = [];
          if (col.align === 'p' && col.width && cssLength(col.width)) css.push(`width: ${cssLength(col.width)}`, `min-width: ${cssLength(col.width)}`);
          const top = ruleLook(rules[r] ?? [], c);
          if (top.line) attrs['data-t'] = top.line;
          if (top.space) attrs['data-ts'] = '';
          if (r === rows - 1) {
            const bottom = ruleLook(rules[rows] ?? [], c);
            if (bottom.line) attrs['data-b'] = bottom.line;
          }
          const left = c === 0 ? seps[0] ?? '' : '';
          const right = seps[c + 1] ?? '';
          const bars = (s: string) => String((s.match(/\|/g) ?? []).length);
          if (left.includes('|')) attrs['data-l'] = bars(left);
          if (right.includes('|')) attrs['data-r'] = bars(right);
          if (c === 0 && left.includes('@')) attrs['data-nl'] = '';
          if (right.includes('@')) attrs['data-nr'] = '';
          if (c > 0 && (seps[c] ?? '').includes('@')) attrs['data-nl'] = '';
          if (css.length) attrs.style = css.join('; ');
          decos.push(Decoration.node(at, at + cell.nodeSize, attrs));
        });
      });
    });
  });
  return DecorationSet.create(doc, decos);
}

const looksKey = new PluginKey<DecorationSet>('tableLooks');
export const tableLooks: Plugin<DecorationSet> = new Plugin<DecorationSet>({
  key: looksKey,
  state: {
    init: (_, state) => tableDecorations(state.doc),
    apply: (tr, value) => (tr.docChanged ? tableDecorations(tr.doc) : value),
  },
  props: { decorations: (state) => looksKey.getState(state) },
});
