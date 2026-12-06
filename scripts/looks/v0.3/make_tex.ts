// Round 1 of v0.3's pictures: writes the sample document the looks are shown
// on, from the data make_data.py made with Qiskit, QuTiP and matplotlib.
//
//   node scripts/looks/v0.3/make_tex.ts
//
// Writes into scripts/looks/v0.3/round1/:
//   round1.tex          the Grover sample with a three-qubit circuit, its
//                       histogram (pgfplots), an image figure, a Bloch sphere
//                       and \cite{…} with a .bib, as v0.3 would write them
//   round1.bib          five real references (checked on Crossref and arXiv)
//   round1-thebib.tex   the same with its references in thebibliography, as
//                       his paper keeps them
//   bib.json            BibTeX's printed entries (plain style), in order, from
//                       a real latexmk run: the References block shows these,
//                       and the cite chips take their numbers
// The 3-qubit figure is written by the app's own circuit writer.

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { circuitLatex } from '../../../src/latex/circuit.ts';
import { parseInline } from '../../../src/latex/inline.ts';

const here = fileURLToPath(new URL('./round1/', import.meta.url));
const data = JSON.parse(readFileSync(join(here, 'data.json'), 'utf8')) as {
  qasm: string;
  shots: number;
  seed: number;
  counts: Record<string, number>;
};
const sample = readFileSync(new URL('../../../tests/fixtures/grover-sample.tex', import.meta.url), 'utf8');

// The two-qubit figure exactly as the sample has it.
const twoQubit = sample.slice(sample.indexOf('% begin circuit fig:grover-2q'), sample.indexOf('% end circuit fig:grover-2q') + '% end circuit fig:grover-2q'.length);

const threeQubit = circuitLatex(
  {
    kind: 'circuit',
    marker: 'fig:grover-3q',
    qasm: data.qasm.trimEnd(),
    caption: parseInline("Grover's search on three qubits, one iteration: the oracle marks $q_0 = q_1 = 1$, $q_2 = 0$, then the diffusion step.")!,
    label: 'fig:grover-3q',
    placement: 'ht',
    wide: false,
  },
  '\n',
);

// Sorted: JavaScript lists keys that look like whole numbers (100, 101, …)
// first, so Object.keys alone puts 100 to 111 before 000.
const outcomes = Object.keys(data.counts).sort();
const histogram = `\\begin{figure}[ht]
  \\centering
  \\begin{tikzpicture}
    \\begin{axis}[ybar, symbolic x coords={${outcomes.join(',')}}, xtick=data,
        xlabel={Outcome}, ylabel={Counts}, ymin=0, width=0.6\\linewidth, height=5cm]
      \\addplot coordinates {${outcomes.map((o) => `(${o},${data.counts[o]})`).join(' ')}};
    \\end{axis}
  \\end{tikzpicture}
  \\caption{Simulated measurement counts for Figure~\\ref{fig:grover-3q}, ${data.shots} shots.}
  \\label{fig:grover-3q-counts}
\\end{figure}`;

const image = `\\begin{figure}[ht]
  \\centering
  \\includegraphics[width=0.8\\linewidth]{figures/grover-success.pdf}
  \\caption{The probability of measuring the marked item after $k$ iterations, $\\sin^2\\big((2k+1)\\theta\\big)$, for $n = 3$, $4$ and $5$ qubits.}
  \\label{fig:success}
\\end{figure}`;

const bloch = `\\begin{figure}[ht]
  \\centering
  \\includegraphics[width=0.45\\linewidth]{figures/bloch.pdf}
  \\caption{The state $TH\\ket{0}$ on the Bloch sphere.}
  \\label{fig:bloch}
\\end{figure}`;

const bib = `@inproceedings{grover1996,
  author = {Lov K. Grover},
  title = {A fast quantum mechanical algorithm for database search},
  booktitle = {Proceedings of the Twenty-Eighth Annual {ACM} Symposium on Theory of Computing},
  pages = {212--219},
  publisher = {ACM},
  year = {1996},
  doi = {10.1145/237814.237866}
}

@article{bennett1997,
  author = {Charles H. Bennett and Ethan Bernstein and Gilles Brassard and Umesh Vazirani},
  title = {Strengths and weaknesses of quantum computing},
  journal = {SIAM Journal on Computing},
  volume = {26},
  number = {5},
  pages = {1510--1523},
  year = {1997},
  doi = {10.1137/S0097539796300933}
}

@article{boyer1998,
  author = {Michel Boyer and Gilles Brassard and Peter H{\\o}yer and Alain Tapp},
  title = {Tight bounds on quantum searching},
  journal = {Fortschritte der Physik},
  volume = {46},
  number = {4--5},
  pages = {493--505},
  year = {1998},
  doi = {10.1002/(SICI)1521-3978(199806)46:4/5<493::AID-PROP493>3.0.CO;2-P}
}

@book{nielsen2010,
  author = {Michael A. Nielsen and Isaac L. Chuang},
  title = {Quantum Computation and Quantum Information},
  edition = {10th anniversary},
  publisher = {Cambridge University Press},
  year = {2010},
  isbn = {978-1-107-00217-3}
}

@misc{kay2018,
  author = {Alastair Kay},
  title = {Tutorial on the {Quantikz} package},
  howpublished = {arXiv:1809.03842},
  year = {2018}
}
`;

