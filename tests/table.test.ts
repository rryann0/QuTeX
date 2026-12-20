// Table blocks (v0.5 step 4): reading a table float into rows, cells, rules
// and columns, writing it fresh, and the numbers tables get.

import { describe, expect, it } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';
import { alignOf, alignedTo, columnsLatex, keepComments, lineStyleOf, mergeCells, newTable, putIn, readColumns, readTable, readTableWhy, rulesFor, setWidth, splitCell, tableLatex, tablePackages, takeOut, widthOf } from '../src/latex/table.ts';
import type { TableData } from '../src/latex/table.ts';
import { counting, numbering } from '../src/latex/numbering.ts';

const read = (inner: string, env: 'table' | 'table*' = 'table') => readTable(env, null, inner);
const why = (inner: string) => {
  const r = readTableWhy('table', null, inner);
  return 'why' in r ? r.why : null;
};

const GATES = `
  \\centering
  \\caption{Gates.}
  \\label{tab:gates}
  \\begin{tabular}{lcc}
    \\toprule
    Gate & Qubits & Depth \\\\
    \\midrule
    $H$ & 1 & 1 \\\\
    CNOT & 2 & 1 \\\\
    \\bottomrule
  \\end{tabular}
`;

describe('reading a table', () => {
  it('reads the cells, rules, columns, caption and label', () => {
    const t = read(GATES)!;
    expect(t.frame).toEqual(['centering', 'caption', 'label', 'tabular']);
    expect(t.caption).toEqual([{ type: 'text', text: 'Gates.', marks: [] }]);
    expect(t.label).toBe('tab:gates');
    expect(t.columns).toEqual([{ align: 'l' }, { align: 'c' }, { align: 'c' }]);
    expect(t.seps).toEqual(['', '', '', '']);
    expect(t.rows).toHaveLength(3);
    expect(t.rows[1].cells[0]).toEqual({ content: [{ type: 'math', latex: 'H', delim: 'dollar', marks: [] }] });
    expect(t.rules.map((g) => g.map((r) => r.kind))).toEqual([['toprule'], ['midrule'], [], ['bottomrule']]);
    expect(lineStyleOf(t)).toBe('booktabs');
    expect(tablePackages(t, false)).toEqual(['booktabs']);
  });

  it('keeps the caption below, a size and spacing lines in their order', () => {
    const t = read('\\small\\setlength{\\tabcolsep}{4pt}\n\\begin{tabular}{l}\na\n\\end{tabular}\n\\renewcommand\\arraystretch{1.2}\n\\caption{C}')!;
    expect(t.frame).toEqual([{ latex: '\\small' }, { latex: '\\setlength{\\tabcolsep}{4pt}' }, 'tabular', { latex: '\\renewcommand\\arraystretch{1.2}' }, 'caption']);
  });

  it('takes a label from the start or the end of the caption', () => {
    expect(read('\\caption{\\label{tab:a}Gates.}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toMatchObject({ label: 'tab:a', caption: [{ text: 'Gates.' }], frame: ['caption', 'label', 'tabular'] });
    expect(read('\\caption{Gates.\\label{tab:b}}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toMatchObject({ label: 'tab:b', caption: [{ text: 'Gates.' }] });
  });

  it('reads |, || and @{} between columns, p columns and *{n}{…}', () => {
    expect(readColumns('|l||c|')).toEqual({ data: { columns: [{ align: 'l' }, { align: 'c' }], seps: ['|', '||', '|'] } });
    expect(readColumns('@{}rp{5cm}@{}')).toEqual({ data: { columns: [{ align: 'r' }, { align: 'p', width: '5cm' }], seps: ['@{}', '', '@{}'] } });
    expect(readColumns('*{3}{c}')).toEqual({ data: { columns: [{ align: 'c' }, { align: 'c' }, { align: 'c' }], seps: ['', '', '', ''] } });
    expect(readColumns('l>{\\bfseries}c')).toEqual({ data: { columns: [{ align: 'l' }, { align: 'c', pre: '\\bfseries' }], seps: ['', '', ''] } });
    expect(readColumns('>{\\raggedright\\arraybackslash}p{(\\columnwidth - 2\\tabcolsep) * \\real{0.5}}|X')).toEqual({
      data: { columns: [{ align: 'p', width: '(\\columnwidth - 2\\tabcolsep) * \\real{0.5}', pre: '\\raggedright\\arraybackslash' }, { align: 'p', type: 'X' }], seps: ['', '|', ''] },
    });
    expect(readColumns('*{2}{>{\\centering}m{2cm}}l')).toMatchObject({ data: { columns: [{ type: 'm', pre: '\\centering' }, { type: 'm', width: '2cm' }, { align: 'l' }] } });
    expect(readColumns('l>{$}c<{$}')).toEqual({ why: 'the column type >' });
    expect(readColumns('S')).toEqual({ why: 'the column type S' });
  });

  it('reads \\cline, \\cmidrule with its trim, rule widths, \\\\[2pt] and a last row without \\\\', () => {
    const t = read('\\begin{tabular}{ll}\n\\toprule[1pt]\na & b \\\\[2pt]\n\\cmidrule(lr){1-2}\\cline{2-2}\nc & d\n\\end{tabular}')!;
    expect(t.rules).toEqual([[{ kind: 'toprule', width: '1pt' }], [{ kind: 'cmidrule', trim: 'lr', span: [1, 2] }, { kind: 'cline', span: [2, 2] }], []]);
    expect(t.rows[0].space).toBe('2pt');
    expect(t.rows[1].cells).toHaveLength(2);
  });

  it('fills a short row with empty cells and keeps LaTeX the inline markup doesn’t cover', () => {
    const t = read('\\begin{tabular}{lll}\na \\\\\n\\texttt{q} & 1\\,000 \\\\\n\\end{tabular}')!;
    expect(t.rows[0].cells).toEqual([{ content: [{ type: 'text', text: 'a', marks: [] }] }, { content: [] }, { content: [] }]);
    expect(t.rows[1].cells[0]).toEqual({ latex: '\\texttt{q}' });
    expect(t.rows[1].cells[1]).toEqual({ content: [{ type: 'text', text: '1\u2009000', marks: [] }] });
  });

  it('splits cells only at the top level: not in braces, math or an environment', () => {
    const t = read('\\begin{tabular}{ll}\n$\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}$ & {a & b} \\\\\n\\end{tabular}')!;
    expect(t.rows).toHaveLength(1);
    expect(t.rows[0].cells[0]).toEqual({ content: [{ type: 'math', latex: '\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}', delim: 'dollar', marks: [] }] });
    expect(t.rows[0].cells[1]).toEqual({ latex: '{a & b}' });
  });

  it('reads REVTeX’s ruledtabular', () => {
    const t = read('\\caption{\\label{tab:r}Gates.}\n\\begin{ruledtabular}\n\\begin{tabular}{lc}\na & b \\\\\n\\end{tabular}\n\\end{ruledtabular}')!;
    expect(t.ruled).toBe(true);
    expect(t.label).toBe('tab:r');
  });

  it('keeps raw what it can’t write back as the PDF shows it', () => {
    expect(why('\\begin{tabular}{ll}\na \\multicolumn{2}{c}{a} \\\\\n\\end{tabular}')).toBe('merged cells');
    expect(why('\\begin{tabular}{ll}\na & \\multicolumn{2}{c}{a} \\\\\n\\end{tabular}')).toBe('more cells than columns');
    expect(why('\\begin{tabular}{l}\na \\\\\n\\specialrule{1pt}{0pt}{0pt}\n\\end{tabular}')).toBe('a rule inside a row');
    expect(why('\\begin{longtable}{ll}\na & b\n\\end{longtable}')).toBe('\\begin{longtable}');
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\n\\begin{tabular}{l}\nb\n\\end{tabular}')).toBe('two tabulars');
    expect(why('\\begin{tabular}{l}\na & b \\\\\n\\end{tabular}')).toBe('more cells than columns');
    expect(why('\\begin{tabular}{l}\na \\hline b\n\\end{tabular}')).toBe('a rule inside a row');
    expect(why('\\resizebox{\\linewidth}{!}{\\begin{tabular}{l}\na\n\\end{tabular} and text}')).toBe('more than a tabular in a box');
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\nNote: a.')).toBe('text outside the tabular');
    expect(why('\\caption{}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('an empty caption');
    expect(why('\\label{a}\\caption{b}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('the caption after the label');
  });
});

describe('writing a table', () => {
  it('writes a read table fresh as it was read, the &s lined up', () => {
    const t = read(GATES)!;
    expect(tableLatex(t, '\n')).toBe(
      [
        '\\begin{table}',
        '  \\centering',
        '  \\caption{Gates.}',
        '  \\label{tab:gates}',
        '  \\begin{tabular}{lcc}',
        '    \\toprule',
        '    Gate & Qubits & Depth \\\\',
        '    \\midrule',
        '    $H$  & 1      & 1 \\\\',
        '    CNOT & 2      & 1 \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{table}',
      ].join('\n'),
    );
    expect(read(tableLatex(t, '\n').replace(/^\\begin\{table\}|\\end\{table\}$/g, ''))).toEqual(t);
  });

  it('writes a new table: three columns, a header row, booktabs, the caption above', () => {
    const t = newTable();
    expect(tableLatex({ ...t, caption: [{ type: 'text', text: 'Gates.', marks: [] }], label: 'tab:gates' }, '\n')).toBe(
      [
        '\\begin{table}[ht]',
        '  \\centering',
        '  \\caption{Gates.}',
        '  \\label{tab:gates}',
        '  \\begin{tabular}{lll}',
        '    \\toprule',
        '     & & \\\\',
        '    \\midrule',
        '     & & \\\\',
        '     & & \\\\',
        '    \\bottomrule',
        '  \\end{tabular}',
        '\\end{table}',
      ].join('\n'),
    );
    // No caption, no label: neither line, and no number.
    expect(tableLatex(t, '\n')).not.toMatch(/caption|label/);
  });

  it('writes the column list, rules and ruledtabular back', () => {
    expect(columnsLatex({ columns: [{ align: 'r' }, { align: 'p', width: '5cm' }], seps: ['@{}', '|', '@{}'] })).toBe('@{}r|p{5cm}@{}');
    const r = read('\\begin{ruledtabular}\n\\begin{tabular}{lc}\na & b \\\\\n\\hline\\hline\nc & d\n\\end{tabular}\n\\end{ruledtabular}')!;
    expect(tableLatex(r, '\n')).toContain('  \\begin{ruledtabular}\n    \\begin{tabular}{lc}\n      a & b \\\\\n      \\hline\\hline\n      c & d\n    \\end{tabular}\n  \\end{ruledtabular}');
  });

  it('gives each style of lines its rules, and knows them again', () => {
    expect(rulesFor('lines', 3).map((g) => g.map((r) => r.kind))).toEqual([['hline'], ['hline'], [], ['hline']]);
    expect(rulesFor('grid', 2).map((g) => g.length)).toEqual([1, 1, 1]);
    const t = newTable(2, 2);
    expect(lineStyleOf(t)).toBe('booktabs');
    expect(lineStyleOf({ ...t, rules: rulesFor('none', 2) })).toBe('none');
    expect(lineStyleOf({ ...t, rules: rulesFor('grid', 2), seps: ['|', '|', '|'] })).toBe('grid');
    // Grid's rules without its | are the Lines style's only on two rows.
    expect(lineStyleOf({ ...newTable(2, 3), rules: rulesFor('grid', 3) })).toBe(null);
  });

  it('is a block: read from a document and written back, fresh or not', () => {
    const text = `\\documentclass{article}\n\\usepackage{booktabs}\n\\begin{document}\n\\begin{table}[ht]${GATES}\\end{table}\n\\end{document}\n`;
    const doc = readDocument(text);
    expect(doc.blocks.map((b) => b.kind)).toEqual(['table']);
    expect(writeDocument(doc)).toBe(text);
    const b = doc.blocks[0] as TableData & { source?: string };
    expect(blockLatex({ ...b, source: undefined } as never)).toBe(tableLatex(b, '\n'));
  });
});

// A table read, written fresh and read again: the same, and its text.
const again = (inner: string) => {
  const t = read(inner)!;
  expect(t, why(inner) ?? '').toBeTruthy();
  const out = tableLatex(t, '\n');
  expect(read(out.slice('\\begin{table}'.length, -'\\end{table}'.length))).toEqual(t);
  return { t, out: out.split('\n').slice(1, -1).map((l) => l.slice(2)).join('\n') };
};

describe('merged cells', () => {
  const HEAD = [
    '\\begin{tabular}{|l|cc|r|}',
    '  \\hline',
    '  \\multirow{2}{*}{Device} & \\multicolumn{2}{c|}{Gates} & \\multirow[t]{2}{1cm}[2pt]{Depth} \\\\',
    '  \\cline{2-3}',
    '                          & one & two                 & \\\\',
    '  \\hline',
    '  \\multicolumn{2}{|c|}{\\multirow{2}{*}{$H$}} & 1 & 2 \\\\',
    '  \\multicolumn{2}{|c|}{} & 3 & 4 \\\\',
    '  \\hline',
    '\\end{tabular}',
  ].join('\n');

  it('reads \\multicolumn and \\multirow, and a cell of both, and writes them back', () => {
    const { t, out } = again(HEAD);
    expect(t.rows[0].cells).toEqual([
      { content: [{ type: 'text', text: 'Device', marks: [] }], span: { rows: 2 } },
      { content: [{ type: 'text', text: 'Gates', marks: [] }], span: { cols: 2, spec: 'c|' } },
      null,
      { content: [{ type: 'text', text: 'Depth', marks: [] }], span: { rows: 2, width: '1cm', vpos: 't', fix: '2pt' } },
    ]);
    expect(t.rows[1].cells.map((c) => c === null)).toEqual([true, false, false, true]);
    expect(t.rows[2].cells[0]).toMatchObject({ span: { cols: 2, spec: '|c|', rows: 2 } });
    expect(t.rows[3].cells.slice(0, 2)).toEqual([null, null]);
    expect(out).toContain('\\multicolumn{2}{|c|}{\\multirow{2}{*}{$H$}} & 1');
    expect(out).toContain('\\multicolumn{2}{|c|}{}');
    expect(tablePackages(t, true)).toEqual(['multirow']);
  });

  it('keeps a \\multirow it can’t follow as the LaTeX of its cell', () => {
    const { t } = again('\\begin{tabular}{ll}\n\\multirow{2}{*}{a} & b \\\\\nnot empty & c \\\\\n\\multirow{-2}{*}{d} & e \\\\\n\\multirow{3}{*}{f} & g\n\\end{tabular}');
    expect(t.rows.map((r) => r.cells[0])).toEqual([{ latex: '\\multirow{2}{*}{a}' }, { content: [{ type: 'text', text: 'not empty', marks: [] }] }, { latex: '\\multirow{-2}{*}{d}' }, { latex: '\\multirow{3}{*}{f}' }]);
  });

  it('rows and columns go in and out through them', () => {
    const { t } = again(HEAD);
    const shape = (rows: TableData['rows']) => rows.map((r) => r.cells.map((c) => (c === null ? '.' : `${c.span?.rows ?? 1}x${c.span?.cols ?? 1}`)).join(' '));
    expect(shape(t.rows)).toEqual(['2x1 1x2 . 2x1', '. 1x1 1x1 .', '2x2 . 1x1 1x1', '. . 1x1 1x1']);
    expect(shape(putIn(t.rows, 'row', 1))).toEqual(['3x1 1x2 . 3x1', '. 1x1 1x1 .', '. 1x1 1x1 .', '2x2 . 1x1 1x1', '. . 1x1 1x1']);
    expect(shape(putIn(t.rows, 'col', 2))).toEqual(['2x1 1x3 . . 2x1', '. 1x1 1x1 1x1 .', '2x2 . 1x1 1x1 1x1', '. . 1x1 1x1 1x1']);
    expect(shape(takeOut(t.rows, 'row', 0))).toEqual(['1x1 1x1 1x1 1x1', '2x2 . 1x1 1x1', '. . 1x1 1x1']);
    expect(shape(takeOut(t.rows, 'col', 1))).toEqual(['2x1 1x1 2x1', '. 1x1 .', '2x1 1x1 1x1', '. 1x1 1x1']);
    // The merged cell goes on from the row or column after it.
    expect(takeOut(t.rows, 'row', 0)[0].cells[0]).toEqual({ content: [{ type: 'text', text: 'Device', marks: [] }] });
  });

  it('merges cells, with the rules beside them, and splits them', () => {
    const t = read('\\begin{tabular}{|l|c|c|}\n\\hline\na & b & c \\\\\n\\hline\nd & \\texttt{e} & f \\\\\n\\midrule\ng & h & i \\\\\n\\hline\n\\end{tabular}')!;
    const m = mergeCells(t, { top: 0, left: 1, bottom: 2, right: 3 });
    expect(m.rows[0].cells).toEqual([{ content: [{ type: 'text', text: 'a', marks: [] }] }, { latex: 'b c \\texttt{e} f', span: { cols: 2, spec: 'c|', rows: 2 } }, null]);
    expect(m.rules[1]).toEqual([{ kind: 'cline', span: [1, 1] }]);
    expect(m.rules[2]).toEqual([{ kind: 'midrule' }]);
    const s = splitCell(m, 0, 1);
    expect(s.rows.map((r) => r.cells.length)).toEqual([3, 3, 3]);
    expect(s.rows[0].cells[1]).toEqual({ latex: 'b c \\texttt{e} f' });
    expect(s.rows[1].cells[2]).toEqual({ content: [] });
    expect(mergeCells(t, { top: 0, left: 0, bottom: 1, right: 2 }).rows[0].cells[0]).toEqual({ content: [{ type: 'text', text: 'a b', marks: [] }], span: { cols: 2, spec: '|c|' } });
  });

  it('keeps the rules out of them: a header two rows high, a grid with \\cline', () => {
    const t = mergeCells(newTable(3, 4), { top: 0, left: 0, bottom: 2, right: 1 });
    expect(rulesFor('booktabs', 4, t.rows).map((g) => g.map((r) => r.kind))).toEqual([['toprule'], [], ['midrule'], [], ['bottomrule']]);
    const grid = { ...t, rules: rulesFor('grid', 4, t.rows), seps: ['|', '|', '|', '|'] };
    expect(grid.rules[1]).toEqual([{ kind: 'cline', span: [2, 3] }]);
    expect(lineStyleOf(grid)).toBe('grid');
  });
});

describe('comments in a table', () => {
  it('keep their place between the rows, and around the tabular', () => {
    const { t, out } = again(
      '\n  \\centering % centred\n  % \\caption{Old}\n  \\begin{tabular}{l%\n  l}\n    \\toprule % top\n    a & b \\\\ % first\n    % x & y \\\\\n    c % odd\n    & 50\\% \\\\%\n    \\midrule\n    % last\n    e & f \\\\\n    \\bottomrule\n    % end\n  \\end{tabular}% after\n',
    );
    expect(out).toBe(
      ['\\centering', '% centred', '% \\caption{Old}', '\\begin{tabular}{ll}', '  \\toprule', '  % top', '  a & b \\\\', '  % first', '  % x & y \\\\', '  % odd', '  c & 50\\% \\\\', '  \\midrule', '  % last', '  e & f \\\\', '  \\bottomrule', '  % end', '\\end{tabular}', '% after'].join('\n'),
    );
    expect(lineStyleOf({ ...t, rules: t.rules.map((g, i) => (i === 2 ? [] : i === 1 ? [...g, { kind: 'midrule' as const }] : g)) })).toBe('booktabs');
  });

  it('reads Pandoc’s \\toprule\\noalign{}', () => {
    const { t, out } = again('\\begin{tabular}{l}\n\\toprule\\noalign{}\na \\\\\n\\midrule\\noalign{\\vskip 2pt}\nb \\\\\n\\bottomrule\\noalign{}\n\\end{tabular}');
    expect(t.rules[1]).toEqual([{ kind: 'midrule' }, { kind: 'noalign', text: '\\vskip 2pt' }]);
    expect(out).toContain('  \\midrule \\noalign{\\vskip 2pt}\n');
  });

  it('a comment’s line break isn’t a space in its cell, and stays when the lines change', () => {
    const { t } = again('\\begin{tabular}{l}\n\\hline\nab%\n  cd \\\\\n% note\n\\hline\ne\n\\end{tabular}');
    expect(t.rows[0].cells[0]).toEqual({ content: [{ type: 'text', text: 'abcd', marks: [] }] });
    expect(keepComments(rulesFor('booktabs', 2), t.rules)[1]).toEqual([{ kind: 'comment', text: '% note' }, { kind: 'midrule' }]);
  });

  it('one under the last row stays under it', () => {
    const { t } = again('\\begin{tabular}{l}\na \\\\\nb \\\\\n%\\hline\n\\end{tabular}');
    expect(t.rules).toEqual([[], [], [{ kind: 'comment', text: '%\\hline' }]]);
  });
});

describe('a table set to a width, or in a box', () => {
  it('reads tabular*, tabularx and a position', () => {
    const { t, out } = again('\\begin{tabular*}{\\textwidth}[t]{@{\\extracolsep{\\fill}}lc@{}}\na & b\n\\end{tabular*}');
    expect(t).toMatchObject({ env: { name: 'tabular*', width: '\\textwidth' }, position: 't' });
    expect(widthOf(t)).toBe('spread');
    expect(out).toContain('\\begin{tabular*}{\\textwidth}[t]{@{\\extracolsep{\\fill}}lc@{}}');
    const x = again('\\begin{tabularx}{\\linewidth}{l>{\\raggedright\\arraybackslash}X}\na & b\n\\end{tabularx}').t;
    expect(widthOf(x)).toBe(null);
    expect(tablePackages(x, false)).toEqual(['tabularx']);
  });

  it('reads \\resizebox, \\scalebox and adjustbox, and a group around it', () => {
    const tab = '\\begin{tabular}{l}\na\n\\end{tabular}';
    const { t, out } = again(`{\\small\n\\resizebox{\\columnwidth}{!}{%\n${tab}\n}\n}`);
    expect(t.frame).toEqual([{ latex: '{' }, { latex: '\\small' }, 'tabular', { latex: '}' }]);
    expect(widthOf(t)).toBe('scaled');
    expect(out).toBe('{\n\\small\n\\resizebox{\\columnwidth}{!}{%\n  \\begin{tabular}{l}\n    a\n  \\end{tabular}%\n}\n}');
    expect(tablePackages(t, false)).toEqual(['graphicx']);
    expect(again(`\\scalebox{0.8}{${tab}}`).t.box).toEqual({ open: '\\scalebox{0.8}{', close: '}' });
    expect(tablePackages(again(`\\begin{adjustbox}{width=\\linewidth}\n${tab}\n\\end{adjustbox}`).t, false)).toEqual(['adjustbox']);
  });

  it('is set to a width and back', () => {
    const t = newTable(2, 2);
    const spread = setWidth(t, 'spread');
    expect(tableLatex(spread, '\n')).toContain('\\begin{tabular*}{\\linewidth}{@{\\extracolsep{\\fill}}ll@{}}');
    expect(widthOf(spread)).toBe('spread');
    expect(lineStyleOf(spread)).toBe('booktabs');
    const scaled = setWidth(spread, 'scaled');
    expect(widthOf(scaled)).toBe('scaled');
    expect(scaled.env).toBeUndefined();
    expect(setWidth(scaled, 'cells')).toEqual(t);
  });

  it('a paragraph column stays one when it is aligned', () => {
    const p = { align: 'p' as const, width: '3cm' };
    expect(alignOf(p)).toBe('p');
    expect(columnsLatex({ columns: [alignedTo(p, 'c')], seps: ['', ''] })).toBe('>{\\centering\\arraybackslash}p{3cm}');
    expect(alignOf(alignedTo(alignedTo(p, 'c'), 'r'))).toBe('r');
    expect(alignedTo({ align: 'l' }, 'c')).toEqual({ align: 'c' });
  });
});

it('a row starting with [ or * isn’t taken for the row above’s \\\\[…]', () => {
  const t = newTable(1, 3);
  t.rows.forEach((r, i) => (r.cells[0] = { content: [{ type: 'text', text: ['a', '[b]', 'c'][i], marks: [] }] }));
  expect(tableLatex({ ...t, rules: rulesFor('none', 3) }, '\n')).toContain('a \\\\[0pt]\n    [b] \\\\\n    c\n');
  const { t: read, out } = again('\\begin{tabular}{l}\na \\\\\n{}[b] \\\\[0pt]\nc\n\\end{tabular}');
  expect(read.rows.map((r) => r.space)).toEqual([undefined, '0pt', undefined]);
  expect(out).toContain('a \\\\[0pt]\n  [b] \\\\[0pt]\n  c\n');
});

it('a cell keeps the space of the \\ it ends in, so a merge closes after it', () => {
  const { t } = again('\\begin{tabular}{ll}\na\\ & \\multicolumn{1}{c}{b\\ } \\\\\n\\end{tabular}');
  const both = mergeCells(t, { top: 0, left: 0, bottom: 1, right: 2 });
  expect(tableLatex(both, '\n')).toContain('{a\\  b\\ }');
});

describe('numbering tables', () => {
  const doc = (cls: string) =>
    readDocument(
      `\\documentclass{${cls}}\n\\begin{document}\n\\begin{table}\n\\caption{A}\\label{tab:a}\n\\begin{tabular}{l}\na\n\\end{tabular}\n\\end{table}\n\\begin{table}\n\\begin{tabular}{l}\nb\n\\end{tabular}\n\\end{table}\n\\begin{table}\n\\caption{C}\\label{tab:c}\n\\begin{tabular}{l}\nc\n\\end{tabular}\n\\end{table}\n\\end{document}\n`,
    );
  it('numbers only tables with a caption, 1 and 2 in article', () => {
    const d = doc('article');
    const n = numbering(d.blocks, counting(d.preamble));
    expect([...n.table.values()]).toEqual(['1', '2']);
    expect(n.labels.get('tab:c')).toBe('2');
  });
  it('numbers them I and II in IEEEtran and REVTeX', () => {
    for (const cls of ['IEEEtran', 'revtex4-2']) {
      const d = doc(cls);
      const n = numbering(d.blocks, counting(d.preamble));
      expect(n.labels.get('tab:a')).toBe('I');
      expect(n.labels.get('tab:c')).toBe('II');
    }
  });
});
