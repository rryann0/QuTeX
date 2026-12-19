// The block menu (his ask and pick, 2026-12-17): macOS's own menu, as on
// Home's Recent rows (RecentMenu.tsx), from a right-click on a block or the
// ⋯ button on the selected block's tag in the left margin.

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { Ellipsis } from 'lucide-react';
import { currentKey, currentTopPos } from '../editor/plugins.ts';
import { besideUnit, deleteBlock, duplicateBlock, moveBlock } from '../editor/blockMenu.ts';
import { unitAt } from '../editor/files.ts';
import type { RowAction, ShowMenu } from './RecentMenu.tsx';
import { useRelayout } from './useRelayout.ts';

// The menu's items for block `pos`; `latexOf` gives a block's LaTeX.
export function blockActions(editor: Editor, pos: number, latexOf: (id: string) => string | null, copy: (text: string) => void): RowAction[] {
  const { doc } = editor.state;
  const index = doc.resolve(pos).index(0);
  // A file's edge stands for the whole file, by the line that brings it in.
  const file = doc.child(index).type.name === 'file';
  const id = doc.child(unitAt(doc, index)[0]).attrs.id as string | undefined;
  const view = editor.view;
  const out: RowAction[] = file
    ? [{ label: 'Take File Out of Document', pick: () => deleteBlock(view, pos) }]
    : [
        { label: 'Delete Block', pick: () => deleteBlock(view, pos) },
        { label: 'Duplicate', pick: () => duplicateBlock(view, pos) },
      ];
  const up = besideUnit(doc, index, -1) !== null;
  if (up) out.push({ label: 'Move Up', pick: () => moveBlock(view, pos, -1), group: true });
  if (besideUnit(doc, index, 1)) out.push({ label: 'Move Down', pick: () => moveBlock(view, pos, 1), group: !up });
  const latex = id ? latexOf(id) : null;
  if (latex !== null) out.push({ label: 'Copy LaTeX', pick: () => copy(latex), group: true });
  return out;
}

// The selected block's tag (its kind) with the ⋯ button, in the left margin
// where the outline's tag was.
export function BlockTag({ editor, sheet, show }: { editor: Editor; sheet: HTMLElement | null; show: (pos: number, x: number, y: number) => void }) {
  const at = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!currentKey.getState(e.state)?.active) return null;
      const pos = currentTopPos(e.state);
      return pos === null ? null : { pos, doc: e.state.doc };
    },
    equalityFn: (a, b) => a === b || (!!a && !!b && a.pos === b.pos && a.doc === b.doc),
  });
  useRelayout(editor, at !== null);
  const dom = at ? (editor.view.nodeDOM(at.pos) as HTMLElement | null) : null;
  if (!at || !dom || !sheet || !(dom instanceof HTMLElement)) return null;
  const box = sheet.getBoundingClientRect();
  const r = dom.getBoundingClientRect();
  return (
    <div
      className="block-tag"
      data-kind={dom.dataset.kind}
      style={{ '--top': `${r.top - box.top}px`, '--left': `${box.right - r.left}px`, '--right': `${box.right - r.right}px` } as React.CSSProperties}
    >
      <span>{dom.dataset.kind}</span>
      <button
        type="button"
        tabIndex={0}
        aria-label={`${dom.dataset.kind ?? 'Block'} menu`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          show(at.pos, b.left, b.bottom + 4);
        }}
      >
        <Ellipsis size={15} aria-hidden />
      </button>
    </div>
  );
}

export type { ShowMenu };
