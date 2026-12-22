// Between the document as blocks (src/latex/model.ts) and the editor's
// document (schema.ts).
//
// toEditorContent puts the blocks into the editor. fromEditor reads them back
// and finds, for each block, the block it was read as (by its id). A block
// whose data still says the same as when it was read keeps its exact source,
// so it is written back byte for byte; a block whose data changed is written
// fresh. "Says the same" ignores what the editor can't keep apart: the order
// styles nest in (\textbf{\emph{x}} and \emph{\textbf{x}}) and runs of spaces.

import type { JSONContent } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { TableMap } from '@tiptap/pm/tables';
import { innerBlocks, mapInner, newId } from '../latex/model.ts';
import type { BlochData, Block, BlockData, CircuitData, HistogramData, ImageData, Inline, List, Mark, ReferencesData, TexDocument } from '../latex/model.ts';
import { normalize } from '../latex/inline.ts';
import { blockLatex } from '../latex/write.ts';
import { roundVector } from '../latex/bloch.ts';
import { captionAbove, frameFor } from '../latex/table.ts';
import type { CellSpan, GridData, TableCell, TableData } from '../latex/table.ts';

const MARKS = new Set<string>(['bold', 'italic', 'emph']);

// ---- Blocks to the editor --------------------------------------------------

export function inlineJSON(nodes: Inline[], extra: string[] = []): JSONContent[] {
  return nodes.map((n) => {
    const marks = [...n.marks, ...extra].map((type) => ({ type }));
    const m = marks.length ? { marks } : {};
    switch (n.type) {
      case 'text':
        return { type: 'text', text: n.text, ...m };
      case 'math':
        return { type: 'math', attrs: { latex: n.latex, delim: n.delim }, ...m };
      case 'ref':
        return { type: 'ref', attrs: { command: n.command, key: n.key, notes: n.notes ?? [] }, ...m };
      case 'tex':
        return { type: 'tex', attrs: { latex: n.latex }, ...m };
      case 'footnote':
        return { type: 'footnote', content: inlineJSON(n.content), ...m };
    }
  });
}

const paragraphJSON = (content: Inline[], runIn: Inline[] = []): JSONContent => ({
  type: 'paragraph',
  content: [...inlineJSON(runIn, ['runIn']), ...inlineJSON(content)],
});

function listJSON(list: List, attrs: Record<string, unknown> = {}): JSONContent {
  return {
    type: 'list',
    attrs: { ...attrs, style: list.style, options: list.options ?? null, env: list.env ?? null },
    content: list.items.map((item) => ({
      type: 'listItem',
      attrs: { label: item.label ?? null },
      content: [paragraphJSON(item.content), ...(item.blocks ?? []).map(blockJSON)],
    })),
  };
}

export function blockJSON(b: Block): JSONContent {
  const attrs = { id: b.id, before: b.before };
  switch (b.kind) {
    case 'title':
      return { type: 'title', attrs };
    case 'front':
      return { type: 'front', attrs: { ...attrs, latex: b.latex } };
    case 'abstract':
      return { type: 'abstract', attrs: { ...attrs, env: b.env ?? null }, content: (b.paragraphs.length ? b.paragraphs : [[]]).map((p) => paragraphJSON(p)) };
    case 'heading':
      return {
        type: 'heading',
        attrs: { ...attrs, level: b.level, numbered: b.numbered, label: b.label ?? null, edges: b.edges ?? null, labelIn: b.labelIn ?? null },
        content: inlineJSON(b.content),
      };
    case 'paragraph':
      return { ...paragraphJSON(b.content, b.runIn), attrs };
    case 'equation':
      return {
        type: 'equation',
        attrs: { ...attrs, env: b.env, numbered: b.numbered, latex: b.latex, label: b.label ?? null },
      };
    case 'list':
      return listJSON(b.list, attrs);
    case 'circuit':
      // A figure edited by hand shows as its LaTeX, with the offer to keep it
      // or rewrite it from the circuit (RawView).
      if (b.handEdited) return { type: 'raw', attrs: { ...attrs, latex: b.source ?? blockLatex(b), circuit: circuitFields(b) } };
      return { type: 'circuit', attrs: { ...attrs, ...circuitAttrs(b) }, content: inlineJSON(b.caption ?? []) };
    case 'histogram':
      // As a circuit: one edited by hand shows as its LaTeX, with the offer.
      if (b.handEdited) return { type: 'raw', attrs: { ...attrs, latex: b.source ?? blockLatex(b), histogram: histogramFields(b) } };
      return histogramNodeJSON(histogramFields(b), attrs);
    case 'image':
      return { type: 'image', attrs: { ...attrs, ...imageAttrs(b) }, content: inlineJSON(b.caption ?? []) };
    case 'bloch':
      return { type: 'bloch', attrs: { ...attrs, ...blochAttrs(b) }, content: inlineJSON(b.caption ?? []) };
    case 'references':
      return { type: 'references', attrs: { ...attrs, ...referencesAttrs(b) } };
    case 'theorem':
      return {
        type: 'theorem',
        attrs: { ...attrs, env: b.env, note: b.note ?? null, label: b.label ?? null },
        // A theorem always has a line to type on.
        content: b.blocks.length ? b.blocks.map(blockJSON) : [{ type: 'paragraph', attrs: { id: newId(), before: 'paragraph' } }],
      };
    case 'table':
      return tableNodeJSON(b, attrs);
    case 'raw':
      return { type: 'raw', attrs: { ...attrs, latex: b.latex } };
    case 'file':
      return { type: 'file', attrs: { ...attrs, edge: b.edge, path: b.path, latex: b.latex } };
  }
}

