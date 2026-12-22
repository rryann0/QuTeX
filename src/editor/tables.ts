// Tables in the editor (docs/SPEC.md, "Table"; v0.5 step 4): finding the
// table and cell holding the cursor, the changes the block's controls make
// (rows, columns, alignment, lines, the caption's side, the settings), the
// keys in a cell, and how the grid is drawn as the PDF prints it (each
// cell's alignment and rules, as decorations).
//
// Each change rebuilds the table from its data (convert.ts) in one step of
// the document's undo and puts the cursor back in the cell it was in, or the
// one that took its place. Rows and columns are counted as the grid has them,
// so a merged cell is at its first row and column (prosemirror-tables'
// TableMap finds it).

import type { Editor } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from '@tiptap/pm/state';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';
import { CellSelection, TableMap, nextCell } from '@tiptap/pm/tables';
import { newId } from '../latex/model.ts';
import { setAttrs } from './attrs.ts';
import { UNDRAWN, alignOf, belowAt, alignedTo, withGrid, keepComments, lineStyleOf, mergeCells, newTable, putIn, rulesFor, sepsFor, setWidth, specAligned, specBars, specOf, splitCell, takeOut } from '../latex/table.ts';
import type { CellRect, CellSpan, ColumnAlign, FramePiece, GridData, LineStyle, TableData, TableRule, TableWidth } from '../latex/table.ts';
import { tableFrom, tableNodeJSON } from './convert.ts';

// ---- Where the cursor is ------------------------------------------------------

export interface TableSpot {
  node: PMNode; // the table block
  pos: number;
  row: number | null; // the cell holding the cursor, or the first of a cell selection
  col: number | null;
  rows: number; // how many it goes over, more than one when it is merged
  cols: number;
  grid: number; // which of its tabulars that cell is in, from 0
  inCaption: boolean;
  inNote: boolean;
}

const NOWHERE = { row: null, col: null, rows: 1, cols: 1, grid: 0, inCaption: false, inNote: false };

// The table holding the selection (or selected whole), and the cell.
export function tableAt(state: EditorState): TableSpot | null {
  const sel = state.selection;
  if (sel instanceof NodeSelection && sel.node.type.name === 'table') return { node: sel.node, pos: sel.from, ...NOWHERE };
  const $at = sel instanceof CellSelection ? sel.$anchorCell : sel.$from;
  for (let d = $at.depth; d > 0; d--) {
    if ($at.node(d).type.name !== 'table') continue;
    const spot: TableSpot = { node: $at.node(d), pos: $at.before(d), ...NOWHERE };
    const part = $at.depth > d ? $at.node(d + 1).type.name : null;
    if (part === 'tableCaption') spot.inCaption = true;
    else if (part === 'tableNote') spot.inNote = true;
    else if ($at.depth >= d + 2) {
      for (let k = 0; k < $at.index(d); k++) if ($at.node(d).child(k).type.name === 'tableGrid') spot.grid++;
      const cell = sel instanceof CellSelection ? sel.$anchorCell.pos : $at.depth > d + 2 ? $at.before(d + 3) : null;
      if (cell === null) return spot;
      const r = TableMap.get($at.node(d + 1)).findCell(cell - $at.start(d + 1));
      Object.assign(spot, { row: r.top, col: r.left, rows: r.bottom - r.top, cols: r.right - r.left });
    }
    return spot;
  }
  return null;
}

// The cells selected together, when there is more than one, to merge: as far
// as the merged cells among them go, so none is cut through.
export function selectedCells(state: EditorState): CellRect | null {
  const sel = state.selection;
  if (!(sel instanceof CellSelection) || sel.$anchorCell.pos === sel.$headCell.pos) return null;
  const start = sel.$anchorCell.start(-1);
  const grid = TableMap.get(sel.$anchorCell.node(-1));
  const { top, left, bottom, right } = grid.rectBetween(sel.$anchorCell.pos - start, sel.$headCell.pos - start);
  const rect = { top, left, bottom, right };
  for (let grew = true; grew; ) {
    grew = false;
    for (const cell of new Set(grid.map)) {
      const c = grid.findCell(cell);
      if (c.top >= rect.bottom || c.bottom <= rect.top || c.left >= rect.right || c.right <= rect.left) continue;
      if (c.top >= rect.top && c.bottom <= rect.bottom && c.left >= rect.left && c.right <= rect.right) continue;
      Object.assign(rect, { top: Math.min(rect.top, c.top), bottom: Math.max(rect.bottom, c.bottom), left: Math.min(rect.left, c.left), right: Math.max(rect.right, c.right) });
      grew = true;
    }
  }
  return rect;
}

