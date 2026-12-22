// Reading a .tex file into blocks (docs/SPEC.md, "Reading a .tex back into
// blocks"). The file is cut into the preamble, the body and the end; the body
// is cut into blocks and the text between them. Every piece keeps its exact
// text, so writing an unedited document gives back the same bytes.
//
// The body is read line by line. At each line that isn't blank, these are
// tried in order:
//   1. "% begin <kind> <id>" through "% end <kind> <id>": a circuit block
//      for kind "circuit", a histogram block for kind "histogram" or a Bloch
//      sphere block for kind "bloch" when it reads as one (circuit.ts,
//      histogram.ts, bloch.ts), else one raw block. Other comment lines: a
//      raw block.
//   2. \begin{name} through its matching \end{name}: an equation, abstract,
//      list, image figure or table block when its contents fit (image.ts,
//      table.ts), a
//      theorem block for a theorem-like environment or proof (theorem.ts),
//      its body read by these same rules, else a raw block.
//   3. \[ … \]: an equation block.
//   4. \section{…} and the like, with nothing after it but its \label (there,
//      in the title or alone on the next line): a heading block. A
//      \paragraph{…} title starting a paragraph: that paragraph, with the
//      title kept as its run-in title.
//   5. \maketitle alone on a line: the title block. Lines of \title, \author
//      and the commands that go with them (front.ts): a front block, which
//      takes \maketitle in when it follows. \bibliographystyle{…}
//      and \bibliography{…} lines, or a \bibliography line alone: the
//      References block (references.ts), as a thebibliography is in rule 2.
//   6. Other lines are grouped into paragraphs, ending at a blank line or at
//      a line where one of the above starts. One with text in it is a
//      paragraph block, a command the editor doesn't know kept in its place as
//      a piece of LaTeX (inline.ts); one of commands only, or with a display
//      or a definition in it, is a raw block.

import { ABSTRACT_ENVS, newId } from './model.ts';
import type { AbstractEnv, Block, BlockData, Gap, Inline, List, ListItem, TexDocument } from './model.ts';
import { edgesOf, hasText, namesIn, normalize, parseInline, withNames } from './inline.ts';
import { readCircuit } from './circuit.ts';
import { readHistogram } from './histogram.ts';
import { readImage } from './image.ts';
import { readTable, withColumnTypes } from './table.ts';
import { readBloch } from './bloch.ts';
import { readBibLines, readList } from './references.ts';
import { frontRunEnd } from './front.ts';
import { plainNotes } from './noteForms.ts';
import { listEnv, listEnvs, optionsFit } from './listLabel.ts';
import { INSIDE, isTheoremEnv, readHead, theoremsOf } from './theorem.ts';
import type { Theorems } from './theorem.ts';
import {
  findEnvEnd,
  findToken,
  isBlank,
  isControlWord,
  lineContentEnd,
  matchBrace,
  readEnvName,
} from './scan.ts';

interface Line {
  start: number;
  contentEnd: number; // before the line break
}

function splitLines(s: string): Line[] {
  const lines: Line[] = [];
  let start = 0;
  while (start < s.length) {
    const contentEnd = lineContentEnd(s, start);
    lines.push({ start, contentEnd });
    const nl = s.indexOf('\n', contentEnd);
    if (nl < 0) break;
    start = nl + 1;
  }
  return lines;
}

const lineBreaks = (s: string) => s.split('\n').length - 1;

// How a gap read from the file joins its block to the one above.
export function gapKind(gap: string, firstInFragment: boolean): Gap {
  if (firstInFragment) return 'paragraph';
  return lineBreaks(gap) >= 2 ? 'paragraph' : 'join';
}

// ---- Block contents --------------------------------------------------

const EQUATION_ENVS: Record<string, { env: 'equation' | 'align'; numbered: boolean }> = {
  equation: { env: 'equation', numbered: true },
  'equation*': { env: 'equation', numbered: false },
  align: { env: 'align', numbered: true },
  'align*': { env: 'align', numbered: false },
};

const LABEL_LINE = /^\s*\\label\{([^{}\\%]*)\}\s*$/;

