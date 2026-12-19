// Going between the PDF and the text (docs/SPEC.md, "Going between the PDF
// and the text"; v0.5 step 3): the SyncTeX record read, a spot of the PDF
// turned into a block and a block into boxes on the PDF, the letters around
// a click found in the block's text, and the editor's selection there.
//
// The records are real ones, stored by scripts/sync-fixtures.ts from seven
// sample files (two columns, theorems, wide circuits shrunk to fit, a file
// written by hand) compiled with pdfLaTeX and with Tectonic, with where
// pdf.js found each word of their PDFs. The test for both ways: each word,
// sent through the record, lands in a block whose own lines of the file
// hold it, and each block's boxes lead back to it. Then the pieces, on
// records and documents made here.

import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { schemaExtensions } from '../src/editor/schema.ts';
import { toEditorContent } from '../src/editor/convert.ts';
import { blockAtCursor, blockIds, findBlock, selectionFor, textBefore } from '../src/editor/sync.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, emptyLayout, writeDocument } from '../src/latex/write.ts';
import type { Layout } from '../src/latex/write.ts';
import type { TexDocument } from '../src/latex/model.ts';
import { boxesOf, endBefore } from '../src/sync/boxes.ts';
import type { Placing } from '../src/sync/boxes.ts';
import { asOneFile, blockAtLine, keepFor, linesOf, listsIn } from '../src/sync/lines.ts';
import { endOfBefore, findSpot, fold, foldText, mathLetters } from '../src/sync/match.ts';
import { textAround, textIn } from '../src/sync/pdfText.ts';
import { gunzip, lineAt, readSynctex, rectsFor, tagOf } from '../src/sync/synctex.ts';
import { SIDES, lineSpan, piecesOf, textArea } from '../src/sync/cut.ts';
import type { PageRect, Synctex } from '../src/sync/synctex.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const stored = (f: string) => new URL(`./fixtures/sync/${f}`, import.meta.url);
const schema = getSchema(schemaExtensions);

// A sample file as the compile saw it: its blocks, where each sat, and the
// record and words of its PDF.
async function compiled(name: string, engine: 'pdflatex' | 'tectonic') {
  const text = fixture(`${name}.tex`);
  const doc = readDocument(text);
  const layout = emptyLayout();
  expect(writeDocument(doc, layout)).toBe(text);
  const sync = readSynctex(await gunzip(new Uint8Array(readFileSync(stored(`${name}.${engine}.synctex.gz`)))));
  const tag = tagOf(sync, `/build/${name}.tex`);
  const words = (JSON.parse(readFileSync(stored(`${name}.${engine}.words.json`), 'utf8')) as [string, number, number, number][]).map(([w, page, x, y]) => ({ w, page, x, y }));
  return { text, doc, layout, sync, tag: tag!, words, lines: text.split('\n') };
}

// The letters of lines `from` to `to` (the first line is 1).
const letters = (lines: string[], from: number, to: number) => foldText(lines.slice(from - 1, to).join('\n'));

