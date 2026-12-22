// The outline in the sidebar: the title, the abstract, headings with their
// numbers, theorems (not proofs) with theirs, numbered equations (in a
// theorem too), figures, tables and the References block, in document order.
// Clicking one goes there.

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { parseInline, plainText } from '../latex/inline.ts';
import { isProof, noteIn } from '../latex/theorem.ts';
import { theoremsIn, titleOf } from '../editor/theorems.ts';
import { currentKey, currentTopPos, numbersKey, refText } from '../editor/plugins.ts';
import { nodeData } from '../editor/convert.ts';
import { goTo } from '../editor/commands.ts';
import { InlineText } from '../editor/views/TheoremView.tsx';
import { isCite } from '../latex/cites.ts';
import type { Inline } from '../latex/model.ts';
import { frontBefore } from '../editor/front.ts';
import { abstractName } from '../editor/schema.ts';

interface Item {
  kind: string; // the block's type, for styling
  label: string;
  text?: Inline[]; // a heading's or a theorem's name as it prints, its math drawn
  num: string;
  depth: number;
  id: string; // the block's: a row stays the same row while text before it is typed
  pos: number;
  active: boolean;
}

// Where the block with this id is.
function posOf(state: EditorState, id: string): number | null {
  let found: number | null = null;
  state.doc.descendants((node, pos) => {
    if (found !== null) return false;
    if (node.attrs.id === id) found = pos;
  });
  return found;
}

// Where a block with its own editor (an equation) that has the keyboard is.
function focusAt(state: EditorState): number | null {
  const id = currentKey.getState(state)?.focusId;
  return id ? posOf(state, id) : null;
}

