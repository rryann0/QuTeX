// Table blocks (v0.5 step 4): reading a table float into rows, cells, rules
// and columns, writing it fresh, and the numbers tables get.

import { describe, expect, it } from 'vitest';
import { readDocument } from '../src/latex/read.ts';
import { blockLatex, writeDocument } from '../src/latex/write.ts';
import { alignOf, alignedTo, columnsLatex, frameFor, keepComments, lineStyleOf, mergeCells, newTable, putIn, readColumns, readTable, readTableWhy, rulesFor, setWidth, splitCell, tableLatex, tablePackages, takeOut, widthOf } from '../src/latex/table.ts';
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
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\n\\begin{tabular}{l}\nb\n\\end{tabular}')).toBe('tabulars side by side');
    expect(why('\\begin{tabular}{l}\na & b \\\\\n\\end{tabular}')).toBe('more cells than columns');
    expect(why('\\begin{tabular}{l}\na \\hline b\n\\end{tabular}')).toBe('a rule inside a row');
    expect(why('\\resizebox{\\linewidth}{!}{\\begin{tabular}{l}\na\n\\end{tabular} and text}')).toBe('more than a tabular in a box');
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\nNote: a.')).toBe('text beside the tabular');
    expect(why('\\newcommand{\\tc}[1]{\\parbox{2cm}{#1}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('a \\newcommand that isn’t closed');
    expect(why('\\caption{}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('an empty caption');
    expect(why('\\label{a}\\caption{b}\n\\begin{tabular}{l}\na\n\\end{tabular}')).toBe('the caption after the label');
  });
});

describe('what papers put in a table besides the tabular', () => {
  it('keeps \\fontsize, \\arrayrulecolor and the table’s own \\newcommand as lines of its frame', () => {
    const { t, out } = again(
      '\\newcommand*{\\tc}[2]{\\parbox[t]{#1}{\\raggedright #2}}%\n{\\fontsize{4}{5}\\selectfont\n\\arrayrulecolor{black!80}\n\\begin{tabular}{l}\n\\tc{1cm}{a}\n\\end{tabular}}',
    );
    expect(t.frame).toEqual([
      { latex: '\\newcommand*{\\tc}[2]{\\parbox[t]{#1}{\\raggedright #2}}' },
      { latex: '{' },
      { latex: '\\fontsize{4}{5}' },
      { latex: '\\selectfont' },
      { latex: '\\arrayrulecolor{black!80}' },
      'tabular',
      { latex: '}', tight: true },
    ]);
    expect(out.split('\n').at(-1)).toBe('\\end{tabular}}');
    expect(t.rows[0].cells[0]).toEqual({ latex: '\\tc{1cm}{a}' });
    expect(out.split('\n')[0]).toBe('\\newcommand*{\\tc}[2]{\\parbox[t]{#1}{\\raggedright #2}}');
  });

  it('reads a row ended by \\\\*, as \\\\: a tabular never breaks across pages', () => {
    const t = read('\\begin{tabular}{l}\na \\\\*\nb \\\\*[2pt]\nc\n\\end{tabular}')!;
    expect(t.rows.map((r) => r.space ?? null)).toEqual([null, '2pt', null]);
  });

  it('reads a table in a center of its own, and one with space after \\end{table}, keeping both', () => {
    const tab = '\\begin{table}[t]\n\\centering\n\\begin{tabular}{l}\na\n\\end{tabular}\n\\end{table}';
    const centered = `\\documentclass{article}\n\\begin{document}\n\\begin{center}\n${tab}\n\\end{center}\nText.\n\\end{document}\n`;
    const spaced = `\\documentclass{article}\n\\begin{document}\n${tab}\\vspace*{-2mm}\\\\\nText.\n\\end{document}\n`;
    for (const [text, around] of [
      [centered, { before: '\\begin{center}\n', after: '\n\\end{center}' }],
      [spaced, { before: '', after: '\\vspace*{-2mm}\\\\' }],
    ] as const) {
      const doc = readDocument(text);
      expect(doc.blocks.map((b) => b.kind)).toEqual(['table', 'paragraph']);
      const b = doc.blocks[0] as TableData;
      expect(b.around).toEqual(around);
      expect(writeDocument(doc)).toBe(text);
      const fresh = writeDocument({ ...doc, blocks: doc.blocks.map((x) => ({ ...x, source: undefined, sourceBefore: undefined })) });
      expect(fresh).toContain(`${around.before}\\begin{table}[t]\n`);
      expect(fresh).toContain(`\\end{table}${around.after}\nText.`);
      expect(readDocument(fresh).blocks[0]).toMatchObject({ kind: 'table', around, rows: b.rows });
    }
    // Anything else beside it keeps it raw.
    expect(readDocument(`\\begin{center}\nA.\n${tab}\n\\end{center}\n`).blocks[0].kind).toBe('raw');
    expect(readDocument(`${tab} Text.\n`).blocks[0].kind).toBe('raw');
  });
});