// A text's words of three letters or more, folded; an apostrophe ends none.
const wordsOf = (text: string) =>
  [...text.replace(/['’]/g, '')]
    .map((c) => fold(c) || ' ')
    .join('')
    .split(' ')
    .filter((w) => w.length >= 3);

// The kind of every block, a theorem's own blocks included.
const kindsOf = (doc: TexDocument) => {
  const kinds = new Map<string, string>();
  for (const b of doc.blocks) {
    kinds.set(b.id, b.kind);
    if (b.kind === 'theorem') for (const own of b.blocks) kinds.set(own.id, own.kind);
  }
  return kinds;
};
const TEXT = new Set(['paragraph', 'heading']);

// What src/sync/boxes.ts needs, from the file's own lines (a block's letters)
// and the PDF's words (the text in a box).
function placing({ doc, layout, sync, tag, words, lines }: Awaited<ReturnType<typeof compiled>>): Placing {
  const kinds = kindsOf(doc);
  return {
    sync,
    tag,
    layout,
    block: (id) => {
      const own = linesOf(layout, id);
      if (!own) return null;
      const text = foldText(lines.slice(own.from - 1, own.to).join('\n'));
      return { text: TEXT.has(kinds.get(id)!), letters: { text, at: [...text].map((_, i) => i) } };
    },
    textIn: async (r) =>
      words
        .filter((w) => w.page === r.page && w.x >= r.x && w.x <= r.x + r.w && w.y >= r.y && w.y <= r.y + r.h)
        .map((w) => w.w)
        .join(' '),
  };
}

// Every block id the layout has, a theorem's own blocks included.
const allIds = (layout: Layout) => [...layout.blocks.map((b) => b.id), ...(layout.inner ?? []).map((b) => b.id)];

const FILES = ['grover-sample', 'theorems-amsthm', 'theorems-ieee', 'revtex-prl-numbers', 'hand-written', 'circuits', 'two-columns'];
// How many words of each PDF the test tries at least (of 133, 94, 58, 57,
// 159 and 81 on 2026-12-09, and 436 in two-columns on 2026-12-18), so a change that skips most of them shows.
const WORDS_TRIED: Record<string, number> = { 'grover-sample': 120, 'theorems-amsthm': 85, 'theorems-ieee': 50, 'revtex-prl-numbers': 50, 'hand-written': 140, circuits: 70, 'two-columns': 420 };
const ENGINES = ['pdflatex', 'tectonic'] as const;

describe.each(FILES.flatMap((f) => ENGINES.map((e) => [f, e] as const)))('%s with %s', (name, engine) => {
  it('names the build copy, with pages of boxes', async () => {
    const { sync, tag, words } = await compiled(name, engine);
    expect(tag).not.toBeNull();
    expect(sync.pages.size).toBe(Math.max(...words.map((w) => w.page)));
    expect([...sync.pages.values()].every((p) => p.boxes.length > 0)).toBe(true);
  });

  it('takes each word of the PDF to a block whose lines hold it', async () => {
    const { doc, layout, sync, tag, words, lines } = await compiled(name, engine);
    const bodyWords = new Set(wordsOf(lines.slice(layout.preambleEnd, layout.endLine - 1).join('\n')));
    const keep = keepFor(layout, tag);
    const first = new Map((layout.inner ?? []).map((b) => [b.id, layout.blocks.find((t) => t.id === b.parent)!.line]));
    const order = allIds(layout).sort((a, b) => linesOf(layout, a)!.from - linesOf(layout, b)!.from);
    const kinds = kindsOf(doc);
    const source = (id: string) => {
      const own = linesOf(layout, id)!;
      const text = foldText(lines.slice(own.from - 1, own.to).join('\n'));
      return { text, at: [...text].map((_, i) => i) };
    };
    let tried = 0;
    const missed: string[] = [];
    for (const [i, { w, page, x, y }] of words.entries()) {
      // Words TeX writes itself ("Figure", natbib's "and") aren't the
      // body's, nor those printed from another file (the .bbl's list).
      const parts = wordsOf(w);
      if (!parts.length || !parts.every((p) => bodyWords.has(p)) || lineAt(sync, page, x, y)?.tag !== tag) continue;
      tried++;
      const f = foldText(w);
      const at = lineAt(sync, page, x, y, keep);
      let id = at && blockAtLine(layout, at.line);
      // As the app does (src/editor/sync.ts, textBefore): the record gave
      // the first line of a block that isn't text; the words from this one
      // on may end the text block before.
      const prev = id ? order[order.indexOf(id) - 1] : undefined;
      if (id && prev && at!.line === linesOf(layout, id)!.from && !TEXT.has(kinds.get(id)!) && TEXT.has(kinds.get(prev)!)) {
        const after = words.slice(i).filter((n) => n.page === page).slice(0, 8).map((n) => n.w).join(' ');
        if (endOfBefore(source(prev), source(id), after) !== null) id = prev;
      }
      const own = id ? linesOf(layout, id) : null;
      const held = own ? lines.slice(own.from - 1, own.to).join('\n') : '';
      if (foldText(held).includes(f)) continue;
      // \maketitle sets the title and authors, wherever the file has them
      // (in the preamble, or before it in a front block).
      if (own && held.includes('\\maketitle') && letters(lines, 1, own.from).includes(f)) continue;
      // A theorem's heading ("Lemma 2.") is set on its first line of text.
      const head = id ? first.get(id) : undefined;
      if (head && letters(lines, head, head).includes(f)) continue;
      missed.push(`${w} (page ${page}, line ${at?.line})`);
    }
    expect(tried).toBeGreaterThan(WORDS_TRIED[name]);
    expect(missed).toEqual([]);
  });

  it('draws each block over its words, a paragraph’s last line before a display included', async () => {
    const c = await compiled(name, engine);
    const { layout, sync, tag, words, lines } = c;
    const bodyWords = new Set(wordsOf(lines.slice(layout.preambleEnd, layout.endLine - 1).join('\n')));
    const keep = keepFor(layout, tag);
    const p = placing(c);
    const inside = (r: PageRect, w: { page: number; x: number; y: number }) => r.page === w.page && w.x >= r.x - 1 && w.x <= r.x + r.w + 1 && w.y >= r.y - 1 && w.y <= r.y + r.h + 1;
    const boxes = new Map<string, PageRect[]>();
    let tried = 0;
    let moved = 0;
    const outside: string[] = [];
    for (const word of words) {
      const parts = wordsOf(word.w);
      if (!parts.length || !parts.every((n) => bodyWords.has(n)) || lineAt(sync, word.page, word.x, word.y)?.tag !== tag) continue;
      // As the app does (src/view/useSync.ts, blockAt): the block the
      // record gives, or the text block before when the word is on that
      // block's last line.
      const at = lineAt(sync, word.page, word.x, word.y, keep);
      let id = at && blockAtLine(layout, at.line);
      if (!id) continue;
      const given = id;
      if (at!.line === linesOf(layout, id)!.from) {
        const end = await endBefore(p, id);
        if (end && inside(end.rect, word)) id = end.id;
      }
      tried++;
      for (const b of [id, given]) if (!boxes.has(b)) boxes.set(b, await boxesOf(p, b));
      if (!boxes.get(id)!.some((r) => inside(r, word))) outside.push(`${word.w} (page ${word.page}, line ${at!.line})`);
      // The block the record gave no longer has the line.
      if (id !== given) {
        moved++;
        if (boxes.get(given)!.some((r) => inside(r, word))) outside.push(`${word.w} also in ${given}`);
      }
    }
    expect(tried).toBeGreaterThan(WORDS_TRIED[name]);
    expect(outside).toEqual([]);
    // Such a line in one of the records: "where", before theorems-ieee's
    // equation, with pdfLaTeX.
    expect(moved).toBe(name === 'theorems-ieee' && engine === 'pdflatex' ? 1 : 0);
  });

  it('draws each block where its words are, and its boxes lead back to it', async () => {
    const { layout, sync, tag } = await compiled(name, engine);
    const keep = keepFor(layout, tag);
    const parent = new Map((layout.inner ?? []).map((b) => [b.id, b.parent]));
    let boxes = 0;
    const wrong: string[] = [];
    for (const id of allIds(layout)) {
      const own = linesOf(layout, id)!;
      for (const r of rectsFor(sync, tag, own.from, own.to)) {
        boxes++;
        const at = lineAt(sync, r.page, r.x + r.w / 2, r.y + r.h / 2, keep);
        const back = at && blockAtLine(layout, at.line);
        // A theorem's box may hold one of its own blocks, and one of its
        // blocks' its heading.
        if (back !== id && parent.get(back ?? '') !== id && parent.get(id) !== back) wrong.push(`${id} → ${back}`);
      }
    }
    expect(boxes).toBeGreaterThan(0);
    expect(wrong).toEqual([]);
  });
});


// ---- The record --------------------------------------------------------------

// A page with three lines and a circuit shrunk to fit, in scaled points
// (65781.76 to a point): 4736286 is 72pt.
const RECORD = `SyncTeX Version:1
Input:1:/build/./doc.tex
Input:2:/tex/article.cls
Output:pdf
Unit:1
X Offset:0
Y Offset:0
Content:
!120
{1
[1,40:4736286,50000000:30000000,45000000,0
(1,12:4736286,10000000:30000000,500000,100000
g1,10:6000000,10000000
g1,10:9000000,10000000
k1,11:12000000,10000000:300000
g1,12:30000000,10000000
)
(1,20:4736286,11000000:30000000,500000,100000
g1,19:6000000,11000000
x1,20:7000000,11000000
k1,20:34000000,11000000:1000
)
(1,30:4736286,13000000:30000000,500000,100000
(1,30:4736286,13000000:0,500000,100000
(1,31:4736286,13000000:90000000,1500000,300000
g1,31:5000000,13000000
)
)
)
]
}1
`;
const pt = (sp: number) => sp / 65781.76;

describe('the record', () => {
  const sync: Synctex = readSynctex(RECORD);
  const page = sync.pages.get(1)!;

  it('is unzipped in the page', async () => {
    expect(await gunzip(new Uint8Array(gzipSync(RECORD)))).toBe(RECORD);
  });

  it('reads the files and the boxes, in points from the top-left', () => {
    expect(tagOf(sync, '/build/doc.tex')).toBe(1);
    expect(tagOf(sync, '/build/other.tex')).toBeNull();
    expect(page.boxes.length).toBe(5);
    const first = page.boxes[0];
    expect(first.x).toBeCloseTo(72);
    expect(first.y).toBeCloseTo(pt(10000000));
    expect(first.w).toBeCloseTo(pt(30000000));
  });

  it('gives a line of a paragraph the line most of its words came from, not where TeX broke it', () => {
    expect(page.boxes[0].line).toBe(12);
    expect(page.boxes[0].owner).toBe(10);
    // Half its marks from the break line, rebuilt there: still the words' line.
    expect(page.boxes[1].owner).toBe(19);
  });

  it('finds the line at a point: the glue or kern just left of it', () => {
    const y = pt(10000000) - 2;
    expect(lineAt(sync, 1, pt(7000000), y)?.line).toBe(10);
    expect(lineAt(sync, 1, pt(13000000), y)?.line).toBe(11);
    // The last word: the glue before it, not the closing glue's line.
    expect(lineAt(sync, 1, pt(29000000), y)?.line).toBe(11);
    // Past the closing glue: the line the box belongs to.
    expect(lineAt(sync, 1, pt(32000000), y)?.line).toBe(10);
    // A word's piece TeX rebuilt at the break doesn't count.
    expect(lineAt(sync, 1, pt(7500000), pt(11000000) - 2)?.line).toBe(19);
    // Off every box: the nearest.
    expect(lineAt(sync, 1, 600, y)?.line).toBe(10);
    expect(lineAt(sync, 2, 100, 100)).toBeNull();
  });

  it('leaves out a box scaled to fit, which the record has at its size before', () => {
    expect(page.boxes[4].scaled).toBe(true);
    expect(page.boxes[2].scaled).toBe(false);
    // Above the third line, where only the unscaled circuit would be: the
    // nearest line, not the circuit.
    expect(lineAt(sync, 1, 300, pt(13000000) - 10)?.line).toBe(30);
    expect(rectsFor(sync, 1, 31, 31)).toEqual([]);
  });

  it('keeps only the lines asked for', () => {
    expect(lineAt(sync, 1, pt(13000000), pt(10000000) - 2, (_t, line) => line !== 11)?.line).toBe(10);
  });

  it('draws lines as the boxes that belong to them, not the boxes inside those', () => {
    const [r] = rectsFor(sync, 1, 10, 12);
    expect(rectsFor(sync, 1, 10, 12).length).toBe(1);
    expect(r).toMatchObject({ page: 1 });
    expect(r.x).toBeCloseTo(72);
    expect(r.y).toBeCloseTo(pt(10000000 - 500000));
    expect(r.h).toBeCloseTo(pt(600000));
    expect(rectsFor(sync, 1, 30, 31).length).toBe(1);
    expect(rectsFor(sync, 1, 13, 18)).toEqual([]);
    expect(rectsFor(sync, 2, 10, 12)).toEqual([]);
  });

  it('takes in a list label, which hangs out of its line, but not a number in the margin', () => {
    const line = (label: string) =>
      readSynctex(['SyncTeX Version:1', 'Input:1:/build/doc.tex', 'Content:', '{1', '[1,9:0,50000000:40000000,50000000,0', '(1,9:9000000,10000000:30000000,500000,100000', label, 'g1,9:12000000,10000000', ')', ']', '}1'].join('\n'));
    const [hung] = rectsFor(line('(1,9:7000000,10000000:1800000,500000,0\ng1,9:7000000,10000000\n)'), 1, 9, 9);
    const [plain] = rectsFor(line('(1,9:3000000,10000000:1000000,500000,0\ng1,9:3000000,10000000\n)'), 1, 9, 9);
    expect(plain.x - hung.x).toBeCloseTo(pt(2000000) - pt(0));
    expect(hung.x + hung.w).toBeCloseTo(plain.x + plain.w);
  });
});

// ---- Lines and blocks -----------------------------------------------------------

describe('lines and blocks', () => {
  // \begin{document} on line 3; a theorem on lines 8 to 13 with two blocks
  // of its own; \end{document} on 16.
  const layout: Layout = {
    preambleEnd: 3,
    blocks: [
      { id: 'a', line: 5 },
      { id: 't', line: 8 },
      { id: 'b', line: 14 },
    ],
    endLine: 16,
    inner: [
      { id: 't1', line: 9, parent: 't' },
      { id: 't2', line: 11, parent: 't' },
    ],
  };

  it('gives each line its innermost block, none in the preamble or after the end', () => {
    expect([2, 3, 4, 5, 7, 8, 9, 10, 11, 13, 14, 15, 16, 17].map((n) => blockAtLine(layout, n))).toEqual([null, null, 'a', 'a', 'a', 't', 't1', 't1', 't2', 't2', 'b', 'b', null, null]);
  });

  it('gives each block its lines, a theorem\u2019s last block keeping its \\end', () => {
    expect(linesOf(layout, 'a')).toEqual({ from: 5, to: 7 });
    expect(linesOf(layout, 't')).toEqual({ from: 8, to: 13 });
    expect(linesOf(layout, 't1')).toEqual({ from: 9, to: 10 });
    expect(linesOf(layout, 't2')).toEqual({ from: 11, to: 13 });
    expect(linesOf(layout, 'b')).toEqual({ from: 14, to: 15 });
    expect(linesOf(layout, 'new')).toBeNull();
  });

  it('keeps clicks to the file\u2019s body', () => {
    const keep = keepFor(layout, 1);
    expect([keep(1, 4), keep(1, 15), keep(1, 3), keep(1, 16), keep(2, 5)]).toEqual([true, true, false, false, false]);
  });
});

describe('the layout of a theorem\u2019s own blocks', () => {
  const check = (doc: TexDocument) => {
    const layout = emptyLayout();
    const lines = writeDocument(doc, layout).split('\n');
    const theorems = doc.blocks.filter((b) => b.kind === 'theorem');
    const own = theorems.flatMap((t) => t.blocks.map((b) => ({ b, parent: t.id })));
    expect(layout.inner!.map((b) => [b.id, b.parent])).toEqual(own.map(({ b, parent }) => [b.id, parent]));
    for (const { b } of own) {
      const at = layout.inner!.find((x) => x.id === b.id)!.line;
      expect(foldText(lines[at - 1])).toContain(foldText(b.source ?? blockLatex(b)).slice(0, 6));
    }
  };

  it('puts each on the line its text starts on, as read', () => {
    const doc = readDocument(fixture('theorems-amsthm.tex'));
    expect(doc.blocks.filter((b) => b.kind === 'theorem').length).toBe(8);
    check(doc);
  });

  it('and as written fresh after an edit', () => {
    const doc = readDocument(fixture('theorems-amsthm.tex'));
    check({ ...doc, blocks: doc.blocks.map((b) => (b.kind === 'theorem' ? { ...b, source: undefined, blocks: b.blocks.map((o) => ({ ...o, source: undefined })) } : b)) });
  });
});

// ---- Letters ---------------------------------------------------------------------

describe('the letters around a click', () => {
  const lettersOf = (text: string) => {
    const t = foldText(text);
    return { text: t, at: [...t].map((_, i) => i) };
  };

  it('folds accents, ligatures and case; drops the rest', () => {
    expect([fold('É'), fold('ﬁ'), fold('-'), fold('7')]).toEqual(['e', 'fi', '', '7']);
    expect(foldText('Grover’s search, $N$')).toBe('groverssearchn');
    expect(foldText(mathLetters('\\frac{\\pi}{4}\\sqrt{N}'))).toBe('4n');
  });

  it('finds the spot by the text either side, the nearer one when it comes twice', () => {
    const hay = lettersOf('The marked item is marked again.');
    expect(findSpot(hay, 'The marked item is ', 'marked again.')).toBe(15);
    expect(findSpot(hay, '', 'marked', 0)).toBe(3);
    expect(findSpot(hay, '', 'marked', 1)).toBe(15);
    // One side alone, when the other isn't in the block.
    expect(findSpot(hay, 'item is ', '∑ ∫ ⊗ xyzw')).toBe(15);
    expect(findSpot(hay, 'qqqq', 'zzzz')).toBeNull();
  });

  it('takes a paragraph\u2019s last words back from the equation after it', () => {
    const prev = lettersOf('Each iteration turns the state by an angle 2, where');
    const eq = lettersOf(mathLetters('\\sin\\theta = \\frac{1}{\\sqrt{N}}.'));
    expect(endOfBefore(prev, eq, 'where sin θ = 1/√N. (1)')).toBe(prev.text.length - 5);
    const two = lettersOf('as the figure shows here');
    expect(endOfBefore(two, eq, 'shows here sin θ = 1')).toBe(two.text.length - 9);
    expect(endOfBefore(prev, eq, 'sin θ = 1/√N. (1)')).toBeNull();
    expect(endOfBefore(prev, lettersOf('where the state is'), 'where the state')).toBeNull();
    expect(endOfBefore(lettersOf('in'), eq, 'in')).toBeNull();
    // A short last word alone on its line: the whole line is the paragraph's end.
    expect(endOfBefore(lettersOf('one Grover iteration finds it.'), lettersOf(''), 'it.')).toBe(23);
    expect(endOfBefore(lettersOf('one Grover iteration finds it.'), lettersOf(''), 'it is')).toBeNull();
  });

  it('reads the PDF\u2019s text either side of a click: a word\u2019s start on it, the line\u2019s end past it', async () => {
    // A page as pdf.js gives it: runs of text with their baseline (from the
    // foot of the page) and width; a 792-point page, 10-point type.
    const run = (str: string, x: number, base: number, width: number) => ({ str, transform: [10, 0, 0, 10, x, 792 - base], width, height: 10, hasEOL: true });
    const page = {
      getTextContent: async () => ({ items: [run('Each iteration applies the oracle,', 100, 100, 160), run('and then the diffusion operator', 100, 112, 140), run('After k iterations', 100, 124, 80)] }),
      getViewport: () => ({ convertToViewportPoint: (x: number, y: number) => [x, 792 - y] }),
    } as unknown as Parameters<typeof textAround>[0];
    const on = await textAround(page, 175, 110); // in "diffusion"
    expect(on.before.endsWith('and then the ')).toBe(true);
    expect(on.after.startsWith('diffusion operator')).toBe(true);
    const past = await textAround(page, 330, 110); // 90 points past "operator"
    expect(past.before.endsWith('diffusion operator')).toBe(true);
    expect(past.after.trimStart().startsWith('After k')).toBe(true);
    expect(await textAround(page, 40, 110)).toEqual({ before: '', after: '' }); // 60 points into the margin
    // A last word alone on its line, then a display whose fraction's
    // numerator reaches up beside it (theorems-ieee.tex with pdfLaTeX): right
    // of the word is still the line's end.
    const display = {
      getTextContent: async () => ({ items: [run('turns the state by an angle 2θ,', 50, 229, 250), run('where', 50, 241, 24), run('sin θ =', 147, 255, 30), run('1', 187, 248, 5)] }),
      getViewport: () => ({ convertToViewportPoint: (x: number, y: number) => [x, 792 - y] }),
    } as unknown as Parameters<typeof textAround>[0];
    const right = await textAround(display, 142, 238.5);
    expect(right.before.endsWith('where')).toBe(true);
    expect(right.after.trimStart().startsWith('sin')).toBe(true);
    // The text on a line, by the box SyncTeX gives it: the word alone.
    expect(await textIn(display, { x: 49, y: 233, w: 252, h: 11 })).toBe('where');
    expect(await textIn(page, { x: 99, y: 104, w: 200, h: 11 })).toBe('and then the diffusion operator');
  });
});

// ---- The editor --------------------------------------------------------------------

describe('the editor', () => {
  const stateOf = (file: string) => {
    const doc = readDocument(fixture(file));
    return { doc, state: EditorState.create({ doc: PMNode.fromJSON(schema, toEditorContent(doc)) }) };
  };
  const idWhere = (state: EditorState, test: (n: PMNode) => boolean) => {
    let id: string | null = null;
    state.doc.descendants((n) => {
      if (!id && n.attrs.id && test(n)) id = n.attrs.id as string;
      return !id;
    });
    return id!;
  };

  it('lists the blocks in order, a theorem\u2019s own after it', () => {
    const { doc, state } = stateOf('theorems-amsthm.tex');
    const ids = doc.blocks.flatMap((b) => [b.id, ...(b.kind === 'theorem' ? b.blocks.map((o) => o.id) : [])]);
    expect(blockIds(state.doc).slice(0, ids.length)).toEqual(ids);
    expect(findBlock(state.doc, ids[ids.length - 1])).not.toBeNull();
  });

  it('puts the cursor on the word clicked, the second of two when that one was', () => {
    const { state } = stateOf('grover-sample.tex');
    const id = idWhere(state, (n) => n.type.name === 'paragraph' && n.textContent.includes('marked. Checking'));
    const at = (spot: { before: string; after: string; near?: number }) => {
      const { selection } = selectionFor(state, id, spot)!;
      expect(selection).toBeInstanceOf(TextSelection);
      return state.doc.textBetween(selection.from, selection.$from.end());
    };
    expect(at({ before: 'the ', after: 'marked item with', near: 1 })).toMatch(/^marked item with/);
    // Past the paragraph's last word: its end, after the full stop.
    expect(at({ before: 'with high probability after about π 4 √N queries.', after: '2 One iteration', near: 1 })).toBe('');
    expect(at({ before: 'is ', after: 'marked. Checking', near: 0 })).toMatch(/^marked\. Checking/);
    // Text not found: as far in as the line clicked, at a word's start.
    const { selection: far } = selectionFor(state, id, { before: 'qqqq', after: 'zzzz', near: 0.75 })!;
    const { pos: start } = findBlock(state.doc, id)!;
    const into = state.doc.textBetween(start + 1, far.from);
    expect(into.length).toBeGreaterThan(state.doc.nodeAt(start)!.textContent.length / 2);
    expect(into.endsWith(' ')).toBe(true);
    // No spot: the block's start.
    const { selection, pos } = selectionFor(state, id)!;
    expect(selection.from).toBe(pos + 1);
    expect(selectionFor(state, 'gone')).toBeNull();
  });

  it('selects an equation or a figure whole, and knows the block at the cursor', () => {
    const { state } = stateOf('grover-sample.tex');
    for (const type of ['equation', 'circuit']) {
      const id = idWhere(state, (n) => n.type.name === type);
      const { selection } = selectionFor(state, id, { before: 'x', after: 'y' })!;
      expect(selection).toBeInstanceOf(NodeSelection);
      expect(blockAtCursor(state.apply(state.tr.setSelection(selection)))).toBe(id);
    }
    const para = idWhere(state, (n) => n.type.name === 'paragraph' && n.textContent.length > 20);
    const inside = state.apply(state.tr.setSelection(selectionFor(state, para)!.selection));
    expect(blockAtCursor(inside)).toBe(para);
  });

  it('takes a click on an equation\u2019s line back to the paragraph when its last words were clicked', () => {
    const { state } = stateOf('theorems-ieee.tex');
    const eq = idWhere(state, (n) => n.type.name === 'equation');
    const para = idWhere(state, (n) => n.type.name === 'paragraph' && n.textContent.startsWith('Each iteration turns'));
    expect(textBefore(state.doc, eq, 'where sin θ = 1/√N. (1)')).toBe(para);
    expect(textBefore(state.doc, eq, 'sin θ = 1/√N. (1)')).toBeNull();
    expect(textBefore(state.doc, para, 'where')).toBeNull();
  });
});

// Raw LaTeX shown as printed (2026-12-17): a block's piece is cut from the
// page's text area, as wide as its lines and a little more. The area holds every word of the
// PDF but the page number, which the record files under the block that was
// being read when the page was finished.
describe.each(FILES.flatMap((f) => ENGINES.map((e) => [f, e] as const)))('the text area: %s with %s', (name, engine) => {
  it('holds every word but the page number, within its lines', async () => {
    const { sync, tag, words } = await compiled(name, engine);
    for (const n of sync.pages.keys()) {
      const area = textArea(sync, n)!;
      const span = lineSpan(sync, tag, n)!;
      const on = words.filter((w) => w.page === n);
      const outside = on.filter((w) => w.y < area.top - 1 || w.y > area.bottom + 1).map((w) => w.w);
      expect(outside.length).toBeLessThanOrEqual(1);
      expect(outside.every((w) => w === String(n))).toBe(true);
      expect(on.filter((w) => w.x < span.x - SIDES.left || w.x > span.x + span.w + SIDES.right - 8)).toEqual([]); // a sign's start, so a character's width short of the edge
    }
  });
});

// The words in each piece of raw block `nth` of a two-column page: its own
// and no other's.
describe.each(ENGINES)('pieces on a page of two columns, with %s', (engine) => {
  const read = async (nth: number) => {
    const all = await compiled('two-columns', engine);
    const raw = all.doc.blocks.filter((b) => b.kind === 'raw')[nth];
    const pieces = piecesOf(all.sync, all.tag, await boxesOf(placing(all), raw.id));
    return pieces.map((p) => ({ column: p.column, text: all.words.filter((w) => w.page === p.page && w.x > p.x && w.x < p.x + p.w && w.y > p.y && w.y < p.y + p.h).map((w) => w.w).join(' ') }));
  };
  it('hold one column, a footnote’s text a piece of its own', async () => {
    expect(await read(0)).toEqual([
      { column: true, text: 'Raw in the first column 1' },
      { column: true, text: '1 Its footnote, at the foot of the column.' },
    ]);
    expect(await read(2)).toEqual([{ column: true, text: 'Raw in the second column' }]);
  });
  it('give a block that runs into the next column two pieces', async () => {
    const pieces = await read(1);
    expect(pieces.map((p) => p.column)).toEqual([true, true]);
    const sentences = pieces.map((p) => p.text).join(' ').match(/\b\d+\.\d+/g)!;
    expect(sentences).toEqual(Array.from({ length: 18 }, (_, i) => `3.${i + 1}`));
  });
  it('give a block that runs onto the next page its own lines of both', async () => {
    // TeX files the box around the first page's columns under this block.
    const pieces = await read(3);
    expect(pieces.every((p) => p.column)).toBe(true);
    const sentences = pieces.map((p) => p.text).join(' ').match(/\b\d+\.\d+/g)!;
    expect(sentences).toEqual(Array.from({ length: 70 }, (_, i) => `6.${i + 1}`));
  });
});

// A contents list, a list of figures: TeX sets them from files it writes.
describe.each(ENGINES)('lists TeX makes, with %s', (engine) => {
  it('are in the piece of the block that asks for them, and a click on one goes there', async () => {
    const all = await compiled('contents', engine);
    const raw = all.doc.blocks.flatMap((b) => (b.kind === 'raw' ? [b] : []));
    asOneFile(all.sync, all.tag, '/build/contents.tex', all.layout, listsIn(raw, all.layout));
    const text = async (id: string) =>
      piecesOf(all.sync, all.tag, await boxesOf(placing(all), id)).map((p) => all.words.filter((w) => w.page === p.page && w.x > p.x && w.x < p.x + p.w && w.y > p.y && w.y < p.y + p.h && !/^\.+$/.test(w.w)).map((w) => w.w).join(' '));
    expect(await text(raw[0].id)).toEqual(['Contents 1 The search 1 1.1 The oracle 1 2 What it costs 1']);
    expect(await text(raw.at(-1)!.id)).toEqual(['List of Figures 1 The circuit. 1']);
    const entry = all.words.find((w) => w.w === 'oracle')!;
    expect(blockAtLine(all.layout, lineAt(all.sync, entry.page, entry.x, entry.y, keepFor(all.layout, all.tag))!.line)).toBe(raw[0].id);
  });
});