function outlineItems(state: EditorState): Item[] {
  const numbers = numbersKey.getState(state)!.numbers;
  const here = currentTopPos(state);
  const items: Item[] = [];
  let activeAt = -1;
  const equationRow = (node: { attrs: Record<string, unknown> }, pos: number) => {
    const id = node.attrs.id as string;
    const nums = (numbers.equation.get(id) ?? []).filter(Boolean);
    if (nums.length) items.push({ kind: 'equation', label: `Equation (${nums.join(', ')})`, num: '', depth: 1, id, pos, active: false });
  };
  // Numbered at its caption too: Table 1 (IEEE and REVTeX: Table I).
  const tableRow = (node: { attrs: Record<string, unknown> }, pos: number) => {
    const id = node.attrs.id as string;
    const n = numbers.table.get(id);
    items.push({ kind: 'table', label: n ? `Table ${n}` : 'Table, no caption', num: '', depth: 1, id, pos, active: false });
  };
  // The rows a list or a theorem holds: its numbered equations and its tables.
  const innerRows = (node: PMNode, pos: number) =>
    node.descendants((child, at) => {
      if (child.type.name === 'equation' && child.attrs.numbered) equationRow(child, pos + 1 + at);
      else if (child.type.name === 'table') tableRow(child, pos + 1 + at);
    });
  // With the cursor in a list or a theorem: the last row at or before it (one
  // it holds that the cursor is in or past, else the row above).
  const activeIn = (pos: number, first: number) => {
    if (here === null || pos > here) return;
    const at = here === pos ? (focusAt(state) ?? state.selection.from) : Infinity;
    let row = items.length - 1;
    while (row >= first && items[row].pos > at) row--;
    if (row >= 0) activeAt = row;
  };
  state.doc.forEach((node, pos) => {
    const id = node.attrs.id as string;
    const name = node.type.name;
    // A \maketitle after a front block draws nothing; the front block is the title.
    if (name === 'front' || (name === 'title' && !frontBefore(state.doc, pos))) items.push({ kind: 'title', label: 'Title', num: '', depth: 0, id, pos, active: false });
    else if (name === 'abstract')
      items.push({ kind: name, label: abstractName(node.attrs.env), num: '', depth: 0, id, pos, active: false });
    else if (name === 'heading') {
      const data = nodeData(node);
      const text = data?.kind === 'heading' ? data.content : [];
      items.push({ kind: name, label: plainText(text) || 'Heading', text, num: numbers.heading.get(id) ?? '', depth: node.attrs.level - 1, id, pos, active: false });
    } else if (name === 'equation' && node.attrs.numbered) {
      equationRow(node, pos);
    } else if (name === 'list') {
      const first = items.length;
      innerRows(node, pos);
      activeIn(pos, first);
      return;
    } else if (name === 'theorem') {
      const env = node.attrs.env as string;
      const first = items.length;
      if (!isProof(env)) {
        const n = numbers.theorem.get(id);
        const own = noteIn(node.attrs.note, theoremsIn(state)).note;
        const note: Inline[] = own === null ? [] : (parseInline(own) ?? [plain(own)]);
        const title = `${titleOf(theoremsIn(state), env)}${n ? ` ${n}` : ''}`;
        const text = note.length ? [plain(`${title} (`), ...note, plain(')')] : [plain(title)];
        items.push({ kind: name, label: plainText(text), text, num: '', depth: 1, id, pos, active: false });
      }
      innerRows(node, pos);
      // Its own row stands for it when the cursor is before what it holds.
      activeIn(pos, isProof(env) ? first : first + 1);
      return;
    } else if (name === 'image' && node.attrs.float === 'table') {
      // A picture in a table float is a table.
      const n = numbers.table.get(id);
      items.push({ kind: 'table', label: n ? `Table ${n}, image` : 'Table, no caption', num: '', depth: 1, id, pos, active: false });
    } else if (name === 'circuit' || name === 'histogram' || name === 'image' || name === 'bloch') {
      // A figure with no caption has no number (as in LaTeX).
      const n = numbers.figure.get(id);
      const what = name === 'bloch' ? 'Bloch sphere' : name;
      items.push({ kind: name, label: n ? `Figure ${n}, ${what}` : `${what[0].toUpperCase()}${what.slice(1)}, no caption`, num: '', depth: 1, id, pos, active: false });
    } else if (name === 'table') {
      tableRow(node, pos);
    } else if (name === 'references') {
      // No dot: the row's word says what it is (his pick of 2026-12-07).
      items.push({ kind: name, label: 'References', num: '', depth: 0, id, pos, active: false });
    } else return;
    if (here !== null && pos <= here) activeAt = items.length - 1;
  });
  if (activeAt >= 0) items[activeAt].active = true;
  return items;
}

const plain = (text: string): Inline => ({ type: 'text', text, marks: [] });

// What the refs in a row print, as InlineText takes them.
function refsIn(state: EditorState, text: Inline[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const n of text) if (n.type === 'ref') out[`${n.command}:${n.key}`] = isCite(n.command) ? `[${n.key}]` : refText(numbersKey.getState(state)!, n.command, n.key);
  return out;
}

// Positions left out: typing moves every row's after it, and a click looks
// its block up by id.
const rowsText = (items: Item[] | null) => JSON.stringify(items, (k, v: unknown) => (k === 'pos' ? undefined : v));
const sameItems = (a: Item[], b: Item[] | null) => rowsText(a) === rowsText(b);

export function Outline({ editor }: { editor: Editor }) {
  const items = useEditorState({ editor, selector: ({ editor: e }) => outlineItems(e.state), equalityFn: sameItems });
  return (
    <nav className="outline" aria-label="Outline">
      <div className="side-h">Outline</div>
      <ul>
        {items.map((it) => (
          <li key={it.id}>
            <button
              type="button"
              tabIndex={0}
              className={it.active ? 'active' : undefined}
              data-kind={it.kind}
              style={{ paddingLeft: 12 + it.depth * 14 }}
              aria-current={it.active ? 'location' : undefined}
              onClick={() => {
                const pos = posOf(editor.state, it.id);
                if (pos !== null) goTo(editor, pos);
              }}
            >
              {it.num && <span className="muted num">{it.num}</span>}
              <span className="label">{it.text?.length ? <InlineText nodes={it.text} refs={refsIn(editor.state, it.text)} /> : it.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
