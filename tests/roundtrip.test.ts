// The round-trip tests of docs/SPEC.md: every sample file opens and saves
// byte for byte the same; blocks written to LaTeX read back as the same
// blocks; and editing one block changes only that block's text in the file.

import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Block, TexDocument } from '../src/latex/model.ts';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';

const dir = new URL('./fixtures/', import.meta.url);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.tex'))
  .sort();

// Decoded the way the app does: strict UTF-8, byte order mark kept.
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const bytes = (f: string) => readFileSync(new URL(f, dir));
const load = (f: string) => decoder.decode(bytes(f));

// A block's data, without what only the app or the file's layout knows. A
// circuit or histogram written fresh is rewritten from its data, so it is no
// longer edited by hand.
// A theorem's own blocks the same way, and not the text at its end.
function data(b: Block): unknown {
  const { id: _id, source: _s, sourceBefore: _sb, ...rest } = b;
  if (rest.kind === 'circuit' || rest.kind === 'histogram') delete rest.handEdited;
  if (rest.kind === 'theorem') {
    delete rest.trailing;
    return { ...rest, blocks: rest.blocks.map(data) };
  }
  return rest;
}

// As if every block had been edited: each is written fresh from its data,
// a theorem's own blocks too.
const fresh = (b: Block): Block =>
  ({ ...b, source: undefined, sourceBefore: undefined, ...(b.kind === 'theorem' && { blocks: b.blocks.map(fresh), trailing: undefined }) }) as Block;
function allEdited(doc: TexDocument): TexDocument {
  return { ...doc, blocks: doc.blocks.map(fresh) };
}

describe('the sample files', () => {
  it('include at least the files docs/SPEC.md asks for', () => {
    expect(files).toEqual(
      expect.arrayContaining([
        'grover-sample.tex', // the app's own output
        'homework-sample.tex',
        'template-paper.tex',
        'template-homework.tex',
        'hand-written.tex', // hard-wrapped text, comments, \[ \], unknown environments
        'windows-line-endings.tex',
      ]),
    );
  });
});

describe.each(files)('%s', (file) => {
  it('opens and saves byte for byte the same', () => {
    const doc = readDocument(load(file));
    expect(Buffer.from(writeDocument(doc), 'utf8').equals(bytes(file))).toBe(true);
  });

  it('reads back the same blocks after every block is written fresh', () => {
    const doc = readDocument(load(file));
    const again = readDocument(writeDocument(allEdited(doc)));
    expect(again.blocks.map(data)).toEqual(doc.blocks.map(data));
    expect(again.preamble).toBe(doc.preamble);
    expect(again.end).toBe(doc.end);
  });

  it('changes only the edited block when one block is edited', () => {
    const original = load(file);
    const doc = readDocument(original);
    let offset = (doc.bom ? 1 : 0) + (doc.preamble?.length ?? 0);
    doc.blocks.forEach((b, i) => {
      offset += b.sourceBefore!.length;
      const edited = { ...doc, blocks: doc.blocks.map((x, k) => (k === i ? { ...x, source: undefined } : x)) };
      const expected = original.slice(0, offset) + blockLatex(b, doc.newline) + original.slice(offset + b.source!.length);
      expect(writeDocument(edited)).toBe(expected);
      offset += b.source!.length;
    });
  });
});

// What each file reads as. Anything the reader doesn't know stays raw LaTeX.
const kinds = (file: string) => readDocument(load(file)).blocks.map((b) => `${b.before === 'join' ? '+' : ''}${b.kind}`);