// A heading's title with the \label in it taken out; null nodes when it has
// more than one.
function labelOut(title: Inline[]): { nodes: Inline[] | null; label?: string } {
  const labels = title.flatMap((n) => (n.type === 'tex' ? (/^\\label\{([^{}\\%]*)\}$/.exec(n.latex)?.[1] ?? []) : []));
  if (!labels.length) return { nodes: title };
  if (labels.length > 1) return { nodes: null };
  return { nodes: normalize(title.filter((n) => n.type !== 'tex' || !n.latex.startsWith('\\label{'))), label: labels[0] };
}

// The lines of an environment's contents, without the rest of the \begin line
// and the indent before \end when those are blank.
function innerLines(inner: string): string[] {
  const lines = inner.split(/\r?\n/);
  if (lines.length > 1 && isBlank(lines[0])) lines.shift();
  if (lines.length > 1 && isBlank(lines[lines.length - 1])) lines.pop();
  return lines;
}

// Removes the indent all lines share, and spaces at line ends.
function dedent(lines: string[]): string[] {
  if (lines.length === 1) return [lines[0].trim()];
  const indent = (l: string) => /^[ \t]*/.exec(l)![0].length;
  const indents = lines.filter((l) => !isBlank(l)).map(indent);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(Math.min(cut, indent(l))).trimEnd());
}

function equationData(envName: string, inner: string): BlockData | null {
  const kind = EQUATION_ENVS[envName];
  const lines = innerLines(inner);
  let label: string | undefined;
  const last = lines.length - 1;
  const lastLabel = LABEL_LINE.exec(lines[last] ?? '');
  // A label alone on the last line, as the app writes it. In align it labels
  // the last row, so only when that row isn't ended by \\.
  if (lastLabel && lines.length > 1 && (kind.env === 'equation' || !/\\\\\s*$/.test(lines[last - 1]))) {
    label = lastLabel[1];
    lines.pop();
  } else if (kind.env === 'equation' && lines.length > 1) {
    const firstLabel = LABEL_LINE.exec(lines[0]);
    if (firstLabel) {
      label = firstLabel[1];
      lines.shift();
    }
  }
  const latex = dedent(lines).join('\n');
  if (isBlank(latex) || /\n[ \t]*\n/.test(latex)) return null;
  return { kind: 'equation', env: kind.env, numbered: kind.numbered, latex, ...(label !== undefined && { label }) };
}

function abstractData(inner: string, env?: AbstractEnv): BlockData | null {
  const paragraphs = [];
  for (const part of inner.split(/\r?\n(?:[ \t]*\r?\n)+/)) {
    if (isBlank(part)) continue;
    const content = parseInline(part.replace(/\r?\n[ \t]*$/, ''));
    if (!content || !hasText(content)) return null;
    paragraphs.push(content);
  }
  return { kind: 'abstract', paragraphs, ...(env && { env }) };
}

// A theorem-like environment or proof: the note and label at its start, then
// its body read as blocks. A theorem inside one, or a block a theorem can't
// hold (a heading, a figure), is kept as its raw LaTeX.
// What may follow a table's \end{table} on its line: spacing, kept with it.
const SPACE_AFTER = /^(?:\\vspace\*?\s*\{[^{}%\\]*\}|\\(?:small|med|big)skip(?![A-Za-z@])|\\\\|[ \t])+$/;

// A table that is all a center holds, read with the center kept around it.
// `at` and `end`: where the center's \begin starts and its \end ends.
function centered(s: string, at: number, from: number, to: number, end: number): BlockData | null {
  const m = /^\s*\\begin\{(table\*?)\}/.exec(s.slice(from, to));
  if (!m) return null;
  const begin = from + m[0].lastIndexOf('\\begin');
  const close = findEnvEnd(s, from + m[0].length, m[1]);
  if (!close || !/^\s*$/.test(s.slice(close.end, to))) return null;
  const inner = s.slice(from + m[0].length, close.start);
  const placement = /^\[([^\]\n]*)\]/.exec(inner);
  const table = readTable(m[1] as 'table', placement ? placement[1] : null, inner.slice(placement?.[0].length ?? 0));
  return table && { ...table, around: { before: s.slice(at, begin), after: s.slice(close.end, end) } };
}

