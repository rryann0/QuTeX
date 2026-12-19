// Three panes' insert list, under the outline (approved mockup,
// mockups/src/Chrome.tsx): the blocks the / menu offers, one click each.

import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { Atom, BookMarked, Braces, FilePlus, Heading, Image, List, Orbit, Pilcrow, Plus, ScrollText, Sigma, Square, Table } from 'lucide-react';
import { insertBlock } from '../editor/commands.ts';
import type { InsertKind } from '../editor/commands.ts';

const ITEMS: { kind: InsertKind; label: string; icon: ReactNode }[] = [
  { kind: 'paragraph', label: 'Paragraph', icon: <Pilcrow size={15} /> },
  { kind: 1, label: 'Heading', icon: <Heading size={15} /> },
  { kind: 'equation', label: 'Equation', icon: <Sigma size={15} /> },
  { kind: 'list', label: 'List', icon: <List size={15} /> },
  { kind: 'raw', label: 'Raw LaTeX', icon: <Braces size={15} /> },
  { kind: 'circuit', label: 'Circuit', icon: <Atom size={15} /> },
  { kind: 'image', label: 'Image', icon: <Image size={15} /> },
  { kind: 'bloch', label: 'Bloch sphere', icon: <Orbit size={15} /> },
  { kind: 'table', label: 'Table', icon: <Table size={15} /> },
  { kind: 'references', label: 'References', icon: <BookMarked size={15} /> },
  // Its kind is changed on the block (Lemma, Definition, …).
  { kind: 'thm:Theorem', label: 'Theorem', icon: <ScrollText size={15} /> },
  { kind: 'proof', label: 'Proof', icon: <Square size={15} /> },
  { kind: 'file', label: 'Another file', icon: <FilePlus size={15} /> },
];

export function InsertList({ editor }: { editor: Editor }) {
  return (
    <div className="insert">
      <div className="side-h">Insert</div>
      <ul>
        {ITEMS.map((it) => (
          <li key={it.label}>
            <button
              type="button"
              tabIndex={0}
              data-kind={it.kind}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertBlock(editor, it.kind)}
            >
              <span aria-hidden>{it.icon}</span>
              {it.label}
              <Plus size={14} className="plus" aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="side-note">
        Type <kbd>/</kbd> in the text for the same list.
      </div>
    </div>
  );
}
