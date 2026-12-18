// Table blocks (v0.5 step 4): reading a table float into rows, cells, rules
// and columns, writing it fresh, and the numbers tables get.

import { describe, expect, it } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';
import { columnsLatex, lineStyleOf, newTable, readColumns, readTable, readTableWhy, rulesFor, tableLatex, tablePackages } from '../src/latex/table.ts';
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
    expect(tablePackages(t)).toEqual(['booktabs']);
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
    expect(readColumns('l>{\\bfseries}c')).toEqual({ why: 'the column type >' });
    expect(readColumns('X')).toEqual({ why: 'the column type X' });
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
    expect(why('\\begin{tabular}{ll}\n\\multicolumn{2}{c}{a} \\\\\n\\end{tabular}')).toBe('merged cells');
    expect(why('\\begin{tabular}{ll}\na & b \\\\ % note\n\\end{tabular}')).toBe('a comment');
    expect(why('\\begin{tabularx}{\\linewidth}{lX}\na & b\n\\end{tabularx}')).toBe('\\begin{tabularx}');
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\n\\begin{tabular}{l}\nb\n\\end{tabular}')).toBe('two tabulars');
    expect(why('\\begin{tabular}{l}\na & b \\\\\n\\end{tabular}')).toBe('more cells than columns');
    expect(why('\\begin{tabular}{l}\na \\hline b\n\\end{tabular}')).toBe('a rule inside a row');
    expect(why('\\resizebox{\\linewidth}{!}{\\begin{tabular}{l}\na\n\\end{tabular}}')).toBe('\\resizebox');
    expect(why('\\caption{}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('an empty caption');
    expect(why('\\label{a}\\caption{b}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('the caption after the label');
    expect(why('\\begin{tabular}[t]{l}\na\n\\end{tabular}')).toBe('a tabular with a position');
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\n\n\\caption{x}')).toBe('a blank line');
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
