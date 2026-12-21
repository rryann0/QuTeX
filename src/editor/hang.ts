// Closing punctuation right after inline math stays on the math's line (his
// pick, 2026-12-06; docs/SPEC.md, "The main window"). WebKit allows a line
// break after any piece of math, as KaTeX draws it in inline-blocks, and
// nothing in CSS takes that break away. `hanging-punctuation` (styles.css)
// lets a comma or full stop that is too wide hang into the margin, but no
// other mark. So once the text is laid out, a run of closing punctuation that
// went to the next line gets a negative right margin as wide as itself: it
// then takes no room, goes back up beside the math, and hangs into the margin
// as a comma does. Only the view changes, through a decoration: the document
// and the saved file don't.

import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { EditorView } from '@tiptap/pm/view';

// What may follow math with no space and must not start a line.
const CLOSING = /^[.,;:!?)\]’”'"]+/;

interface Run {
  math: number; // the inline math's position
  from: number; // the punctuation straight after it
  to: number;
}

// The runs in the given top-level ranges, or in the whole document.
function runsIn(doc: PMNode, ranges: [number, number][] | null): Run[] {
  const runs: Run[] = [];
  const look = (node: PMNode, pos: number) => {
    if (!node.isTextblock) return true;
    node.forEach((child, offset, i) => {
      if (child.type.name !== 'math' || i + 1 >= node.childCount) return;
      const next = node.child(i + 1);
      const m = next.isText ? CLOSING.exec(next.text!) : null;
      if (!m) return;
      const at = pos + 1 + offset;
      runs.push({ math: at, from: at + child.nodeSize, to: at + child.nodeSize + m[0].length });
    });
    return false;
  };
  if (!ranges) doc.descendants(look);
  else for (const [from, to] of ranges) doc.nodesBetween(from, to, look);
  return runs;
}

// The document ranges of top-level blocks, from their elements.
function rangesOf(view: EditorView, blocks: Set<Element>): [number, number][] {
  const doc = view.state.doc;
  const ranges: [number, number][] = [];
  for (const el of blocks) {
    if (el.parentNode !== view.dom) continue;
    let pos;
    try {
      pos = view.posAtDOM(el, 0);
    } catch {
      continue;
    }
    const $pos = doc.resolve(pos);
    const from = $pos.depth ? $pos.before(1) : pos;
    const node = doc.nodeAt(from);
    if (node) ranges.push([from, from + node.nodeSize]);
  }
  return ranges;
}

// Where lines end in the text block holding `el`.
function lineEnd(el: HTMLElement): number {
  let block: HTMLElement | null = el.parentElement;
  while (block && /^inline|^contents/.test(getComputedStyle(block).display)) block = block.parentElement;
  if (!block) return Infinity;
  const cs = getComputedStyle(block);
  return block.getBoundingClientRect().right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth);
}

export const hangKey = new PluginKey<DecorationSet>('hangAfterMath');

const describe = (set: DecorationSet) =>
  set
    .find()
    .map((d) => `${d.from}-${d.to}-${(d.spec as { width: number }).width}`)
    .join(' ');

// Whether the next word after a run sits on the run's line (`top`).
function nextBeside(view: EditorView, r: Run, top: number): boolean {
  const rest = view.state.doc.textBetween(r.to, view.state.doc.resolve(r.to).end(), undefined, '\ufffc');
  const skip = rest.length - rest.trimStart().length;
  if (skip >= rest.length) return false;
  return Math.abs(view.coordsAtPos(r.to + skip, 1).top - top) < 2;
}

