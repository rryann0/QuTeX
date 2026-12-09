// The outline in the sidebar: the title, the abstract, headings with their
// numbers, numbered equations, figures and the References block, in
// document order.
// Clicking one goes there.

import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { plainText } from '../latex/inline.ts';
import { currentTopPos, numbersKey } from '../editor/plugins.ts';
import { nodeData } from '../editor/convert.ts';
import { FIGURES } from '../editor/schema.ts';
import { frontBefore } from '../editor/front.ts';

interface Item {
  kind: string; // the block's type, for styling
  label: string;
  num: string;
  depth: number;
  pos: number;
  active: boolean;
}

function outlineItems(state: EditorState): Item[] {
  const numbers = numbersKey.getState(state)!.numbers;
  const here = currentTopPos(state);
  const items: Item[] = [];
  let activeAt = -1;
  state.doc.forEach((node, pos) => {
    const id = node.attrs.id as string;
    const name = node.type.name;
    // A \maketitle after a front block draws nothing; the front block is the title.
    if (name === 'front' || (name === 'title' && !frontBefore(state.doc, pos))) items.push({ kind: 'title', label: 'Title', num: '', depth: 0, pos, active: false });
    else if (name === 'abstract')
      items.push({ kind: name, label: node.attrs.env === 'IEEEkeywords' ? 'Keywords' : 'Abstract', num: '', depth: 0, pos, active: false });
    else if (name === 'heading') {
      const data = nodeData(node);
      const label = data?.kind === 'heading' ? plainText(data.content) : '';
      items.push({ kind: name, label: label || 'Heading', num: numbers.heading.get(id) ?? '', depth: node.attrs.level - 1, pos, active: false });
    } else if (name === 'equation' && node.attrs.numbered) {
      const nums = (numbers.equation.get(id) ?? []).filter(Boolean);
      if (nums.length) items.push({ kind: name, label: `Equation (${nums.join(', ')})`, num: '', depth: 1, pos, active: false });
    } else if (name === 'circuit' || name === 'histogram' || name === 'image' || name === 'bloch') {
      // A figure with no caption has no number (as in LaTeX).
      const n = numbers.figure.get(id);
      const what = name === 'bloch' ? 'Bloch sphere' : name;
      items.push({ kind: name, label: n ? `Figure ${n}, ${what}` : `${what[0].toUpperCase()}${what.slice(1)}, no caption`, num: '', depth: 1, pos, active: false });
    } else if (name === 'references') {
      // No dot: the row's word says what it is (his pick of 2026-12-07).
      items.push({ kind: name, label: 'References', num: '', depth: 0, pos, active: false });
    } else return;
    if (here !== null && pos <= here) activeAt = items.length - 1;
  });
  if (activeAt >= 0) items[activeAt].active = true;
  return items;
}

const sameItems = (a: Item[], b: Item[] | null) => JSON.stringify(a) === JSON.stringify(b);

export function Outline({ editor }: { editor: Editor }) {
  const items = useEditorState({ editor, selector: ({ editor: e }) => outlineItems(e.state), equalityFn: sameItems });
  const go = (pos: number) => {
    const { state, view } = editor;
    const node = state.doc.nodeAt(pos);
    if (!node) return;
    // A figure is selected whole; its caption could be empty.
    const sel = node.isAtom || FIGURES.has(node.type.name) ? NodeSelection.create(state.doc, pos) : TextSelection.near(state.doc.resolve(pos + 1));
    view.dispatch(state.tr.setSelection(sel));
    (view.nodeDOM(pos) as HTMLElement | null)?.scrollIntoView({ block: 'center' });
    view.focus();
  };
  return (
    <nav className="outline" aria-label="Outline">
      <div className="side-h">Outline</div>
      <ul>
        {items.map((it) => (
          <li key={it.pos}>
            <button
              type="button"
              tabIndex={0}
              className={it.active ? 'active' : undefined}
              data-kind={it.kind}
              style={{ paddingLeft: 12 + it.depth * 14 }}
              aria-current={it.active ? 'location' : undefined}
              onClick={() => go(it.pos)}
            >
              {it.num && <span className="muted num">{it.num}</span>}
              <span className="label">{it.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