export const inTableCell = (state: EditorState) => {
  const t = tableAt(state);
  return t !== null && t.row !== null && t.col !== null;
};

// Each table in `doc`, at the top or in a list's item or a theorem.
export function eachTable(doc: PMNode, f: (table: PMNode, pos: number) => void) {
  doc.descendants((node, pos) => {
    if (node.type.name === 'table') f(node, pos);
    return node.type.name !== 'table' && node.isBlock && !node.isTextblock;
  });
}

// The table block with this id and where it is.
export function tableById(state: EditorState, id: string): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  eachTable(state.doc, (node, pos) => {
    if (node.attrs.id === id) found = { node, pos };
  });
  return found;
}

// A table's grids, each with where it starts in the table.
export function gridsOf(table: PMNode): { node: PMNode; offset: number }[] {
  const out: { node: PMNode; offset: number }[] = [];
  table.forEach((node, offset) => void (node.type.name === 'tableGrid' && out.push({ node, offset })));
  return out;
}

// Where the text of the cell over (row, col) of grid `k` starts and ends in
// a table at `pos`; the nearest one, past the grid's edges.
function cellText(table: PMNode, pos: number, row: number, col: number, k = 0): { start: number; end: number } {
  const grids = gridsOf(table);
  const { node: grid, offset } = grids[Math.min(k, grids.length - 1)];
  const at = pos + 1 + offset + 1;
  const { map, width, height } = TableMap.get(grid);
  const within = (n: number, size: number) => Math.max(0, Math.min(n, size - 1));
  const cell = map[within(row, height) * width + within(col, width)];
  const start = at + cell + 1;
  return { start, end: start + grid.nodeAt(cell)!.content.size };
}

// ---- Changing a table -----------------------------------------------------------

// Replaces the table at `pos` with one made from `f` of its data, in one step
// of the undo, and puts the cursor at the end of cell (row, col) when given
// (else where it was, as near as the new table allows). `f` changes the
// tabular holding the cursor, given as the first (withGrid).
export function changeTable(view: EditorView, pos: number, f: (t: TableData) => TableData, cell?: { row: number; col: number } | 'caption') {
  const { state } = view;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== 'table') return;
  const before = tableAt(state);
  const k = before?.pos === pos ? before.grid : 0;
  const data = withGrid(f(withGrid(tableFrom(node), k)), k);
  const fresh = state.schema.nodeFromJSON(tableNodeJSON(data, { id: node.attrs.id, before: node.attrs.before }));
  const tr = state.tr.replaceWith(pos, pos + node.nodeSize, fresh);
  const want = cell ?? (before?.inCaption ? 'caption' : before?.row != null ? { row: before.row, col: before.col ?? 0 } : null);
  placeIn(tr, pos, want, k);
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

function placeIn(tr: Transaction, pos: number, want: { row: number; col: number } | 'caption' | 'note' | null, k = 0) {
  const table = tr.doc.nodeAt(pos)!;
  if (want === 'caption' || want === 'note') {
    const name = want === 'caption' ? 'tableCaption' : 'tableNote';
    table.forEach((child, offset) => {
      if (child.type.name === name) tr.setSelection(TextSelection.create(tr.doc, pos + 1 + offset + 1 + child.content.size));
    });
  } else if (want) {
    tr.setSelection(TextSelection.create(tr.doc, cellText(table, pos, want.row, want.col, k).end));
  } else tr.setSelection(NodeSelection.create(tr.doc, pos));
}

