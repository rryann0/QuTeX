// A table block's controls (docs/SPEC.md, "Table"; v0.5 step 4), on the
// block in Page and in Three panes' Selected block: Row and Column, each a
// menu (put one in either side, or take this one out), the column's
// alignment, Merge cells (Split cell in a merged one), Lines (booktabs, lines,
// a grid or none), the table's width, the caption's side, a note under it, and
// the label, placement and Full width a figure has. They act on the cell
// holding the cursor, in the tabular it is in; with the table selected whole,
// on its first tabular's last row and column.

import { useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { AlignCenter, AlignLeft, AlignRight, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, ChevronDown, TableCellsMerge, TableCellsSplit, TableColumnsSplit, TableRowsSplit, Trash2 } from 'lucide-react';
import { alignOf, lineStyleOf, specOf, widthOf, withGrid } from '../latex/table.ts';
import type { ColumnAlign, LineStyle, TableColumn, TableWidth } from '../latex/table.ts';
import { tableFrom } from '../editor/convert.ts';
import { addColumn, addRow, alignColumn, deleteColumn, deleteRow, mergeSelected, moveCaption, selectedCells, setLines, setNote, setTableWidth, splitAt, tableAt, tableById } from '../editor/tables.ts';
import { CircuitContext } from '../editor/views/circuitContext.ts';
import { LabelField, PlacementField, WideField } from './CircuitFields.tsx';
import type { FigureAttrs } from './CircuitFields.tsx';
import { Menu, useDismiss } from './InsertMenus.tsx';
import type { Item } from './InsertMenus.tsx';

const keep = (e: React.MouseEvent) => e.preventDefault();

// Where the table is and what the controls show: the cell holding the
// cursor (null with the table selected whole), its column's alignment, the
// rules' style (null when they are the file's own), the caption's side.
export interface TableState {
  id: string;
  pos: number;
  row: number | null;
  col: number | null;
  over: { rows: number; cols: number }; // how many that cell goes over, when it is merged
  merge: boolean; // more than one cell is selected
  rows: number;
  cols: number;
  align: TableColumn['align'] | null;
  own: boolean; // that cell has its own alignment (\multicolumn), not its column's
  lines: LineStyle | null;
  width: TableWidth | null;
  ruled: boolean; // REVTeX's ruledtabular, as wide as the column
  file: string | null; // the file its rows are in
  above: boolean;
  note: boolean; // it has a note under it
  attrs: FigureAttrs;
}

export function useTableState(editor: Editor, id: string): TableState | null {
  return useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = tableById(e.state, id);
      if (!at) return null;
      const here = tableAt(e.state);
      const mine = here && here.pos === at.pos ? here : null;
      const a = at.node.attrs;
      const grid = mine?.grid ?? 0;
      const data = withGrid(tableFrom(at.node), grid);
      const col = mine?.col ?? null;
      const spec = mine?.row == null || col === null ? undefined : data.rows[mine.row].cells[col]?.span?.spec;
      const column = col === null ? undefined : ((spec !== undefined && specOf(spec)?.column) || data.columns[col]);
      return {
        id,
        pos: at.pos,
        row: mine?.row ?? null,
        col,
        over: { rows: mine?.rows ?? 1, cols: mine?.cols ?? 1 },
        merge: mine !== null && selectedCells(e.state) !== null,
        rows: data.rows.length,
        cols: data.columns.length,
        align: column ? alignOf(column) : null,
        own: spec !== undefined,
        lines: lineStyleOf(data),
        width: widthOf(data),
        ruled: data.ruled,
        file: grid ? null : (data.file?.path ?? null),
        above: at.node.firstChild?.type.name === 'tableCaption',
        note: at.node.content.content.some((c) => c.type.name === 'tableNote'),
        attrs: { id, label: a.label as string | null, placement: a.placement as string | null, wide: a.wide as boolean },
      };
    },
    equalityFn: (x, y) => JSON.stringify(x) === JSON.stringify(y),
  });
}

