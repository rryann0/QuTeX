// The document as blocks, in the data model of docs/SPEC.md ("Blocks").
//
// A document read from a .tex file keeps, for every block, the exact text it
// was read from (`source`) and the exact text between it and the block above
// (`sourceBefore`: line breaks and blank lines). Saving writes an unedited
// block from that text, so opening and saving without edits gives the same
// bytes. Editing a block drops its `source`, and the block is then written
// fresh from its data (write.ts).

import type { CiteCommand } from './cites.ts';
import type { TableData } from './table.ts';

// How a block joins the one above it. 'paragraph': a blank line (a new LaTeX
// paragraph). 'join': a single line break (the same LaTeX paragraph), as when
// a sentence runs into an equation.
export type Gap = 'paragraph' | 'join';

// Text styles, outermost first. 'italic' is \textit{}, 'emph' is \emph{}.
export type Mark = 'bold' | 'italic' | 'emph';

// Inline content of paragraphs, headings, list items and the abstract.
// Text holds what the reader sees: "--" in the file is "–" here, "~" is a
// no-break space, "\%" is "%".
export type Inline =
  | { type: 'text'; text: string; marks: Mark[] }
  | { type: 'math'; latex: string; delim: 'dollar' | 'paren'; marks: Mark[] }
  | { type: 'ref'; command: RefCommand; key: string; notes?: string[]; marks: Mark[] }
  // LaTeX the editor has no node for, kept in its place in the text
  // (\SI{5}{\metre}); a comment ends with its line break.
  | { type: 'tex'; latex: string; marks: Mark[] }
  // \footnote{…}: a number in the line, its text under the block.
  | { type: 'footnote'; content: Inline[]; marks: Mark[] };

// Spaces at the ends of a caption's or a heading's text, which TeX keeps:
// one at its start prints after "Table 1:" when hyperref is loaded, one at
// its end moves a centred caption and the dots of a list of tables or the
// contents. A line end is one.
export interface Edges {
  before?: true;
  after?: true;
}

// \ref, \eqref, cleveref's \cref and \Cref, hyperref's \autoref
// (src/latex/crossref.ts), and the citations (docs/SPEC.md, "Citations";
// src/latex/cites.ts): \cite, and natbib's \citep, \citet and the rest
// (a starred one with its star, citet*), which may have notes,
// \cite[p.~3]{key} or \citep[see][p.~3]{key}, kept as LaTeX; and \nocite,
// which prints nothing.
export type RefCommand = 'ref' | 'eqref' | 'cref' | 'Cref' | 'autoref' | CiteCommand;

export type ListStyle = 'bullet' | 'numbered' | 'lettered' | 'described'; // described: LaTeX's description
export interface List {
  style: ListStyle;
  env?: string; // its environment, when the preamble makes it with enumitem's \newlist: rqs
  options?: string; // enumitem's options as read, without brackets: leftmargin=2em, label=(\roman*)
  items: ListItem[];
}
export interface ListItem {
  label?: string; // its own, \item[(i)], as LaTeX
  content: Inline[]; // its first paragraph
  // What comes after that: paragraphs, equations, lists and raw LaTeX, each
  // keeping its own source, as a theorem's blocks do.
  blocks?: Block[];
}

export interface BlockBase {
  id: string; // for the app only, never written to the file
  before: Gap;
  source?: string; // exact text read from the file; dropped once the block is edited
  sourceBefore?: string; // exact text between this block and the one above, as read
}

export const ABSTRACT_ENVS = ['IEEEkeywords', 'abstract*', 'acknowledgments', 'acknowledgements'] as const;
export type AbstractEnv = (typeof ABSTRACT_ENVS)[number];

export type BlockData =
  | { kind: 'title' }
  // The title, authors and date set after \begin{document} (front.ts), as
  // IEEE's and APS's templates do, through \maketitle when it follows: kept
  // as LaTeX, drawn as the title block.
  | { kind: 'front'; latex: string }
  // env: what isn't \begin{abstract} but is text under a heading of its own
  // the same way: IEEE's keywords, Optica's abstract*, REVTeX's acknowledgments.
  | { kind: 'abstract'; paragraphs: Inline[][]; env?: AbstractEnv }
  // labelIn: its label at the end of its title, written back there: a space
  // before it prints, as the label's mark after it keeps the line's end from
  // taking it away. after: a space after the label, also in the title.
  | { kind: 'heading'; level: 1 | 2 | 3; numbered: boolean; content: Inline[]; edges?: Edges; label?: string; labelIn?: { after?: true } }
  // runIn: a \paragraph{…} title the paragraph starts with, printed in bold
  // at the start of its first line.
  | { kind: 'paragraph'; content: Inline[]; runIn?: Inline[] }
  | { kind: 'equation'; env: 'equation' | 'align'; numbered: boolean; latex: string; label?: string }
  | { kind: 'list'; list: List }
  | CircuitData
  | HistogramData
  | ImageData
  | BlochData
  | ReferencesData
  | TheoremData
  | TableData
  | FileEdge
  | { kind: 'raw'; latex: string };