// What a table node's attributes hold.
export const tableAttrs = (b: Omit<TableData, 'kind' | 'caption' | 'rows'>) => ({
  placement: b.placement,
  wide: b.wide,
  frame: b.frame,
  label: b.label ?? null,
  ruled: b.ruled,
  env: b.env ?? null,
  position: b.position ?? null,
  box: b.box ?? null,
  file: b.file ?? null,
  around: b.around ?? null,
  captionEdges: b.captionEdges ?? null,
  columns: b.columns,
  seps: b.seps,
  rules: b.rules,
});

function cellJSON(c: TableCell): JSONContent {
  const { cols = 1, rows = 1, ...span } = c.span ?? {};
  const attrs = { colspan: cols, rowspan: rows, span: Object.keys(span).length ? span : null, tex: 'latex' in c };
  return { type: 'tableCell', attrs, content: 'latex' in c ? (c.latex ? [{ type: 'text', text: c.latex }] : []) : inlineJSON(c.content) };
}

// A table's node: its caption on the side the file has it, then or before
// its grids and its note. A grid after the first holds its own parts.
export function tableNodeJSON(b: Omit<TableData, 'kind'>, attrs: { id: string; before: string }): JSONContent {
  const caption: JSONContent = { type: 'tableCaption', content: inlineJSON(b.caption ?? []) };
  const grid = (g: GridData, own: boolean): JSONContent => {
    const { rows, ...parts } = g;
    return {
      type: 'tableGrid',
      ...(own && { attrs: { grid: parts } }),
      content: rows.map((row) => ({ type: 'tableRow', attrs: { space: row.space ?? null }, content: row.cells.flatMap((c) => (c ? [cellJSON(c)] : [])) })),
    };
  };
  const grids = [grid(b, false), ...(b.more ?? []).map((g) => grid(g, true))];
  const note: JSONContent[] = b.note?.length ? [{ type: 'tableNote', content: inlineJSON(b.note) }] : [];
  return { type: 'table', attrs: { ...attrs, ...tableAttrs(b) }, content: captionAbove(b.frame) ? [caption, ...grids, ...note] : [...grids, ...note, caption] };
}

// What a References node's attributes hold.
export const referencesAttrs = (b: Omit<ReferencesData, 'kind'>) => ({
  form: b.form,
  name: b.name,
  style: b.style,
  styleAfter: b.styleAfter,
  head: b.head,
  items: b.items,
  end: b.end,
});

// What a circuit node's attributes hold.
export const circuitAttrs = (b: Omit<CircuitData, 'kind' | 'caption' | 'handEdited'>) => ({
  marker: b.marker,
  qasm: b.qasm,
  label: b.label ?? null,
  placement: b.placement,
  wide: b.wide,
});

