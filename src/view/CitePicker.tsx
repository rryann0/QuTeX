// The cite picker (docs/SPEC.md, "Citations"): typing [@ in text, or the
// toolbar's Cite button (which types it), opens a list of the references
// at the cursor; more letters narrow it by author, title, year or key; ↩
// or a click puts in \cite{key}, joined to a cite just before it (his pick
// of 2026-12-07). Esc closes it, and takes the [@ away when Cite typed it.

import { useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { EditorState } from '@tiptap/pm/state';
import { BookMarked, Quote } from 'lucide-react';
import { matches } from '../latex/bib.ts';
import type { EntryShown } from '../latex/bib.ts';
import { storageOf } from '../editor/plugins.ts';
import { insertCite } from '../editor/references.ts';

const QUERY = /\[@([^\s[\]{}\\%,]{0,40})$/;
const PICKER_WIDTH = 400;

// "[@" and what follows it, typed just before the cursor, in text.
export function citeAt(state: EditorState): { query: string; from: number; to: number } | null {
  const { selection } = state;
  if (!selection.empty || !selection.$from.parent.isTextblock) return null;
  const before = selection.$from.parent.textBetween(0, selection.$from.parentOffset, undefined, '￼');
  const m = QUERY.exec(before);
  return m ? { query: m[1], from: selection.from - m[0].length, to: selection.from } : null;
}

// Cite: "[@" at the cursor, for the picker to take over; Esc takes it away again.
let typedByButton: number | null = null;
export function startCite(editor: Editor) {
  const { from } = editor.state.selection;
  typedByButton = from;
  editor.chain().focus().insertContent('[@').run();
}

export function CitePicker(props: {
  editor: Editor;
  sheet: HTMLElement | null;
  entries: EntryShown[]; // the references, in the order the panel lists them
  numbers: Map<string, string> | null; // the number the PDF gives each
  onOpenReferences(): void;
}) {
  const { editor, sheet, entries } = props;
  const at = useEditorState({ editor, selector: ({ editor: e }) => citeAt(e.state), equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const [picked, setPicked] = useState(0);
  // Closed with Esc at this "[@": stays closed while typing after it.
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const items = at ? entries.filter((e) => matches(e, at.query)) : [];
  const open = !!at && !!sheet && closedAt !== at.from;
  const index = Math.min(picked, Math.max(0, items.length - 1));
  const [lastQuery, setLastQuery] = useState<string | null>(null);
  if ((at?.query ?? null) !== lastQuery) {
    setLastQuery(at?.query ?? null);
    setPicked(0);
  }
  const cite = (key: string) => {
    if (!at) return;
    typedByButton = null;
    insertCite(editor.view, key, at);
  };
  const close = () => {
    if (!at) return;
    if (typedByButton === at.from && at.query === '') {
      typedByButton = null;
      editor.view.dispatch(editor.state.tr.delete(at.from, at.to));
    } else setClosedAt(at.from);
  };
  // While open, ↑ ↓ ↩ and Esc are the picker's, as in the / menu.
  useLayoutEffect(() => {
    const storage = storageOf(editor.storage);
    if (!open) return;
    storage.slashKeys = (e) => {
      if (e.key === 'ArrowDown' && items.length) setPicked((index + 1) % items.length);
      else if (e.key === 'ArrowUp' && items.length) setPicked((index - 1 + items.length) % items.length);
      else if ((e.key === 'Enter' || e.key === 'Tab') && items.length) cite(items[index].key);
      else if (e.key === 'Escape') close();
      else return false;
      e.preventDefault();
      return true;
    };
    return () => {
      storage.slashKeys = null;
    };
  });
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [index, open]);
  if (!open || !at || !sheet) return null;
  const c = editor.view.coordsAtPos(at.from);
  const box = sheet.getBoundingClientRect();
  const none = entries.length === 0;
  // At the [@, moved left when it would run past the window's edge (found in
  // the real app with the cursor near a line's end). Placed from inside the
  // sheet's border, as absolute positions are.
  const width = Math.min(PICKER_WIDTH, innerWidth - 16);
  const left = Math.max(8, Math.min(c.left - 4, innerWidth - 8 - width));
  return (
    <div className="popover cite-picker" style={{ top: c.bottom - box.top - sheet.clientTop + 6, left: left - box.left - sheet.clientLeft, width }} role="listbox" aria-label="Cite a reference" ref={list}>
      <div className="cite-h">
        <Quote size={13} aria-hidden /> Cite <span className="muted">{at.query ? `matching “${at.query}”` : 'a reference'}</span>
      </div>
      {none ? (
        <div className="pop-empty cite-none">
          <span>No references yet.</span>
          <button
            type="button"
            tabIndex={0}
            className="text-btn bordered"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              // The [@ goes: the reference is added there first, and cited after.
              typedByButton = null;
              editor.view.dispatch(editor.state.tr.delete(at.from, at.to));
              props.onOpenReferences();
            }}
          >
            <BookMarked size={13} aria-hidden /> Open References
          </button>
        </div>
      ) : (
        items.length === 0 && <div className="pop-empty">No reference matches. Add it in References.</div>
      )}
      {items.map((e, i) => {
        const n = props.numbers?.get(e.key);
        return (
          <div
            key={e.key}
            role="option"
            aria-selected={i === index}
            className={i === index ? 'pop-item cite-item on' : 'pop-item cite-item'}
            onMouseDown={(ev) => ev.preventDefault()}
            onMouseEnter={() => setPicked(i)}
            onClick={() => cite(e.key)}
          >
            <span className="refs-top">
              <span className="refs-who">
                {e.who || e.title}
                {e.year && `, ${e.year}`}
              </span>
              {n && <span className="refs-num">[{n}]</span>}
              <code>{e.key}</code>
            </span>
            {e.who && e.title && <span className="refs-title">{e.title}</span>}
          </div>
        );
      })}
      <div className="cite-foot">
        {items.length ? (
          <>
            <kbd>↩</kbd> cites it · <kbd>esc</kbd> closes · writes <code>\cite{'{'}key{'}'}</code>
          </>
        ) : (
          <>
            <kbd>esc</kbd> closes
          </>
        )}
      </div>
    </div>
  );
}
