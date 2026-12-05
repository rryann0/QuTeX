// The list block's toolbar, on the selected list as in the approved mockup
// (mockups/src/Blocks.tsx): bullets, numbers or letters for the list holding
// the cursor, and indent and outdent for its item.

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { List, ListIndentDecrease, ListIndentIncrease, ListOrdered } from 'lucide-react';
import type { ListStyle } from '../latex/model.ts';
import { currentListStyle, indentItem, outdentItem, setListStyle } from '../editor/commands.ts';
import { currentKey, currentTopPos } from '../editor/plugins.ts';
import { useRelayout } from './useRelayout.ts';

const OPTIONS: { style: ListStyle; label: string; icon: React.ReactNode }[] = [
  { style: 'bullet', label: 'Bullets', icon: <List size={14} aria-hidden /> },
  { style: 'numbered', label: '1, 2, 3', icon: <ListOrdered size={14} aria-hidden /> },
  { style: 'lettered', label: '(a), (b), (c)', icon: null },
];

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function ListToolbar({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const at = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!currentKey.getState(e.state)?.active) return null;
      const pos = currentTopPos(e.state);
      if (pos === null || e.state.doc.nodeAt(pos)?.type.name !== 'list') return null;
      return { pos, style: currentListStyle(e.state), doc: e.state.doc };
    },
    // The document is compared by identity: any change can move the list.
    equalityFn: (a, b) => a === b || (!!a && !!b && a.pos === b.pos && a.style === b.style && a.doc === b.doc),
  });
  useRelayout(editor, at !== null);
  // The editor has drawn the change by the time this renders, so the list's
  // place can be measured here.
  const dom = at ? (editor.view.nodeDOM(at.pos) as HTMLElement | null) : null;
  if (!at || !dom || !sheet) return null;
  const box = sheet.getBoundingClientRect();
  const r = dom.getBoundingClientRect();
  const place = { top: r.top - box.top, left: r.left - box.left };
  return (
    <div className="block-toolbar floating" style={place} role="toolbar" aria-label="List block">
      {OPTIONS.map((o) => (
        <button
          key={o.style}
          type="button"
          tabIndex={0}
          aria-pressed={o.style === at.style}
          className={o.style === at.style ? 'on' : undefined}
          onMouseDown={keepFocus}
          onClick={() => setListStyle(editor, o.style)}
        >
          {o.icon} {o.label}
        </button>
      ))}
      <span className="sep" />
      <button
        type="button"
        tabIndex={0}
        aria-label="Indent item"
        title="Indent item (Tab)"
        onMouseDown={keepFocus}
        onClick={() => (indentItem(editor.view), editor.view.focus())}
      >
        <ListIndentIncrease size={14} aria-hidden />
      </button>
      <button
        type="button"
        tabIndex={0}
        aria-label="Outdent item"
        title="Outdent item (Shift-Tab)"
        onMouseDown={keepFocus}
        onClick={() => (outdentItem(editor.view), editor.view.focus())}
      >
        <ListIndentDecrease size={14} aria-hidden />
      </button>
    </div>
  );
}
