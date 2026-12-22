// The editor's document schema: one Tiptap node per block of docs/SPEC.md
// ("Blocks"), plus the inline nodes and styles a paragraph may hold. This
// file has no views, so the tests can build the schema without a browser;
// extensions.ts adds the views and the keyboard for the app.
//
// Every top-level block carries `id` (to find the block it was read as, and
// so its exact source) and `before` (how it joins the block above).

import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import { NEW_CIRCUIT_QASM } from '../latex/circuit.ts';
import type { AbstractEnv } from '../latex/model.ts';

export const BLOCK_TYPES = ['paragraph', 'heading', 'title', 'front', 'abstract', 'equation', 'list', 'raw', 'circuit', 'histogram', 'image', 'bloch', 'references', 'theorem', 'table', 'file'] as const;

// The blocks that are figures with a caption typed under their picture.
export const FIGURES = new Set(['circuit', 'histogram', 'image', 'bloch']);

// What an abstract's kind is called in the window: \begin{abstract} and what
// prints the same way (model.ts, ABSTRACT_ENVS).
export const abstractName = (env: unknown): string => {
  const kind = env as AbstractEnv | null;
  return kind === 'IEEEkeywords' ? 'Keywords' : kind === 'acknowledgments' || kind === 'acknowledgements' ? 'Acknowledgments' : 'Abstract';
};

// What the left margin says next to the selected block.
export function kindLabel(type: string, attrs: Record<string, unknown>): string {
  switch (type) {
    case 'heading':
      return `Heading ${attrs.level as number}`;
    case 'raw':
      if (attrs.circuit) return 'Circuit, edited by hand';
      if (attrs.histogram) return 'Histogram, edited by hand';
      return 'Raw LaTeX';
    case 'bloch':
      return 'Bloch sphere';
    case 'file':
      return attrs.edge === 'end' ? 'File ends' : 'File';
    case 'front':
      return 'Title';
    case 'abstract':
      return abstractName(attrs.env);
    case 'theorem':
      // The kind's printed name comes with the numbers (plugins.ts); until
      // then, the environment's name.
      return /proof$/i.test(String(attrs.env)) ? 'Proof' : String(attrs.env).replace(/^./, (c) => c.toUpperCase());
    default:
      return type[0].toUpperCase() + type.slice(1);
  }
}

const data = (name: string) => (el: HTMLElement) => el.getAttribute(`data-${name}`);

const BlockAttributes = Extension.create({
  name: 'blockAttributes',
  addGlobalAttributes() {
    return [
      {
        types: [...BLOCK_TYPES],
        attributes: {
          id: {
            default: null,
            keepOnSplit: false,
            parseHTML: data('id'),
            renderHTML: (a) => (a.id ? { 'data-id': a.id } : {}),
          },
          before: {
            default: 'paragraph',
            keepOnSplit: false,
            parseHTML: (el) => (el.getAttribute('data-before') === 'join' ? 'join' : 'paragraph'),
            renderHTML: (a) => ({ 'data-before': a.before }),
          },
        },
      },
    ];
  },
});

// The preamble isn't in the editor's document: ProseMirror redraws every
// block when the document node's own attributes change, which would close an
// equation being typed. The window keeps it (src/view/Window.tsx).
const Doc = Node.create({ name: 'doc', topNode: true, content: 'block+' });
const Text = Node.create({ name: 'text', group: 'inline' });

// A paragraph comes first, so it is the block Enter makes.
const Paragraph = Node.create({
  name: 'paragraph',
  group: 'block',
  content: 'inline*',
  priority: 1000,
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: ({ HTMLAttributes }) => ['p', mergeAttributes({ class: 'block b-p', 'data-kind': 'Paragraph' }, HTMLAttributes), 0],
});

