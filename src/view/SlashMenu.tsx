// Typing / at the start of an empty line opens the insert list, as in Notion
// (docs/SPEC.md). Letters after the / narrow it; ↑ ↓ pick, Enter inserts,
// Esc closes it and leaves the / as text.

import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { EditorState } from '@tiptap/pm/state';
import { Atom, BookMarked, Braces, FilePlus, Heading1, Heading2, Heading3, Image, List, Orbit, ScrollText, Sigma, Square, Table } from 'lucide-react';
import { insertBlock } from '../editor/commands.ts';
import type { InsertKind } from '../editor/commands.ts';
import { storageOf } from '../editor/plugins.ts';
import { useRelayout } from './useRelayout.ts';

const ITEMS: { kind: InsertKind; label: string; icon: ReactNode; also?: string }[] = [
  { kind: 1, label: 'Heading 1', icon: <Heading1 size={15} /> },
  { kind: 2, label: 'Heading 2', icon: <Heading2 size={15} /> },
  { kind: 3, label: 'Heading 3', icon: <Heading3 size={15} /> },
  { kind: 'equation', label: 'Equation', icon: <Sigma size={15} /> },
  { kind: 'list', label: 'List', icon: <List size={15} /> },
  { kind: 'raw', label: 'Raw LaTeX', icon: <Braces size={15} /> },
  { kind: 'circuit', label: 'Circuit', icon: <Atom size={15} /> },
  { kind: 'image', label: 'Image', icon: <Image size={15} /> },
  { kind: 'bloch', label: 'Bloch sphere', icon: <Orbit size={15} /> },
  { kind: 'table', label: 'Table', icon: <Table size={15} />, also: 'tabular grid' },
  { kind: 'references', label: 'References', icon: <BookMarked size={15} />, also: 'bibliography citations' },
  { kind: 'file', label: 'Another file', icon: <FilePlus size={15} />, also: 'input include chapter tex' },
  // The theorem kinds papers use most (scripts/arxiv/count.ts, 2026-12-09).
  { kind: 'thm:Theorem', label: 'Theorem', icon: <ScrollText size={15} /> },
  { kind: 'thm:Lemma', label: 'Lemma', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'thm:Proposition', label: 'Proposition', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'thm:Corollary', label: 'Corollary', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'thm:Definition', label: 'Definition', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'thm:Example', label: 'Example', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'thm:Remark', label: 'Remark', icon: <ScrollText size={15} />, also: 'theorem' },
  { kind: 'proof', label: 'Proof', icon: <Square size={15} />, also: 'qed theorem' },
];

// A top-level paragraph holding only "/" and some letters, with the cursor
// at its end.
function slashAt(state: EditorState): { query: string; id: string; start: number; end: number; cursor: number } | null {
  const { selection } = state;
  const { $from } = selection;
  if (!selection.empty || $from.depth !== 1 || $from.parent.type.name !== 'paragraph') return null;
  const p = $from.parent;
  const m = /^\/([A-Za-z0-9 ]{0,20})$/.exec(p.textContent);
  if (!m || p.childCount !== 1 || $from.parentOffset !== p.content.size) return null;
  return { query: m[1], id: p.attrs.id, start: $from.start(), end: $from.end(), cursor: $from.pos };
}

// "eq" finds Equation, "h" the headings, "latex" Raw LaTeX, "heading 2"
// Heading 2, "bib" References.
function matching(query: string) {
  const q = query.trim().toLowerCase();
  return ITEMS.filter((it) => {
    const label = it.label.toLowerCase();
    return label.startsWith(q) || `${label} ${it.also ?? ''}`.split(' ').some((w) => w && w.startsWith(q));
  });
}

export function SlashMenu({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const slash = useEditorState({
    editor,
    selector: ({ editor: e }) => slashAt(e.state),
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const key = slash ? `${slash.id}:${slash.query}` : null;
  // The row picked with ↑ ↓, for what is typed now: typing more starts at the top.
  const [pick, setPick] = useState<{ key: string | null; i: number }>({ key: null, i: 0 });
  const setPicked = (i: number) => setPick({ key, i });
  const picked = pick.key === key ? pick.i : 0;
  // Esc closes the list until the "/" line is gone, not just until the next letter.
  const [dismissed, setDismissed] = useState<string | null>(null);
  if (dismissed !== null && slash?.id !== dismissed) setDismissed(null);
  const open = slash !== null && dismissed !== slash.id;
  const items = slash ? matching(slash.query) : [];
  const index = Math.min(picked, Math.max(0, items.length - 1));

  const choose = (kind: InsertKind) => {
    if (!slash) return;
    editor.view.dispatch(editor.state.tr.delete(slash.start, slash.end));
    insertBlock(editor, kind);
    setPicked(0);
  };

  // While open, the menu takes ↑ ↓ Enter and Esc from the document.
  useLayoutEffect(() => {
    const storage = storageOf(editor.storage);
    storage.slashKeys = open
      ? (e) => {
          if (e.key === 'Escape') setDismissed(slash!.id);
          else if (e.key === 'ArrowDown' && items.length) setPicked((index + 1) % items.length);
          else if (e.key === 'ArrowUp' && items.length) setPicked((index - 1 + items.length) % items.length);
          else if (e.key === 'Enter' && items.length) choose(items[index].kind);
          else return false;
          e.preventDefault();
          return true;
        }
      : null;
    return () => {
      storage.slashKeys = null;
    };
  });

  useRelayout(editor, open && !!slash);
  if (!open || !slash || !sheet) return null;
  // The editor has drawn the / by the time this renders.
  const at = editor.view.coordsAtPos(slash.cursor);
  const box = sheet.getBoundingClientRect();
  const place = { top: at.bottom - box.top + 6, left: at.left - box.left - 4 };
  return (
    <div className="popover slash" style={place} role="listbox" aria-label="Insert a block">
      {items.length === 0 && <div className="pop-empty">No blocks match</div>}
      {items.map((it, i) => (
        <div
          key={it.label}
          role="option"
          aria-selected={i === index}
          className={i === index ? 'pop-item on' : 'pop-item'}
          data-kind={it.kind}
          onMouseDown={(e) => e.preventDefault()}
          onMouseEnter={() => setPicked(i)}
          onClick={() => choose(it.kind)}
        >
          <span className="pop-icon" aria-hidden>
            {it.icon}
          </span>
          {it.label}
        </div>
      ))}
    </div>
  );
}