describe('what the sample files read as', () => {
  it('the paper sample', () => {
    expect(kinds('grover-sample.tex')).toEqual([
      'title',
      'abstract',
      'heading',
      'paragraph',
      'heading',
      'paragraph',
      '+equation',
      'paragraph',
      '+equation',
      'paragraph',
      'paragraph',
      '+list',
      'circuit',
    ]);
  });

  it('the homework sample', () => {
    expect(kinds('homework-sample.tex')).toEqual([
      'title',
      'heading',
      'paragraph',
      '+equation',
      '+list',
      'paragraph',
      '+equation',
      '+paragraph',
      'paragraph',
      '+raw', // a table
      'heading',
      'paragraph',
      'paragraph',
      '+equation',
    ]);
  });

  it('the templates', () => {
    expect(kinds('template-paper.tex')).toEqual(['title', 'abstract', 'heading']);
    expect(kinds('template-homework.tex')).toEqual(['title', 'heading', 'heading']);
  });

  it('every kind of block and inline markup', () => {
    expect(kinds('inline-markup.tex')).toEqual([
      'title',
      'abstract',
      'heading',
      'heading',
      'heading',
      'heading',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'paragraph',
      'heading',
      'paragraph',
      '+equation',
      '+paragraph',
      '+equation',
      '+paragraph',
      '+equation',
      '+paragraph',
      '+equation',
      'heading',
      'list',
      'list',
    ]);
  });

  it('a hand-written file', () => {
    expect(kinds('hand-written.tex')).toEqual([
      '+title',
      'raw', // a comment line
      '+heading',
      'paragraph', // the \label on the line before it is the heading's
      '+equation', // \[ \]
      '+paragraph', // with a comment in it
      'paragraph', // \noindent
      '+equation', // align with labels on its rows
      'theorem', // proposition
      '+theorem', // proof
      'heading',
      'paragraph', // hard-wrapped over three lines
      '+equation', // \label right after \begin{equation}
      '+raw', // a comment line
      'table', // a table (raw LaTeX until v0.5 step 4)
      'heading',
      'list', // with a nested list
      'raw', // \verb
      '+raw', // verbatim, holding a fake \end{itemize}
      'raw', // \newpage, \cite and \footnote
      'references', // thebibliography
    ]);
  });

  it('blocks that share lines', () => {
    expect(kinds('same-line.tex')).toEqual([
      '+paragraph', // on the \begin{document} line
      'heading',
      '+paragraph',
      '+equation', // on one line
      '+equation', // \[ \] on one line
      '+paragraph',
      'raw', // heading with a comment after it
      'heading', // over two lines
      'raw', // heading with a short title
      'heading',
      '+list', // on one line
      '+raw', // text after \end{equation}
      'paragraph', // runs into \end{document}
    ]);
  });

  it('run-in titles', () => {
    expect(kinds('run-in.tex')).toEqual([
      'paragraph',
      'paragraph',
      'paragraph',
      '+paragraph', // \\paragraph right after a line of text
      'paragraph', // a footnote in the text
      'raw', // a short title in brackets
      'raw', // starred
      'paragraph',
      'paragraph', // a title and no text
    ]);
    const doc = readDocument(load('run-in.tex'));
    const runIns = doc.blocks.map((b) => (b.kind === 'paragraph' && b.runIn ? b.runIn.map((n) => n.type === 'text' && n.text).join('') : null));
    expect(runIns).toEqual(['Setup.', 'Cost.', null, 'Joined.', 'Raw.', null, null, 'Styled title.', 'Only a title.']);
    const first = doc.blocks[0];
    if (first.kind !== 'paragraph') throw new Error();
    expect(blockLatex({ ...first, source: undefined })).toBe('\\paragraph{Setup.} We are given $N$ items, one of which is marked.');
  });

  it('a marked circuit, and a marked histogram in the spec’s form from before v0.3, which stays raw', () => {
    expect(kinds('markers.tex')).toEqual(['heading', 'circuit', 'paragraph', '+raw']);
  });

  it('histograms as the app writes them, two edited by hand, one that stays raw', () => {
    expect(kinds('histograms.tex')).toEqual([
      'heading',
      'paragraph',
      'circuit',
      'histogram',
      'paragraph',
      'circuit',
      'histogram',
      'histogram',
      'histogram',
      'histogram',
      'paragraph',
      'circuit',
      'histogram',
      'histogram',
      'histogram',
      'histogram',
      'raw',
    ]);
    const edited = readDocument(load('histograms.tex'))
      .blocks.filter((b) => b.kind === 'histogram')
      .map((b) => b.kind === 'histogram' && b.handEdited === true);
    expect(edited).toEqual([false, false, false, false, false, false, false, true, true]);
  });

  it('circuits as the app writes them, one edited by hand, one that stays raw', () => {
    expect(kinds('circuits.tex')).toEqual(['heading', 'paragraph', 'circuit', 'paragraph', 'circuit', 'circuit', 'circuit', 'circuit', 'raw']);
    const edited = readDocument(load('circuits.tex')).blocks.map((b) => b.kind === 'circuit' && b.handEdited === true);
    expect(edited).toEqual([false, false, false, false, false, false, false, true, false]);
  });

  it('a fragment without \\begin{document}', () => {
    const doc = readDocument(load('fragment.tex'));
    expect(doc.preamble).toBeNull();
    expect(kinds('fragment.tex')).toEqual(['raw', '+heading', 'paragraph']);
  });

  it('a broken file, all raw', () => {
    expect(kinds('broken.tex')).toEqual(['raw', 'raw', 'raw', 'raw', 'raw']);
  });

  it('files with odd bytes', () => {
    expect(kinds('whitespace.tex')).toEqual(['heading', 'paragraph', 'equation', 'paragraph']);
    expect(kinds('windows-line-endings.tex')).toEqual(kinds('mixed-line-endings.tex'));
    expect(readDocument(load('windows-line-endings.tex')).newline).toBe('\r\n');
    expect(readDocument(load('utf8-bom.tex')).bom).toBe(true);
    expect(readDocument(load('no-final-newline.tex')).end).toBe('\\end{document}');
    expect(readDocument(load('empty-body.tex')).blocks).toEqual([]);
  });
});

