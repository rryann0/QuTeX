// Citing in the editor (docs/SPEC.md, "Citations"): the numbers a cite chip
// shows, from the last compile's .bbl or the file's own list; theorem
// numbers from the preamble; a cite put in or joined to the one before it;
// the References block put in and its style changed; and a reference's
// LaTeX as the block shows it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { renderToStaticMarkup } from 'react-dom/server';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { numbersKey, numbersPlugin } from '../src/editor/plugins.ts';
import { canCite, changeReferences, citedCounts, insertCite, insertReferences, referencesAt } from '../src/editor/references.ts';
import { counting } from '../src/latex/numbering.ts';
import { bibData, setStyleIn, styleIn } from '../src/latex/references.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { BibText } from '../src/view/BibText.tsx';

const schema = getSchema(schemaExtensions);
const load = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

function setup(text: string) {
  const doc = readDocument(text);
  let state = EditorState.create({ doc: PMNode.fromJSON(schema, toEditorContent(doc)), plugins: [numbersPlugin] });
  const view = {
    get state() {
      return state;
    },
    dispatch(tr: Parameters<EditorView['dispatch']>[0]) {
      state = state.apply(tr);
    },
    focus() {},
    isDestroyed: false,
  } as unknown as EditorView;
  const context = (bbl: string | null) => view.dispatch(state.tr.setMeta(numbersKey, { counting: counting(doc.preamble), bbl }));
  // What each cite chip shows, in order, and whether its number is known.
  const chips = () => {
    const out: string[] = [];
    const decos = numbersKey.getState(view.state)!.decos;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'ref' || node.attrs.command !== 'cite') return;
      const d = decos.find(pos, pos + node.nodeSize).find((x) => x.from === pos);
      const attrs = (d as unknown as { type: { attrs: Record<string, string> } }).type.attrs;
      out.push(attrs['data-num'] + ('data-unknown' in attrs ? ' ?' : ''));
    });
    return out;
  };
  const tex = () => writeDocument(fromEditor(view.state.doc, doc));
  // The cursor just after the first occurrence of `text` in the document.
  const after = (text: string) => {
    let at = -1;
    view.state.doc.descendants((node, pos) => {
      if (at === -1 && node.isText && node.text!.includes(text)) at = pos + node.text!.indexOf(text) + text.length;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, at)));
  };
  return { view, doc, context, chips, tex, after };
}

describe('Cite chips', () => {
  it('show the key until the last compile’s .bbl gives the numbers, then what the PDF prints', () => {
    const { context, chips } = setup(load('citations.tex'));
    context(null);
    expect(chips()).toEqual(['[grover1996] ?', '[bennett1997, boyer1998] ?', '[kay2018] ?', '[nielsen2010] ?']);
    context(load('citations.bbl'));
    // BibTeX's plain style sorts by author: Bennett, Boyer, Grover, Kay, Nielsen.
    expect(chips()).toEqual(['[3]', '[1, 2]', '[4]', '[5]']);
  });

  it('show the numbers of the file’s own thebibliography, label or not, without a compile', () => {
    const { context, chips, view } = setup(load('references-list.tex').replace('\\end{document}', 'See \\cite{nc2000,grover1996} and \\cite{boyer1998,nobody}.\n\\end{document}'));
    context(null);
    // The fixture's own cites first; LaTeX steps the number only for an item without a label.
    expect(chips()).toEqual(['[1]', '[G96, 2]', '[1, G96]', '[2, nobody] ?']);
    expect(numbersKey.getState(view.state)!.printing!.entries.map((e) => e.key)).toEqual(['nc2000', 'grover1996', 'boyer1998']);
  });

  it('take the theorem numbers the preamble’s \\newtheorem lines give', () => {
    const { context, view } = setup(load('theorems.tex'));
    context(null);
    const labels = numbersKey.getState(view.state)!.numbers.labels;
    expect(Object.fromEntries(['thm:a', 'lem:b', 'prop:c', 'after:thm', 'eq:tagged', 'prop:g'].map((k) => [k, labels.get(k)]))).toEqual({
      'thm:a': '1',
      'lem:b': '2',
      'prop:c': '1.1',
      'after:thm': '1',
      'eq:tagged': '*',
      'prop:g': '2.2',
    });
  });
});

