// Image figures (docs/SPEC.md, "Figure"): reading a figure with one image
// into a block and writing it back (src/latex/image.ts), the copy's name, and
// what the block's buttons do to the document (src/editor/images.ts).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { schemaExtensions } from '../src/editor/schema.ts';
import { blockJSON, fromEditor, nodeData } from '../src/editor/convert.ts';
import { changeImage, insertImages } from '../src/editor/images.ts';
import { nodeNeeds } from '../src/editor/packages.ts';
import {
  copyExtension,
  graphicsPath,
  imageFileKind,
  imageLabel,
  imageLatex, imageScale,
  readImage,
  refusal,
  tidyStem,
  widthLatex,
} from '../src/latex/image.ts';
import type { Block, ImageData } from '../src/latex/model.ts';
import { numbering } from '../src/latex/numbering.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { dpi, sniff } from '../src/editor/views/ImagePicture.tsx';

const fixture = readFileSync(new URL('./fixtures/images.tex', import.meta.url), 'utf8');
const schema = getSchema(schemaExtensions);

// The figure's contents after \begin{figure}[…], as read.ts gives them.
const read = (inner: string, env: 'figure' | 'figure*' = 'figure', placement: string | null = 'ht') => readImage(env, placement, inner);

describe('reading an image figure', () => {
  const doc = readDocument(fixture);
  const images = doc.blocks.filter((b) => b.kind === 'image') as (Block & ImageData)[];
  const raws = doc.blocks.filter((b) => b.kind === 'raw' && b.latex.includes('includegraphics'));

  it('reads the six figures of one image and leaves the other two raw', () => {
    expect(images.map((b) => b.path)).toEqual([
      'figures/grover-success.pdf',
      'figures/grover-success.png',
      'figures/grover-success.jpg',
      'figures/grover-success',
      'example-image-a',
      'figures/grover-success.pdf',
    ]);
    expect(raws).toHaveLength(2);
  });

  it('keeps how each was set', () => {
    const [app, wide, above, own, tex, scaled] = images;
    expect(app).toMatchObject({ width: 0.8, unit: 'linewidth', centered: true, captionAbove: false, placement: 'ht', wide: false, label: 'fig:grover-success' });
    expect(wide).toMatchObject({ width: 0.87, unit: 'textwidth', placement: 't', wide: true, label: 'fig:wide' });
    expect(above).toMatchObject({ width: 0.5, unit: 'columnwidth', captionAbove: true, placement: 'htbp', label: 'fig:above' });
    expect(own).toMatchObject({ width: null, centered: false, placement: null });
    expect(own.label).toBeUndefined();
    expect(tex).toMatchObject({ width: 1, unit: 'linewidth', placement: 'h', label: 'fig:tex-own' });
    expect(tex.caption).toBeUndefined();
    expect(scaled).toMatchObject({ width: null, options: 'scale=0.5' });
    expect(imageScale(scaled.options)).toBe(0.5);
    expect(imageLatex({ ...scaled }, '\n')).toContain('\\includegraphics[scale=0.5]{figures/grover-success.pdf}');
  });

  it('writes the app’s own figure exactly as read', () => {
    const first = doc.blocks.find((b) => b.kind === 'image')!;
    expect(imageLatex(first as ImageData, '\n')).toBe(first.source);
  });

  it('numbers them as figures, with the raw ones', () => {
    const n = numbering(doc.blocks);
    // The fifth has no caption, so LaTeX gives it no number, and its label
    // (like a label before a caption) takes the number from before the
    // figure: none, in a file with no sections (as its .aux says).
    expect(images.map((b) => n.figure.get(b.id))).toEqual(['1', '2', '3', '4', undefined, '6']);
    expect(n.labels.get('fig:tex-own')).toBe('');
    expect(n.labels.get('fig:early')).toBe('');
  });

  it('takes a figure whose image is outside the document’s folder, as his paper has', () => {
    const b = read('\n\\centering\n\\includegraphics[width=0.87\\textwidth]{../../plots/a.png}\n\\caption{A $\\pi$ plot, see Figure~\\ref{fig:x}.}\n\\label{fig:y}\n', 'figure*', 't');
    expect(b).toMatchObject({ path: '../../plots/a.png', width: 0.87, unit: 'textwidth', wide: true });
  });

  it('leaves anything more raw', () => {
    const img = '\\includegraphics[width=0.5\\linewidth]{a.pdf}';
    for (const inner of [
      `\n  ${img}\n  ${img}\n`, // two images
      '\n  \\includegraphics[width=0.5\\linewidth,angle=90]{a.pdf}\n', // another option
      '\n  \\includegraphics[height=3cm]{a.pdf}\n',
      '\n  \\includegraphics[width=3cm]{a.pdf}\n', // a length, not a share
      '\n  \\includegraphics*[width=0.5\\linewidth]{a.pdf}\n',
      `\n  ${img} % the plot\n`, // a comment
      `\n  ${img}\n\n  \\caption{x}\n`, // a blank line
      `\n  ${img}\n  \\label{a}\n  \\caption{x}\n`, // the label before its caption
      `\n  \\caption{x}\n  ${img}\n  \\label{a}\n`, // the label below the image, the caption above
      `\n  ${img}\n  \\centering\n`, // \centering after the image
      `\n  \\caption[short]{x}\n  ${img}\n`, // a short caption
      `\n  ${img}\n  \\vspace{1em}\n  \\caption{x}\n`,
      '\n  \\includegraphics[width=0.5\\linewidth]{a\\_b.pdf}\n', // a command in the name
      `\n  \\caption{x}\n`, // no image
      `\n  \\begin{center}${img}\\end{center}\n`,
    ])
      expect(read(inner), inner).toBeNull();
  });

  it('takes the forms it can write again', () => {
    expect(read('\n  \\includegraphics[ width = .25\\columnwidth ]{a b.png}\n')).toMatchObject({ path: 'a b.png', width: 0.25, unit: 'columnwidth' });
    expect(read('\n  \\includegraphics[width=\\linewidth]{a}\n')).toMatchObject({ width: 1 });
    expect(read('\r\n  \\centering\r\n  \\includegraphics{a}\r\n')).toMatchObject({ centered: true, width: null });
  });
});