// The runs that should hang, from what the page shows now: a run that starts
// a line below its math; and one that hangs already while it would not fit
// beside its math (with half a pixel to spare, so it can't flip back and
// forth) and still ends its line. One with the next word beside it would be
// drawn over that word: it is let go, and not hung again in this pass.
function wanted(view: EditorView, runs: Run[], current: DecorationSet, refused: Set<number>): Decoration[] {
  const ends = new Map<Element, number>();
  const decos: Decoration[] = [];
  for (const r of runs) {
    if (refused.has(r.from)) continue;
    const dom = view.nodeDOM(r.math);
    if (!(dom instanceof HTMLElement) || !dom.parentElement) continue;
    const rects = dom.getClientRects();
    if (!rects.length) continue;
    const math = rects[rects.length - 1];
    let start, end;
    try {
      start = view.coordsAtPos(r.from, 1);
      end = view.coordsAtPos(r.to, -1);
    } catch {
      continue;
    }
    const width = end.left - start.left;
    if (!(width > 0)) continue;
    const hung = current.find(r.from, r.to).length > 0;
    if (hung && nextBeside(view, r, start.top)) {
      refused.add(r.from);
      continue;
    }
    const below = (start.top + start.bottom) / 2 > math.bottom - 1 && start.left < math.right;
    if (!ends.has(dom.parentElement)) ends.set(dom.parentElement, lineEnd(dom));
    const tooWide = math.right + width > ends.get(dom.parentElement)! - 0.5;
    // A whole pixel or more, so a run measured a little differently on
    // another line keeps its margin.
    const margin = Math.ceil(width);
    if (below || (hung && tooWide)) decos.push(Decoration.inline(r.from, r.to, { class: 'hang', style: `margin-right: -${margin}px` }, { width: margin }));
  }
  return decos;
}

// Hanging one run can move the lines after it, so the runs are laid out
// again until nothing changes (each change is drawn at once, before the
// next look), at most four times. Only runs in `ranges` (null: all) are
// measured; hangs elsewhere are kept as they are.
function measure(view: EditorView, ranges: [number, number][] | null) {
  const runs = runsIn(view.state.doc, ranges);
  const outside = (d: Decoration) => !!ranges && !ranges.some(([from, to]) => d.from >= from && d.to <= to);
  const refused = new Set<number>();
  for (let pass = 0; pass < 4; pass++) {
    const current = hangKey.getState(view.state)!;
    const next = DecorationSet.create(view.state.doc, [...current.find().filter(outside), ...wanted(view, runs, current, refused)]);
    if (describe(next) === describe(current)) return;
    view.dispatch(view.state.tr.setMeta(hangKey, next).setMeta('addToHistory', false));
  }
}

export const hangPlugin = new Plugin<DecorationSet>({
  key: hangKey,
  state: {
    init: () => DecorationSet.empty,
    apply: (tr, set) => (tr.getMeta(hangKey) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
  },
  props: { decorations: (state) => hangKey.getState(state) },
  view(view) {
    // A block's lines can move only when its page changes: its content or
    // attributes (a letter typed, math drawn by React after the change that
    // made it), or its size (the window made wider or narrower). So each
    // look measures the top-level blocks changed since the last one, and
    // the whole document at the start and when fonts arrive.
    let all = true;
    const dirty = new Set<Element>();
    let done = false;
    let frame = 0;
    const sized = new ResizeObserver((entries) => {
      for (const e of entries) dirty.add(e.target);
      schedule();
    });
    const note = (records: MutationRecord[]) => {
      for (const r of records) {
        if (r.target === view.dom) {
          r.addedNodes.forEach((n) => {
            if (!(n instanceof Element)) return;
            sized.observe(n);
            dirty.add(n);
          });
          r.removedNodes.forEach((n) => n instanceof Element && sized.unobserve(n));
          continue;
        }
        let n: Node | null = r.target;
        while (n && n.parentNode !== view.dom) n = n.parentNode;
        if (n instanceof Element) dirty.add(n);
      }
    };
    const run = () => {
      frame = 0;
      if (done || view.isDestroyed || view.composing || !view.dom.isConnected) return;
      note(changed.takeRecords());
      const ranges = all ? null : rangesOf(view, dirty);
      all = false;
      dirty.clear();
      if (!ranges || ranges.length) measure(view, ranges);
      changed.takeRecords(); // the hangs' own changes, measured already
    };
    // Once a frame, before it is drawn.
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(run);
    };
    const changed = new MutationObserver((records) => {
      note(records);
      schedule();
    });
    changed.observe(view.dom, { childList: true, subtree: true, characterData: true, attributes: true });
    for (const el of view.dom.children) sized.observe(el);
    const fonts = () => {
      all = true;
      schedule();
    };
    document.fonts?.addEventListener('loadingdone', fonts);
    schedule();
    return {
      destroy() {
        done = true;
        changed.disconnect();
        sized.disconnect();
        cancelAnimationFrame(frame);
        document.fonts?.removeEventListener('loadingdone', fonts);
      },
    };
  },
});