// A hand-edited figure's circuit, kept on its raw LaTeX block for Rewrite
// from the circuit.
export type CircuitFields = Omit<CircuitData, 'kind' | 'handEdited'>;
const circuitFields = (b: CircuitData): CircuitFields => ({
  marker: b.marker,
  qasm: b.qasm,
  ...(b.caption && { caption: b.caption }),
  ...(b.label !== undefined && { label: b.label }),
  placement: b.placement,
  wide: b.wide,
});

// The circuit node Rewrite from the circuit puts in a hand-edited figure's place.
export function circuitNodeJSON(f: CircuitFields, attrs: { id: string; before: string }): JSONContent {
  return { type: 'circuit', attrs: { ...attrs, ...circuitAttrs(f) }, content: inlineJSON(f.caption ?? []) };
}

// What a histogram node's attributes hold, and a hand-edited one's data kept
// on its raw LaTeX block for Rewrite from the counts.
export type HistogramFields = Omit<HistogramData, 'kind' | 'handEdited'>;
export const histogramAttrs = (b: Omit<HistogramFields, 'caption'>) => ({
  marker: b.marker,
  from: b.from,
  bars: b.bars,
  shots: b.shots ?? null,
  seed: b.seed ?? null,
  bits: b.bits,
  values: b.values,
  reversed: b.reversed,
  decimals: b.decimals ?? null,
  label: b.label ?? null,
  placement: b.placement,
  wide: b.wide,
});
const histogramFields = (b: HistogramData): HistogramFields => ({
  marker: b.marker,
  from: b.from,
  bars: b.bars,
  ...(b.shots !== undefined && { shots: b.shots }),
  ...(b.seed !== undefined && { seed: b.seed }),
  bits: b.bits,
  values: b.values,
  reversed: b.reversed,
  ...(b.decimals !== undefined && { decimals: b.decimals }),
  ...(b.caption && { caption: b.caption }),
  ...(b.label !== undefined && { label: b.label }),
  placement: b.placement,
  wide: b.wide,
});
export function histogramNodeJSON(f: HistogramFields, attrs: { id: string; before: string }): JSONContent {
  return { type: 'histogram', attrs: { ...attrs, ...histogramAttrs(f) }, content: inlineJSON(f.caption ?? []) };
}

// What an image node's attributes hold.
export const imageAttrs = (b: Omit<ImageData, 'kind' | 'caption'>) => ({
  path: b.path,
  width: b.width,
  unit: b.unit,
  options: b.options ?? null,
  centered: b.centered,
  captionAbove: b.captionAbove,
  captionEdges: b.captionEdges ?? null,
  label: b.label ?? null,
  float: b.float ?? null,
  placement: b.placement,
  wide: b.wide,
});

// What a Bloch sphere node's attributes hold.
export const blochAttrs = (b: Omit<BlochData, 'kind' | 'caption'>) => ({
  marker: b.marker,
  state: b.state,
  vector: b.vector,
  ...imageAttrs({ ...b, kind: 'image' } as Omit<ImageData, 'caption'>),
});

// The editor ends with an empty paragraph (unless the last block is one), so
// there is always a line to type on below the last block. It is there from
// the start: added on the first change instead, it would change the document
// under a command that focuses the editor. Empty paragraphs are never written.
export function toEditorContent(doc: TexDocument): JSONContent {
  const content = doc.blocks.map(blockJSON);
  if (content[content.length - 1]?.type !== 'paragraph') content.push({ type: 'paragraph' });
  return { type: 'doc', content };
}

// ---- The editor back to blocks ----------------------------------------------

// A text block's inline content, and the run-in title it starts with.
function inlineFrom(textblock: PMNode, runInAllowed: boolean): { runIn: Inline[]; content: Inline[] } {
  const runIn: Inline[] = [];
  const content: Inline[] = [];
  textblock.forEach((child) => {
    const names = child.marks.map((m) => m.type.name);
    const marks = names.filter((n) => MARKS.has(n)) as Mark[];
    const into = runInAllowed && names.includes('runIn') && content.length === 0 ? runIn : content;
    if (child.isText) into.push({ type: 'text', text: child.text!.replace(/[ \t\r\n]+/g, ' '), marks });
    else if (child.type.name === 'math') {
      const latex = child.attrs.latex as string;
      if (latex.trim() !== '') into.push({ type: 'math', latex, delim: child.attrs.delim, marks });
    } else if (child.type.name === 'ref') {
      const notes = child.attrs.notes as string[];
      into.push({ type: 'ref', command: child.attrs.command, key: child.attrs.key, ...(notes.length ? { notes } : {}), marks });
    } else if (child.type.name === 'tex') {
      if ((child.attrs.latex as string).trim() !== '') into.push({ type: 'tex', latex: child.attrs.latex, marks });
    } else if (child.type.name === 'footnote') into.push({ type: 'footnote', content: allInline(child), marks });
  });
  return { runIn: normalize(runIn), content: normalize(content) };
}

