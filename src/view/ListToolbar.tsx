// The list block's toolbar, on the selected list as in the approved mockup
// (mockups/src/Blocks.tsx): bullets, numbers, letters or terms for the list holding
// the cursor, and indent, outdent and a label of its own for its item.

import { useLayoutEffect, useRef } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { List, ListIndentDecrease, ListIndentIncrease, ListOrdered, TableOfContents } from 'lucide-react';
import type { ListStyle } from '../latex/model.ts';
import { currentItemLabel, currentListStyle, indentItem, outdentItem, setItemLabel, setListStyle } from '../editor/commands.ts';
import { currentKey, currentTopPos } from '../editor/plugins.ts';
import { itemLabelProblem } from '../latex/itemLabel.ts';
import { TextField } from './CircuitFields.tsx';
import { useRelayout } from './useRelayout.ts';

const OPTIONS: { style: ListStyle; label: string; icon: React.ReactNode }[] = [
  { style: 'bullet', label: 'Bullets', icon: <List size={14} aria-hidden /> },
  { style: 'numbered', label: '1, 2, 3', icon: <ListOrdered size={14} aria-hidden /> },
  { style: 'lettered', label: '(a), (b), (c)', icon: null },
  { style: 'described', label: 'Terms', icon: <TableOfContents size={14} aria-hidden /> },
];

const keepFocus = (e: React.MouseEvent) => e.preventDefault();

export function ListToolbar({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const at = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      if (!currentKey.getState(e.state)?.active) return null;
      const pos = currentTopPos(e.state);
      if (pos === null || e.state.doc.nodeAt(pos)?.type.name !== 'list') return null;
      return { pos, style: currentListStyle(e.state), label: currentItemLabel(e.state) ?? '', cursor: e.state.selection.from, doc: e.state.doc };
    },
    // The document is compared by identity: any change can move the list.
    equalityFn: (a, b) => a === b || (!!a && !!b && a.pos === b.pos && a.style === b.style && a.label === b.label && a.cursor === b.cursor && a.doc === b.doc),
  });
  useRelayout(editor, at !== null);
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (bar.current) sheet?.style.setProperty('--list-bar', `${bar.current.offsetHeight}px`);
  });
  // The editor has drawn the change by the time this renders, so the list's
  // place can be measured here.
  const dom = at ? (editor.view.nodeDOM(at.pos) as HTMLElement | null) : null;
  if (!at || !dom || !sheet) return null;
  const box = sheet.getBoundingClientRect();
  const r = dom.getBoundingClientRect();
  const place = { top: r.top - box.top, left: r.left - box.left, maxWidth: r.width };
  return (
    <div ref={bar} className={`block-toolbar floating${at.style === 'described' ? ' terms' : ''}`} style={place} role="toolbar" aria-label="List block">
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
      <span className="sep" />
      <TextField key={at.cursor} label={at.style === 'described' ? 'Term' : 'Item label'} name="item-label" value={at.label} problem={itemLabelProblem} onValue={(v) => setItemLabel(editor, v)} />
    </div>
  );
}