const Heading = Node.create({
  name: 'heading',
  group: 'block',
  content: 'inline*',
  defining: true,
  addAttributes: () => ({
    level: { default: 1, parseHTML: (el) => headingLevel(el), renderHTML: () => ({}) },
    numbered: {
      default: true,
      parseHTML: (el) => el.getAttribute('data-numbered') !== 'false',
      renderHTML: (a) => ({ 'data-numbered': String(a.numbered) }),
    },
    label: { default: null, parseHTML: data('label'), renderHTML: (a) => (a.label != null ? { 'data-label': a.label } : {}) },
    edges: json('edges', null),
    labelIn: json('labelIn', null),
  }),
  parseHTML: () => ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((tag) => ({ tag })),
  renderHTML: ({ node, HTMLAttributes }) => {
    const level = node.attrs.level as 1 | 2 | 3;
    return [
      `h${level + 1}`,
      mergeAttributes({ class: `block b-h${level}`, 'data-kind': `Heading ${level}` }, HTMLAttributes),
      0,
    ];
  },
});

// The app writes heading levels 1 to 3 as <h2> to <h4>.
function headingLevel(el: HTMLElement): 1 | 2 | 3 {
  const n = Number(el.tagName[1]);
  return n <= 2 ? 1 : n === 3 ? 2 : 3;
}

// \maketitle: drawn from the preamble's \title, \author and \date.
const Title = Node.create({
  name: 'title',
  group: 'block',
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: 'div[data-type="title"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-title', 'data-type': 'title', 'data-kind': 'Title' }, HTMLAttributes),
  ],
});

// The title, authors and date set after \begin{document} (front.ts), kept as
// their LaTeX and drawn as the title block; changed in the Document panel.
const Front = Node.create({
  name: 'front',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="front"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ class: 'block b-title', 'data-type': 'front', 'data-kind': 'Title' }, HTMLAttributes)],
});

// Where a file \input or \include brings in starts and ends (files.ts keeps the
// two together). At the end, the line says which file goes on.
const FileEdge = Node.create({
  name: 'file',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: () => ({
    edge: { default: 'start', parseHTML: data('edge'), renderHTML: (a) => ({ 'data-edge': a.edge }) },
    path: { default: '', parseHTML: data('path'), renderHTML: (a) => ({ 'data-path': a.path }) },
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => (a.latex ? { 'data-latex': a.latex } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="file"]' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-file', 'data-type': 'file', 'data-kind': kindLabel('file', node.attrs) }, HTMLAttributes),
    ['span', { class: 'file-name' }, node.attrs.edge === 'end' ? `End of ${node.attrs.path}` : node.attrs.path],
  ],
});

// The abstract; with env IEEEkeywords, IEEE's keywords ("Index Terms").
const Abstract = Node.create({
  name: 'abstract',
  group: 'block',
  content: 'paragraph+',
  isolating: true,
  addAttributes: () => ({
    env: { default: null, parseHTML: (el) => el.getAttribute('data-env'), renderHTML: (a) => (a.env ? { 'data-env': a.env } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="abstract"]', contentElement: '.ab-body' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-abstract', 'data-type': 'abstract', 'data-kind': abstractName(node.attrs.env) }, HTMLAttributes),
    ['div', { class: 'h', contenteditable: 'false' }, node.attrs.env === 'IEEEkeywords' ? 'Index Terms' : abstractName(node.attrs.env)],
    ['div', { class: 'ab-body' }, 0],
  ],
});

// A theorem-like environment or a proof (docs/SPEC.md, "Theorem"): its
// kind, note and label as attributes, its body as the blocks it holds. Its
// heading ("Theorem 1 (Grover).") is drawn by its view from the preamble.
const Theorem = Node.create({
  name: 'theorem',
  group: 'block',
  content: '(paragraph | equation | list | raw | table)+',
  isolating: true,
  defining: true,
  addAttributes: () => ({
    env: { default: 'theorem', parseHTML: (el) => el.getAttribute('data-env') ?? 'theorem', renderHTML: (a) => ({ 'data-env': a.env }) },
    note: { default: null, parseHTML: data('note'), renderHTML: (a) => (a.note != null ? { 'data-note': a.note } : {}) },
    label: { default: null, parseHTML: data('label'), renderHTML: (a) => (a.label != null ? { 'data-label': a.label } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="theorem"]', contentElement: '.thm-body' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-thm', 'data-type': 'theorem', 'data-kind': kindLabel('theorem', node.attrs) }, HTMLAttributes),
    ['div', { class: 'thm-body' }, 0],
  ],
});

