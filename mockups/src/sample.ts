// Sample content for the Phase 2 mockups: a generic page on Grover's search,
// a generic linear algebra homework, and the two templates a new document
// starts from. The blocks follow the data model in docs/SPEC.md, and toLatex()
// writes the LaTeX each block exports. scripts/write-sample.ts writes them to
// public/sample/*.tex, which real pdfLaTeX compiles, so every PDF shown in the
// mockups is the same document the blocks show.

export type Gap = 'paragraph' | 'join';

export type ListStyle = 'bullet' | 'numbered' | 'lettered';
export type ListItem = { text: string; children?: { style: ListStyle; items: ListItem[] } };

export type Block =
  | { kind: 'title' }
  | { kind: 'abstract'; text: string }
  | { kind: 'heading'; level: 1 | 2 | 3; text: string; numbered: boolean }
  | { kind: 'paragraph'; text: string }
  | { kind: 'equation'; latex: string; label?: string; numbered: boolean; env: 'equation' | 'align' }
  | { kind: 'list'; style: ListStyle; items: ListItem[] }
  | { kind: 'raw'; source: string }
  | {
      kind: 'circuit';
      id: string;
      qasm: string;
      quantikz: string;
      caption: string;
      label: string;
      placement: string;
    };

// `before` is how the block joins the one above it: a blank line starts a new
// paragraph in LaTeX, a single line break continues the same paragraph.
export type Placed = { block: Block; before: Gap };

export type Doc = {
  key: string;
  fileName: string;
  title: string;
  author: string;
  date: string; // as written in \date{}
  dateShown: string; // what \date{} prints, for the title block
  packages: string[];
  documentclass: string;
  blocks: Placed[];
  circuitPdf?: string;
};

export const pdfUrl = (d: Doc) => `/sample/${d.fileName.replace(/\.tex$/, '.pdf')}`;

const P = (block: Block): Placed => ({ block, before: 'paragraph' });
const J = (block: Block): Placed => ({ block, before: 'join' });

// ---- Grover paper -------------------------------------------------------

const groverQasm = [
  'OPENQASM 2.0;',
  'include "qelib1.inc";',
  'qreg q[2];',
  'creg c[2];',
  'h q;',
  'cz q[0],q[1];',
  'h q;',
  'x q;',
  'cz q[0],q[1];',
  'x q;',
  'h q;',
  'measure q -> c;',
].join('\n');

// What the quantikz2 writer is meant to produce for groverQasm (docs/SPEC.md,
// "Circuit"): one column per layer of gates, one row per qubit.
const groverQuantikz = [
  '\\begin{quantikz}',
  '  \\lstick{$\\ket{0}$} & \\gate{H} & \\ctrl{1} & \\gate{H} & \\gate{X} & \\ctrl{1} & \\gate{X} & \\gate{H} & \\meter{} \\\\',
  '  \\lstick{$\\ket{0}$} & \\gate{H} & \\control{} & \\gate{H} & \\gate{X} & \\control{} & \\gate{X} & \\gate{H} & \\meter{}',
  '\\end{quantikz}',
].join('\n');

export const circuit = { id: 'fig:grover-2q', qasm: groverQasm, quantikz: groverQuantikz };