function theoremData(env: string, inner: string): BlockData | null {
  const head = readHead(inner);
  if (!head) return null;
  const { blocks, trailing } = readBody(inner.slice(head.bodyStart), true, null);
  return {
    kind: 'theorem',
    env,
    ...(head.note !== undefined && { note: head.note }),
    ...(head.label !== undefined && { label: head.label }),
    blocks: blocks.map(held),
    trailing,
  };
}

// A block as a theorem or a list's item can hold it.
const held = (b: Block): Block =>
  INSIDE.has(b.kind) ? b : ({ id: b.id, before: b.before, source: b.source, sourceBefore: b.sourceBefore, kind: 'raw', latex: b.source ?? '' } as Block);

const LETTERED = '[label=(\\alph*)]';
// The list environments of the document being read (readDocument).
let lists = listEnvs('');

// A list environment's contents: \item after \item, each with its own label
// ([…]) or none.
function listData(envName: string, s: string, innerStart: number, innerEnd: number): List | null {
  let pos = innerStart;
  let style = lists.get(envName)!;
  const env = envName === listEnv(style) ? {} : { env: envName };
  if (envName === 'enumerate' && s.startsWith(LETTERED, pos)) {
    style = 'lettered';
    pos += LETTERED.length;
  }
  // Options the editor can't show keep the list raw.
  let options: string | undefined;
  if (style !== 'lettered' && s[pos] === '[') {
    const close = labelEnd(s, pos, innerEnd);
    if (close === null) return null;
    options = s.slice(pos + 1, close);
    if (!optionsFit(options, listEnv(style))) return null;
    pos = close + 1;
  } else if (s[pos] === '[') return null;
  const items: ListItem[] = [];
  pos = skipSpace(s, pos, innerEnd);
  while (pos < innerEnd) {
    if (!isControlWord(s, pos, 'item')) return null;
    pos = skipSpace(s, pos + 5, innerEnd);
    let label: string | undefined;
    if (s[pos] === '[') {
      const close = labelEnd(s, pos, innerEnd);
      if (close === null) return null;
      label = s.slice(pos + 1, close);
      pos = skipSpace(s, close + 1, innerEnd);
    }
    const end = itemEnd(s, pos, innerEnd);
    if (end === null) return null;
    items.push({ ...(label !== undefined && { label }), ...readItem(s.slice(pos, end)) });
    pos = end;
  }
  return { style, ...env, ...(options !== undefined && { options }), items };
}

function skipSpace(s: string, i: number, to: number): number {
  while (i < to && /\s/.test(s[i])) i++;
  return i;
}

// The ] that ends the label opened at `open`, or null for one with a comment
// or a blank line in it.
function labelEnd(s: string, open: number, to: number): number | null {
  let depth = 0;
  for (let i = open + 1; i < to; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '{') depth++;
    else if (s[i] === '}') depth--;
    else if (s[i] === ']' && depth === 0) return /%|\n[ \t\r]*\n/.test(s.slice(open, i)) ? null : i;
  }
  return null;
}

