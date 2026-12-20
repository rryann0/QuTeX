// Citing in the editor (docs/SPEC.md, "Citations"): the numbers a cite chip
// shows, from the last compile's .bbl or the file's own list; theorem
// numbers from the preamble; a cite put in or joined to the one before it;
// the References block put in and its style changed; a key renamed in the
// document's cites (his answer of 2026-12-07); and a reference's LaTeX as
// the block shows it.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { renderToStaticMarkup } from 'react-dom/server';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { numbersKey, numbersPlugin, type PieceContext } from '../src/editor/plugins.ts';
import {
  canCite,
  changeReferences,
  citedCounts,
  citedTimes,
  insertCite,
  insertReferences,
  listedKeys,
  mapRenamed,
  referencesAt,
  renameStep,
  renamedText,
} from '../src/editor/references.ts';
import type { Renamed } from '../src/editor/references.ts';
import { changeItem } from '../src/latex/references.ts';
import { readBbl } from '../src/latex/bib.ts';
import { isCite, natbibSetup } from '../src/latex/cites.ts';
import { counting } from '../src/latex/numbering.ts';
import { bibData, setStyleIn, styleIn } from '../src/latex/references.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { BibText } from '../src/view/BibText.tsx';
import { pieceLook } from '../src/editor/views/TexView.tsx';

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
  const context = (bbl: string | null) => view.dispatch(state.tr.setMeta(numbersKey, { counting: counting(doc.preamble), bbl, natbib: natbibSetup(doc.preamble) }));
  // What each cite chip shows, in order, and whether its number is known.
  const chips = () => {
    const out: string[] = [];
    const decos = numbersKey.getState(view.state)!.decos;
    view.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'ref' || !isCite(node.attrs.command)) return;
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
  it('show the name \\defcitealias gives, also when it is in the text; \\citetext is drawn in its brackets', () => {
    const { context, chips, view } = setup(load('natbib-aliases.tex').replace('\\defcitealias{grover96}{Paper~II}\n\\begin{document}', '\\begin{document}\nText.\\defcitealias{grover96}{Paper~II}'));
    context(load('natbib-aliases.bbl'));
    expect(chips().slice(3, 5)).toEqual(['Book I, Paper II, p. 3', '[Book I, Paper II]']);
    const pieces: string[] = [];
    const decos = numbersKey.getState(view.state)!.decos;
    view.state.doc.descendants((n, pos) => {
      if (n.type.name !== 'tex') return;
      const { refs, macros } = decos.find(pos, pos + 1, (spec) => 'piece' in spec)[0].spec.piece as PieceContext;
      const look = pieceLook(n.attrs.latex, refs, macros);
      pieces.push(look.html ?? look.look);
    });
    expect(pieces).toEqual(['tag', '[see also Shor, 1994]']);
  });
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

  it('show what natbib prints, notes and all, and \\nocite as what it lists', () => {
    const { context, chips } = setup(load('natbib-authoryear.tex').replace('A: \\cite{nc}.', 'A: \\cite{nc}.\\nocite{deutsch}'));
    context(null);
    expect(chips().slice(0, 3)).toEqual(['[nc] ?', 'listed: deutsch', '[nc, p. 3] ?']);
    context(load('natbib-authoryear.bbl'));
    expect(chips().slice(0, 3)).toEqual(['Nielsen and Chuang [2010]', 'listed: deutsch', '[Nielsen and Chuang, 2010, p. 3]']);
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

  it('joins \\citep, \\citet and natbib’s other commands too, but not a cite with a note, nor a \\nocite', () => {
    for (const [cite, joined] of [
      ['\\citep{grover1996}', '\\citep{grover1996,boyer1998} is fast.'],
      ['\\citeauthor*{grover1996}', '\\citeauthor*{grover1996,boyer1998} is fast.'],
      ['\\Citet{grover1996}', '\\Citet{grover1996,boyer1998} is fast.'],
      ['\\citealt[see][]{grover1996}', '\\citealt[see][]{grover1996}\\cite{boyer1998} is fast.'],
      ['\\cite[p.~3]{grover1996}', '\\cite[p.~3]{grover1996}\\cite{boyer1998} is fast.'],
      ['\\nocite{grover1996}', '\\nocite{grover1996}\\cite{boyer1998} is fast.'],
    ]) {
      const { view, tex, after } = setup(text.replace('\\cite{grover1996}', cite));
      after('Grover’s search ');
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, view.state.selection.from + 1)));
      insertCite(view, 'boyer1998');
      expect(tex(), cite).toContain(joined);
    }
  });

  it('counts each key of a cite, \\citep and \\citet too; a \\nocite lists without citing', () => {
    const { view } = setup(load('citations.tex'));
    expect(Object.fromEntries(citedCounts(view.state.doc))).toEqual({ grover1996: 1, bennett1997: 1, boyer1998: 1, kay2018: 1, nielsen2010: 1 });
    const notes = setup(load('cite-notes.tex')).view.state.doc;
    expect(Object.fromEntries(citedCounts(notes))).toEqual({ grover1996: 1, bennett1997: 1, boyer1998: 1, nc: 1, kay2018: 1 });
    expect([...listedKeys(notes)]).toEqual(['deutsch', 'shor94a', 'shor94b']);
    expect([citedTimes(0, true), citedTimes(0), citedTimes(2, true)]).toEqual(['Listed, not cited', 'Not cited yet', 'Cited twice']);
  });
});