describe('block data', () => {
  const doc = readDocument(load('inline-markup.tex'));
  const find = (kind: Block['kind'], n = 0) => doc.blocks.filter((b) => b.kind === kind)[n];

  it('headings keep their level, numbering and label', () => {
    expect(data(find('heading', 0))).toMatchObject({ level: 1, numbered: true, label: 'sec:headings' });
    expect(data(find('heading', 2))).toMatchObject({ level: 3, numbered: false });
  });

  it('equations keep their environment, numbering and label', () => {
    expect(data(find('equation', 0))).toMatchObject({
      env: 'equation',
      numbered: true,
      label: 'eq:norm',
      latex: '\\braket{\\psi|\\psi} = |\\alpha|^2 + |\\beta|^2 = 1.',
    });
    expect(data(find('equation', 2))).toMatchObject({
      env: 'align',
      numbered: true,
      label: 'eq:squares',
      latex: '(a + b)^2 &= a^2 + 2ab + b^2 \\\\\n(a - b)^2 &= a^2 - 2ab + b^2',
    });
    expect(data(find('equation', 3))).toMatchObject({ env: 'align', numbered: false });
  });

  it('lists keep their style and nesting', () => {
    const bullets = find('list', 0);
    if (bullets.kind !== 'list') throw new Error();
    expect(bullets.list.style).toBe('bullet');
    expect(bullets.list.items[1].children?.style).toBe('numbered');
    expect(bullets.list.items[1].children?.items).toHaveLength(2);
    const letters = find('list', 1);
    if (letters.kind !== 'list') throw new Error();
    expect(letters.list.style).toBe('lettered');
  });

  it('the abstract keeps its paragraphs', () => {
    const a = find('abstract');
    if (a.kind !== 'abstract') throw new Error();
    expect(a.paragraphs).toHaveLength(2);
  });
});