// Read, written fresh, read again: the same table.
const anew = (t: TableData) => readTableWhy(t.wide ? 'table*' : 'table', t.placement, tableLatex(t, '\n').replace(/^\\begin\{table\*?\}(?:\[[^\]]*\])?/, '').replace(/\\end\{table\*?\}$/, ''));
const doc = (body: string, preamble = '') => `\\documentclass{article}\n${preamble}\\begin{document}\n${body}\\end{document}\n`;
const freshly = (text: string) => {
  const d = readDocument(text);
  const out = (b: (typeof d.blocks)[number]): typeof b =>
    b.kind === 'list' ? { ...b, source: undefined, sourceBefore: undefined, list: { ...b.list, items: b.list.items.map((it) => ({ ...it, blocks: it.blocks?.map(out) })) } } : { ...b, source: undefined, sourceBefore: undefined };
  return writeDocument({ ...d, blocks: d.blocks.map(out) });
};

describe('the tables the papers still kept raw', () => {
  const NOTE = '\\centering\n\\caption{Gates.}\n\\begin{tabular}{lr}\n\\toprule\nA & 1 \\\\\n\\bottomrule\n\\end{tabular}\n\\par\\vspace{3pt}\\footnotesize\\raggedright\nNote: counts from \\citet{grover96}, $n=2$.\n';

  it('reads a note under the tabular, a paragraph of its own, and writes it back', () => {
    const t = read(NOTE)!;
    expect(t.frame).toEqual(['centering', 'caption', 'tabular', { latex: '\\par' }, { latex: '\\vspace{3pt}' }, { latex: '\\footnotesize' }, { latex: '\\raggedright' }, 'note']);
    expect(t.note?.map((n) => n.type)).toEqual(['text', 'ref', 'text', 'math', 'text']);
    expect(tableLatex(t, '\n')).toContain('  \\raggedright\n  Note: counts from \\citet{grover96}, $n=2$.\n\\end{table}');
    expect(anew(t)).toEqual({ data: t });
    // On the tabular's line, beside it, or under a caption below it: raw.
    expect(why(NOTE.replace('\\par\\vspace{3pt}', ''))).toBe('text beside the tabular');
    expect(why(NOTE.replace('\\caption{Gates.}\n', '').replace('\\par', '\\caption{Gates.}\\par'))).toBe('a note under the caption');
  });

  it('reads a second tabular on a line of its own: after a box the line’s width, a blank line or \\par', () => {
    const one = '\\begin{tabular}{lr}\nA & 1 \\\\\n\\end{tabular}';
    const two = '\\begin{tabular}{lrr}\\toprule\nB & 2 & 3 \\\\\\bottomrule\n\\end{tabular}';
    for (const [between, frame] of [
      [`\\resizebox{\\linewidth}{!}{${one}}\n\\medskip\n`, [{ latex: '\\medskip' }]],
      [`${one}\n\n`, [{ latex: '' }]],
      [`${one}\n\\par\\medskip\n`, [{ latex: '\\par' }, { latex: '\\medskip' }]],
    ] as const) {
      const t = read(`\\centering\n${between}${two}\n`)!;
      expect(t.frame).toEqual(['centering', 'tabular', ...frame, 'tabular']);
      expect(t.columns.length).toBe(2);
      expect(t.more?.map((g) => [g.columns.length, g.rows.length, g.rules[0]])).toEqual([[3, 1, [{ kind: 'toprule' }]]]);
      expect(anew(t)).toEqual({ data: t });
      expect(tablePackages(t, false).sort()).toEqual(['booktabs', ...(t.box ? ['graphicx'] : [])]);
    }
    expect(why(`${one}\n${two}`)).toBe('tabulars side by side');
  });

  it('changes the tabular holding the cursor as if it were the first', async () => {
    const { withGrid } = await import('../src/latex/table.ts');
    const t = read(`\\begin{tabular}{l}\na\n\\end{tabular}\n\n\\begin{tabular}{ll}\nb & c\n\\end{tabular}\n`)!;
    const second = withGrid(t, 1);
    expect(second.columns.length).toBe(2);
    expect(second.more![0].columns.length).toBe(1);
    expect(withGrid(second, 1)).toEqual(t);
  });

  it('reads a table in a list’s item and writes it back, byte for byte or fresh', () => {
    const text = doc('\\begin{itemize}\n\\item Alice sends:\n\t\\begin{table}[h]\n\t\t\\centering\n\t\t\\begin{tabular}{|c|c|}\n\t\t\\hline\n\t\ta & 1 \\\\\n\t\t\\hline\n\t\t\\end{tabular}\n\t\t\\caption{Sent.}\n\t\\end{table}\n\\item Bob reads.\n\\end{itemize}\n');
    const d = readDocument(text);
    const list = d.blocks[0];
    expect(list.kind === 'list' && list.list.items[0].blocks?.map((b) => b.kind)).toEqual(['table']);
    expect(writeDocument(d)).toBe(text);
    const fresh = readDocument(freshly(text)).blocks[0];
    expect(fresh.kind === 'list' && fresh.list.items[0].blocks?.[0]).toMatchObject({ kind: 'table', caption: [{ text: 'Sent.' }] });
  });

  it('reads a picture in a table float as a picture numbered as a table', () => {
    const text = doc('\\begin{table}[!htbp]\n\\centering\n\\caption{Blocks.}\n\\label{tab:blocks}\n\\includegraphics[width=.59\\linewidth,height=.48\\textheight,keepaspectratio]{blocks.png}\n\\end{table}\n');
    const d = readDocument(text);
    expect(d.blocks[0]).toMatchObject({ kind: 'image', float: 'table', width: 0.59, options: 'height=.48\\textheight,keepaspectratio', captionAbove: true });
    expect(numbering(d.blocks, counting(text)).table.get(d.blocks[0].id)).toBe('1');
    expect(freshly(text)).toContain('\\begin{table}[!htbp]\n  \\centering\n  \\caption{Blocks.}');
    expect(readDocument(freshly(text)).blocks[0]).toMatchObject({ kind: 'image', float: 'table' });
    // A height that would change its shape keeps it raw.
    expect(readDocument(text.replace(',keepaspectratio', '')).blocks[0].kind).toBe('raw');
  });

  it('reads a column type the paper defines, and writes its letter', () => {
    const text = doc('\\begin{table*}\n\\centering\n\\begin{tabularx}{1\\textwidth}{CC}\n$n$ & $R=0$\\\\\n\\end{tabularx}\n\\end{table*}\n', '\\usepackage{tabularx}\n\\newcolumntype{C}{>{\\centering\\arraybackslash}X}\n');
    const t = readDocument(text).blocks[0] as TableData;
    expect(t.columns[0]).toEqual({ align: 'p', type: 'X', pre: '\\centering\\arraybackslash', letter: 'C' });
    expect(alignOf(t.columns[0])).toBe('c');
    expect(freshly(text)).toContain('\\begin{tabularx}{1\\textwidth}{CC}');
    expect((readDocument(freshly(text)).blocks[0] as TableData).columns).toEqual(t.columns);
    // Aligned another way, it is a column of its own.
    expect(alignedTo(t.columns[0], 'l')).toEqual({ align: 'p', type: 'X', pre: '\\raggedright\\arraybackslash' });
    // Without its definition it stays raw.
    expect(readDocument(text.replace(/\\newcolumntype.*\n/, '')).blocks[0].kind).toBe('raw');
  });

  it('reads a label with braces in it, and a box of the paper’s own', () => {
    expect(read(`${GATES}\\label{tab_{BH}_qcm}`.replace('\\label{tab:gates}\n', ''))?.label).toBe('tab_{BH}_qcm');
    const t = read('\\centering\n\\footnotesize\n\\fitwidth{\\begin{tabular}{l}\na\n\\end{tabular}}\n')!;
    expect(t.box).toEqual({ open: '\\fitwidth{', close: '}' });
    expect(tablePackages(t, false)).toEqual([]);
    expect(anew(t)).toEqual({ data: t });
    expect(why('\\begin{tabular}{l}\na\n\\end{tabular}\n\\begin{center}x\\end{center}')).not.toBeNull();
  });

  it('keeps the spaces at the ends of a caption and a heading', () => {
    const t = read('\\caption{\nSquared overlap.\n}\n\\begin{tabular}{l}\na\n\\end{tabular}\n')!;
    expect(t.captionEdges).toEqual({ before: true, after: true });
    expect(tableLatex(t, '\n')).toContain('\\caption{ Squared overlap. }');
    expect(anew(t)).toEqual({ data: t });
    expect(read('\\caption{Gates. \\label{tab:g}}\n\\begin{tabular}{l}\na\n\\end{tabular}\n')!.captionEdges).toEqual({ after: true });
    expect(read('\\caption{Gates.%\n}\n\\begin{tabular}{l}\na\n\\end{tabular}\n')!.captionEdges).toBeUndefined();
    const text = doc('\\subsection{The laboratory }\nText.\n');
    expect(readDocument(text).blocks[0]).toMatchObject({ kind: 'heading', edges: { after: true } });
    expect(freshly(text)).toContain('\\subsection{The laboratory }');
    // A label read inside the title goes back there: moved out, its space would print.
    expect(freshly(doc('\\section{Search \\label{sec:s}}\nText.\n'))).toContain('\\section{Search \\label{sec:s}}');
    expect(freshly(doc('\\section{Search}\\label{sec:s}\nText.\n'))).toContain('\\section{Search}\\label{sec:s}');
    expect(freshly(doc('\\section{Search\\label{sec:s} }\nText.\n'))).toContain('\\section{Search\\label{sec:s} }');
  });

  it('keeps a stray mark after the caption, on a line of its own when written', () => {
    const t = read('\\caption{Gates}.\n\\label{tab:g}\n\\begin{tabular}{l}\na\n\\end{tabular}\n')!;
    expect(t.frame).toEqual(['caption', { latex: '.' }, 'label', 'tabular']);
    expect(tableLatex(t, '\n')).toContain('\\caption{Gates}\n  .\n  \\label{tab:g}');
    expect(anew(t)).toEqual({ data: t });
    // Moved below, the mark stays before the tabular, and still reads.
    expect(anew({ ...t, frame: frameFor(t.frame, false, true, true) })).toHaveProperty('data');
    // Two marks, or one against the next word, would print differently written fresh.
    expect(why('\\caption{Gates}.\n;\n\\begin{tabular}{l}\na\n\\end{tabular}\n')).not.toBeNull();
    expect(why('\\caption{Gates}.x\n\\begin{tabular}{l}\na\n\\end{tabular}\n')).not.toBeNull();
  });

  it('takes away a ~ right at a cell’s end, which prints nothing', () => {
    const t = read('\\begin{tabular}{cc}\n~~ 0 ~~& 1~ \\\\\n\\end{tabular}\n')!;
    const texts = t.rows[0].cells.map((c) => (c && 'content' in c ? c.content.map((n) => (n.type === 'text' ? n.text : '')).join('') : null));
    expect(texts).toEqual(['\u00a0\u00a0 0 \u00a0', '1\u00a0']);
  });

  it('draws \\arrayrulecolor’s colour', async () => {
    const { cssColor } = await import('../src/editor/tables.ts');
    expect(cssColor('black!60')).toBe('rgb(102 102 102)');
    expect(cssColor('red!50!blue')).toBe('rgb(128 0 128)');
    expect(cssColor('0.5', 'gray')).toBe('rgb(128 128 128)');
    expect(cssColor('FF8000', 'HTML')).toBe('rgb(255 128 0)');
    expect(cssColor('mycolor')).toBeNull();
  });

  it('puts a note in, with the lines that set it, and takes it out with them', async () => {
    const { frameFor } = await import('../src/latex/table.ts');
    const with_ = frameFor(['centering', 'caption', 'tabular'], true, true, false, true);
    expect(with_).toEqual(['centering', 'caption', 'tabular', { latex: '\\par' }, { latex: '\\smallskip' }, { latex: '\\footnotesize' }, { latex: '\\raggedright' }, 'note']);
    expect(frameFor(with_, true, true, false, false)).toEqual(['centering', 'caption', 'tabular']);
    // A caption put below goes under the note.
    expect(frameFor(with_, false, true, false, true).at(-1)).toBe('caption');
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
    // The line end after \end{tabular} is a space in the box: kept.
    expect(t.box).toEqual({ open: '\\resizebox{\\columnwidth}{!}{', close: '}', after: true });
    expect(out).toBe('{\n\\small\n\\resizebox{\\columnwidth}{!}{%\n  \\begin{tabular}{l}\n    a\n  \\end{tabular}\n}\n}');
    expect(again(`\\resizebox{\\linewidth}{!}{%\n  ${tab}%\n  }`).t.box).toEqual({ open: '\\resizebox{\\linewidth}{!}{', close: '}' });
    expect(again(`\\resizebox{\\linewidth}{!}{\n${tab}}`).t.box).toEqual({ open: '\\resizebox{\\linewidth}{!}{', close: '}', before: true });
    expect(tablePackages(t, false)).toEqual(['graphicx']);
    expect(again(`\\scalebox{0.8}{${tab}}`).t.box).toEqual({ open: '\\scalebox{0.8}{', close: '}' });
    expect(tablePackages(again(`\\begin{adjustbox}{width=\\linewidth}\n${tab}\n\\end{adjustbox}`).t, false)).toEqual(['adjustbox']);
  });

  it('takes a size or spacing line inside the box into its frame, and the space after it', () => {
    const { t, out } = again('\\resizebox{\\textwidth}{!}{%\n  \\renewcommand{\\arraystretch}{1.5}\n  \\begin{tabular}{l}\na\n\\end{tabular}%\n}');
    expect(t.frame).toEqual([{ latex: '\\renewcommand{\\arraystretch}{1.5}' }, 'tabular']);
    expect(t.box).toEqual({ open: '\\resizebox{\\textwidth}{!}{', close: '}', before: true });
    expect(out).toBe('\\renewcommand{\\arraystretch}{1.5}\n\\resizebox{\\textwidth}{!}{\n  \\begin{tabular}{l}\n    a\n  \\end{tabular}%\n}');
    // After a command's name the line end is no space.
    expect(again('\\resizebox{\\textwidth}{!}{%\n\\small\n\\begin{tabular}{l}\na\n\\end{tabular}%\n}').t.box).toEqual({ open: '\\resizebox{\\textwidth}{!}{', close: '}' });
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
