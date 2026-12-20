// Three panes' Selected block for a table (docs/SPEC.md, "Table"): the
// controls Page has on the block (TableFields.tsx), then the LaTeX it writes.

import type { Editor } from '@tiptap/core';
import { Table } from 'lucide-react';
import { AlignButtons, LinesButton, MergeButton, RowColumnButtons, RowsFile, TableSettings, columnName, useTableState } from './TableFields.tsx';
import { CodeBox } from './CodeBox.tsx';

export function TableInspector(props: { editor: Editor; id: string; number: string; latex: string }) {
  const { editor } = props;
  const t = useTableState(editor, props.id);
  if (!t) return null;
  const where = t.row === null || t.col === null ? 'Put the cursor in a cell to change its row or column.' : `Row ${t.row + 1}, column ${columnName(t.col)}`;
  return (
    <section className="inspector" aria-label="Selected block">
      <div className="insp-h">
        <Table size={16} aria-hidden />
        <span className="pane-title" data-kind="Table">
          Table
        </span>
        {props.number && <span className="muted">Table {props.number}</span>}
      </div>
      <p className="muted insp-where">{where}</p>
      <RowsFile t={t} />
      <div className="insp-actions tbl-actions">
        <RowColumnButtons editor={editor} t={t} />
        <MergeButton editor={editor} t={t} />
        <AlignButtons editor={editor} t={t} />
        <LinesButton editor={editor} t={t} />
      </div>
      <TableSettings editor={editor} t={t} />
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={props.latex} label="LaTeX the table writes" />
      </div>
    </section>
  );
}