// The Note choice of the Settings: an empty note under the grids, the cursor
// in it; or none, the note taken out with its text.
export function setNote(view: EditorView, pos: number, on: boolean) {
  const table = view.state.doc.nodeAt(pos);
  if (!table || table.type.name !== 'table') return;
  let at: { offset: number; size: number } | null = null;
  table.forEach((c, offset) => void (c.type.name === 'tableNote' && (at = { offset, size: c.nodeSize })));
  const tr = view.state.tr;
  if (on && !at) {
    const last = gridsOf(table).at(-1)!;
    tr.insert(pos + 1 + last.offset + last.node.nodeSize, view.state.schema.nodes.tableNote.create());
    placeIn(tr, pos, 'note');
  } else if (!on && at) {
    const { offset, size } = at as { offset: number; size: number };
    tr.delete(pos + 1 + offset, pos + 1 + offset + size);
  } else return;
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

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
const restyle = (t: TableData, style: LineStyle | null): TableData => (style ? { ...t, rules: keepComments(rulesFor(style, t.rows.length, t.rows), t.rules) } : t);

export function addRow(view: EditorView, pos: number, row: number, side: 'above' | 'below') {
  changeTable(
    view,
    pos,
    (t) => {
      const style = lineStyleOf(t);
      const at = side === 'above' ? row : row + 1;
      const rows = putIn(t.rows, 'row', at);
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
      const rows = takeOut(t.rows, 'row', row);
      const rules = [...t.rules];
      // The rule under the last row stays; elsewhere the one under the row
      // goes. A comment there stays, with the next rules.
      const gone = row === t.rows.length - 1 ? row : row + 1;
      const [g] = rules.splice(gone, 1);
      const said = g.filter((r) => r.kind === 'comment');
      const next = gone === row ? row : gone - 1;
      if (said.length) rules[next] = gone === row ? [...said, ...rules[next]] : [...rules[next], ...said];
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
      const next = { ...t, columns, seps: style === 'grid' ? sepsFor('grid', n + 1) : seps, rows: putIn(t.rows, 'col', at), rules: shiftSpans(t.rules, at, 1) };
      return style === 'grid' ? restyle(next, style) : next;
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
        rows: takeOut(t.rows, 'col', col),
        rules: shiftSpans(t.rules, col, -1),
      };
    },
    { row: tableAt(view.state)?.row ?? 0, col: Math.max(0, col - 1) },
  );
}

// The column aligned, or a merged cell with its own alignment: the one
// holding the cursor.
export function alignColumn(view: EditorView, pos: number, col: number, align: ColumnAlign) {
  const row = tableAt(view.state)?.row;
  changeTable(view, pos, (t) => {
    const cell = row == null ? null : t.rows[row].cells[col];
    if (cell?.span?.spec === undefined) return { ...t, columns: t.columns.map((c, i) => (i === col ? alignedTo(c, align) : c)) };
    const own = { ...cell, span: { ...cell.span, spec: specAligned(cell.span.spec, align) } };
    return { ...t, rows: t.rows.map((r, i) => (i === row ? { ...r, cells: r.cells.map((c, k) => (k === col ? own : c)) } : r)) };
  });
}

// Merge cells: the ones selected together, the cursor at the end of what they
// held. Split cell: the merged one holding the cursor, into plain cells. A
// table in one of the Lines menu's styles keeps it.
export function mergeSelected(view: EditorView, pos: number) {
  const rect = selectedCells(view.state);
  if (!rect) return;
  changeTable(
    view,
    pos,
    (t) => {
      const style = lineStyleOf(t);
      return restyle(mergeCells(t, rect), style);
    },
    { row: rect.top, col: rect.left },
  );
}
export function splitAt(view: EditorView, pos: number, row: number, col: number) {
  changeTable(view, pos, (t) => {
    const style = lineStyleOf(t);
    return restyle(splitCell(t, row, col), style);
  });
}

// The Width choice of the Settings.
export function setTableWidth(view: EditorView, pos: number, width: TableWidth) {
  changeTable(view, pos, (t) => setWidth(t, width));
}

// The Lines menu: the rules (and, for Grid, the | between columns) of a style.
export function setLines(view: EditorView, pos: number, style: LineStyle) {
  changeTable(view, pos, (t) => ({
    ...t,
    rules: keepComments(rulesFor(style, t.rows.length, t.rows), t.rules),
    rows: specBars(t.rows, style === 'grid'),
    seps: style === 'grid' ? sepsFor('grid', t.columns.length) : t.seps.map((s) => s.replace(/\|/g, '')),
  }));
}