// Where a file that \input or \include brings in starts and ends (docs/SPEC.md,
// "Files a document brings in"; inputs.ts): its blocks are the ones between
// the two. Only in the page; each file is written on its own.
export interface FileEdge {
  kind: 'file';
  edge: 'start' | 'end';
  path: string; // from the document's folder: sections/intro.tex
  latex: string; // start: the line that brings it in, \input{sections/intro}
}

// A theorem-like environment or a proof (docs/SPEC.md, "Theorem";
// theorem.ts): its kind, the note in brackets after \begin, its own \label,
// and its body as blocks (paragraphs, equations, lists and raw LaTeX), each
// keeping its own source so a change to one leaves the others' bytes alone.
export interface TheoremData {
  kind: 'theorem';
  env: string; // as \begin names it: theorem, lem, proof
  note?: string; // the LaTeX between [ and ]; for a proof, the title it prints in place of "Proof"
  label?: string;
  blocks: Block[];
  trailing?: string; // as read: the text after its last block, before \end
}

// The blocks inside a block (a theorem's, and those in a list's items), and
// the block with each of them changed by `f`.
export const innerBlocks = (b: BlockData): Block[] => (b.kind === 'theorem' ? b.blocks : b.kind === 'list' ? b.list.items.flatMap((it) => it.blocks ?? []) : []);
export function mapInner<B extends BlockData>(b: B, f: (b: Block) => Block): B {
  if (b.kind === 'theorem') return { ...b, blocks: b.blocks.map(f) };
  if (b.kind === 'list') return { ...b, list: { ...b.list, items: b.list.items.map((it) => (it.blocks ? { ...it, blocks: it.blocks.map(f) } : it)) } };
  return b;
}

// One \bibitem of a thebibliography written in the file.
export interface BibItem {
  key: string;
  label: string | null; // \bibitem[label]{key}: printed in place of a number
  text: string; // what it prints, as LaTeX
  source?: string; // exact text read, from \bibitem to the end of its text; dropped once edited
  gap: string; // the spaces and line breaks after it, up to the next \bibitem or \end{thebibliography}
}

// The References block (docs/SPEC.md, "Citations"): the list at the end of
// a paper, in one of two forms. 'bib': \bibliographystyle and \bibliography
// lines, the entries in a .bib beside the document, printed by BibTeX.
// 'list': a thebibliography written in the file, each \bibitem's key and
// text. The fields of the other form are left empty.
export interface ReferencesData {
  kind: 'references';
  form: 'bib' | 'list';
  name: string; // bib: the .bib's name as \bibliography gives it, "refs" for refs.bib
  style: string | null; // bib: \bibliographystyle's argument; null when the block has no style line
  styleAfter: boolean; // bib: the style line comes after the \bibliography line
  head: string; // list: from \begin{thebibliography} to the first \bibitem
  items: BibItem[]; // list
  end: string; // list: \end{thebibliography}
}

// What an image's width is a share of, as \includegraphics names it.
export type WidthUnit = 'linewidth' | 'textwidth' | 'columnwidth';

// An image figure (docs/SPEC.md, "Figure"): one \includegraphics in a figure
// with its caption and label, unmarked (image.ts reads and writes it). Read
// from any figure of that shape; new ones put the image in figures/.
export interface ImageData {
  kind: 'image';
  path: string; // as \includegraphics names it: figures/setup.pdf, ../plots/a.png, or no extension
  width: number | null; // a share of `unit`; null: no width given, so the image's own size
  options?: string; // \includegraphics' other options as read: scale=0.8, keepaspectratio
  unit: WidthUnit; // kept as the file has it: \textwidth isn't \linewidth in a two-column page's figure
  centered: boolean; // \centering
  captionAbove: boolean; // the caption (and label) before the image, as some papers set them
  caption?: Inline[];
  captionEdges?: Edges;
  label?: string;
  float?: 'table'; // a table float holding the picture: numbered and named as a table
  placement: string | null; // the figure's [ht], without brackets; null when it has none
  wide: boolean; // figure*: across both columns of a two-column page
}