export const grover: Doc = {
  key: 'grover',
  fileName: 'grover-sample.tex',
  title: "Grover's search on two qubits",
  author: '[Author]',
  date: '',
  dateShown: '',
  documentclass: '\\documentclass[11pt]{article}',
  packages: ['\\usepackage{amsmath}', '\\usepackage{braket}', '\\usepackage{adjustbox}', '\\usepackage{tikz}', '\\usetikzlibrary{quantikz2}'],
  circuitPdf: '/sample/circuit-grover-2q.pdf',
  blocks: [
    P({ kind: 'title' }),
    P({
      kind: 'abstract',
      text: "This sample page shows Grover's search on two qubits: the uniform superposition, one call to the oracle and one diffusion step, which together find the marked state with certainty.",
    }),
    P({ kind: 'heading', level: 1, text: 'The search problem', numbered: true }),
    P({
      kind: 'paragraph',
      text: "We are given $N = 2^n$ items, one of which is marked. Checking items one at a time takes about $N/2$ queries on average. Grover's algorithm finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries.",
    }),
    P({ kind: 'heading', level: 1, text: 'One iteration', numbered: true }),
    P({ kind: 'paragraph', text: 'Start from the uniform superposition' }),
    J({
      kind: 'equation',
      env: 'equation',
      latex: '\\ket{s} = H^{\\otimes n}\\ket{0}^{\\otimes n} = \\frac{1}{\\sqrt{N}} \\sum_{x=0}^{N-1} \\ket{x}.',
      label: 'eq:uniform',
      numbered: true,
    }),
    P({
      kind: 'paragraph',
      text: 'Each iteration applies the oracle $O$, which flips the sign of the marked state $\\ket{w}$, and then the diffusion operator',
    }),
    J({ kind: 'equation', env: 'equation', latex: 'D = 2\\ket{s}\\bra{s} - I.', label: 'eq:diffusion', numbered: true }),
    P({
      kind: 'paragraph',
      text: 'After $k$ iterations the marked state is measured with probability $\\sin^2\\big((2k+1)\\theta\\big)$, where $\\sin\\theta = 1/\\sqrt{N}$. For $N = 4$, $\\theta = \\pi/6$, so a single iteration gives $\\sin^2(\\pi/2) = 1$.',
    }),
    P({ kind: 'paragraph', text: 'The circuit in Figure~\\ref{fig:grover-2q} marks $\\ket{11}$ and runs one iteration:' }),
    J({
      kind: 'list',
      style: 'numbered',
      items: [
        { text: 'Hadamard gates on both qubits prepare $\\ket{s}$.' },
        { text: 'A controlled-$Z$ gate is the oracle for $\\ket{11}$.' },
        { text: 'The diffusion step is $H$, $X$, controlled-$Z$, $X$, $H$.' },
      ],
    }),
    P({
      kind: 'circuit',
      id: circuit.id,
      qasm: circuit.qasm,
      quantikz: circuit.quantikz,
      caption: "Grover's search for $\\ket{11}$ on two qubits: the oracle, then the diffusion step.",
      label: 'fig:grover-2q',
      placement: 'ht',
    }),
  ],
};

// ---- Homework -----------------------------------------------------------

export const homework: Doc = {
  key: 'homework',
  fileName: 'homework-sample.tex',
  title: 'Linear algebra: homework 3',
  author: '[Your name]',
  date: '\\today',
  dateShown: 'December 5, 2026',
  documentclass: '\\documentclass[11pt]{article}',
  packages: ['\\usepackage{amsmath}', '\\usepackage{amssymb}', '\\usepackage[margin=1in]{geometry}', '\\usepackage{enumitem}'],
  blocks: [
    P({ kind: 'title' }),
    P({ kind: 'heading', level: 1, text: 'Problem 1', numbered: false }),
    P({ kind: 'paragraph', text: 'Let' }),
    J({ kind: 'equation', env: 'equation', numbered: false, latex: 'A = \\begin{pmatrix} 2 & 1 \\\\ 1 & 2 \\end{pmatrix}.' }),
    J({
      kind: 'list',
      style: 'lettered',
      items: [{ text: 'Find the eigenvalues of $A$.' }, { text: 'Find an eigenvector for each eigenvalue.' }],
    }),
    P({ kind: 'paragraph', text: '\\textbf{Solution.} (a) The characteristic polynomial is' }),
    J({
      kind: 'equation',
      env: 'equation',
      numbered: false,
      latex: '\\det(A - \\lambda I) = (2-\\lambda)^2 - 1 = \\lambda^2 - 4\\lambda + 3 = (\\lambda - 1)(\\lambda - 3),',
    }),
    J({ kind: 'paragraph', text: 'so the eigenvalues are $\\lambda = 1$ and $\\lambda = 3$.' }),
    P({ kind: 'paragraph', text: '(b) Solving $(A - \\lambda I)v = 0$ for each eigenvalue gives:' }),
    J({
      kind: 'raw',
      source: [
        '\\begin{center}',
        '  \\begin{tabular}{cc}',
        '    $\\lambda$ & eigenvector \\\\ \\hline',
        '    $1$ & $(1, -1)^T$ \\\\',
        '    $3$ & $(1, 1)^T$',
        '  \\end{tabular}',
        '\\end{center}',
      ].join('\n'),
    }),
    P({ kind: 'heading', level: 1, text: 'Problem 2', numbered: false }),
    P({
      kind: 'paragraph',
      text: 'Show that $\\operatorname{tr}(AB) = \\operatorname{tr}(BA)$ for any $n \\times n$ matrices $A$ and $B$.',
    }),
    P({ kind: 'paragraph', text: '\\textbf{Solution.}' }),
    J({
      kind: 'equation',
      env: 'align',
      numbered: false,
      latex: [
        '\\operatorname{tr}(AB) &= \\sum_{i=1}^{n} (AB)_{ii} = \\sum_{i=1}^{n} \\sum_{j=1}^{n} a_{ij} b_{ji} \\\\',
        '&= \\sum_{j=1}^{n} \\sum_{i=1}^{n} b_{ji} a_{ij} = \\sum_{j=1}^{n} (BA)_{jj} = \\operatorname{tr}(BA).',
      ].join('\n'),
    }),
  ],
};

