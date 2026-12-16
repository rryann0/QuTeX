// Git sync (v0.5 step 6): what a sync shows on the blocks themselves.
//
// - A block brought in from the other side carries a tag in the left
//   margin ("Changed on Overleaf"), and a bar, until the next sync or until
//   it is edited here.
// - A block changed both here and there keeps this side's version in place,
//   outlined, with the other side's under it as the PDF would print it; the
//   words that differ are marked in both. "Keep yours" and "Keep Overleaf's"
//   settle it; the sync goes on once every such block is settled.
//
// Both are decorations, as ProseMirror sets a block's own classes itself.
// The marks are set by a transaction's meta (setGitMarks) and follow the
// blocks through edits by their ids.

import { Extension } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as PMNode } from '@tiptap/pm/model';
import { findBlock } from './sync.ts';
import { printed } from '../latex/printed.ts';
import { printedHtml } from './texCells.ts';
import { runsAgainst, same, sameWords, wordsOf } from '../git/words.ts';

export type GitMark =
  | { id: string; came: string } // the tag: "Changed on Overleaf"
  | {
      id: string;
      clash: {
        where: string; // "Overleaf"
        by: string; // who changed it there, and when: "by A. Coauthor, 14 min ago"
        theirs: string; // the other side's LaTeX of the block
        onPick?: (keep: 'yours' | 'theirs') => void;
      };
    };

const key = new PluginKey<GitMark[]>('gitMarks');

// A paragraph's words with where each sits in the document: text split at
// spaces, inline math one word (as $…$, to compare with LaTeX's words).
function blockWords(node: PMNode, pos: number): { text: string; from: number; to: number }[] {
  const out: { text: string; from: number; to: number }[] = [];
  node.forEach((child, offset) => {
    const at = pos + 1 + offset;
    if (child.isText) {
      for (const m of child.text!.matchAll(/\S+/g)) out.push({ text: m[0], from: at + m.index, to: at + m.index + m[0].length });
    } else if (child.type.name === 'math') out.push({ text: `$${child.attrs.latex as string}$`, from: at, to: at + child.nodeSize });
  });
  return out;
}

// What the other side's version prints, its changed words marked; its
// LaTeX where it can't be drawn.
function theirsHtml(theirs: string, ours: string[]): string {
  const ref = () => null;
  return runsAgainst(theirs, ours)
    .map((r) => {
      const list = printed(r.text);
      const html = (list && printedHtml(list, ref)) ?? r.text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
      return (r.space ? ' ' : '') + (r.changed ? `<mark class="clash-word">${html}</mark>` : html);
    })
    .join('');
}

function clashBox(where: string, by: string, html: string, onPick?: (keep: 'yours' | 'theirs') => void): HTMLElement {
  const box = document.createElement('div');
  box.className = 'clash-theirs';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', `The version on ${where}`);
  box.contentEditable = 'false';
  const head = document.createElement('div');
  head.className = 'clash-head';
  head.textContent = `On ${where}, ${by}`;
  const text = document.createElement('div');
  text.className = 'clash-text';
  text.innerHTML = html;
  const row = document.createElement('div');
  row.className = 'clash-row';
  const said = document.createElement('span');
  said.textContent = 'The words that differ are marked.';
  const spacer = document.createElement('span');
  spacer.className = 'spacer';
  const button = (label: string, keep: 'yours' | 'theirs', primary: boolean) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = 0;
    b.className = primary ? 'text-btn primary' : 'text-btn bordered';
    b.textContent = label;
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => onPick?.(keep));
    return b;
  };
  row.append(said, spacer, button('Keep yours', 'yours', false), button(`Keep ${where}’s`, 'theirs', false));
  box.append(head, text, row);
  return box;
}

function decorations(state: EditorState): DecorationSet {
  const marks = key.getState(state) ?? [];
  if (marks.length === 0) return DecorationSet.empty;
  const decos: Decoration[] = [];
  for (const mark of marks) {
    const at = findBlock(state.doc, mark.id);
    if (!at) continue;
    const end = at.pos + at.node.nodeSize;
    if ('came' in mark) {
      decos.push(Decoration.node(at.pos, end, { class: 'came-in', 'data-came': mark.came }));
      continue;
    }
    const { where, by, theirs, onPick } = mark.clash;
    decos.push(Decoration.node(at.pos, end, { class: 'clash', 'data-clash': 'Yours' }));
    const ours = at.node.isTextblock ? blockWords(at.node, at.pos) : [];
    const theirsWords = wordsOf(theirs).map((w) => w.text);
    const kept = sameWords(
      ours.map((w) => same(w.text)),
      theirsWords.map(same),
    ).a;
    // Neighbouring changed words are one mark, as in the other version.
    for (let i = 0; i < ours.length; i++) {
      if (kept[i]) continue;
      let j = i;
      while (j + 1 < ours.length && !kept[j + 1]) j++;
      decos.push(Decoration.inline(ours[i].from, ours[j].to, { class: 'clash-word' }));
      i = j;
    }
    const html = theirsHtml(
      theirs,
      ours.map((w) => w.text),
    );
    decos.push(Decoration.widget(end, () => clashBox(where, by, html, onPick), { side: -1, ignoreSelection: true, stopEvent: () => true, key: `clash-${mark.id}-${theirs.length}` }));
  }
  return DecorationSet.create(state.doc, decos);
}

export const GitMarks = Extension.create({
  name: 'gitMarks',
  addProseMirrorPlugins: () => [
    new Plugin<GitMark[]>({
      key,
      state: {
        init: () => [],
        // A tag goes once its block is edited here.
        apply: (tr, marks) => {
          const set = tr.getMeta(key) as GitMark[] | undefined;
          if (set) return set;
          if (!tr.docChanged || !marks.some((m) => 'came' in m)) return marks;
          const kept = marks.filter((m) => {
            if (!('came' in m)) return true;
            const was = findBlock(tr.before, m.id);
            const is = findBlock(tr.doc, m.id);
            return !!is && !!was && was.node.eq(is.node);
          });
          return kept.length === marks.length ? marks : kept;
        },
      },
      props: { decorations },
    }),
  ],
});

// Shows `marks` in place of the ones shown.
export function setGitMarks(editor: Editor, marks: GitMark[]): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, marks).setMeta('addToHistory', false));
}