// Where a Bloch sphere's state comes from: typed as a ket, or one qubit of a
// circuit in the document after its first `after` gates (its reduced state).
export type BlochState = { typed: string } | { from: string; qubit: number; after: number };

// A Bloch vector (x, y, z): 1 long for a pure state, shorter inside the sphere.
export type Vec3 = [number, number, number];

// A Bloch sphere figure (docs/SPEC.md, "Bloch sphere"): an image figure of a
// PDF Qiskit drew, marked by "% begin bloch <marker> …" and "% end bloch
// <marker>" lines that keep where its state comes from and the vector the
// picture shows (bloch.ts reads and writes it).
export interface BlochData extends Omit<ImageData, 'kind'> {
  kind: 'bloch';
  marker: string; // the name on its marker lines
  state: BlochState; // typed in, or taken from a circuit
  vector: Vec3; // what the PDF shows, kept to six decimals
}

// A circuit figure (docs/SPEC.md, "Circuit"), marked by "% begin circuit
// <marker>" and "% end circuit <marker>" lines, with its OpenQASM in the
// comment lines between them (circuit.ts reads and writes it).
export interface CircuitData {
  kind: 'circuit';
  marker: string; // the name on its marker lines
  qasm: string; // OpenQASM 2, as the comments hold it, without the "% "
  caption?: Inline[];
  label?: string;
  placement: string | null; // the figure's [ht], without brackets; null when it has none
  wide: boolean; // figure*: across both columns of a two-column page
  // The file's quantikz (or the figure around it) isn't what the app writes
  // for this OpenQASM: it was edited by hand. The block keeps the file's text
  // until he picks "Keep my LaTeX" or "Rewrite from the circuit".
  handEdited?: true;
}

// A histogram figure (docs/SPEC.md, "Histogram"): a circuit's outcomes,
// counted in a simulated run or worked out exactly, drawn by TeX with
// pgfplots. Marked by "% begin histogram <marker> from <circuit> …" and
// "% end histogram <marker>" lines (histogram.ts reads and writes it).
export interface HistogramData {
  kind: 'histogram';
  marker: string; // the name on its marker lines
  from: string; // the marker of the circuit it was run from
  // What the bars show: a run's counts, a run's counts over its shots, or
  // the exact chances worked out from the circuit's state.
  bars: 'counts' | 'chances' | 'exact';
  shots?: number; // a run's (counts and chances)
  seed?: number;
  // What each place of an outcome is, as LaTeX, highest classical bit first
  // as Qiskit writes outcomes: ['q_1', 'q_0'].
  bits: string[];
  // Every outcome's count (counts, chances) or chance (exact), the outcome
  // read as a binary number in Qiskit's order giving its place: 011 is
  // values[3]. Never an object's keys, which JavaScript puts out of order.
  values: number[];
  reversed: boolean; // outcomes written lowest bit first (q_0q_1)
  // Digits after the point in the number on each bar when the bars show
  // chances, a setting (his pick of 2026-12-06): 1 to 4, left out for 2.
  decimals?: number;
  caption?: Inline[];
  label?: string;
  placement: string | null; // the figure's [ht], without brackets; null when it has none
  wide: boolean; // figure*
  // The file's figure isn't what the app writes for these values: it was
  // edited by hand, as for a circuit.
  handEdited?: true;
}

export type Block = BlockBase & BlockData;
export type BlockKind = Block['kind'];

export interface TexDocument {
  bom: boolean; // the file started with a UTF-8 byte order mark
  // Everything up to and including \begin{document} (and the rest of its line
  // when that is only spaces or a comment). null for a file without
  // \begin{document}, such as a chapter meant for \input.
  preamble: string | null;
  blocks: Block[];
  trailing: string; // exact text between the last block and `end`
  end: string; // \end{document} and everything after it; '' when absent
  newline: '\n' | '\r\n'; // used for text written fresh
  letters?: boolean; // a file without a preamble had letters like ö typed in it
  // A file without a preamble, such as a chapter opened by itself: that of the
  // document it is part of, its own files' text in it. Also for a document
  // of the subfiles package, which has both. Never written.
  within?: string;
  // The document's own files it brings in, as read: those shown in the page
  // (`shown`: all of the file but its blocks, which are in this document's),
  // and the rest, such as a .sty beside it, known for the commands they define.
  // `table`: the tabular a table's own file holds, as it was read, written
  // fresh; such a file's text changes only once its table writes another.
  files?: { path: string; text: string; shown?: TexDocument; table?: string }[];
}

let lastId = 0;
export const newId = (): string => `b${++lastId}`;