// Where the item whose text starts at `from` ends: at the next \item of its
// own list, or at `to`. null when an environment in it doesn't close.
function itemEnd(s: string, from: number, to: number): number | null {
  let depth = 0;
  let i = from;
  while (i < to) {
    const c = s[i];
    if (c === '%') {
      i = lineContentEnd(s, i);
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (c === '\\') {
      if (depth === 0 && isControlWord(s, i, 'item')) return i;
      if (s.startsWith('\\begin{', i)) {
        const name = readEnvName(s, i + 7);
        const end = name ? findEnvEnd(s, i + 8 + name.length, name, to) : null;
        if (!end) return null;
        i = end.end;
        continue;
      }
      i += 2;
      continue;
    }
    i++;
  }
  return to;
}

// An item's text without the blank lines at its end, which print nothing.
const withoutBlankEnd = (s: string) => s.replace(/(\r?\n)(?:[ \t]*\r?\n)+[ \t]*$/, '$1');

// An item's text: its first paragraph, then what follows it as blocks. A
// nested list may start on the paragraph's last line.
function readItem(text: string): ListItem {
  const begin = new RegExp(`\\\\begin\\{(${[...lists.keys()].join('|')})\\}`).exec(text);
  if (begin) {
    const afterBegin = begin.index + begin[0].length;
    const end = findEnvEnd(text, afterBegin, begin[1]);
    const content = parseInline(withoutBlankEnd(text.slice(0, begin.index)));
    const list = end && content && isBlank(text.slice(end.end)) ? listData(begin[1], text, afterBegin, end.start) : null;
    if (end && content && list) {
      const sourceBefore = /\s*$/.exec(text.slice(0, begin.index))![0];
      return { content, blocks: [{ id: newId(), before: gapKind(sourceBefore, false), source: text.slice(begin.index, end.end), sourceBefore, kind: 'list', list }] };
    }
  } else {
    const content = parseInline(withoutBlankEnd(text));
    if (content) return { content };
  }
  const blocks = readBody(text, true, null).blocks.map(held);
  const first = blocks[0];
  if (first?.kind !== 'paragraph' || first.runIn) return { content: [], blocks };
  return { content: first.content, ...(blocks.length > 1 && { blocks: blocks.slice(1) }) };
}

// ---- Recognizing blocks ------------------------------------------------

interface Found {
  last: number; // index of the block's last line
  data: BlockData;
}

const HEADING = /^\\(section|subsection|subsubsection)(\*?)\s*\{/;
const RUN_IN = /^\\paragraph\s*\{/;
const SECTIONING = /^\\(part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\b/;
// The same command up to the "{" of its argument, on its own line.
const SECTIONING_ARGS = /^\\(?:part|chapter|section|subsection|subsubsection|paragraph|subparagraph)\*?\s*(?:\[[^\]\n]*\]\s*)?\{/;
const MARKER = /^%\s*begin\s+([a-z]+)\s+(\S+)/;

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

class BodyReader {
  private memo = new Map<number, Found | null>();
  private s: string;
  private lines: Line[];
  // The document's theorem-like environments; null inside a theorem's body,
  // where one is kept as raw LaTeX.
  private thms: Theorems | null;

  constructor(s: string, lines: Line[], thms: Theorems | null) {
    this.s = s;
    this.lines = lines;
    this.thms = thms;
  }

  text(i: number): string {
    const l = this.lines[i];
    return this.s.slice(l.start, l.contentEnd);
  }

  // The index of the line holding offset `at`.
  lineAt(at: number, from: number): number {
    let i = from;
    while (i + 1 < this.lines.length && this.lines[i + 1].start <= at) i++;
    return i;
  }

  raw(first: number, last: number): Found {
    const latex = this.s.slice(this.lines[first].start, this.lines[last].contentEnd);
    return { last, data: { kind: 'raw', latex } };
  }

  // Is the rest of line `i` after offset `at` blank?
  restBlank(i: number, at: number): boolean {
    return isBlank(this.s.slice(at, this.lines[i].contentEnd));
  }

  // The block starting at line `i`, if one of rules 1 to 5 starts there.
  recognize(i: number): Found | null {
    if (!this.memo.has(i)) this.memo.set(i, this.withNotes(i, this.tryRules(i)));
    return this.memo.get(i)!;
  }

  // A heading, figure or table whose footnotes are written as LaTeX needs
  // them there (noteForms.ts) is read from its plain form.
  private withNotes(i: number, found: Found | null): Found | null {
    if (!found) return found;
    const from = this.lines[i].start;
    const to = this.lines[found.last].contentEnd;
    if (!/^\s*(?:\\(?:sub)*section|\\begin\{(?:figure|table)|%\s*begin )/.test(this.text(i)) || !/\\footnote(?:mark)?\b/.test(this.s.slice(from, to))) return found;
    const plain = plainNotes(this.s, from, to);
    const blocks = plain ? readBody(plain.latex, true, this.thms).blocks : [];
    if (blocks.length !== 1 || blocks[0].kind === 'raw') return found;
    const { id: _id, before: _before, source: _source, sourceBefore: _sourceBefore, ...data } = blocks[0];
    return { last: this.lineAt(plain!.to, i), data: data as BlockData };
  }

  private tryRules(i: number): Found | null {
    const line = this.text(i);
    const t = line.trimStart();
    const at = this.lines[i].start + (line.length - t.length); // offset of t

    // 1. Marked figures, then comment lines.
    const marker = MARKER.exec(t);
    if (marker) {
      const end = new RegExp(`^\\s*%\\s*end\\s+${escapeRe(marker[1])}\\s+${escapeRe(marker[2])}\\s*$`);
      for (let j = i + 1; j < this.lines.length; j++) {
        if (!end.test(this.text(j))) continue;
        const text = this.s.slice(this.lines[i].start, this.lines[j].contentEnd);
        const read = { circuit: readCircuit, histogram: readHistogram, bloch: readBloch }[marker[1]];
        const data = read ? read(text, marker[2]) : null;
        return data ? { last: j, data } : this.raw(i, j);
      }
    }
    if (t.startsWith('%')) {
      let j = i;
      while (j + 1 < this.lines.length && this.text(j + 1).trimStart().startsWith('%') && !MARKER.test(this.text(j + 1).trimStart()))
        j++;
      return this.raw(i, j);
    }

    // 2. Environments; a thebibliography in a group that sets its type size.
    if (t.startsWith('{')) {
      const close = matchBrace(this.s, at);
      const last = close === null ? i : this.lineAt(close, i);
      if (close !== null && last > i && this.restBlank(last, close + 1) && this.s.slice(at, close).includes('\\begin{thebibliography}')) {
        const data = readList(this.s.slice(at, close + 1));
        if (data) return { last, data };
      }
    }
    if (t.startsWith('\\begin{')) {
      const name = readEnvName(this.s, at + 7);
      if (!name || name === 'document') return null;
      const afterBegin = at + 8 + name.length;
      const end = findEnvEnd(this.s, afterBegin, name);
      if (!end) return null;
      const last = this.lineAt(end.start, i);
      const table = name === 'table' || name === 'table*';
      const after = this.s.slice(end.end, this.lines[last].contentEnd);
      const spaced = table && !this.restBlank(last, end.end) && SPACE_AFTER.test(after);
      if (!this.restBlank(last, end.end) && !spaced) return this.raw(i, last);
      let data: BlockData | null = null;
      if (name in EQUATION_ENVS) data = equationData(name, this.s.slice(afterBegin, end.start));
      else if (name === 'abstract') data = abstractData(this.s.slice(afterBegin, end.start));
      else if ((ABSTRACT_ENVS as readonly string[]).includes(name)) data = abstractData(this.s.slice(afterBegin, end.start), name as AbstractEnv);
      else if (lists.has(name)) {
        const list = listData(name, this.s, afterBegin, end.start);
        if (list) data = { kind: 'list', list };
      } else if (name === 'thebibliography') {
        data = readList(this.s.slice(at, end.end));
      } else if (this.thms && isTheoremEnv(this.thms, name)) {
        data = theoremData(name, this.s.slice(afterBegin, end.start));
      } else if (name === 'figure' || name === 'figure*') {
        const placement = /^\[([^\]\n]*)\]/.exec(this.s.slice(afterBegin, end.start));
        data = readImage(name, placement ? placement[1] : null, this.s.slice(afterBegin + (placement?.[0].length ?? 0), end.start));
      } else if (table) {
        const placement = /^\[([^\]\n]*)\]/.exec(this.s.slice(afterBegin, end.start));
        const inner = this.s.slice(afterBegin + (placement?.[0].length ?? 0), end.start);
        // A picture in a table float, numbered as a table.
        data = readTable(name, placement ? placement[1] : null, inner) ?? (spaced ? null : readImage(name, placement ? placement[1] : null, inner));
        if (data?.kind === 'table' && spaced) data = { ...data, around: { before: '', after: after.trimEnd() } };
      } else if (name === 'center') data = centered(this.s, at, afterBegin, end.start, end.end);
      return data ? { last, data } : this.raw(i, last);
    }

    // 3. \[ … \]
    if (t.startsWith('\\[')) {
      const close = findToken(this.s, '\\]', at + 2);
      if (close === null) return null;
      const last = this.lineAt(close, i);
      if (!this.restBlank(last, close + 2)) return this.raw(i, last);
      const data = equationData('equation*', this.s.slice(at + 2, close));
      return data ? { last, data } : this.raw(i, last);
    }

    // 4. Headings. A sectioning command at the start of a line makes a block
    // of its own, a heading when it fits and raw LaTeX otherwise.
    if (SECTIONING.test(t)) {
      const withBrace = SECTIONING_ARGS.exec(t);
      if (!withBrace) return this.raw(i, i);
      const open = at + withBrace[0].length - 1;
      const close = matchBrace(this.s, open);
      const last = close === null ? i : this.lineAt(close, i);
      if (RUN_IN.test(t) && close !== null && last === i) {
        const found = this.runInParagraph(i, open, close);
        if (found) return found;
      }
      const m = HEADING.exec(t);
      if (!m || close === null) return this.raw(i, last);
      const title = parseInline(this.s.slice(open + 1, close));
      // A label at the title's end stays there; the spaces after it print nothing.
      const end = /\\label\{[^{}\\%]*\}(\s*)$/.exec(this.s.slice(open + 1, close));
      const edges = edgesOf(this.s.slice(open + 1, end ? open + 1 + end.index : close));
      const rest = this.s.slice(close + 1, this.lines[last].contentEnd);
      const after = LABEL_LINE.exec(rest);
      if (!title || (!isBlank(rest) && !after)) return this.raw(i, last);
      // Its label: after it, in its title, or alone on the next line.
      const inside = labelOut(title);
      const below = !after && !inside.label && last + 1 < this.lines.length ? LABEL_LINE.exec(this.text(last + 1)) : null;
      if (!inside.nodes || !hasText(inside.nodes) || !inside.nodes.length || (after && inside.label)) return this.raw(i, last);
      const label = after?.[1] ?? inside.label ?? below?.[1];
      const level = (['section', 'subsection', 'subsubsection'].indexOf(m[1]) + 1) as 1 | 2 | 3;
      return {
        last: below ? last + 1 : last,
        data: { kind: 'heading', level, numbered: m[2] !== '*', content: inside.nodes, ...(edges && { edges }), ...(label !== undefined && { label }), ...(end && inside.label && { labelIn: end[1] ? { after: true as const } : {} }) },
      };
    }

    // 5. The title, and the References block of a .bib. Title and author
    // lines after \begin{document}, with the date and affiliations that go
    // with them, make one front block, through \maketitle when it follows.
    if (t.trimEnd() === '\\maketitle') return { last: i, data: { kind: 'title' } };
    // \appendix on a line of its own is raw LaTeX by itself, so the text
    // above it stays text.
    // So is a line that brings in a file (inputs.ts shows its blocks there).
    if (/^\\(appendix\*?|appendices)\s*$/.test(t) || INPUT_LINE.test(t)) return this.raw(i, i);
    if (/^\\(title|author)(?![A-Za-z])/.test(t)) {
      const end = frontRunEnd(this.s, at);
      if (end !== null) {
        const last = this.lineAt(end, i);
        return { last, data: { kind: 'front', latex: this.s.slice(this.lines[i].start, this.lines[last].contentEnd) } };
      }
    }
    if (t.startsWith('\\bibliography')) {
      const next = i + 1 < this.lines.length ? this.text(i + 1).trimStart() : null;
      const refs = readBibLines(t, next);
      if (refs) return { last: i + refs.lines - 1, data: refs.data };
    }
    return null;
  }

  // The last line of the paragraph starting at line `i`: the line before a
  // blank line or the start of another block.
  private paragraphEnd(i: number): number {
    let j = i;
    while (j + 1 < this.lines.length && !isBlank(this.text(j + 1)) && !this.recognize(j + 1)) j++;
    return j;
  }

  // A paragraph starting with \paragraph{title} (title between `open` and
  // `close`, on line `i`), or null when the title or the text after it holds
  // more than inline markup.
  private runInParagraph(i: number, open: number, close: number): Found | null {
    const runIn = parseInline(this.s.slice(open + 1, close));
    if (!runIn || runIn.length === 0) return null;
    const j = this.paragraphEnd(i);
    const content = parseInline(this.s.slice(close + 1, this.lines[j].contentEnd));
    if (!content) return null;
    return { last: j, data: { kind: 'paragraph', content, runIn } };
  }

  // 6. A paragraph: lines up to a blank line or the start of another block.
  paragraph(i: number): Found {
    const j = this.paragraphEnd(i);
    const src = this.s.slice(this.lines[i].start, this.lines[j].contentEnd);
    const content = parseInline(src);
    return content && content.length && hasText(content) ? { last: j, data: { kind: 'paragraph', content } } : this.raw(i, j);
  }
}

function readBody(body: string, inFragment: boolean, thms: Theorems | null): { blocks: Block[]; trailing: string } {
  const lines = splitLines(body);
  const reader = new BodyReader(body, lines, thms);
  const blocks: Block[] = [];
  let gapStart = 0;
  let i = 0;
  while (i < lines.length) {
    if (isBlank(reader.text(i))) {
      i++;
      continue;
    }
    const found = reader.recognize(i) ?? reader.paragraph(i);
    const start = lines[i].start;
    const end = lines[found.last].contentEnd;
    const sourceBefore = body.slice(gapStart, start);
    blocks.push({
      id: newId(),
      before: gapKind(sourceBefore, inFragment && blocks.length === 0),
      source: body.slice(start, end),
      sourceBefore,
      ...found.data,
    } as Block);
    gapStart = end;
    i = found.last + 1;
  }
  return { blocks, trailing: body.slice(gapStart) };
}

// A line that only brings in a file: \input{sections/intro}, \include{…} or
// the subfiles package's \subfile{…}, a comment after it allowed.
export const INPUT_LINE = /^\s*\\(?:input|include|subfile|subfileinclude)\s*\{([^{}]*)\}\s*(?:%.*)?$/;

// `read` with the names, lists and column types `preamble` gives.
function readAs<T>(preamble: string, read: () => T): T {
  const was = lists;
  lists = listEnvs(preamble);
  try {
    return withNames(namesIn(preamble), () => withColumnTypes(preamble, read));
  } finally {
    lists = was;
  }
}

// Reads a .tex file's text (already decoded from UTF-8) into a document.
// `whole`: the preamble with what its own files define (inputs.ts), for the
// theorem kinds and renamed commands; by default the text's own.
export function readDocument(input: string, whole?: string): TexDocument {
  const bom = input.startsWith('﻿');
  const text = bom ? input.slice(1) : input;
  const firstBreak = text.indexOf('\n');
  const newline = firstBreak > 0 && text[firstBreak - 1] === '\r' ? '\r\n' : '\n';

  const begin = findToken(text, '\\begin{document}');
  if (begin === null) {
    const { blocks, trailing } = readAs(whole ?? '', () => readBody(text, true, theoremsOf(whole ?? null)));
    return { bom, preamble: null, blocks, trailing, end: '', newline, letters: /[\u00c0-\u1fff\u2c00-\ufffd]/.test(text) };
  }
  let preambleEnd = begin + '\\begin{document}'.length;
  const lineEnd = lineContentEnd(text, preambleEnd);
  if (/^[ \t]*(%.*)?$/.test(text.slice(preambleEnd, lineEnd))) preambleEnd = lineEnd;
  const endDoc = findEnvEnd(text, preambleEnd, 'document');
  const endStart = endDoc ? endDoc.start : text.length;
  const setting = whole ?? text.slice(0, preambleEnd);
  const { blocks, trailing } = readAs(setting, () => readBody(text.slice(preambleEnd, endStart), false, theoremsOf(setting)));
  return {
    bom,
    preamble: text.slice(0, preambleEnd),
    blocks,
    trailing,
    end: text.slice(endStart),
    newline,
  };
}