export function moveCaption(view: EditorView, pos: number, above: boolean) {
  changeTable(view, pos, (t) => {
    const frame: FramePiece[] = t.frame.filter((p) => p !== 'caption' && p !== 'label');
    const at = above ? frame.indexOf('tabular') : belowAt(frame);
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

// Tab: the next cell, the next grid's first after a grid's last, a new row
// after the last grid's last; Shift-Tab: the cell before.
// With cells selected together, Tab goes to the Merge button: the toolbar's,
// or out of the text toward Selected block's.
export function tabInTable(view: EditorView, dir: 1 | -1): boolean {
  const t = tableAt(view.state);
  if (!t || t.row === null || t.col === null) return false;
  if (dir > 0 && selectedCells(view.state)) {
    const merge = (view.nodeDOM(t.pos) as HTMLElement | null)?.querySelector<HTMLElement>('.tbl-tools .merge-btn');
    merge?.focus();
    return !!merge;
  }
  // Cell after cell as the file has them: a merged one once.
  const { map, width } = TableMap.get(gridsOf(t.node)[t.grid].node);
  const order = [...new Set(map)].sort((a, b) => a - b);
  const next = order.indexOf(map[t.row * width + t.col]) + dir;
  const grids = gridsOf(t.node);
  // Past a grid's first or last cell: the grid before's last cell, or the next one's first.
  if ((next < 0 && t.grid > 0) || (next >= order.length && t.grid < grids.length - 1)) {
    const k = t.grid + dir;
    const other = TableMap.get(grids[k].node);
    const place = dir > 0 ? 0 : other.map.indexOf(Math.max(...other.map));
    const { start, end } = cellText(t.node, t.pos, Math.floor(place / other.width), place % other.width, k);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end)).scrollIntoView());
    return true;
  }
  if (next < 0) return true;
  if (next >= order.length) {
    addRow(view, t.pos, t.row + t.rows - 1, 'below');
    return true;
  }
  const place = map.indexOf(order[next]);
  const { start, end } = cellText(t.node, t.pos, Math.floor(place / width), place % width, t.grid);
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end)).scrollIntoView());
  return true;
}

// Shift with an arrow, the cursor at the cell's edge on that side: this cell
// and the next one selected. prosemirror-tables' own key starts only from a
// paragraph in a cell, which these don't hold; from there on it goes further.
export function selectAcross(view: EditorView, axis: 'horiz' | 'vert', dir: 1 | -1): boolean {
  const { selection: sel, doc } = view.state;
  if (!(sel instanceof TextSelection) || sel.$head.parent.type.spec.tableRole !== 'cell') return false;
  if (!view.endOfTextblock(axis === 'vert' ? (dir > 0 ? 'down' : 'up') : dir > 0 ? 'right' : 'left')) return false;
  const $cell = doc.resolve(sel.$head.before());
  const $next = nextCell($cell, axis, dir);
  if (!$next) return false;
  view.dispatch(view.state.tr.setSelection(new CellSelection($cell, $next)).scrollIntoView());
  return true;
}

// Return: the cell below; from a grid's last row, the next grid's first
// cell, or the line after the table. In a caption above the grids, the first
// cell; below them or in the note, the line after.
export function enterInTable(view: EditorView): boolean {
  const t = tableAt(view.state);
  if (!t || (t.row === null && !t.inCaption && !t.inNote)) return false;
  const grids = gridsOf(t.node);
  const captionFirst = t.node.firstChild?.type.name === 'tableCaption';
  const to = (row: number, col: number, k: number, end: boolean) => {
    const at = cellText(t.node, t.pos, row, col, k);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end ? at.end : at.start)).scrollIntoView());
    return true;
  };
  if (t.inCaption && captionFirst) return to(0, 0, 0, false);
  if (t.row !== null && t.row + t.rows < grids[t.grid].node.childCount) return to(t.row + t.rows, t.col ?? 0, t.grid, true);
  if (t.row !== null && t.grid < grids.length - 1) return to(0, 0, t.grid + 1, false);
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
  const { start } = cellText(node, pos, 0, 0);
  view.dispatch(view.state.tr.setSelection(Selection.near(view.state.doc.resolve(start))).scrollIntoView());
  view.focus();
  return true;
}