const Equation = Node.create({
  name: 'equation',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({
    env: {
      default: 'equation',
      parseHTML: (el) => (el.getAttribute('data-env') === 'align' ? 'align' : 'equation'),
      renderHTML: (a) => ({ 'data-env': a.env }),
    },
    numbered: {
      default: true,
      parseHTML: (el) => el.getAttribute('data-numbered') !== 'false',
      renderHTML: (a) => ({ 'data-numbered': String(a.numbered) }),
    },
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
    label: { default: null, parseHTML: data('label'), renderHTML: (a) => (a.label != null ? { 'data-label': a.label } : {}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="equation"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-eqblock', 'data-type': 'equation', 'data-kind': 'Equation' }, HTMLAttributes),
  ],
});

// Lists: <ul> for bullets, <ol> for numbers and letters, a <div> for a
// description (so its bullets and numbers inside start at their first). An item holds a
// paragraph and what comes after it (more paragraphs, equations, a list of
// its own, raw LaTeX), and may have its own label, \item[(i)].
const List = Node.create({
  name: 'list',
  group: 'block',
  content: 'listItem+',
  addAttributes: () => ({
    style: {
      default: 'bullet',
      parseHTML: (el) =>
        el.getAttribute('data-style') ?? (el.tagName === 'OL' ? 'numbered' : 'bullet'),
      renderHTML: (a) => ({ 'data-style': a.style }),
    },
    options: { default: null, parseHTML: data('options'), renderHTML: (a) => (a.options != null ? { 'data-options': a.options } : {}) },
    env: { default: null, parseHTML: data('env'), renderHTML: (a) => (a.env != null ? { 'data-env': a.env } : {}) },
  }),
  parseHTML: () => [{ tag: 'ul' }, { tag: 'ol' }, { tag: 'div[data-style="described"]' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    { bullet: 'ul', described: 'div' }[node.attrs.style as string] ?? 'ol',
    mergeAttributes({ class: 'block b-list', 'data-kind': 'List', ...(node.attrs.style === 'described' && { role: 'list' }) }, HTMLAttributes),
    0,
  ],
});

const ListItem = Node.create({
  name: 'listItem',
  content: 'paragraph (paragraph | equation | list | raw | table)*',
  defining: true,
  addAttributes: () => ({
    label: { default: null, parseHTML: data('label'), renderHTML: (a) => (a.label != null ? { 'data-label': a.label } : {}) },
  }),
  parseHTML: () => [{ tag: 'li' }],
  renderHTML: ({ HTMLAttributes }) => ['li', HTMLAttributes, 0],
});

// Raw LaTeX. `circuit`: a circuit figure edited by hand (docs/SPEC.md,
// "Circuit"), shown as its LaTeX until he picks Keep my LaTeX or Rewrite from
// the circuit; it holds the circuit's data for the rewrite. `histogram`: the
// same for a histogram figure edited by hand.
const Raw = Node.create({
  name: 'raw',
  group: 'block',
  atom: true,
  selectable: true,
  code: true,
  addAttributes: () => ({
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
    circuit: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    histogram: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: 'div[data-type="raw"]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes({ class: 'block b-raw', 'data-type': 'raw', 'data-kind': 'Raw LaTeX' }, HTMLAttributes),
  ],
});

// A circuit figure (docs/SPEC.md, "Circuit"): its OpenQASM and settings as
// attributes, its caption as the text it holds, typed under its picture.
// `marker` names the figure's marker lines in the file.
const Circuit = Node.create({
  name: 'circuit',
  group: 'block',
  content: 'inline*',
  isolating: true,
  defining: true,
  selectable: true,
  addAttributes: () => ({
    marker: { default: 'circuit', parseHTML: (el) => el.getAttribute('data-marker') ?? 'circuit', renderHTML: (a) => ({ 'data-marker': a.marker }) },
    qasm: {
      default: NEW_CIRCUIT_QASM,
      parseHTML: (el) => el.getAttribute('data-qasm') ?? NEW_CIRCUIT_QASM,
      renderHTML: (a) => ({ 'data-qasm': a.qasm }),
    },
    label: { default: null, parseHTML: data('label'), renderHTML: (a) => (a.label != null ? { 'data-label': a.label } : {}) },
    placement: {
      default: 'ht',
      parseHTML: (el) => el.getAttribute('data-placement'),
      renderHTML: (a) => (a.placement != null ? { 'data-placement': a.placement } : {}),
    },
    wide: { default: false, parseHTML: (el) => el.getAttribute('data-wide') === 'true', renderHTML: (a) => ({ 'data-wide': String(a.wide) }) },
  }),
  parseHTML: () => [{ tag: 'figure[data-type="circuit"]', contentElement: 'figcaption' }],
  renderHTML: ({ HTMLAttributes }) => [
    'figure',
    mergeAttributes({ class: 'block b-circuit', 'data-type': 'circuit', 'data-kind': 'Circuit' }, HTMLAttributes),
    ['figcaption', 0],
  ],
});

// A histogram figure (docs/SPEC.md, "Histogram"): a circuit's outcomes, its
// run's settings and the numbers on its bars as attributes, its caption as the
// text it holds. `from` is the marker of the circuit it was run from.
const json = (name: string, fallback: unknown) => ({
  default: fallback,
  parseHTML: (el: HTMLElement) => {
    try {
      return JSON.parse(el.getAttribute(`data-${name}`) ?? '');
    } catch {
      return fallback;
    }
  },
  renderHTML: (a: Record<string, unknown>) => ({ [`data-${name}`]: JSON.stringify(a[name]) }),
});
const Histogram = Node.create({
  name: 'histogram',
  group: 'block',
  content: 'inline*',
  isolating: true,
  defining: true,
  selectable: true,
  addAttributes: () => ({
    marker: json('marker', 'histogram'),
    from: json('from', ''),
    bars: json('bars', 'counts'),
    shots: json('shots', null),
    seed: json('seed', null),
    bits: json('bits', []),
    values: json('values', []),
    reversed: json('reversed', false),
    decimals: json('decimals', null),
    label: json('label', null),
    placement: json('placement', 'ht'),
    wide: json('wide', false),
  }),
  parseHTML: () => [{ tag: 'figure[data-type="histogram"]', contentElement: 'figcaption' }],
  renderHTML: ({ HTMLAttributes }) => [
    'figure',
    mergeAttributes({ class: 'block b-histogram', 'data-type': 'histogram', 'data-kind': 'Histogram' }, HTMLAttributes),
    ['figcaption', 0],
  ],
});

// An image figure (docs/SPEC.md, "Figure"): the file it shows, its width and
// settings as attributes, its caption as the text it holds. `centered` and
// `captionAbove` keep how a figure read from a file was set.
const Image = Node.create({
  name: 'image',
  group: 'block',
  content: 'inline*',
  isolating: true,
  defining: true,
  selectable: true,
  addAttributes: () => ({
    path: json('path', ''),
    width: json('width', 0.8),
    unit: json('unit', 'linewidth'),
    options: json('options', null),
    centered: json('centered', true),
    captionAbove: json('captionAbove', false),
    captionEdges: json('captionEdges', null),
    label: json('label', null),
    float: json('float', null),
    placement: json('placement', 'ht'),
    wide: json('wide', false),
  }),
  parseHTML: () => [{ tag: 'figure[data-type="image"]', contentElement: 'figcaption' }],
  renderHTML: ({ HTMLAttributes }) => [
    'figure',
    mergeAttributes({ class: 'block b-image', 'data-type': 'image', 'data-kind': 'Image' }, HTMLAttributes),
    ['figcaption', 0],
  ],
});

// A Bloch sphere figure (docs/SPEC.md, "Bloch sphere"): an image figure's
// attributes, with where its state comes from (`state`: { typed } or { from,
// qubit, after }) and the vector its picture shows. `marker` names its marker
// lines in the file.
const Bloch = Node.create({
  name: 'bloch',
  group: 'block',
  content: 'inline*',
  isolating: true,
  defining: true,
  selectable: true,
  addAttributes: () => ({
    marker: json('marker', 'bloch'),
    state: json('state', { typed: '|0>' }),
    vector: json('vector', [0, 0, 1]),
    path: json('path', ''),
    width: json('width', 0.45),
    unit: json('unit', 'linewidth'),
    options: json('options', null),
    centered: json('centered', true),
    captionAbove: json('captionAbove', false),
    label: json('label', null),
    placement: json('placement', 'ht'),
    wide: json('wide', false),
  }),
  parseHTML: () => [{ tag: 'figure[data-type="bloch"]', contentElement: 'figcaption' }],
  renderHTML: ({ HTMLAttributes }) => [
    'figure',
    mergeAttributes({ class: 'block b-bloch', 'data-type': 'bloch', 'data-kind': 'Bloch sphere' }, HTMLAttributes),
    ['figcaption', 0],
  ],
});

// The References block (docs/SPEC.md, "Citations"): the list at the end, from
// a .bib (form 'bib': its name and style) or written in the file as a
// thebibliography (form 'list': the text before its items, the items, and
// the \end line). Edited in the References panel, not on the page.
const References = Node.create({
  name: 'references',
  group: 'block',
  atom: true,
  selectable: true,
  addAttributes: () => ({
    form: json('form', 'bib'),
    name: json('name', ''),
    style: json('style', 'plain'),
    styleAfter: json('styleAfter', false),
    head: json('head', ''),
    items: json('items', []),
    end: json('end', ''),
  }),
  parseHTML: () => [{ tag: 'section[data-type="references"]' }],
  renderHTML: ({ HTMLAttributes }) => ['section', mergeAttributes({ class: 'block b-refs', 'data-type': 'references', 'data-kind': 'References' }, HTMLAttributes)],
});

// A table (docs/SPEC.md, "Table"; src/latex/table.ts): its caption and its
// grids of cells, one for each tabular, in the file's order (the caption
// above, as tables mostly have it, or below), and a note under the grids.
// What the first tabular's column list says, the rules between its rows,
// the lines around the tabular (`frame`: \centering, \small and the like),
// tabular*'s or tabularx's width, a box that scales it, the file it is in and
// the float's settings are attributes; the other tabulars' are their grids';
// a row's \\[2pt] is its own.
const Table = Node.create({
  name: 'table',
  group: 'block',
  content: 'tableCaption tableGrid+ tableNote? | tableGrid+ tableNote? tableCaption',
  isolating: true,
  defining: true,
  selectable: true,
  // No gap cursor between a table's parts or its cells: → at a cell's end
  // goes straight to the next cell, as in Tiptap's own tables.
  allowGapCursor: false,
  addAttributes: () => ({
    placement: json('placement', 'ht'),
    wide: json('wide', false),
    frame: json('frame', ['centering', 'caption', 'label', 'tabular']),
    label: json('label', null),
    ruled: json('ruled', false),
    env: json('env', null),
    position: json('position', null),
    box: json('box', null),
    file: json('file', null),
    around: json('around', null),
    captionEdges: json('captionEdges', null),
    columns: json('columns', []),
    seps: json('seps', []),
    rules: json('rules', []),
  }),
  parseHTML: () => [{ tag: 'div[data-type="table"]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes({ class: 'block b-table', 'data-type': 'table', 'data-kind': 'Table' }, HTMLAttributes), 0],
});

// A table's caption, typed like a paragraph; "Table 1:" before it is drawn
// from the numbers (plugins.ts).
const TableCaption = Node.create({
  name: 'tableCaption',
  content: 'inline*',
  isolating: true,
  parseHTML: () => [{ tag: 'div.tbl-caption', contentElement: '.caption-text' }],
  renderHTML: () => ['div', { class: 'tbl-caption' }, ['span', { class: 'caption-text' }, 0]],
});

// A note under a table's grids, typed like a paragraph.
const TableNote = Node.create({
  name: 'tableNote',
  content: 'inline*',
  isolating: true,
  parseHTML: () => [{ tag: 'div.tbl-note' }],
  renderHTML: () => ['div', { class: 'tbl-note' }, 0],
});

// The grid, its rows and cells, as prosemirror-tables knows them (their
// roles, below), which gives the cell selection and the keys between cells.
// `grid`: a second or later tabular's own parts (table.ts, GridData, without
// its rows); the first's are the table's.
const TableGrid = Node.create({
  name: 'tableGrid',
  content: 'tableRow+',
  isolating: true,
  allowGapCursor: false,
  addAttributes: () => ({ grid: json('grid', null) }),
  parseHTML: () => [{ tag: 'table' }],
  renderHTML: () => ['div', { class: 'tbl-scroll' }, ['table', { class: 'tbl' }, ['tbody', 0]]],
});
const TableRow = Node.create({
  name: 'tableRow',
  content: 'tableCell*', // none: merged cells cover the row
  allowGapCursor: false,
  addAttributes: () => ({ space: json('space', null) }),
  parseHTML: () => [{ tag: 'tr' }],
  renderHTML: ({ HTMLAttributes }) => ['tr', HTMLAttributes, 0],
});
const over = (name: 'colspan' | 'rowspan') => ({
  default: 1,
  parseHTML: (el: HTMLElement) => Math.max(1, Number(el.getAttribute(name)) || 1),
  renderHTML: (a: Record<string, unknown>) => (a[name] === 1 ? {} : { [name]: a[name] }),
});

// A cell: inline markup as in a paragraph; or, with `tex`, LaTeX the inline
// markup doesn't cover, kept as typed and shown as code. A merged cell's
// colspan and rowspan are prosemirror-tables' own, as colwidth is (always
// none); `span` is the rest of its \multicolumn and \multirow (table.ts).
const TableCell = Node.create({
  name: 'tableCell',
  content: 'inline*',
  isolating: true,
  addAttributes: () => ({
    tex: { default: false, parseHTML: (el) => el.getAttribute('data-tex') === 'true', renderHTML: (a) => (a.tex ? { 'data-tex': 'true' } : {}) },
    colspan: over('colspan'),
    rowspan: over('rowspan'),
    span: json('span', null),
    colwidth: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
  }),
  parseHTML: () => [{ tag: 'td' }, { tag: 'th' }],
  renderHTML: ({ HTMLAttributes }) => ['td', HTMLAttributes, 0],
});

// prosemirror-tables finds the grid, rows and cells by their spec's tableRole.
const ROLES: Record<string, string> = { tableGrid: 'table', tableRow: 'row', tableCell: 'cell' };
const TableRoles = Extension.create({
  name: 'tableRoles',
  extendNodeSchema: (ext) => (ext.name in ROLES ? { tableRole: ROLES[ext.name] } : {}),
});

// Inline math, $…$ or \(…\).
const MathInline = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
    delim: {
      default: 'dollar',
      parseHTML: (el) => (el.getAttribute('data-delim') === 'paren' ? 'paren' : 'dollar'),
      renderHTML: (a) => ({ 'data-delim': a.delim }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-type="math"]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes({ 'data-type': 'math' }, HTMLAttributes)],
});

// A piece of LaTeX in a line of text that the editor has no node for
// (\SI{5}{\metre}, a comment at a line's end; v0.5 step 7), kept
// as it is and drawn as printed where that can be worked out (TexView.tsx).
const TexInline = Node.create({
  name: 'tex',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    latex: { default: '', parseHTML: (el) => el.getAttribute('data-latex') ?? '', renderHTML: (a) => ({ 'data-latex': a.latex }) },
  }),
  parseHTML: () => [{ tag: 'span[data-type="tex"]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes({ 'data-type': 'tex' }, HTMLAttributes)],
});

// \footnote{…}: its number in the line, its text under the block (footnotes.ts).
const Footnote = Node.create({
  name: 'footnote',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  content: '(text | math | tex | ref)*',
  renderText: () => '',
  parseHTML: () => [{ tag: 'span[data-type="footnote"]' }],
  renderHTML: () => ['span', { 'data-type': 'footnote' }, 0],
});

// \ref, \eqref, \cref, \Cref, \autoref and the citations: \cite, natbib's \citep, \citet and the
// rest of its commands (with their notes in [ ], as LaTeX; a starred one
// with its star, citet*), and \nocite (src/latex/cites.ts). What it shows comes from a decoration
// (numbering in plugins.ts), drawn by CSS.
const Ref = Node.create({
  name: 'ref',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes: () => ({
    command: { default: 'ref', parseHTML: data('command'), renderHTML: (a) => ({ 'data-command': a.command }) },
    key: { default: '', parseHTML: (el) => el.getAttribute('data-key') ?? '', renderHTML: (a) => ({ 'data-key': a.key, title: a.key }) },
    notes: {
      default: [],
      parseHTML: (el) => {
        try {
          const got: unknown = JSON.parse(el.getAttribute('data-notes') ?? '[]');
          return Array.isArray(got) ? got.filter((t) => typeof t === 'string').slice(0, 2) : [];
        } catch {
          return [];
        }
      },
      renderHTML: (a) => (a.notes.length ? { 'data-notes': JSON.stringify(a.notes) } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-type="ref"]' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes({ class: 'ref', 'data-type': 'ref' }, HTMLAttributes)],
});

// Styles. Bold, italic and emph nest in this order when written:
// \textbf{\textit{\emph{…}}}.
const Bold = Mark.create({
  name: 'bold',
  parseHTML: () => [{ tag: 'strong:not(.runin)' }, { tag: 'b' }],
  renderHTML: () => ['strong', 0],
});
const Italic = Mark.create({
  name: 'italic',
  parseHTML: () => [{ tag: 'em[data-mark="italic"]', priority: 60 }],
  renderHTML: () => ['em', { 'data-mark': 'italic' }, 0],
});
const Emph = Mark.create({
  name: 'emph',
  parseHTML: () => [{ tag: 'em' }, { tag: 'i' }],
  renderHTML: () => ['em', 0],
});
// The \paragraph{…} title a paragraph starts with.
const RunIn = Mark.create({
  name: 'runIn',
  inclusive: false,
  parseHTML: () => [{ tag: 'strong.runin', priority: 60 }],
  renderHTML: () => ['strong', { class: 'runin' }, 0],
});

export const schemaExtensions = [
  Doc,
  Text,
  Paragraph,
  Heading,
  Title,
  Front,
  Abstract,
  Theorem,
  Equation,
  List,
  ListItem,
  Raw,
  Circuit,
  Histogram,
  Image,
  Bloch,
  References,
  Table,
  FileEdge,
  TableCaption,
  TableNote,
  TableGrid,
  TableRow,
  TableCell,
  TableRoles,
  MathInline,
  TexInline,
  Footnote,
  Ref,
  RunIn, // first, so a run-in title made of several styles is one bold span
  Bold,
  Italic,
  Emph,
  BlockAttributes,
];