export const allInline = (textblock: PMNode) => inlineFrom(textblock, false).content;

// The blocks a theorem or a list's item holds, each with its id (to find its
// source again).
function blocksFrom(node: PMNode, from = 0): Block[] {
  const blocks: Block[] = [];
  node.forEach((child, _at, i) => {
    const d = i < from ? null : nodeData(child);
    if (d) blocks.push({ id: child.attrs.id ?? newId(), before: child.attrs.before, ...d } as Block);
  });
  return blocks;
}

function listFrom(node: PMNode): List {
  const items: List['items'] = [];
  node.forEach((item) => {
    const blocks = blocksFrom(item, 1);
    items.push({ ...(item.attrs.label != null && { label: item.attrs.label as string }), content: allInline(item.child(0)), ...(blocks.length && { blocks }) });
  });
  const { style, options, env } = node.attrs;
  return { style, ...(env != null && { env: env as string }), ...(options != null && style !== 'lettered' && { options: options as string }), items };
}

const withLabel = (label: unknown) => (typeof label === 'string' ? { label } : {});

// A top-level node's data, or null when it holds nothing to write (an empty
// paragraph, heading, equation or raw LaTeX block).
export function nodeData(node: PMNode): BlockData | null {
  const a = node.attrs;
  switch (node.type.name) {
    case 'paragraph': {
      const { runIn, content } = inlineFrom(node, true);
      if (!runIn.length && !content.length) return null;
      return { kind: 'paragraph', content, ...(runIn.length && { runIn }) };
    }
    case 'heading': {
      const content = allInline(node);
      if (!content.length) return null;
      return { kind: 'heading', level: a.level, numbered: a.numbered, content, ...(a.edges && { edges: a.edges }), ...withLabel(a.label), ...(a.labelIn && typeof a.label === 'string' && { labelIn: a.labelIn }) };
    }
    case 'title':
      return { kind: 'title' };
    case 'front':
      if ((a.latex as string).trim() === '') return null;
      return { kind: 'front', latex: a.latex };
    case 'abstract': {
      const paragraphs: Inline[][] = [];
      node.forEach((p) => {
        const content = allInline(p);
        if (content.length) paragraphs.push(content);
      });
      return { kind: 'abstract', paragraphs, ...(a.env && { env: a.env }) };
    }
    case 'equation':
      if ((a.latex as string).trim() === '') return null;
      return { kind: 'equation', env: a.env, numbered: a.numbered, latex: a.latex, ...withLabel(a.label) };
    case 'list':
      return { kind: 'list', list: listFrom(node) };
    case 'raw':
      if ((a.latex as string).trim() === '') return null;
      return { kind: 'raw', latex: a.latex };
    case 'file':
      return { kind: 'file', edge: a.edge, path: a.path, latex: a.latex };
    case 'circuit': {
      const caption = allInline(node);
      return {
        kind: 'circuit',
        marker: a.marker,
        qasm: a.qasm,
        ...(caption.length && { caption }),
        ...withLabel(a.label),
        placement: a.placement,
        wide: a.wide,
      };
    }
    case 'histogram': {
      const caption = allInline(node);
      return {
        kind: 'histogram',
        marker: a.marker,
        from: a.from,
        bars: a.bars,
        ...(a.bars !== 'exact' && { shots: a.shots, seed: a.seed }),
        bits: a.bits,
        values: a.values,
        reversed: a.reversed,
        ...(a.decimals !== null && { decimals: a.decimals }),
        ...(caption.length && { caption }),
        ...withLabel(a.label),
        placement: a.placement,
        wide: a.wide,
      };
    }
    case 'image': {
      const caption = allInline(node);
      return {
        kind: 'image',
        path: a.path,
        width: a.width,
        unit: a.unit,
        ...(a.options != null && { options: a.options as string }),
        centered: a.centered,
        captionAbove: a.captionAbove,
        ...(caption.length && { caption }),
        ...(caption.length && a.captionEdges && { captionEdges: a.captionEdges }),
        ...withLabel(a.label),
        ...(a.float && { float: a.float }),
        placement: a.placement,
        wide: a.wide,
      };
    }
    case 'bloch': {
      const caption = allInline(node);
      return {
        kind: 'bloch',
        marker: a.marker,
        state: a.state,
        vector: a.vector,
        path: a.path,
        width: a.width,
        unit: a.unit,
        ...(a.options != null && { options: a.options as string }),
        centered: a.centered,
        captionAbove: a.captionAbove,
        ...(caption.length && { caption }),
        ...withLabel(a.label),
        placement: a.placement,
        wide: a.wide,
      };
    }
    case 'references':
      return { kind: 'references', form: a.form, name: a.name, style: a.style, styleAfter: a.styleAfter, head: a.head, items: a.items, end: a.end };
    case 'theorem': {
      const blocks = blocksFrom(node);
      // A theorem with nothing in it, not even a note or label, is gone.
      if (!blocks.length && a.note == null && a.label == null) return null;
      return { kind: 'theorem', env: a.env, ...(a.note != null && { note: a.note as string }), ...withLabel(a.label), blocks };
    }
    case 'table':
      return tableFrom(node);
    default:
      return null;
  }
}