// ---- Drawing the grid as the PDF prints it --------------------------------------------

// What a rule above or under a row draws: booktabs' heavy top and bottom
// rules, its lighter mid rules, LaTeX's \hline, or two of them.
function ruleLook(g: TableRule[], col: number, cols: number): { line: string | null; space: boolean } {
  const full = g.filter((r) => !r.span);
  const part = g.filter((r) => r.span && col + cols >= r.span[0] && col + 1 <= r.span[1]);
  const space = g.some((r) => r.kind === 'addlinespace');
  const lines = [...full, ...part].filter((r) => !UNDRAWN.includes(r.kind));
  if (!lines.length) return { line: null, space };
  if (lines.length > 1) return { line: 'double', space };
  const k = lines[0].kind;
  const trim = lines[0].kind === 'cmidrule' && lines[0].trim ? lines[0].trim.replace(/\{[^}]*\}/g, '') : '';
  return { line: k === 'toprule' || k === 'bottomrule' ? 'heavy' : k === 'midrule' ? 'mid' : k === 'cmidrule' ? `cmid${trim}` : 'thin', space };
}

const SIZES = new Set(['tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge']);

// A table's own look: its size, \tabcolsep and \arraystretch from the lines
// before its first tabular, and the colour \arrayrulecolor gives its rules.
// The lines after it set the note (noteLook).
export function frameLook(frame: FramePiece[]): { size: string | null; colsep: string | null; stretch: string | null; rule: string | null } {
  let size: string | null = null;
  let colsep: string | null = null;
  let stretch: string | null = null;
  let rule: string | null = null;
  const first = frame.indexOf('tabular');
  for (const p of first === -1 ? frame : frame.slice(0, first)) {
    if (typeof p !== 'object') continue;
    const s = /^\\([A-Za-z]+)$/.exec(p.latex)?.[1];
    if (s && SIZES.has(s)) size = s;
    const sep = /tabcolsep\s*\}?\s*\{([^}]*)\}/.exec(p.latex);
    if (sep) colsep = sep[1].trim();
    const st = /arraystretch\s*\}?\s*\{([^}]*)\}/.exec(p.latex);
    if (st) stretch = st[1].trim();
    const color = /^\\arrayrulecolor\s*(?:\[([^\]]*)\]\s*)?\{([^}]*)\}/.exec(p.latex);
    if (color) rule = cssColor(color[2], color[1]);
  }
  return { size, colsep, stretch, rule };
}

// The note's size and side: the lines between the last tabular and it, and
// the table's \centering.
function noteLook(frame: FramePiece[]): { size: string | null; align: 'l' | 'c' | 'r' } {
  let size: string | null = null;
  let align: 'l' | 'c' | 'r' = frame.includes('centering') ? 'c' : 'l';
  for (const p of frame.slice(frame.lastIndexOf('tabular') + 1, frame.indexOf('note'))) {
    if (typeof p !== 'object') continue;
    const s = /^\\([A-Za-z]+)$/.exec(p.latex)?.[1];
    if (s && SIZES.has(s)) size = s;
    if (s === 'raggedright') align = 'l';
    else if (s === 'raggedleft') align = 'r';
    else if (s === 'centering') align = 'c';
  }
  return { size, align };
}

