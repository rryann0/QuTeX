// A table block (docs/SPEC.md, "Table"; v0.5 step 4): its caption, with
// "Table 1:" before it as the class prints it, above or below the grid as in
// the file, and the grid, each cell typed in like a paragraph, drawn with the
// file's alignment and rules (tables.ts). With the cursor in it in Page, it
// has a toolbar, as a figure has (round 1's look A, his pick of 2026-12-09):
// Row ▾, Column ▾, Merge (or Split), the column's alignment, Lines ▾ and
// Settings. In Three panes they are in the right pane.

import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { NodeViewContent, NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { CircuitContext } from './circuitContext.ts';
import { keepFocusInView } from './blockView.ts';
import type { TableData } from '../../latex/table.ts';
import { boxScale } from '../tables.ts';
import { AlignButtons, LinesButton, MergeButton, RowColumnButtons, RowsFile, TableSettings, useTableState } from '../../view/TableFields.tsx';

const keep = (e: React.MouseEvent) => e.preventDefault();

export function TableView(props: ReactNodeViewProps) {
  const { node, editor, decorations } = props;
  const ctx = useContext(CircuitContext);
  const current = decorations.some((x) => x.spec?.current);
  const tools = current && ctx?.layout === 'page';
  const wrapper = useRef<HTMLDivElement>(null);
  const box = (node.attrs.box as TableData['box'] | null)?.open ?? '';
  useLayoutEffect(() => scaled(wrapper.current!, box), [box]);
  return (
    <NodeViewWrapper ref={wrapper} className="b-table-view" data-tools={tools || undefined}>
      {tools && <Tools editor={editor} id={node.attrs.id as string} />}
      <NodeViewContent className="tbl-body" />
    </NodeViewWrapper>
  );
}

// Keeps the type of a table in a box (\resizebox) at the size that makes it as
// wide as the box says, measured at its own size each time either changes.
function scaled(view: HTMLElement, box: string) {
  const to = boxScale(box);
  const set = (n: number) => view.style.setProperty('--tbl-scale', String(n));
  if (typeof to !== 'object') return void set(to);
  const table = view.querySelector<HTMLElement>('table.tbl')!;
  const fit = () => {
    set(1);
    const em = parseFloat(getComputedStyle(table).fontSize);
    const want = to.width.endsWith('%') ? (view.clientWidth * parseFloat(to.width)) / 100 : parseFloat(to.width) * em;
    const by = want / table.offsetWidth;
    if (by > 0 && Number.isFinite(by)) set(to.max ? Math.min(1, by) : by);
  };
  const watch = new ResizeObserver(fit);
  watch.observe(view);
  watch.observe(table);
  return () => watch.disconnect();
}

function Tools({ editor, id }: { editor: Editor; id: string }) {
  const t = useTableState(editor, id);
  const [settings, setSettings] = useState(false);
  if (!t) return null;
  return (
    <div className="circuit-tools tbl-tools" contentEditable={false} onFocus={keepFocusInView}>
      <div className="block-toolbar" role="toolbar" aria-label="Table block">
        <RowColumnButtons editor={editor} t={t} />
        <MergeButton editor={editor} t={t} text={false} />
        <span className="sep" />
        <AlignButtons editor={editor} t={t} />
        <span className="sep break" />
        <LinesButton editor={editor} t={t} />
        <span className="sep" />
        <button
          type="button"
          tabIndex={0}
          aria-expanded={settings}
          title="Label, placement, the caption's side, width"
          onMouseDown={keep}
          onClick={() => setSettings(!settings)}
        >
          <SlidersHorizontal size={14} aria-hidden /> Settings <ChevronDown size={13} aria-hidden />
        </button>
      </div>
      <RowsFile t={t} />
      {settings && (
        <div className="circuit-settings" role="group" aria-label="Table settings">
          <TableSettings editor={editor} t={t} />
        </div>
      )}
    </div>
  );
}
