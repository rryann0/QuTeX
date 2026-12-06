// The editor's document and back: every sample file, put into the editor
// (schema.ts) and read out again, saves byte for byte the same; an edit
// changes only the block edited.

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { Transform } from '@tiptap/pm/transform';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';

const schema = getSchema(schemaExtensions);
const dir = new URL('./fixtures/', import.meta.url);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.tex'))
  .sort();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const load = (f: string) => decoder.decode(readFileSync(new URL(f, dir)));

const toEditor = (text: string) => {
  const doc = readDocument(text);
  const pm = PMNode.fromJSON(schema, toEditorContent(doc));
  pm.check();
  return { doc, pm };
};

describe.each(files)('%s through the editor', (file) => {
  it('saves byte for byte the same', () => {
    const { doc, pm } = toEditor(load(file));
    const back = fromEditor(pm, doc);
    expect(writeDocument(back)).toBe(load(file));
    // Every block was found unchanged, so each keeps its source and its kind.
    expect(back.blocks.every((b) => b.source !== undefined)).toBe(true);
    expect(back.blocks.map((b) => b.kind)).toEqual(doc.blocks.map((b) => b.kind));
  });
});

describe('circuits, shown as raw LaTeX until v0.2 step 2', () => {
  it('stay circuits while untouched, and become raw LaTeX when their LaTeX is edited', () => {
    const text = load('markers.tex');
    const { doc, pm } = toEditor(text);
    const i = doc.blocks.findIndex((b) => b.kind === 'circuit');
    expect(pm.child(i).type.name).toBe('raw');
    expect(pm.child(i).attrs.latex).toBe(doc.blocks[i].source);
    expect(fromEditor(pm, doc).blocks[i].kind).toBe('circuit');

    let pos = 0;
    for (let k = 0; k < i; k++) pos += pm.child(k).nodeSize;
    const latex = (pm.child(i).attrs.latex as string).replace('\\gate{X} & \\ctrl{1}', '\\gate{Y} & \\ctrl{1}');
    const edited = new Transform(pm).setNodeMarkup(pos, undefined, { ...pm.child(i).attrs, latex }).doc;
    const back = fromEditor(edited, doc);
    expect(back.blocks[i].kind).toBe('raw');
    expect(writeDocument(back)).toBe(text.replace(doc.blocks[i].source!, latex));
  });
});

describe('edits', () => {
  it('writes an edited paragraph fresh and leaves the rest alone', () => {
    const text = load('hand-written.tex');
    const { doc, pm } = toEditor(text);
    const i = doc.blocks.findIndex((b) => b.kind === 'paragraph' && b.source!.includes('\n'));
    let pos = 0;
    for (let k = 0; k < i; k++) pos += pm.child(k).nodeSize;
    const para = pm.child(i);
    const edited = new Transform(pm).insert(pos + para.nodeSize - 1, schema.text(' More.')).doc;
    const back = fromEditor(edited, doc);
    const b = back.blocks[i];
    expect(b.source).toBeUndefined();
    const expected = text.replace(doc.blocks[i].source!, blockLatex(b));
    expect(writeDocument(back)).toBe(expected);
    expect(blockLatex(b)).toMatch(/ More\.$/);
    expect(blockLatex(b)).not.toContain('\n'); // written as one line
  });

  it('keeps a paragraph whose styles nest the other way round', () => {
    const text = '\\begin{document}\n\n\\emph{\\textbf{a}} \\textbf{\\emph{b}}\n\n\\end{document}\n';
    const { doc, pm } = toEditor(text);
    expect(writeDocument(fromEditor(pm, doc))).toBe(text);
  });

  it('leaves out empty paragraphs and headings', () => {
    const text = '\\begin{document}\n\nText.\n\n\\end{document}\n';
    const { doc, pm } = toEditor(text);
    const withEmpty = pm.copy(pm.content.addToEnd(schema.nodes.paragraph.create()).addToEnd(schema.nodes.heading.create()));
    expect(writeDocument(fromEditor(withEmpty, doc))).toBe(text);
  });

  it('writes a new block after the last one', () => {
    const text = '\\begin{document}\n\nText.\n\n\\end{document}\n';
    const { doc, pm } = toEditor(text);
    const eq = schema.nodes.equation.create({ id: 'new1', before: 'join', latex: 'x^2' });
    const back = fromEditor(pm.copy(pm.content.addToEnd(eq)), doc);
    expect(writeDocument(back)).toBe('\\begin{document}\n\nText.\n\\begin{equation}\n  x^2\n\\end{equation}\n\n\\end{document}\n');
  });

  it('writes a run-in title back', () => {
    const text = load('run-in.tex');
    const { doc, pm } = toEditor(text);
    const back = fromEditor(pm, doc);
    const first = back.blocks[0];
    expect(blockLatex({ ...first, source: undefined } as typeof first)).toBe(
      '\\paragraph{Setup.} We are given $N$ items, one of which is marked.',
    );
  });
});
