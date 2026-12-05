// Sample content for the Phase 2 mockups: a generic page on Grover's search.
// The blocks follow the data model in docs/SPEC.md, and toLatex() writes the
// LaTeX each block exports. scripts/write-sample.ts joins them into
// public/sample/grover-sample.tex, which is compiled by real pdfLaTeX, so the
// PDF shown in the mockups is the same document the blocks show.

export type Gap = 'paragraph' | 'join';

export type Block =
  | { kind: 'title' }
  | { kind: 'abstract'; text: string }
  | { kind: 'heading'; level: 1 | 2 | 3; text: string; numbered: boolean }
  | { kind: 'paragraph'; text: string }
  | { kind: 'equation'; latex: string; label?: string; numbered: boolean }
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

export const fileName = 'grover-sample.tex';

export const meta = {
  title: "Grover's search on two qubits",
  author: '[Author]',
  date: '',
};

export const preamble = [
  '\\documentclass[11pt]{article}',
  '\\usepackage{amsmath}',
  '\\usepackage{braket}',
  '\\usepackage{tikz}',
  '\\usetikzlibrary{quantikz2}',
  '',
  `\\title{${meta.title}}`,
  `\\author{${meta.author}}`,
  `\\date{${meta.date}}`,
].join('\n');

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

export const circuit = {
  id: 'fig:grover-2q',
  qasm: groverQasm,
  quantikz: groverQuantikz,
};

export const blocks: Placed[] = [
  { before: 'paragraph', block: { kind: 'title' } },
  {
    before: 'paragraph',
    block: {
      kind: 'abstract',
      text: "This sample page shows Grover's search on two qubits: the uniform superposition, one call to the oracle and one diffusion step, which together find the marked state with certainty.",
    },
  },
  { before: 'paragraph', block: { kind: 'heading', level: 1, text: 'The search problem', numbered: true } },
  {
    before: 'paragraph',
    block: {
      kind: 'paragraph',
      text: 'We are given $N = 2^n$ items, one of which is marked. Checking items one at a time takes about $N/2$ queries on average. Grover\'s algorithm finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries.',
    },
  },
  { before: 'paragraph', block: { kind: 'heading', level: 1, text: 'One iteration', numbered: true } },
  { before: 'paragraph', block: { kind: 'paragraph', text: 'Start from the uniform superposition' } },
  {
    before: 'join',
    block: {
      kind: 'equation',
      latex: '\\ket{s} = H^{\\otimes n}\\ket{0}^{\\otimes n} = \\frac{1}{\\sqrt{N}} \\sum_{x=0}^{N-1} \\ket{x}.',
      label: 'eq:uniform',
      numbered: true,
    },
  },
  {
    before: 'paragraph',
    block: {
      kind: 'paragraph',
      text: 'Each iteration applies the oracle $O$, which flips the sign of the marked state $\\ket{w}$, and then the diffusion operator',
    },
  },
  {
    before: 'join',
    block: { kind: 'equation', latex: 'D = 2\\ket{s}\\bra{s} - I.', label: 'eq:diffusion', numbered: true },
  },
  {
    before: 'paragraph',
    block: {
      kind: 'paragraph',
      text: 'After $k$ iterations the marked state is measured with probability $\\sin^2\\big((2k+1)\\theta\\big)$, where $\\sin\\theta = 1/\\sqrt{N}$. For $N = 4$, $\\theta = \\pi/6$, so a single iteration gives $\\sin^2(\\pi/2) = 1$.',
    },
  },
  {
    before: 'paragraph',
    block: {
      kind: 'paragraph',
      text: 'The circuit in Figure~\\ref{fig:grover-2q} marks $\\ket{11}$ and runs one iteration:',
    },
  },
  {
    before: 'join',
    block: {
      kind: 'raw',
      source: [
        '\\begin{enumerate}',
        '  \\item Hadamard gates on both qubits prepare $\\ket{s}$.',
        '  \\item A controlled-$Z$ gate is the oracle for $\\ket{11}$.',
        '  \\item The diffusion step is $H$, $X$, controlled-$Z$, $X$, $H$.',
        '\\end{enumerate}',
      ].join('\n'),
    },
  },
  {
    before: 'paragraph',
    block: {
      kind: 'circuit',
      id: circuit.id,
      qasm: circuit.qasm,
      quantikz: circuit.quantikz,
      caption: "Grover's search for $\\ket{11}$ on two qubits: the oracle, then the diffusion step.",
      label: 'fig:grover-2q',
      placement: 'ht',
    },
  },
];

const indent = (s: string) =>
  s
    .split('\n')
    .map((l) => (l ? '  ' + l : l))
    .join('\n');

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
      const env = b.numbered ? 'equation' : 'equation*';
      const label = b.label ? `\n  \\label{${b.label}}` : '';
      return `\\begin{${env}}\n${indent(b.latex)}${label}\n\\end{${env}}`;
    }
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
        indent(b.quantikz),
        `  \\caption{${b.caption}}`,
        `  \\label{${b.label}}`,
        '\\end{figure}',
        `% end circuit ${b.id}`,
      ].join('\n');
    }
  }
}

export function documentLatex(): string {
  let body = '';
  blocks.forEach((p, i) => {
    if (i > 0) body += p.before === 'paragraph' ? '\n\n' : '\n';
    body += toLatex(p.block);
  });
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
