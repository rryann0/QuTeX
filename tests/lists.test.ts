// Lists whose items have labels of their own and more than one paragraph
// (docs/SPEC.md, "List"; v0.5 step 7, round 2).

import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { itemLabelProblem, nextItemLabel } from '../src/latex/itemLabel.ts';
import type { Block, List } from '../src/latex/model.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';
import { emptyLayout, writeDocument } from '../src/latex/write.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { schemaExtensions } from '../src/editor/schema.ts';
import { allEdited } from '../scripts/blocks.ts';

const file = (body: string) => `\\documentclass{article}\n\\begin{document}\n${body}\n\\end{document}\n`;
const read = (body: string) => readDocument(file(body));
const list = (body: string): List => {
  const b = read(body).blocks[0];
  if (b.kind !== 'list') throw new Error(`${b.kind}: ${b.source}`);
  return b.list;
};
const kinds = (blocks: Block[] | undefined) => (blocks ?? []).map((b) => b.kind);
const written = (body: string) => writeDocument(allEdited(read(body))).split('\\begin{document}\n')[1].replace('\n\\end{document}\n', '');

describe('reading', () => {
  it('labels of their own', () => {
    const l = list('\\begin{enumerate}\n\\item[(i)] One.\n\\item [\\textbf{a]}] Two.\n\\item Three.\n\\end{enumerate}');
    expect(l.items.map((i) => i.label)).toEqual(['(i)', '\\textbf{a]}', undefined]);
  });
  it('displays, paragraphs and lists in an item', () => {
    const l = list('\\begin{itemize}\n\\item A\n\\[ x \\]\nmore.\n\nSecond.\n\\begin{itemize}\n\\item[-] in\n\\end{itemize}\nafter\n\\item \\begin{equation}y\\end{equation}\n\\end{itemize}');
    expect(kinds(l.items[0].blocks)).toEqual(['equation', 'paragraph', 'paragraph', 'list', 'paragraph']);
    expect(l.items[0].blocks!.map((b) => b.before)).toEqual(['join', 'join', 'paragraph', 'join', 'join']);
    expect(l.items[1].content).toEqual([]);
    expect(kinds(l.items[1].blocks)).toEqual(['equation']);
  });
  it('a blank line between items prints nothing', () => {
    expect(list('\\begin{itemize}\n\\item A\n\n\\item B\n  \n\\end{itemize}').items.map((i) => i.blocks)).toEqual([undefined, undefined]);
  });
  it('what an item can’t hold as a block is raw LaTeX in it', () => {
    expect(kinds(list('\\begin{itemize}\n\\item A\n\\begin{figure}\nx\n\\end{figure}\n\\end{itemize}').items[0].blocks)).toEqual(['raw']);
  });
});

describe('writing', () => {
  it('each kind of block under its item, raw LaTeX as it is', () => {
    const body = '\\begin{enumerate}\n  \\item[(i)] A\n  \\begin{equation}\n    x\n  \\end{equation}\n  more.\n\n  Second.\n  \\begin{itemize}\n    \\item in\n\\begin{verbatim}\n  kept\n\\end{verbatim}\n  \\end{itemize}\n  \\item B\n\\end{enumerate}';
    expect(written(body)).toBe(body);
  });
  it('text starting with [ isn’t read as a label', () => {
    const out = written('\\begin{itemize}\n  \\item {}[1] one\n\\end{itemize}');
    expect(list(out).items[0].label).toBeUndefined();
  });
  it('an edit to one item leaves the blocks in the others byte for byte', () => {
    const body = '\\begin{enumerate}\n\\item[(i)]   A\n   \\begin{equation}   x=1\n   \\end{equation}\n\\item B\n\\end{enumerate}';
    const doc = read(body);
    const schema = getSchema(schemaExtensions);
    const json = toEditorContent(doc);
    expect(writeDocument(fromEditor(schema.nodeFromJSON(json), doc))).toBe(file(body));
    json.content![0].content![1].content![0].content = [{ type: 'text', text: 'C' }];
    const out = writeDocument(fromEditor(schema.nodeFromJSON(json), doc));
    expect(out).toContain('\\item[(i)] A\n   \\begin{equation}   x=1\n   \\end{equation}\n');
    expect(out).toContain('\\item C');
  });
});

describe('numbering', () => {
  it('an equation in an item counts, and an item with its own label doesn’t', () => {
    const doc = read('\\begin{enumerate}\n\\item[x] A\\label{no}\n\\item B\\label{one}\n\\begin{equation}\\label{eq}x\\end{equation}\n\\begin{itemize}\\item \\begin{equation}\\label{in}y\\end{equation}\\end{itemize}\n\\item C\\label{two}\n\\end{enumerate}');
    const { labels } = numbering(doc.blocks, counting(doc.preamble));
    expect(Object.fromEntries(labels)).toMatchObject({ one: '1', two: '2', eq: '1', in: '2' });
  });
  it('the layout has the line of each block in an item', () => {
    const doc = read('\\begin{itemize}\n\\item A\n\\[ x \\]\n\\begin{itemize}\n\\item B\n\n\\begin{equation}\ny\n\\end{equation}\n\\end{itemize}\n\\end{itemize}');
    const layout = emptyLayout();
    writeDocument(doc, layout);
    expect(layout.inner!.map((b) => b.line)).toEqual([5, 6, 9]);
    writeDocument(allEdited(doc), layout);
    expect(layout.inner!.length).toBe(3);
  });
});

describe('the next item’s label', () => {
  it.each([
    ['(i)', '(ii)'], ['(iii)', '(iv)'], ['(ix)', '(x)'], ['(a)', '(b)'], ['A.', 'B.'], ['IV)', 'V)'], ['1.', '2.'], ['(G1)', '(G2)'], ['Step 9:', 'Step 10:'],
    ['\\textbf{(i)}', '\\textbf{(ii)}'], ['$\\bullet$', '$\\bullet$'], ['--', '--'], ['', ''], ['Claim', 'Claim'], ['(z)', '(z)'],
  ])('%s, %s', (a, b) => expect(nextItemLabel(a)).toBe(b));
  it('i after h is a letter', () => expect(nextItemLabel('(i)', '(h)')).toBe('(j)'));
  it('what can’t go between [ and ]', () => {
    expect(['(i)', '{[1]}', '[1]', '{', '5%', '\\%'].map((l) => itemLabelProblem(l) === null)).toEqual([true, true, false, false, false, false]);
  });
});