// A button with a menu under it (↓ opens it, Esc closes it).
export function MenuButton(props: { label: string; title: string; icon: ReactNode; text: string; items: Item[]; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback((back: boolean) => {
    setOpen(false);
    if (back) button.current?.focus();
  }, []);
  useDismiss(open, box, close);
  return (
    <div className="menu-box" ref={box}>
      <button
        ref={button}
        type="button"
        tabIndex={0}
        className={props.className ?? 'text-btn'}
        aria-label={props.label}
        aria-haspopup="menu"
        aria-expanded={open}
        title={props.title}
        disabled={props.disabled}
        onMouseDown={keep}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {props.icon}
        {props.text && <span className="lbl">{props.text}</span>}
        <ChevronDown size={13} aria-hidden className="menu-more" />
      </button>
      {open && <Menu label={props.label} items={props.items} onClose={close} />}
    </div>
  );
}

// The row a change acts on: the cursor's, else the last.
const rowOf = (t: TableState) => t.row ?? t.rows - 1;
const colOf = (t: TableState) => t.col ?? t.cols - 1;

function rowItems(editor: Editor, t: TableState): Item[] {
  const v = editor.view;
  const row = rowOf(t);
  return [
    { label: 'Insert row above', kind: 'table', icon: <BetweenHorizontalStart size={15} />, pick: () => addRow(v, t.pos, row, 'above') },
    { label: 'Insert row below', kind: 'table', icon: <BetweenHorizontalEnd size={15} />, pick: () => addRow(v, t.pos, row + t.over.rows - 1, 'below') },
    { label: `Delete row ${row + 1}`, kind: 'table', icon: <Trash2 size={15} />, pick: () => deleteRow(v, t.pos, row), disabled: t.rows < 2 },
  ];
}

// Columns go by letter, as in a spreadsheet: A, B, C.
export const columnName = (col: number) => String.fromCharCode(65 + (col % 26)) + (col >= 26 ? String(Math.floor(col / 26)) : '');

function columnItems(editor: Editor, t: TableState): Item[] {
  const v = editor.view;
  const col = colOf(t);
  return [
    { label: 'Insert column left', kind: 'table', icon: <BetweenVerticalStart size={15} />, pick: () => addColumn(v, t.pos, col, 'left') },
    { label: 'Insert column right', kind: 'table', icon: <BetweenVerticalEnd size={15} />, pick: () => addColumn(v, t.pos, col + t.over.cols - 1, 'right') },
    { label: `Delete column ${columnName(col)}`, kind: 'table', icon: <Trash2 size={15} />, pick: () => deleteColumn(v, t.pos, col), disabled: t.cols < 2 },
  ];
}

export function RowColumnButtons({ editor, t, text = true }: { editor: Editor; t: TableState; text?: boolean }) {
  return (
    <>
      <MenuButton label="Row" title="Insert a row above or below, or delete this one" icon={<TableRowsSplit size={15} aria-hidden />} text={text ? 'Row' : ''} items={rowItems(editor, t)} />
      <MenuButton
        label="Column"
        title="Insert a column left or right, or delete this one"
        icon={<TableColumnsSplit size={15} aria-hidden />}
        text={text ? 'Column' : ''}
        items={columnItems(editor, t)}
      />
    </>
  );
}

const ALIGNS: { value: ColumnAlign; label: string; icon: ReactNode }[] = [
  { value: 'l', label: 'Left', icon: <AlignLeft size={15} aria-hidden /> },
  { value: 'c', label: 'Center', icon: <AlignCenter size={15} aria-hidden /> },
  { value: 'r', label: 'Right', icon: <AlignRight size={15} aria-hidden /> },
];

// The cursor's column, or its cell when it has its own alignment: left,
// center or right. A paragraph column (p{5cm}) that declares none shows none
// of them picked; picking one sets its lines that way, as wide as it was.
export function AlignButtons({ editor, t }: { editor: Editor; t: TableState }) {
  const off = t.col === null;
  const name = off ? '' : t.own ? ' this cell' : ` column ${columnName(t.col!)}`;
  return (
    <span className="seg-pick icons" role="radiogroup" aria-label={`Alignment of${name || ' the column'}`}>
      {ALIGNS.map((a) => (
        <button
          key={a.value}
          type="button"
          tabIndex={0}
          role="radio"
          aria-checked={t.align === a.value}
          aria-label={a.label}
          title={off ? 'Put the cursor in a column to align it' : `${a.label}${name}`}
          disabled={off}
          onMouseDown={keep}
          onClick={() => t.col !== null && alignColumn(editor.view, t.pos, t.col, a.value)}
        >
          {a.icon}
        </button>
      ))}
    </span>
  );
}

// Merge cells, with more than one selected; Split cell, in a merged one.
export function MergeButton({ editor, t, text = true }: { editor: Editor; t: TableState; text?: boolean }) {
  const split = !t.merge && t.over.rows * t.over.cols > 1;
  const label = split ? 'Split cell' : 'Merge cells';
  return (
    <button
      type="button"
      tabIndex={0}
      className="text-btn merge-btn"
      aria-label={label}
      title={split ? 'Split this cell into the ones it goes over' : t.merge ? 'Make one cell of the selected ones' : 'Select two or more cells, by a drag or ⇧ with the arrow keys, then merge them into one'}
      disabled={!split && !t.merge}
      onMouseDown={keep}
      onClick={() => (split ? splitAt(editor.view, t.pos, t.row!, t.col!) : mergeSelected(editor.view, t.pos))}
    >
      {split ? <TableCellsSplit size={15} aria-hidden /> : <TableCellsMerge size={15} aria-hidden />}
      {text && <span className="lbl">{split ? 'Split' : 'Merge'}</span>}
    </button>
  );
}

const LINES: { value: LineStyle; label: string; title: string }[] = [
  { value: 'booktabs', label: 'Booktabs', title: 'Heavier rules at the top and foot, a light one under the header (the booktabs package)' },
  { value: 'lines', label: 'Lines', title: 'A rule at the top, under the header and at the foot' },
  { value: 'grid', label: 'Grid', title: 'A rule between every row and every column' },
  { value: 'none', label: 'No lines', title: 'No rules' },
];

export function LinesButton({ editor, t }: { editor: Editor; t: TableState }) {
  const now = LINES.find((l) => l.value === t.lines);
  const items: Item[] = LINES.map((l) => ({ label: l.label, kind: 'table', icon: null, checked: t.lines === l.value, pick: () => setLines(editor.view, t.pos, l.value) }));
  return (
    <MenuButton
      label="Lines"
      title={now ? `Lines: ${now.label.toLowerCase()}` : 'Lines: as in the file. Pick a style to change them all'}
      icon={null}
      text={now ? `Lines: ${now.label}` : 'Lines: own'}
      items={items}
    />
  );
}

export function CaptionSide({ editor, t }: { editor: Editor; t: TableState }) {
  return (
    <div className="field">
      <span id={`cap-${t.id}`}>Caption</span>
      <span className="seg-pick" role="radiogroup" aria-labelledby={`cap-${t.id}`}>
        {[true, false].map((above) => (
          <button
            key={String(above)}
            type="button"
            tabIndex={0}
            role="radio"
            aria-checked={t.above === above}
            onMouseDown={keep}
            onClick={() => t.above !== above && moveCaption(editor.view, t.pos, above)}
          >
            {above ? 'Above' : 'Below'}
          </button>
        ))}
      </span>
    </div>
  );
}

// A note under the table: none, or a paragraph under its grids
// (\par\smallskip\footnotesize\raggedright before it).
export function NoteField({ editor, t }: { editor: Editor; t: TableState }) {
  return (
    <div className="field">
      <span id={`note-${t.id}`}>Note</span>
      <span className="seg-pick" role="radiogroup" aria-labelledby={`note-${t.id}`}>
        {[false, true].map((on) => (
          <button
            key={String(on)}
            type="button"
            tabIndex={0}
            role="radio"
            aria-checked={t.note === on}
            title={on ? 'A small paragraph under the table, as papers give a table’s notes' : 'No note. Its text goes too'}
            onMouseDown={keep}
            onClick={() => t.note !== on && setNote(editor.view, t.pos, on)}
          >
            {on ? 'Under it' : 'None'}
          </button>
        ))}
      </span>
    </div>
  );
}

const WIDTHS: { value: TableWidth; label: string; title: string }[] = [
  { value: 'cells', label: 'Its cells', title: 'As wide as its cells make it' },
  { value: 'spread', label: 'Spread', title: 'As wide as the column, the room shared between its columns (tabular*)' },
  { value: 'scaled', label: 'Scaled', title: 'As wide as the column, its text made smaller or larger to fit (\\resizebox)' },
];

// The table's width. None is picked for one the file sets some other way.
export function WidthField({ editor, t }: { editor: Editor; t: TableState }) {
  return (
    <div className="field">
      <span id={`width-${t.id}`}>Width</span>
      <span className="seg-pick" role="radiogroup" aria-labelledby={`width-${t.id}`} title={t.width ? undefined : 'Set in the file some other way. Pick one to change it'}>
        {WIDTHS.map((w) => (
          <button
            key={w.value}
            type="button"
            tabIndex={0}
            role="radio"
            aria-checked={t.width === w.value}
            title={w.title}
            onMouseDown={keep}
            onClick={() => t.width !== w.value && setTableWidth(editor.view, t.pos, w.value)}
          >
            {w.label}
          </button>
        ))}
      </span>
    </div>
  );
}

// The file the table's rows are in, when the document brings them in with \input.
export const RowsFile = ({ t }: { t: TableState }) =>
  t.file === null ? null : (
    <p className="muted tbl-file">
      Its rows are in <code>{t.file}</code>. A change here is saved there.
    </p>
  );

// The settings: label and placement, Full width in two columns, the caption's
// side and the table's width.
export function TableSettings({ editor, t }: { editor: Editor; t: TableState }) {
  const ctx = useContext(CircuitContext);
  return (
    <>
      <div className="field-row">
        <LabelField key={`l-${t.id}`} editor={editor} attrs={t.attrs} />
        <PlacementField editor={editor} attrs={t.attrs} />
      </div>
      {(ctx?.twoColumn || t.attrs.wide) && <WideField editor={editor} attrs={t.attrs} />}
      <CaptionSide editor={editor} t={t} />
      <NoteField editor={editor} t={t} />
      {!t.ruled && <WidthField editor={editor} t={t} />}
    </>
  );
}