const thebibliography = `\\begin{thebibliography}{9}

\\bibitem{grover1996}
L.~K. Grover, \`\`A fast quantum mechanical algorithm for database search,'' in \\emph{Proceedings of the 28th Annual ACM Symposium on Theory of Computing}, pp.~212--219, 1996.

\\bibitem{bennett1997}
C.~H. Bennett, E.~Bernstein, G.~Brassard, and U.~Vazirani, \`\`Strengths and weaknesses of quantum computing,'' \\emph{SIAM Journal on Computing}, vol.~26, no.~5, pp.~1510--1523, 1997.

\\bibitem{boyer1998}
M.~Boyer, G.~Brassard, P.~H{\\o}yer, and A.~Tapp, \`\`Tight bounds on quantum searching,'' \\emph{Fortschritte der Physik}, vol.~46, no.~4--5, pp.~493--505, 1998.

\\bibitem{nielsen2010}
M.~A. Nielsen and I.~L. Chuang, \\emph{Quantum Computation and Quantum Information}, 10th anniversary ed., Cambridge University Press, 2010.

\\bibitem{kay2018}
A.~Kay, \`\`Tutorial on the Quantikz package,'' arXiv:1809.03842, 2018.

\\end{thebibliography}`;

function documentWith(references: string): string {
  return `\\documentclass[11pt]{article}
\\usepackage{amsmath}
\\usepackage{braket}
\\usepackage{tikz}
\\usetikzlibrary{quantikz2}
\\usepackage{adjustbox}
\\usepackage{graphicx}
\\usepackage{pgfplots}
\\pgfplotsset{compat=1.18}

\\title{Grover's search on two and three qubits}
\\author{[Author]}
\\date{}

\\begin{document}

\\maketitle

\\begin{abstract}
This sample page shows Grover's search on two and three qubits: the circuits, a simulated run, how the chance of success changes with the number of iterations, and one qubit's state on the Bloch sphere.
\\end{abstract}

\\section{The search problem}

We are given $N = 2^n$ items, one of which is marked. Checking items one at a time takes about $N/2$ queries on average. Grover's algorithm~\\cite{grover1996} finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries, and no quantum algorithm can do it with asymptotically fewer~\\cite{bennett1997}.

\\section{Two qubits}

Each iteration applies the oracle $O$, which flips the sign of the marked state $\\ket{w}$, and then the diffusion operator
\\begin{equation}
  D = 2\\ket{s}\\bra{s} - I.
  \\label{eq:diffusion}
\\end{equation}

After $k$ iterations the marked state is measured with probability $\\sin^2\\big((2k+1)\\theta\\big)$, where $\\sin\\theta = 1/\\sqrt{N}$. For $N = 4$, $\\theta = \\pi/6$, so a single iteration gives $\\sin^2(\\pi/2) = 1$. The circuit in Figure~\\ref{fig:grover-2q} marks $\\ket{11}$ and runs one iteration.

${twoQubit}

\\section{Three qubits}

For $N = 8$, one iteration finds the marked item with probability $\\sin^2(3\\theta) = 25/32 \\approx 0.78$. The circuit in Figure~\\ref{fig:grover-3q} marks the state with $q_0 = q_1 = 1$ and $q_2 = 0$, and Figure~\\ref{fig:grover-3q-counts} shows a simulated run of it.

${threeQubit}

${histogram}

More iterations do not always help: the probability rises and falls with $k$ (Figure~\\ref{fig:success}), so stopping at the right number of iterations matters~\\cite{boyer1998}.

${image}

\\section{One qubit's state}

A single qubit's state can be drawn on the Bloch sphere (Figure~\\ref{fig:bloch}). A pure state such as $TH\\ket{0}$ lies on the sphere's surface; a qubit entangled with others, such as $q_0$ in Figure~\\ref{fig:grover-3q} before the measurements, lies inside it.

${bloch}

The circuits in this sample are drawn with quantikz~\\cite{kay2018}; the notation follows~\\cite{nielsen2010}.

${references}

\\end{document}
`;
}

writeFileSync(join(here, 'round1.bib'), bib);
writeFileSync(join(here, 'round1.tex'), documentWith('\\bibliographystyle{plain}\n\\bibliography{round1}'));
writeFileSync(join(here, 'round1-thebib.tex'), documentWith(thebibliography));
copyFileSync(join(here, 'figures/bloch-qiskit.pdf'), join(here, 'figures/bloch.pdf'));

// Compile both once, as the app does, to check them and keep BibTeX's entries.
const build = mkdtempSync(join(tmpdir(), 'qutex-round1-'));
let ok = false;
try {
  for (const name of ['round1.tex', 'round1-thebib.tex']) {
    execFileSync('latexmk', ['-norc', '-pdf', '-interaction=nonstopmode', '-file-line-error', `-outdir=${build}`, name], {
      cwd: here,
      env: { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` },
      stdio: 'ignore',
    });
  }
  const bbl = readFileSync(join(build, 'round1.bbl'), 'utf8');
  const entries = [...bbl.matchAll(/\\bibitem\{([^}]*)\}\s*([\s\S]*?)(?=\n\s*\n|\\end\{thebibliography\})/g)].map((m, i) => ({
    key: m[1],
    number: i + 1,
    printed: m[2].replace(/\s*\n\s*/g, ' ').trim(),
  }));
  writeFileSync(join(here, 'bib.json'), JSON.stringify(entries, null, 1) + '\n');
  copyFileSync(join(build, 'round1.pdf'), join(here, '..', 'round1-compiled.pdf'));
  console.log(`compiled both; ${entries.length} entries:`, entries.map((e) => `[${e.number}] ${e.key}`).join(' '));
  ok = true;
} finally {
  if (ok) rmSync(build, { recursive: true, force: true });
  else console.error('kept the build folder:', build);
}