// A cell kept as LaTeX: its text as typed (math put in it, as written).
function texOf(cell: PMNode): string {
  let out = '';
  cell.forEach((child) => {
    if (child.isText) out += child.text;
    else if (child.type.name === 'math') out += child.attrs.delim === 'paren' ? `\\(${child.attrs.latex}\\)` : `$${child.attrs.latex}$`;
    else if (child.type.name === 'ref') out += `\\${child.attrs.command}{${child.attrs.key}}`;
  });
  return out.trim();
}

function cellFrom(cell: PMNode): TableCell {
  const { colspan, rowspan, tex, span: rest } = cell.attrs;
  const latex = tex ? texOf(cell) : null;
  const span: CellSpan = { ...(colspan > 1 && { cols: colspan }), ...(rest as CellSpan | null), ...(rowspan > 1 && { rows: rowspan }) };
  return { ...(latex ? { latex } : { content: allInline(cell) }), ...(Object.keys(span).length && { span }) };
}

// A grid's rows. A merged cell is in the map at each place it covers; it is
// told once.
function rowsOf(grid: PMNode): TableData['rows'] {
  const { map, width } = TableMap.get(grid);
  const rows: TableData['rows'] = [];
  grid.forEach((row, _at, r) => {
    const cells = map.slice(r * width, (r + 1) * width).map((pos, c) => (map.indexOf(pos) === r * width + c ? cellFrom(grid.nodeAt(pos)!) : null));
    rows.push({ cells, ...(row.attrs.space != null && { space: row.attrs.space as string }) });
  });
  return rows;
}

export function tableFrom(node: PMNode): TableData {
  const a = node.attrs;
  let caption: Inline[] = [];
  let note: Inline[] = [];
  let above = true;
  const grids: PMNode[] = [];
  node.forEach((child, _offset, index) => {
    if (child.type.name === 'tableCaption') {
      caption = allInline(child);
      above = index === 0;
    } else if (child.type.name === 'tableNote') note = allInline(child);
    else grids.push(child);
  });
  const rows = rowsOf(grids[0]);
  const more = grids.slice(1).map((g): GridData => ({ ...(g.attrs.grid as Omit<GridData, 'rows'>), rows: rowsOf(g) }));
  return {
    kind: 'table',
    placement: a.placement,
    wide: a.wide,
    frame: frameFor(a.frame, above, caption.length > 0, typeof a.label === 'string', note.length > 0),
    ...(caption.length && { caption }),
    ...(caption.length && a.captionEdges && { captionEdges: a.captionEdges }),
    ...(note.length && { note }),
    ...(more.length && { more }),
    ...withLabel(a.label),
    ruled: a.ruled,
    ...(a.env && { env: a.env }),
    ...(a.position !== null && { position: a.position }),
    ...(a.box && { box: a.box }),
    ...(a.around && { around: a.around }),
    ...(a.file && { file: a.file }),
    columns: a.columns,
    seps: a.seps,
    rows,
    rules: a.rules,
  };
}