describe('Citing at the cursor', () => {
  const text = '\\documentclass{article}\n\\begin{document}\nGrover’s search \\cite{grover1996} is fast. Bounds are tight.\n\\end{document}\n';

  it('puts \\cite{key} at the cursor', () => {
    const { view, tex, after } = setup(text);
    after('Bounds');
    expect(canCite(view.state)).toBe(true);
    insertCite(view, 'bennett1997');
    expect(tex()).toContain('Bounds\\cite{bennett1997} are tight.');
  });

  it('joins a cite picked just after a cite chip, and leaves out a key it has', () => {
    const { view, tex, after } = setup(text);
    after('Grover’s search ');
    const chip = view.state.selection.from + 1; // after the chip
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, chip)));
    insertCite(view, 'boyer1998');
    insertCite(view, 'grover1996');
    expect(tex()).toContain('\\cite{grover1996,boyer1998} is fast.');
  });

  it('keeps the spacing a cite already has between its keys', () => {
    const { view, tex, after } = setup(text.replace('\\cite{grover1996}', '\\cite{grover1996, kay2018}'));
    after('Grover’s search ');
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from + 1)));
    insertCite(view, 'boyer1998');
    expect(tex()).toContain('\\cite{grover1996, kay2018, boyer1998}');
  });

  it('replaces the [@ typed for the picker', () => {
    const { view, tex, after } = setup(text.replace('Bounds', 'Bounds [@ben'));
    after('[@ben');
    const to = view.state.selection.from;
    insertCite(view, 'bennett1997', { from: to - 5, to });
    expect(tex()).toContain('Bounds \\cite{bennett1997} are tight.');
  });

  it('counts each key of a cite', () => {
    const { view } = setup(load('citations.tex'));
    expect(Object.fromEntries(citedCounts(view.state.doc))).toEqual({ grover1996: 1, bennett1997: 1, boyer1998: 1, kay2018: 1, nielsen2010: 1 });
  });
});

describe('The References block', () => {
  it('goes in at the document’s end with plain, and its Style changes the line', () => {
    const { view, tex } = setup('\\documentclass{article}\n\\begin{document}\nText.\n\\end{document}\n');
    insertReferences(view, bibData('paper', 'plain'));
    expect(tex()).toBe('\\documentclass{article}\n\\begin{document}\nText.\n\n\\bibliographystyle{plain}\n\\bibliography{paper}\n\\end{document}\n');
    changeReferences(view, { style: 'unsrt' });
    expect(tex()).toContain('\\bibliographystyle{unsrt}\n\\bibliography{paper}');
    expect(referencesAt(view.state)!.data.style).toBe('unsrt');
  });

  it('keeps a style the file set in the preamble, and changes it there', () => {
    const pre = '\\documentclass{article}\n% \\bibliographystyle{alpha}\n\\bibliographystyle{abbrvnat}\n';
    expect(styleIn(pre)).toBe('abbrvnat');
    expect(setStyleIn(pre, 'plain')).toBe('\\documentclass{article}\n% \\bibliographystyle{alpha}\n\\bibliographystyle{plain}\n');
    expect(styleIn('% \\bibliographystyle{x}\n')).toBeNull();
  });
});

describe('A reference as the block shows it', () => {
  const html = (latex: string) => renderToStaticMarkup(BibText({ latex }));

  it('reads BibTeX’s .bbl text: blocks, italics, dashes, accents', () => {
    expect(html('Lov~K. Grover.\n\\newblock A fast quantum mechanical algorithm for database search.\n\\newblock In {\\em Proceedings of STOC}, pages 212--219, 1996.')).toBe(
      'Lov K. Grover. A fast quantum mechanical algorithm for database search. In <em>Proceedings of STOC</em>, pages 212–219, 1996.',
    );
    expect(html('P.~Erd{\\H{o}}s and \\emph{Ko\\v{s}ice}.')).toBe('P. Erdős and <em>Košice</em>.');
  });

  it('shows links as their text and drops comments', () => {
    expect(html('See \\url{https://arxiv.org/abs/quant-ph/9605043}. % a note\nAnd \\href{https://x.org}{the page}.')).toBe(
      'See <span class="bib-url">https://arxiv.org/abs/quant-ph/9605043</span>. And the page.',
    );
  });
});
