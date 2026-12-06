// The preamble as the Document panel edits it (src/latex/preamble.ts): the
// title, author and date fields, the code box's part, and the \usepackage
// lines the app adds when a block needs one (src/editor/packages.ts).

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import { Node as PMNode } from '@tiptap/pm/model';
import { EditorState } from '@tiptap/pm/state';
import type { Transaction } from '@tiptap/pm/state';
import { history, undo } from '@tiptap/pm/history';
import { schemaExtensions } from '../src/editor/schema.ts';
import { fromEditor, toEditorContent } from '../src/editor/convert.ts';
import { missingAfter, nodeNeeds } from '../src/editor/packages.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import {
  addPackages,
  changeField,
  fieldLines,
  fieldProblem,
  loadedPackages,
  preambleArgument,
  provides,
  setField,
  splitPreamble,
} from '../src/latex/preamble.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const paper = fixture('template-paper.tex');
const preambleOf = (text: string) => readDocument(text).preamble!;

describe('fields', () => {
  it('shows title, author and date when each is alone on its line', () => {
    const p = preambleOf(paper);
    expect(fieldLines(p).map((f) => [f.name, f.value])).toEqual([
      ['title', '[Title]'],
      ['author', '[Author]'],
      ['date', ''],
    ]);
    const title = fieldLines(p)[0];
    expect(p.slice(title.lineFrom, title.lineTo)).toBe('\\title{[Title]}');
  });

  it('leaves out a field over two lines, or sharing its line', () => {
    const p = '\\documentclass{article}\n\\title{A long\n  title}\n\\author{Me} \\date{}\n\\begin{document}\n';
    expect(fieldLines(p)).toEqual([]);
  });

  it('reads the field the title block draws: the first, outside comments', () => {
    const p = '% \\title{Old}\n\\title{New}\n\\title{Later}\n\\begin{document}\n';
    expect(fieldLines(p).map((f) => f.value)).toEqual(['New']);
    expect(preambleArgument(p, 'title')).toBe('New');
  });

  it('changes only the argument', () => {
    const p = preambleOf(paper);
    const changed = setField(p, 'title', 'Grover’s search');
    expect(changed).toBe(p.replace('\\title{[Title]}', '\\title{Grover’s search}'));
    expect(setField(changed, 'date', '\\today')).toContain('\\date{\\today}\n');
    expect(setField(p, 'author', 'A\nB')).toContain('\\author{A B}');
  });

  it('keeps a value that would break the command out of the preamble', () => {
    expect(fieldProblem('Grover’s search')).toBeNull();
    expect(fieldProblem('\\textbf{Bold} 50\\%')).toBeNull();
    expect(fieldProblem('50% off')).toMatch(/comment/);
    expect(fieldProblem('\\textbf{open')).toMatch(/braces/);
    expect(fieldProblem('close}')).toMatch(/braces/);
  });

  // His report of 2026-12-05: a \ typed in Author made the field vanish, as
  // \author{\} has no closing brace.
  it('holds a backslash at the end, which would make the closing brace a printed one', () => {
    expect(fieldProblem('\\')).toMatch(/starts a command/);
    expect(fieldProblem('A. Student \\')).toMatch(/starts a command/);
    expect(fieldProblem('A. Student \\\\\\')).toMatch(/starts a command/);
    expect(fieldProblem('A. Student \\\\')).toBeNull(); // \\, a new line
    expect(fieldProblem('\\and')).toBeNull();
  });

  it('changes a field only when it reads back as typed', () => {
    const p = preambleOf(paper);
    const ok = changeField(p, 'author', 'A. Student \\\\ MIT');
    expect('preamble' in ok && fieldLines(ok.preamble).find((f) => f.name === 'author')?.value).toBe('A. Student \\\\ MIT');
    expect(changeField(p, 'author', 'A. Student \\')).toEqual({ problem: expect.stringMatching(/starts a command/) });
    expect(changeField(p, 'author', '50% off')).toEqual({ problem: expect.stringMatching(/comment/) });
    // Each field keeps its line, whatever is typed in another.
    for (const v of ['\\', '\\{', '\\}', '{\\}', '\\\\', 'a}{b', '\\verb|}|']) {
      const r = changeField(p, 'author', v);
      const next = 'preamble' in r ? r.preamble : p;
      expect(fieldLines(next).map((f) => f.name)).toEqual(['title', 'author', 'date']);
    }
  });
});

