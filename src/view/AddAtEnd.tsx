// The row under the last block that adds one at the end of the document (his
// ask, 2026-12-17; look B, his pick of 2026-12-18): the kinds used most, with
// More… for the rest (a list starts by typing "- ").

import type { Editor } from '@tiptap/core';
import { Braces, Heading1, Sigma, Table, Pilcrow, Atom } from 'lucide-react';
import { insertBlock } from '../editor/commands.ts';
import type { InsertKind } from '../editor/commands.ts';
import { cursorAtEnd } from '../editor/blockMenu.ts';

const KINDS: { kind: InsertKind; label: string; icon: React.ReactNode }[] = [
  { kind: 'paragraph', label: 'Paragraph', icon: <Pilcrow size={15} aria-hidden /> },
  { kind: 1, label: 'Heading', icon: <Heading1 size={15} aria-hidden /> },
  { kind: 'equation', label: 'Equation', icon: <Sigma size={15} aria-hidden /> },
  { kind: 'raw', label: 'Raw LaTeX', icon: <Braces size={15} aria-hidden /> },
  { kind: 'circuit', label: 'Circuit', icon: <Atom size={15} aria-hidden /> },
  { kind: 'table', label: 'Table', icon: <Table size={15} aria-hidden /> },
];

// The insert list ("/") opened on an empty line at the end.
function openList(editor: Editor) {
  cursorAtEnd(editor.view);
  editor.view.dispatch(editor.state.tr.insertText('/'));
}

export function AddAtEnd({ editor }: { editor: Editor }) {
  return (
    <div className="add-end" role="group" aria-label="Add a block at the end">
      <span className="add-label">Add</span>
      {KINDS.map((k) => (
        <button
          key={String(k.kind)}
          type="button"
          tabIndex={0}
          aria-label={`Add ${k.label === 'Raw LaTeX' ? k.label : k.label.toLowerCase()} at the end`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            cursorAtEnd(editor.view);
            if (k.kind !== 'paragraph') insertBlock(editor, k.kind);
          }}
        >
          {k.icon} {k.label}
        </button>
      ))}
      <button type="button" tabIndex={0} onMouseDown={(e) => e.preventDefault()} onClick={() => openList(editor)}>
        More…
      </button>
    </div>
  );
}
