// Git sync (v0.5 step 6): what a sync shows on the blocks themselves.
//
// - A block brought in from the other side carries a tag in the left
//   margin ("Changed on Overleaf"), and a bar, until the next sync or until
//   it is edited here.
// - A block changed both here and there keeps this side's version in place,
//   outlined, with the other side's under it as the PDF would print it (as
//   LaTeX for a block that isn't a paragraph); the words that differ are
//   marked in both. "Keep yours" and "Keep Overleaf's" settle it (part b).
//   Blocks added on both sides at the same spot add "Keep both"; a block
//   changed on one side and deleted on the other has "Keep it" and "Delete
//   it", with the changed version in place. A picture changed on both sides
//   has the other side's under its figure. A run of blocks is outlined
//   block by block, the other side's version after the last.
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
import { writeInline } from '../latex/inline.ts';
import { allInline } from './convert.ts';
import { findBlock } from './sync.ts';
import { printed } from '../latex/printed.ts';
import { printedHtml } from './texCells.ts';
import { runsAgainst, same, sameWords, wordsOf } from '../git/words.ts';
import type { Choice, PartKind } from '../git/merge.ts';
import { CHOICES } from '../git/merge.ts';
import { numbersKey, refText } from './plugins.ts';
import { sniff } from './views/ImagePicture.tsx';
import { pdfFromBytes } from '../view/PdfView.tsx';

export interface Clash {
  where: string; // "Overleaf"
  by: string; // who changed it there, and when: "by A. Coauthor, 14 min ago"; '' when not known
  theirs: string; // the other side's LaTeX; '' when deleted there
  yours?: string; // this side's LaTeX, for the words that differ (a run of blocks, a block that isn't a paragraph)
  kind?: PartKind; // 'changed' when not given
  pick?: string; // the pick it is part of (docSync.ts); a run's blocks share it
  last?: boolean; // the last block of its run: the other side's version goes after it (true when not given)
  picture?: () => Promise<Uint8Array>; // their picture, for a figure
  width?: string; // the figure's width (CSS), for their picture
  onPick?: (keep: Choice) => void;
}

export type GitMark =
  | { id: string; came: string } // the tag: "Changed on Overleaf"
  | { id: string; clash: Clash };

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
    else if (child.type.name === 'tex') out.push({ text: (child.attrs.latex as string).trim(), from: at, to: at + child.nodeSize });
    else if (child.type.name === 'footnote')
      for (const text of writeInline([{ type: 'footnote', content: allInline(child), marks: [] }]).split(/\s+/)) out.push({ text, from: at, to: at + child.nodeSize });
  });
  return out;
}

type Ref = (command: string, key: string) => string | null;

// What the other side's version prints, its changed words marked (none
// when `ours` is null); its LaTeX where it can't be drawn.
function theirsHtml(theirs: string, ours: string[] | null, ref: Ref): string {
  const runs = ours ? runsAgainst(theirs, ours) : [{ text: theirs.trim(), changed: false, space: false }];
  return runs
    .map((r) => {
      const list = printed(r.text);
      const html = (list && printedHtml(list, ref)) ?? r.text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
      return (r.space ? ' ' : '') + (r.changed ? `<mark class="clash-word">${html}</mark>` : html);
    })
    .join('');
}

// What a LaTeX block that isn't a paragraph shows: its LaTeX, the words
// that differ marked (none when `ours` is null).
function latexHtml(theirs: string, ours: string[] | null): string {
  const esc = (t: string) => t.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  const text = theirs.replace(/^\s*\n/, '').trimEnd();
  if (!ours) return esc(text);
  // Its own spacing and line breaks kept, neighbouring changed words one mark.
  const words = wordsOf(text);
  const kept = sameWords(
    words.map((w) => same(w.text)),
    ours.map(same),
  ).a;
  let out = '';
  let at = 0;
  for (let i = 0; i < words.length; i++) {
    if (kept[i]) continue;
    let j = i;
    while (j + 1 < words.length && !kept[j + 1]) j++;
    out += esc(text.slice(at, words[i].from)) + `<mark class="clash-word">${esc(text.slice(words[i].from, words[j].to))}</mark>`;
    at = words[j].to;
    i = j;
  }
  return out + esc(text.slice(at));
}

// A button's words.
export function choiceLabel(c: Choice, where: string): string {
  return { yours: 'Keep yours', theirs: `Keep ${where}’s`, both: 'Keep both', keep: 'Keep it', delete: 'Delete it' }[c];
}

// The line above the other side's version, and the one beside the buttons.
function clashWords(kind: PartKind, where: string, by: string, picture: boolean, marked: boolean): { head: string; said: string } {
  const who = by ? `, ${by}` : '';
  switch (kind) {
    case 'added':
      return { head: `Added on ${where} at the same spot${who}`, said: marked ? 'Added here and there. The words that differ are marked.' : 'Added here and there.' };
    case 'deleted-there':
      return { head: `Deleted on ${where}${who}`, said: 'Changed here, deleted there.' };
    case 'deleted-here':
      return { head: `Changed on ${where}${who}`, said: 'Deleted here, changed there: their version is in place.' };
    default:
      return { head: `On ${where}${who}`, said: picture ? 'The picture was changed here and there.' : 'The words that differ are marked.' };
  }
}