describe('the code box', () => {
  it('holds the preamble up to \\begin{document}; code and tail make it again', () => {
    for (const f of ['template-paper.tex', 'template-homework.tex', 'grover-sample.tex', 'windows-line-endings.tex', 'utf8-bom.tex']) {
      const p = preambleOf(fixture(f));
      const { code, tail } = splitPreamble(p);
      expect(code + tail).toBe(p);
      expect(code.endsWith('\n')).toBe(false);
      expect(tail.trimStart().startsWith('\\begin{document}')).toBe(true);
    }
    expect(splitPreamble(preambleOf(paper)).code).toBe(
      '\\documentclass[11pt]{article}\n\\usepackage{amsmath}\n\n\\title{[Title]}\n\\author{[Author]}\n\\date{}',
    );
  });
});

describe('packages', () => {
  it('reads what the preamble loads', () => {
    const p = '\\documentclass{article}\n\\usepackage[utf8]{inputenc}\n\\usepackage{amssymb, mathtools}\n% \\usepackage{braket}\n\\RequirePackage{xcolor}\n\\usepackageX{no}\n';
    expect([...loadedPackages(p).names].sort()).toEqual(['amssymb', 'inputenc', 'mathtools', 'xcolor']);
    expect(provides(p, 'amsmath')).toBe(true); // mathtools loads it
    expect(provides(p, 'braket')).toBe(false); // commented out
    expect(provides(p, 'enumitem')).toBe(false);
    expect(provides('\\documentclass[11pt]{amsart}\n', 'amsmath')).toBe(true);
    expect(provides('\\newcommand{\\ket}[1]{|#1\\rangle}\n', 'braket')).toBe(true);
    expect(provides('\\usepackage{physics}\n', 'braket')).toBe(true);
    expect(provides(p, 'adjustbox')).toBe(false);
    expect(provides('\\usepackage{tikz,adjustbox}\n', 'adjustbox')).toBe(true);
  });

  it('adds a line after the last \\usepackage, keeping the file’s line breaks', () => {
    const p = preambleOf(paper);
    expect(addPackages(p, ['enumitem'])).toBe(p.replace('\\usepackage{amsmath}\n', '\\usepackage{amsmath}\n\\usepackage{enumitem}\n'));
    const crlf = '\\documentclass{article}\r\n\\usepackage{a}\r\n\r\n\\begin{document}\r\n';
    expect(addPackages(crlf, ['amsmath', 'braket'])).toBe(
      '\\documentclass{article}\r\n\\usepackage{a}\r\n\\usepackage{amsmath}\r\n\\usepackage{braket}\r\n\r\n\\begin{document}\r\n',
    );
  });

  it('adds after \\documentclass when nothing is loaded, or at the top', () => {
    expect(addPackages('\\documentclass[11pt]{article}\n\n\\begin{document}\n', ['amsmath'])).toBe(
      '\\documentclass[11pt]{article}\n\\usepackage{amsmath}\n\n\\begin{document}\n',
    );
    expect(addPackages('\\begin{document}\n', ['amsmath'])).toBe('\\usepackage{amsmath}\n\\begin{document}\n');
  });
});

// The editor's document, with changes made the way the app makes them.
const schema = getSchema(schemaExtensions);
function editorFor(text: string) {
  const doc = readDocument(text);
  const state = EditorState.create({ doc: PMNode.fromJSON(schema, toEditorContent(doc)), plugins: [history()] });
  return { doc, state };
}
const at = (state: EditorState, type: string) => {
  let pos = -1;
  state.doc.forEach((n, offset) => {
    if (pos < 0 && n.type.name === type) pos = offset;
  });
  return pos;
};