// xcolor's colours as CSS: a named one, one mixed with white or another
// (black!60, red!50!blue), or one given in a model ([gray]{0.5},
// [rgb]{1,0,0}, [RGB]{255,0,0}, [HTML]{FF0000}). null for any other.
const NAMED: Record<string, [number, number, number]> = {
  black: [0, 0, 0], white: [1, 1, 1], red: [1, 0, 0], green: [0, 1, 0], blue: [0, 0, 1], cyan: [0, 1, 1], magenta: [1, 0, 1], yellow: [1, 1, 0],
  gray: [0.5, 0.5, 0.5], darkgray: [0.25, 0.25, 0.25], lightgray: [0.75, 0.75, 0.75], brown: [0.75, 0.5, 0.25], lime: [0.75, 1, 0], olive: [0.5, 0.5, 0],
  orange: [1, 0.5, 0], pink: [1, 0.75, 0.75], purple: [0.75, 0, 0.25], teal: [0, 0.5, 0.5], violet: [0.5, 0, 0.5],
};
export function cssColor(spec: string, model?: string): string | null {
  const rgb = ((): [number, number, number] | null => {
    const n = spec.split(',').map((x) => Number(x.trim()));
    if (model === 'gray') return Number.isFinite(n[0]) ? [n[0], n[0], n[0]] : null;
    if (model === 'rgb') return n.length === 3 && n.every(Number.isFinite) ? [n[0], n[1], n[2]] : null;
    if (model === 'RGB') return n.length === 3 && n.every(Number.isFinite) ? [n[0] / 255, n[1] / 255, n[2] / 255] : null;
    if (model === 'HTML') return /^[0-9A-Fa-f]{6}$/.test(spec.trim()) ? [0, 2, 4].map((k) => parseInt(spec.trim().slice(k, k + 2), 16) / 255) as [number, number, number] : null;
    if (model) return null;
    // name!p!name!p…: each step mixes p percent of what came before with the next name (white at the end).
    const parts = spec.split('!').map((x) => x.trim());
    let c = NAMED[parts[0]];
    for (let k = 1; c && k < parts.length; k += 2) {
      const p = Number(parts[k]) / 100;
      const other = NAMED[parts[k + 1] ?? 'white'];
      if (!other || !(p >= 0 && p <= 1)) return null;
      c = c.map((v, x) => p * v + (1 - p) * other[x]) as [number, number, number];
    }
    return c ?? null;
  })();
  return rgb && rgb.every((v) => v >= 0 && v <= 1) ? `rgb(${rgb.map((v) => Math.round(v * 255)).join(' ')})` : null;
}

// A TeX length as CSS, in the page's em (10 pt): 4pt, 0.5cm, 1em, 0.3\linewidth.
export function cssLength(tex: string): string | null {
  // Pandoc's: (\columnwidth - 12\tabcolsep) * \real{0.1429}.
  const real = /^\s*\(\s*\\(?:line|text|column)width\s*-[^()]*\)\s*\*\s*\\real\{([\d.]+)\}\s*$/.exec(tex);
  if (real) return `${(Number(real[1]) * 100).toFixed(1)}%`;
  const m = /^\s*(-?\d*\.?\d+)\s*(pt|bp|mm|cm|in|em|ex|pc)?\s*$/.exec(tex);
  if (m) {
    const pt = { pt: 1, bp: 1.00375, mm: 2.84528, cm: 28.4528, in: 72.27, pc: 12, em: 10, ex: 4.3 }[(m[2] ?? 'pt') as 'pt'] * Number(m[1]);
    return `${(pt / 10).toFixed(3)}em`;
  }
  const share = /^\s*(\d*\.?\d+)?\s*\\(linewidth|textwidth|columnwidth|hsize)\s*$/.exec(tex);
  if (share) return `${((share[1] === undefined ? 1 : Number(share[1])) * 100).toFixed(1)}%`;
  return null;
}