describe('writing an image figure', () => {
  const base: ImageData = {
    kind: 'image',
    path: 'figures/setup.pdf',
    width: 0.8,
    unit: 'linewidth',
    centered: true,
    captionAbove: false,
    caption: [{ type: 'text', text: 'The setup.', marks: [] }],
    label: 'fig:setup',
    placement: 'ht',
    wide: false,
  };

  it('writes the form docs/SPEC.md gives', () => {
    expect(imageLatex(base, '\n')).toBe(
      ['\\begin{figure}[ht]', '  \\centering', '  \\includegraphics[width=0.8\\linewidth]{figures/setup.pdf}', '  \\caption{The setup.}', '  \\label{fig:setup}', '\\end{figure}'].join(
        '\n',
      ),
    );
  });

  it('writes widths plainly', () => {
    expect(widthLatex(1, 'linewidth')).toBe('\\linewidth');
    expect(widthLatex(0.5, 'textwidth')).toBe('0.5\\textwidth');
    expect(widthLatex(0.87, 'textwidth')).toBe('0.87\\textwidth');
    expect(widthLatex(0.1 + 0.2, 'linewidth')).toBe('0.3\\linewidth');
  });

  it('writes full width, the caption above, no width and no caption', () => {
    expect(imageLatex({ ...base, wide: true, placement: null, captionAbove: true, width: null, centered: false }, '\n')).toBe(
      ['\\begin{figure*}', '  \\caption{The setup.}', '  \\label{fig:setup}', '  \\includegraphics{figures/setup.pdf}', '\\end{figure*}'].join('\n'),
    );
    const { caption: _c, label: _l, ...bare } = base;
    expect(imageLatex(bare, '\r\n')).toBe(['\\begin{figure}[ht]', '  \\centering', '  \\includegraphics[width=0.8\\linewidth]{figures/setup.pdf}', '\\end{figure}'].join('\r\n'));
  });

  it('reads back what it writes', () => {
    const text = `\\begin{document}\n${imageLatex(base, '\n')}\n\\end{document}\n`;
    const [b] = readDocument(text).blocks;
    const { id: _i, before: _b, source: _s, sourceBefore: _sb, ...data } = b;
    expect(data).toEqual(base);
  });

  it('needs graphicx', () => {
    const node = schema.nodeFromJSON(blockJSON({ ...base, id: 'a', before: 'paragraph' }));
    expect(nodeNeeds(node)).toEqual(['graphicx']);
  });
});