// ---- Do two blocks say the same? --------------------------------------------

function canonInline(nodes: Inline[]): unknown[] {
  const out: { t: string; m: string; x: string; o?: string }[] = [];
  for (const n of nodes) {
    const m = [...new Set(n.marks)].sort().join();
    const prev = out[out.length - 1];
    if (n.type === 'text') {
      if (prev?.t === 'text' && prev.m === m) prev.x += n.text;
      else out.push({ t: 'text', m, x: n.text });
    } else if (n.type === 'math') out.push({ t: 'math', m, x: n.latex, o: n.delim });
    else if (n.type === 'tex') out.push({ t: 'tex', m, x: n.latex });
    else if (n.type === 'footnote') out.push({ t: 'footnote', m, x: JSON.stringify(canonInline(n.content)) });
    else out.push({ t: 'ref', m, x: n.key, o: `${n.command}${(n.notes ?? []).map((t) => `[${t}]`).join('')}` });
  }
  for (const o of out) if (o.t === 'text') o.x = o.x.replace(/ {2,}/g, ' ');
  return out;
}

// How each block joins the one above counts, but not the first's.
const canonBlocks = (blocks: Block[], first: boolean) => blocks.map((b, i) => [i || !first ? b.before : null, canon(b)]);
const canonList = (l: List): unknown => [l.style, l.env ?? null, l.options ?? null, l.items.map((it) => [it.label ?? null, canonInline(it.content), canonBlocks(it.blocks ?? [], !it.content.length)])];

const canonSpan = (s?: CellSpan) => s && [s.cols, s.spec, s.rows, s.width, s.vpos, s.fix];

function canon(d: BlockData): string {
  switch (d.kind) {
    case 'title':
      return '["title"]';
    case 'front':
      return JSON.stringify(['front', d.latex]);
    case 'abstract':
      return JSON.stringify(['abstract', d.env ?? null, d.paragraphs.map(canonInline)]);
    case 'heading':
      return JSON.stringify(['heading', d.level, d.numbered, d.label ?? null, canonInline(d.content), d.edges ?? null, d.labelIn ?? null]);
    case 'paragraph':
      return JSON.stringify(['paragraph', canonInline(d.content), d.runIn ? canonInline(d.runIn) : null]);
    case 'equation':
      return JSON.stringify(['equation', d.env, d.numbered, d.label ?? null, d.latex]);
    case 'list':
      return JSON.stringify(['list', canonList(d.list)]);
    case 'circuit':
      // A figure edited by hand isn't what the circuit writes, so a circuit
      // in its place (Rewrite from the circuit) never says the same.
      return JSON.stringify([
        'circuit',
        d.marker,
        d.qasm,
        d.caption?.length ? canonInline(d.caption) : null,
        d.label ?? null,
        d.placement,
        d.wide,
        d.handEdited ?? false,
      ]);
    case 'histogram':
      return JSON.stringify([
        'histogram',
        d.marker,
        d.from,
        d.bars,
        d.shots ?? null,
        d.seed ?? null,
        d.bits,
        d.values,
        d.reversed,
        d.decimals ?? null,
        d.caption?.length ? canonInline(d.caption) : null,
        d.label ?? null,
        d.placement,
        d.wide,
        d.handEdited ?? false,
      ]);
    case 'image':
      return JSON.stringify([
        'image',
        d.path,
        d.width,
        d.unit,
        d.options ?? null,
        d.centered,
        d.captionAbove,
        d.caption?.length ? canonInline(d.caption) : null,
        d.captionEdges ?? null,
        d.label ?? null,
        d.float ?? null,
        d.placement,
        d.wide,
      ]);
    case 'bloch':
      return JSON.stringify([
        'bloch',
        d.marker,
        'typed' in d.state ? [d.state.typed] : [d.state.from, d.state.qubit, d.state.after],
        roundVector(d.vector),
        d.path,
        d.width,
        d.unit,
        d.options ?? null,
        d.centered,
        d.captionAbove,
        d.caption?.length ? canonInline(d.caption) : null,
        d.label ?? null,
        d.placement,
        d.wide,
      ]);
    case 'references':
      return JSON.stringify([
        'references',
        d.form,
        d.name,
        d.style,
        d.styleAfter,
        d.head,
        d.items.map((it) => [it.key, it.label, it.text.trim(), it.gap]),
        d.end,
      ]);
    case 'theorem':
      return JSON.stringify(['theorem', d.env, d.note ?? null, d.label ?? null, canonBlocks(d.blocks, true)]);
    case 'table':
      return JSON.stringify([
        'table',
        d.placement,
        d.wide,
        d.frame,
        d.caption?.length ? canonInline(d.caption) : null,
        d.captionEdges ?? null,
        d.label ?? null,
        d.note ? canonInline(d.note) : null,
        [d, ...(d.more ?? [])].map((g) => [
          g.ruled,
          [g.env ?? null, g.position ?? null, g.box ?? null, g === d ? (d.file?.path ?? null) : null, g === d ? (d.around ?? null) : null],
          g.columns,
          g.seps,
          g.rows.map((r) => [r.space ?? null, r.cells.map((c) => c && ['latex' in c ? c.latex : canonInline(c.content), canonSpan(c.span)])]),
          g.rules,
        ]),
      ]);
    case 'raw':
      return JSON.stringify(['raw', d.latex]);
    case 'file':
      return JSON.stringify(['file', d.edge, d.path, d.latex]);
  }
}