describe('lines added for blocks', () => {
  const bare = '\\documentclass{article}\n\n\\begin{document}\n\nSome text.\n\n\\begin{align}\n  x &= 1\n\\end{align}\n\n\\end{document}\n';

  it('the preamble the panel changed is written in place of the one read', () => {
    const { doc, state } = editorFor(fixture('grover-sample.tex'));
    expect(writeDocument(fromEditor(state.doc, doc))).toBe(fixture('grover-sample.tex'));
    const changed = setField(doc.preamble!, 'title', 'Changed');
    expect(writeDocument(fromEditor(state.doc, doc, changed))).toBe(fixture('grover-sample.tex').replace("\\title{Grover's search on two qubits}", '\\title{Changed}'));
  });

  it('nothing for blocks read from the file and not changed', () => {
    const { doc, state } = editorFor(bare);
    const p = state.schema.nodes.paragraph.create(null, state.schema.text('More.'));
    const tr = state.tr.insert(1, p);
    expect(missingAfter(tr, tr.doc, doc.preamble)).toEqual([]);
  });

  it('amsmath for an equation typed, once; nothing on undo', () => {
    const { doc, state } = editorFor(bare);
    const pos = at(state, 'equation');
    const eq = state.doc.nodeAt(pos)!;
    const tr = state.tr.setNodeMarkup(pos, undefined, { ...eq.attrs, latex: 'x &= 2' });
    expect(missingAfter(tr, tr.doc, doc.preamble)).toEqual(['amsmath']);
    const added = addPackages(doc.preamble!, ['amsmath']);
    expect(added).toBe('\\documentclass{article}\n\\usepackage{amsmath}\n\n\\begin{document}');
    const next = state.apply(tr);
    const again = next.tr.setNodeMarkup(pos, undefined, { ...eq.attrs, latex: 'x &= 3' });
    expect(missingAfter(again, again.doc, added)).toEqual([]);
    let undoTr: Transaction | null = null;
    undo(next, (t) => (undoTr = t));
    expect(missingAfter(undoTr!, undoTr!.doc, doc.preamble)).toEqual([]);
    expect(missingAfter(tr, tr.doc, null)).toEqual([]); // a file without a preamble
  });

  it('knows what each block needs', () => {
    const s = schema;
    const eq = s.nodes.equation.create({ latex: '\\ket{0}' });
    expect(nodeNeeds(eq).sort()).toEqual(['amsmath', 'braket']);
    expect(nodeNeeds(s.nodes.equation.create({ latex: '  ' }))).toEqual([]);
    const para = s.nodes.paragraph.create(null, [s.text('See '), s.nodes.ref.create({ command: 'eqref', key: 'e' }), s.nodes.math.create({ latex: '\\bra{x}' })]);
    expect(nodeNeeds(para).sort()).toEqual(['amsmath', 'braket']);
    const item = s.nodes.listItem.create(null, [s.nodes.paragraph.create(null, s.text('a'))]);
    expect(nodeNeeds(s.nodes.list.create({ style: 'lettered' }, [item]))).toEqual(['enumitem']);
    expect(nodeNeeds(s.nodes.list.create({ style: 'bullet' }, [item]))).toEqual([]);
  });

  it("counts amsmath's matrices and commands in inline math", () => {
    const inline = (latex: string) => nodeNeeds(schema.nodes.paragraph.create(null, [schema.nodes.math.create({ latex })])).sort();
    expect(inline('H = \\frac{1}{\\sqrt{2}}\\begin{pmatrix} 1 & 1 \\\\ 1 & -1 \\end{pmatrix}')).toEqual(['amsmath']);
    expect(inline('\\ket{0} = \\begin{pmatrix} 1 \\\\ 0 \\end{pmatrix}')).toEqual(['amsmath', 'braket']);
    expect(inline('f(x) = \\begin{cases} 1 \\end{cases}')).toEqual(['amsmath']);
    expect(inline('x \\text{ if } y')).toEqual(['amsmath']);
    expect(inline('\\binom{n}{k}')).toEqual(['amsmath']);
    expect(inline('\\textstyle x + \\frac{1}{2}')).toEqual([]);
  });
});