describe('the copy’s name', () => {
  it('is its own name, tidied (his pick of 2026-12-06)', () => {
    expect(tidyStem('Screenshot 2026-12-06 at 9.41.03 PM.png')).toBe('screenshot-2026-12-06-at-9-41-03-pm');
    expect(tidyStem('/Users/x/Desktop/Plot One.PDF')).toBe('plot-one');
    expect(tidyStem('Café crème.jpg')).toBe('cafe-creme');
    expect(tidyStem('图.png')).toBe('image');
    expect(tidyStem('---.png')).toBe('image');
  });

  it('keeps PDF, PNG and JPG and makes photos PNG', () => {
    expect(['a.pdf', 'a.PNG', 'a.jpg', 'a.jpeg', 'a.HEIC', 'a.tiff', 'a.gif', 'a.bmp', 'a.webp'].map(copyExtension)).toEqual([
      'pdf',
      'png',
      'jpg',
      'jpeg',
      'png',
      'png',
      'png',
      'png',
      'png',
    ]);
    expect(['a.pdf', 'a.heic', 'a.svg', 'a.eps', 'a'].map(imageFileKind)).toEqual(['as-is', 'convert', 'svg', 'other', 'other']);
  });

  it('refuses SVG and other files with a reason', () => {
    expect(refusal('/x/logo.svg')).toMatch(/^logo\.svg is an SVG.*Export it as PDF/);
    expect(refusal('notes.txt')).toMatch(/^notes\.txt isn’t an image/);
    expect(refusal('a.heic')).toBeNull();
  });

  it('labels a new figure after its image', () => {
    expect(imageLabel('figures/grover-success.pdf', new Set())).toBe('fig:grover-success');
    expect(imageLabel('figures/grover-success.pdf', new Set(['fig:grover-success']))).toBe('fig:grover-success-2');
  });

  it('reads \\graphicspath', () => {
    expect(graphicsPath('\\usepackage{graphicx}\n\\graphicspath{{figures/}{../art/}}\n')).toEqual(['figures/', '../art/']);
    expect(graphicsPath('% \\graphicspath{{old/}}\n')).toEqual([]);
    expect(graphicsPath(null)).toEqual([]);
  });
});

describe('the picture', () => {
  const png = new Uint8Array(readFileSync(new URL('./fixtures/figures/grover-success.png', import.meta.url)));
  const jpg = new Uint8Array(readFileSync(new URL('./fixtures/figures/grover-success.jpg', import.meta.url)));
  const pdf = new Uint8Array(readFileSync(new URL('./fixtures/figures/grover-success.pdf', import.meta.url)));

  it('tells the kinds apart by their bytes', () => {
    expect([png, jpg, pdf].map(sniff)).toEqual(['png', 'jpg', 'pdf']);
    expect(sniff(new TextEncoder().encode('<svg/>'))).toBeNull();
  });

  // Checked against pdfTeX 1.40.29 (TeX Live 2026), 2026-12-06: the PNG at
  // 150 dpi is 361.35pt wide; sips's JPG says JFIF units 0 (an aspect ratio,
  // not a resolution), so pdfTeX takes 72 dpi (752.81pt), its Exif 150
  // unread; a JPG with JFIF units 1 at 150 is 361.35pt again.
  it('reads the resolution pdfTeX sizes a PNG and a JPG by', () => {
    expect(dpi(png, 'png')).toBe(150);
    expect(dpi(png.slice(0, 33), 'png')).toBe(72); // no pHYs chunk
    expect(dpi(jpg, 'jpg')).toBe(72);
    const jfif = (units: number, density: number) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, units, density >> 8, density & 255, 0, 1]);
    expect(dpi(jfif(1, 150), 'jpg')).toBe(150);
    expect(dpi(jfif(1, 300), 'jpg')).toBe(300);
    expect(dpi(jfif(2, 59), 'jpg')).toBeCloseTo(149.86, 2);
    expect(dpi(jfif(0, 150), 'jpg')).toBe(72);
  });
});