describe('A key renamed (his answer of 2026-12-07)', () => {
  const text =
    '\\documentclass{article}\n\\begin{document}\nSee \\cite{a}, \\citep[p.~3]{b, a} and \\citet{c}.\\nocite{a}\n\n\\begin{thebibliography}{9}\n\\bibitem{a} A.\n\\bibitem{c} C.\n\\end{thebibliography}\n\\end{document}\n';

  it('renames every cite of it in one change, keeping each cite’s spacing and notes', () => {
    const { view, tex } = setup(text);
    const tr = view.state.tr;
    const r = renameStep(tr, 'a', 'alpha', null);
    view.dispatch(tr);
    expect(tex()).toContain('See \\cite{alpha}, \\citep[p.~3]{b, alpha} and \\citet{c}.\\nocite{alpha}');
    expect(renamedText(r)).toBe('Renamed a to alpha in 3 cites');
  });

  it('renames a written list’s item and its cites in the same change, one ⌘Z for both', () => {
    const { view, tex } = setup(text);
    const items = referencesAt(view.state)!.data.items;
    const r = changeReferences(view, { items: changeItem(items, 0, { key: 'alpha' }) }, { from: 'a', to: 'alpha', last: null });
    expect(r!.at).toHaveLength(3);
    expect(tex()).toContain('\\bibitem{alpha} A.');
    expect(tex()).toContain('\\cite{alpha}');
  });

  it('follows the cites it renamed while the key is typed, leaving a cite of a key passed on the way', () => {
    // Typing "c" then "cx" over "a": the cite of c already there stays c.
    const { view, tex } = setup(text);
    let last: Renamed | null = null;
    for (const [from, to] of [
      ['a', 'c'],
      ['c', 'cx'],
    ]) {
      const tr = view.state.tr;
      last = renameStep(tr, from, to, last);
      view.dispatch(tr);
    }
    expect(tex()).toContain('See \\cite{cx}, \\citep[p.~3]{b, cx} and \\citet{c}.\\nocite{cx}');
    expect(renamedText(last!)).toBe('Renamed a to cx in 3 cites');
  });

  it('keeps following through other changes to the document', () => {
    const { view, tex } = setup(text);
    const tr = view.state.tr;
    let last: Renamed = renameStep(tr, 'a', 'c', null);
    view.dispatch(tr);
    // Text typed before the cites moves them.
    const typed = view.state.tr.insertText('Now: ', 1);
    view.dispatch(typed);
    last = mapRenamed(last, typed);
    const next = view.state.tr;
    renameStep(next, 'c', 'cy', last);
    view.dispatch(next);
    expect(tex()).toContain('Now: See \\cite{cy}, \\citep[p.~3]{b, cy} and \\citet{c}.\\nocite{cy}');
  });

  it('takes out the old key where the cite already has the new one', () => {
    const { view, tex } = setup(text);
    const tr = view.state.tr;
    renameStep(tr, 'a', 'b', null);
    view.dispatch(tr);
    expect(tex()).toContain('\\citep[p.~3]{b} and');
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

  it('reads the .bbl of REVTeX’s and elsarticle’s styles as their PDFs print them', () => {
    const entry = (file: string, key: string) => readBbl(load(`${file}.bbl`)).find((e) => e.key === key)!.text;
    // \bibinfo, \bibfield, \href and \Eprint print their text, \BibitemShut{NoStop} a full stop.
    expect(html(entry('revtex-aps', 'vandam98'))).toBe('W. van Dam, Quantum oracle interrogation: getting all information for almost half the price, in <em>FOCS</em> (1998) pp. 362–367, quant-ph/9805006.');
    expect(html(entry('revtex-rmp', 'vandam98'))).toBe(
      'van Dam, Wim (1998), “Quantum oracle interrogation: getting all information for almost half the price,” in <em>FOCS</em>, pp. 362–367, quant-ph/9805006.',
    );
    expect(html(entry('elsarticle-harv', 'vandam98'))).toBe(
      'van Dam, W., 1998. Quantum oracle interrogation: getting all information for almost half the price, in: FOCS, pp. 362–367. URL: <span class="bib-url">https://arxiv.org/abs/quant-ph/9805006</span>, arXiv:quant-ph/9805006.',
    );
  });

  it('shows links as their text and drops comments', () => {
    expect(html('See \\url{https://arxiv.org/abs/quant-ph/9605043}. % a note\nAnd \\href{https://x.org}{the page}.')).toBe(
      'See <span class="bib-url">https://arxiv.org/abs/quant-ph/9605043</span>. And the page.',
    );
  });
});