// How a box around the tabular scales it: by a factor, or to a width
// (adjustbox's max width: down to it only). The paper's own box (\fitwidth{)
// leaves it at its size.
export function boxScale(open: string): number | { width: string; max: boolean } {
  const by = /^\\scalebox\s*\{\s*([\d.]+)/.exec(open) ?? /\bscale=([\d.]+)/.exec(open);
  if (by) return Number(by[1]) || 1;
  const to = /^\\resizebox\*?\s*\{([^{}]*)\}/.exec(open) ?? /\b(?:max )?(?:totalwidth|width)=\{?([^,{}]*)/.exec(open);
  const width = to && cssLength(to[1]);
  return width ? { width, max: to[0].startsWith('max ') } : 1;
}

// The parts of each of a table's grids: the table's for its first, the
// grid's own for the others.
export const gridParts = (table: PMNode): GridParts[] => gridsOf(table).map(({ node }, k) => (k ? node.attrs.grid : table.attrs) as GridParts);
type GridParts = Omit<GridData, 'rows'>;

function tableDecorations(doc: PMNode): DecorationSet {
  const decos: Decoration[] = [];
  eachTable(doc, (table, pos) => {
    const a = table.attrs;
    const look = frameLook(a.frame as FramePiece[]);
    const style: string[] = [];
    if (look.colsep && cssLength(look.colsep)) style.push(`--tbl-colsep: ${cssLength(look.colsep)}`);
    if (look.stretch && Number(look.stretch) > 0) style.push(`--tbl-stretch: ${Number(look.stretch)}`);
    if (look.rule) style.push(`--tbl-rule: ${look.rule}`);
    decos.push(
      Decoration.node(pos, pos + table.nodeSize, {
        ...(look.size && { 'data-size': look.size }),
        ...(style.length && { style: style.join('; ') }),
      }),
    );
    const parts = gridParts(table);
    let k = 0;
    table.forEach((grid, gOff) => {
      if (grid.type.name === 'tableNote') {
        const note = noteLook(a.frame as FramePiece[]);
        decos.push(Decoration.node(pos + 1 + gOff, pos + 1 + gOff + grid.nodeSize, { 'data-a': note.align, ...(note.size && { 'data-size': note.size }) }));
      }
      if (grid.type.name !== 'tableGrid') return;
      const { rules, seps, columns, env, ruled } = parts[k++];
      // A tabular* is as wide as it says only with stretch between its columns.
      const set = env && (env.name === 'tabularx' || seps.some((s) => s.includes('\\extracolsep'))) ? cssLength(env.width) : null;
      decos.push(
        Decoration.node(pos + 1 + gOff, pos + 1 + gOff + grid.nodeSize, {
          ...(ruled && { 'data-ruled': '' }),
          ...(set && { 'data-set': '', style: `--tbl-width: ${set}` }),
        }),
      );
      // tabularx shares the room its other columns leave among its X columns.
      const fills = columns.filter((c) => c.type === 'X').length;
      const rows = grid.childCount;
      const map = TableMap.get(grid);
      grid.forEach((row, rOff, r) => {
        row.forEach((cell, cOff) => {
          const at = pos + 1 + gOff + 1 + rOff + 1 + cOff;
          const { left: c, right: to } = map.findCell(rOff + 1 + cOff);
          const span = cell.attrs.span as CellSpan | null;
          const own = span?.spec === undefined ? null : specOf(span.spec);
          const col = own?.column ?? columns[c] ?? { align: 'l' };
          const attrs: Record<string, string> = { 'data-a': alignOf(col) };
          if (col.align === 'p') attrs['data-wrap'] = '';
          // A cell merged down rows is in their middle; so are m{}'s lines, and
          // b{}'s last is beside the others' first.
          const sits = cell.attrs.rowspan > 1 ? (/^[tb]/.exec(span?.vpos ?? '')?.[0] ?? 'm') : col.type;
          if (sits === 'm' || sits === 'b') attrs['data-v'] = sits;
          const css: string[] = [];
          if (col.type === 'X') css.push(`width: ${(100 / fills).toFixed(1)}%`);
          else if (col.align === 'p' && col.width) {
            // A share of the column's width (cqw: styles.css makes the block
            // the measure) is scaled with the rest by a box.
            const width = cssLength(col.width)?.replace(/^(.*)%$/, 'calc($1cqw * var(--tbl-scale, 1))');
            if (width) css.push(`width: ${width}`, `min-width: ${width}`);
          }
          if (/\\bfseries/.test(col.pre ?? '')) css.push('font-weight: bold');
          if (/\\itshape/.test(col.pre ?? '')) css.push('font-style: italic');
          const top = ruleLook(rules[r] ?? [], c, to - c);
          if (top.line) attrs['data-t'] = top.line;
          if (top.space) attrs['data-ts'] = '';
          if (r + cell.attrs.rowspan === rows) {
            const bottom = ruleLook(rules[rows] ?? [], c, to - c);
            if (bottom.line) attrs['data-b'] = bottom.line;
          }
          const left = own?.left ?? (c === 0 ? seps[0] ?? '' : '');
          const right = own?.right ?? seps[to] ?? '';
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