// ---- The commands -------------------------------------------------------------------

function setup(...blocks: JSONContent[]) {
  let state = EditorState.create({ doc: schema.nodeFromJSON({ type: 'doc', content: [...blocks, { type: 'paragraph', attrs: { id: 'end' } }] }) });
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Parameters<EditorView['dispatch']>[0]) {
      state = state.apply(tr);
    },
    focus() {},
  } as unknown as EditorView;
  const images = () => {
    const list: ReturnType<typeof nodeData>[] = [];
    view.state.doc.forEach((n) => void (n.type.name === 'image' && list.push(nodeData(n))));
    return list as ImageData[];
  };
  const kinds = () => {
    const list: string[] = [];
    view.state.doc.forEach((n) => void list.push(String(n.attrs.id ?? n.type.name)));
    return list;
  };
  return { view, images, kinds };
}

const para = (id: string, text = 'Text.'): JSONContent => ({ type: 'paragraph', attrs: { id }, content: [{ type: 'text', text }] });

describe('putting images in', () => {
  it('puts a new figure after the cursor’s block, labelled from its file, at 80%', () => {
    const { view, images, kinds } = setup(para('p1'), para('p2'));
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
    insertImages(view, ['figures/grover-success.pdf'], null);
    expect(images()).toEqual([
      { kind: 'image', path: 'figures/grover-success.pdf', width: 0.8, unit: 'linewidth', centered: true, captionAbove: false, label: 'fig:grover-success', placement: 'ht', wide: false },
    ]);
    expect(kinds()[0]).toBe('p1');
    expect(kinds()[2]).toBe('p2');
    // The cursor waits in its caption.
    expect(view.state.selection.$from.parent.type.name).toBe('image');
  });

  it('puts dropped images where they were dropped, each labelled apart', () => {
    const { view, images, kinds } = setup(para('p1'), para('p2'), para('p3'));
    insertImages(view, ['figures/a.png', 'figures/a.png'], { id: 'p2', after: false });
    expect(images().map((i) => i.label)).toEqual(['fig:a', 'fig:a-2']);
    const order = kinds();
    expect(order.indexOf('p1')).toBe(0);
    expect(order.indexOf('p2')).toBe(3);
    insertImages(view, ['figures/b.png'], { id: 'p3', after: true });
    expect(kinds().indexOf('p3')).toBe(kinds().length - 3);
  });

  it('changes the width, keeping the file’s unit, and Replace changes only the file', () => {
    const doc = readDocument(fixture);
    const wide = doc.blocks.find((b) => b.kind === 'image' && b.wide)!;
    const { view, images } = setup(blockJSON(wide));
    changeImage(view, wide.id, { width: 0.5 });
    expect(images()[0]).toMatchObject({ width: 0.5, unit: 'textwidth', path: 'figures/grover-success.png' });
    changeImage(view, wide.id, { path: 'figures/other.pdf' });
    expect(images()[0]).toMatchObject({ width: 0.5, path: 'figures/other.pdf', label: 'fig:wide' });
    const written = writeDocument(fromEditor(view.state.doc, { ...doc, blocks: [wide] }));
    expect(written).toContain('\\includegraphics[width=0.5\\textwidth]{figures/other.pdf}');
  });

  it('writes an untouched figure byte for byte, his paper’s form included', () => {
    const doc = readDocument(fixture);
    const { view } = setup(...doc.blocks.map(blockJSON));
    expect(writeDocument(fromEditor(view.state.doc, doc))).toBe(fixture);
  });
});