// The other side's picture: an image, or a PDF's first page.
function drawPicture(into: HTMLElement, bytes: Uint8Array) {
  const kind = sniff(bytes);
  if (kind === 'png' || kind === 'jpg') {
    const img = document.createElement('img');
    img.className = 'clash-picture';
    img.alt = 'Their version of the picture';
    img.src = URL.createObjectURL(new Blob([bytes as BlobPart], { type: kind === 'png' ? 'image/png' : 'image/jpeg' }));
    into.replaceChildren(img);
  } else if (kind === 'pdf') {
    const task = pdfFromBytes(bytes.slice());
    void task.promise
      .then(async (doc) => {
        const page = await doc.getPage(1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: (600 * (window.devicePixelRatio || 1)) / base.width });
        const canvas = document.createElement('canvas');
        canvas.className = 'clash-picture';
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport }).promise;
        into.replaceChildren(canvas);
      })
      .catch(() => (into.textContent = 'Couldn’t show their picture.'))
      .finally(() => void task.promise.then(() => task.destroy(), () => {}));
  } else into.textContent = 'Their file isn’t a PDF, PNG or JPG inside.';
}

function clashBox(c: Clash, html: string | null, marked: boolean): HTMLElement {
  const kind = c.kind ?? 'changed';
  const words = clashWords(kind, c.where, c.by, !!c.picture, marked);
  const box = document.createElement('div');
  box.className = 'clash-theirs';
  box.dataset.kind = kind;
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', kind === 'deleted-there' ? `Deleted on ${c.where}` : `The version on ${c.where}`);
  box.contentEditable = 'false';
  const head = document.createElement('div');
  head.className = 'clash-head';
  head.textContent = words.head;
  box.append(head);
  if (c.picture) {
    const pic = document.createElement('div');
    pic.className = 'clash-text clash-picture-box';
    if (c.width) pic.style.setProperty('--fig-width', c.width);
    pic.textContent = 'Reading their picture…';
    void c.picture().then(
      (b) => drawPicture(pic, b),
      () => (pic.textContent = 'Couldn’t read their picture.'),
    );
    box.append(pic);
  } else if (html !== null) {
    const text = document.createElement('div');
    text.className = 'clash-text';
    text.innerHTML = html;
    box.append(text);
  }
  const row = document.createElement('div');
  row.className = 'clash-row';
  const said = document.createElement('span');
  said.textContent = words.said;
  const spacer = document.createElement('span');
  spacer.className = 'spacer';
  const button = (keep: Choice) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.tabIndex = 0;
    b.className = 'text-btn bordered';
    b.textContent = choiceLabel(keep, c.where);
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => c.onPick?.(keep));
    return b;
  };
  row.append(said, spacer, ...CHOICES[kind].map(button));
  box.append(row);
  return box;
}

function decorations(state: EditorState): DecorationSet {
  const marks = key.getState(state) ?? [];
  if (marks.length === 0) return DecorationSet.empty;
  // A \ref in their version prints the number the editor gives it.
  const numbers = numbersKey.getState(state);
  const ref: Ref = (command, k) => (numbers ? refText(numbers, command, k) : null);
  const decos: Decoration[] = [];
  for (const mark of marks) {
    const at = findBlock(state.doc, mark.id);
    if (!at) continue;
    const end = at.pos + at.node.nodeSize;
    if ('came' in mark) {
      decos.push(Decoration.node(at.pos, end, { class: 'came-in', 'data-came': mark.came }));
      continue;
    }
    const c = mark.clash;
    const kind = c.kind ?? 'changed';
    decos.push(Decoration.node(at.pos, end, { class: 'clash', 'data-clash': kind === 'deleted-here' ? `From ${c.where}` : 'Yours' }));
    if (c.last === false) continue;
    // The words that differ, for one paragraph against the other version;
    // none for a picture, nor for blocks added on both sides that share
    // little (all of them would be marked).
    const words = (kind === 'changed' || kind === 'added') && !c.picture;
    const ours = words && at.node.isTextblock ? blockWords(at.node, at.pos) : [];
    const theirsWords = wordsOf(c.theirs).map((w) => w.text);
    const yoursWords = c.yours !== undefined ? wordsOf(c.yours).map((w) => w.text) : null;
    const both = sameWords((yoursWords ?? ours.map((w) => w.text)).map(same), theirsWords.map(same));
    const shared = both.a.filter(Boolean).length;
    const marked = words && (kind !== 'added' || 2 * shared >= Math.min(both.a.length, both.b.length));
    const kept = marked
      ? sameWords(
          ours.map((w) => same(w.text)),
          theirsWords.map(same),
        ).a
      : ours.map(() => true);
    // Neighbouring changed words are one mark, as in the other version.
    for (let i = 0; i < ours.length; i++) {
      if (kept[i]) continue;
      let j = i;
      while (j + 1 < ours.length && !kept[j + 1]) j++;
      decos.push(Decoration.inline(ours[i].from, ours[j].to, { class: 'clash-word' }));
      i = j;
    }
    const oursText = marked ? (yoursWords ?? (ours.length ? ours.map((w) => w.text) : wordsOf(at.node.textContent).map((w) => w.text))) : null;
    const html = !words ? null : at.node.type.name === 'paragraph' ? theirsHtml(c.theirs, oursText, ref) : `<pre class="clash-latex">${latexHtml(c.theirs, oursText)}</pre>`;
    decos.push(Decoration.widget(end, () => clashBox(c, html, marked), { side: -1, ignoreSelection: true, stopEvent: () => true, key: `clash-${mark.id}-${kind}-${c.theirs.length}-${marked}` }));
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

// The marks shown now.
export function gitMarksOf(editor: Editor): GitMark[] {
  return key.getState(editor.state) ?? [];
}

// Shows `marks` in place of the ones shown.
export function setGitMarks(editor: Editor, marks: GitMark[]): void {
  editor.view.dispatch(editor.state.tr.setMeta(key, marks).setMeta('addToHistory', false));
}