// ---- Templates a new document starts from -------------------------------

export const paperTemplate: Doc = {
  key: 'paper-template',
  fileName: 'template-paper.tex',
  title: '[Title]',
  author: '[Author]',
  date: '',
  dateShown: '',
  documentclass: '\\documentclass[11pt]{article}',
  packages: ['\\usepackage{amsmath}'],
  blocks: [
    P({ kind: 'title' }),
    P({ kind: 'abstract', text: '[Abstract]' }),
    P({ kind: 'heading', level: 1, text: 'Introduction', numbered: true }),
  ],
};

export const homeworkTemplate: Doc = {
  key: 'homework-template',
  fileName: 'template-homework.tex',
  title: '[Course]: homework [number]',
  author: '[Your name]',
  date: '\\today',
  dateShown: '',
  documentclass: '\\documentclass[11pt]{article}',
  packages: ['\\usepackage{amsmath}', '\\usepackage{amssymb}', '\\usepackage[margin=1in]{geometry}'],
  blocks: [
    P({ kind: 'title' }),
    P({ kind: 'heading', level: 1, text: 'Problem 1', numbered: false }),
    P({ kind: 'heading', level: 1, text: 'Problem 2', numbered: false }),
  ],
};

export const docs = { grover, homework } as const;

// ---- LaTeX writer -------------------------------------------------------

const indent = (s: string, by = '  ') =>
  s
    .split('\n')
    .map((l) => (l ? by + l : l))
    .join('\n');

function listLatex(style: ListStyle, items: ListItem[]): string {
  const env = style === 'bullet' ? 'itemize' : 'enumerate';
  const opt = style === 'lettered' ? '[label=(\\alph*)]' : '';
  const body = items
    .map((it) => {
      const kids = it.children ? '\n' + indent(listLatex(it.children.style, it.children.items)) : '';
      return `  \\item ${it.text}${kids}`;
    })
    .join('\n');
  return `\\begin{${env}}${opt}\n${body}\n\\end{${env}}`;
}

export function toLatex(b: Block): string {
  switch (b.kind) {
    case 'title':
      return '\\maketitle';
    case 'abstract':
      return `\\begin{abstract}\n${b.text}\n\\end{abstract}`;
    case 'heading': {
      const cmd = ['section', 'subsection', 'subsubsection'][b.level - 1];
      return `\\${cmd}${b.numbered ? '' : '*'}{${b.text}}`;
    }
    case 'paragraph':
      return b.text;
    case 'equation': {
      const env = b.env + (b.numbered ? '' : '*');
      const label = b.label ? `\n  \\label{${b.label}}` : '';
      return `\\begin{${env}}\n${indent(b.latex)}${label}\n\\end{${env}}`;
    }
    case 'list':
      return listLatex(b.style, b.items);
    case 'raw':
      return b.source;
    case 'circuit': {
      const qasm = b.qasm
        .split('\n')
        .map((l) => '% ' + l)
        .join('\n');
      return [
        `% begin circuit ${b.id}`,
        qasm,
        `\\begin{figure}[${b.placement}]`,
        '  \\centering',
        '  \\begin{adjustbox}{max width=\\linewidth}',
        indent(b.quantikz),
        '  \\end{adjustbox}',
        `  \\caption{${b.caption}}`,
        `  \\label{${b.label}}`,
        '\\end{figure}',
        `% end circuit ${b.id}`,
      ].join('\n');
    }
  }
}

export function documentLatex(d: Doc): string {
  let body = '';
  d.blocks.forEach((p, i) => {
    if (i > 0) body += p.before === 'paragraph' ? '\n\n' : '\n';
    body += toLatex(p.block);
  });
  const preamble = [
    d.documentclass,
    ...d.packages,
    '',
    `\\title{${d.title}}`,
    `\\author{${d.author}}`,
    `\\date{${d.date}}`,
  ].join('\n');
  return `${preamble}\n\n\\begin{document}\n\n${body}\n\n\\end{document}\n`;
}

// The circuit on its own page, for the picture inside the circuit block.
export function circuitStandalone(): string {
  return [
    '\\documentclass[border=4pt]{standalone}',
    '\\usepackage{braket}',
    '\\usepackage{tikz}',
    '\\usetikzlibrary{quantikz2}',
    '\\begin{document}',
    circuit.quantikz,
    '\\end{document}',
    '',
  ].join('\n');
}