export const sameData = (a: BlockData, b: BlockData) => a.kind === b.kind && canon(a) === canon(b);

// Two versions of a table with its rows in a file of its own that differ in
// that file alone: what the document itself has of it stays as it was read.
function sameAround(a: BlockData, b: BlockData): boolean {
  if (a.kind !== 'table' || b.kind !== 'table' || !a.file || !b.file) return false;
  const around = (d: TableData): TableData => ({ ...d, columns: [], seps: [], rows: [], rules: [], env: undefined, position: undefined });
  return sameData(around(a), around(b));
}

// Blocks put in from text read elsewhere (Git sync's Keep theirs, part b):
// kept as read, as the document's own are, so their text is written byte
// for byte while it is untouched.
const adopted = new WeakMap<TexDocument, Block[]>();
export function adoptBlocks(doc: TexDocument, blocks: Block[]): void {
  adopted.set(doc, [...(adopted.get(doc) ?? []), ...blocks]);
}

// The editor's document as blocks, with `base` (the document as opened) giving
// each unchanged block its exact source. `preamble`: as the Document panel
// left it; unchanged, it is the text as read, written back byte for byte.
export function fromEditor(pm: PMNode, base: TexDocument, preamble = base.preamble): TexDocument {
  // Every block as read, those in a theorem or a list included.
  const originals = new Map<string, Block>();
  const remember = (bs: Block[]) =>
    bs.forEach((b) => {
      originals.set(b.id, b);
      remember(innerBlocks(b));
    });
  remember(base.blocks);
  remember(adopted.get(base) ?? []);
  // A block as the editor holds it, with its source when it says the same
  // as when it was read.
  const kept = (id: string, before: Block['before'], data: BlockData): Block => {
    const original = originals.get(id);
    // A hand-edited circuit or histogram, shown as its LaTeX until he picks,
    // stays as it was read while its LaTeX is untouched.
    const untouchedCircuit = (original?.kind === 'circuit' || original?.kind === 'histogram') && data.kind === 'raw' && data.latex === original.source;
    if (original && (sameData(original, data) || untouchedCircuit)) return { ...original, before };
    // In an edited theorem or list, each of its blocks is kept the same way.
    const fresh = mapInner(data, (b) => kept(b.id, b.before, b));
    return {
      id,
      before,
      ...fresh,
      ...(original?.source !== undefined && sameAround(original, data) && { source: original.source }),
      // The text before an edited block stays as it was, and so does the
      // text at the end of an edited theorem.
      ...(original?.sourceBefore !== undefined && { sourceBefore: original.sourceBefore }),
      ...(original?.kind === 'theorem' && original.trailing !== undefined && { trailing: original.trailing }),
    } as Block;
  };
  const blocks: Block[] = [];
  pm.forEach((node) => {
    const data = nodeData(node);
    if (data) blocks.push(kept(node.attrs.id ?? newId(), node.attrs.before, data));
  });
  return { ...base, preamble, blocks };
}
