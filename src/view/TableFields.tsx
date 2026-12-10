// A table block's controls (docs/SPEC.md, "Table"; v0.5 step 4), on the
// block in Page and in Three panes' Selected block: Row and Column, each a
// menu (put one in either side, or take this one out), the column's
// alignment, Lines (booktabs, lines, a grid or none), the caption's side, and
// the label, placement and Full width a figure has. They act on the cell
// holding the cursor; with the table selected whole, on its last row and
// column.

import { useCallback, useContext, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { AlignCenter, AlignLeft, AlignRight, BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart, ChevronDown, TableColumnsSplit, TableRowsSplit, Trash2 } from 'lucide-react';
import { lineStyleOf } from '../latex/table.ts';
import type { ColumnAlign, LineStyle, TableColumn, TableRule } from '../latex/table.ts';
import { addColumn, addRow, alignColumn, deleteColumn, deleteRow, moveCaption, setLines, tableAt, tableById } from '../editor/tables.ts';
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
  rows: number;
  cols: number;
  align: TableColumn['align'] | null;
  width: string | null; // a p{} column's
  lines: LineStyle | null;
  above: boolean;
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
      const columns = a.columns as TableColumn[];
      const col = mine?.col ?? null;
      return {
        id,
        pos: at.pos,
        row: mine?.row ?? null,
        col,
        rows: (a.rules as TableRule[][]).length - 1,
        cols: columns.length,
        align: col === null ? null : (columns[col]?.align ?? null),
        width: col === null ? null : (columns[col]?.width ?? null),
        lines: lineStyleOf({ rules: a.rules as TableRule[][], seps: a.seps as string[] }),
        above: at.node.firstChild?.type.name === 'tableCaption',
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
    { label: 'Insert row below', kind: 'table', icon: <BetweenHorizontalEnd size={15} />, pick: () => addRow(v, t.pos, row, 'below') },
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
    { label: 'Insert column right', kind: 'table', icon: <BetweenVerticalEnd size={15} />, pick: () => addColumn(v, t.pos, col, 'right') },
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

// The cursor's column: left, center or right. A paragraph column (p{5cm})
// shows none of them picked; picking one makes it a plain column.
export function AlignButtons({ editor, t }: { editor: Editor; t: TableState }) {
  const off = t.col === null;
  const name = off ? '' : ` column ${columnName(t.col!)}`;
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
          title={off ? 'Put the cursor in a column to align it' : t.align === 'p' ? `${a.label}: a column as wide as its widest cell, not a paragraph ${t.width ?? ''} wide` : `${a.label}${name}`}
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

// The settings: label and placement, Full width in two columns, the caption's side.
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
    </>
  );
}
