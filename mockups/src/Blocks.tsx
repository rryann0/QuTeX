import { createContext, useContext, useMemo } from 'react';
import katex from 'katex';
import { Copy, FileDown, GripVertical, List, ListIndentDecrease, ListIndentIncrease, ListOrdered, Pencil, Play } from 'lucide-react';
import type { Block, Doc, ListItem, ListStyle } from './sample.ts';
import { PdfPage } from './PdfCanvas.tsx';
import { CodeBox } from './RawLatex.tsx';
import { LiveFigure } from './circuit/parts.tsx';
import { useEditor } from './circuit/state.tsx';

export const DocContext = createContext<Doc | null>(null);
export function useDoc() {
  const d = useContext(DocContext);
  if (!d) throw new Error('no document');
  return d;
}

// Numbers LaTeX would give, worked out the same way: sections, equations, figures.
export function numbering(doc: Doc) {
  const labels = new Map<string, string>();
  let sec = 0;
  let eq = 0;
  let fig = 0;
  const per = doc.blocks.map(({ block }) => {
    if (block.kind === 'heading' && block.numbered && block.level === 1) return String(++sec);
    if (block.kind === 'equation' && block.numbered) {
      const n = String(++eq);
      if (block.label) labels.set(block.label, n);
      return n;
    }
    if (block.kind === 'circuit') {
      const n = String(++fig);
      labels.set(block.label, n);
      return n;
    }
    return '';
  });
  return { per, labels };
}
export function useNumbers() {
  const doc = useDoc();
  return useMemo(() => numbering(doc), [doc]);
}

function mathHtml(latex: string, display: boolean) {
  return katex.renderToString(latex, { displayMode: display, throwOnError: false });
}

// Paragraph text: $...$ becomes KaTeX, \textbf{} and \emph{} their styles,
// \ref{} its number, ~ a no-break space.
export function Inline({ text }: { text: string }) {
  const { labels } = useNumbers();
  const parts = text.split(/(\$[^$]+\$|\\textbf\{[^}]*\}|\\emph\{[^}]*\})/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('$') && p.endsWith('$') && p.length > 1) {
          return <span key={i} dangerouslySetInnerHTML={{ __html: mathHtml(p.slice(1, -1), false) }} />;
        }
        if (p.startsWith('\\textbf{')) return <strong key={i}>{p.slice(8, -1)}</strong>;
        if (p.startsWith('\\emph{')) return <em key={i}>{p.slice(6, -1)}</em>;
        const t = p
          .replace(/\\ref\{([^}]+)\}/g, (_, l) => labels.get(l) ?? '??')
          .replace(/~/g, ' ')
          .replace(/'/g, '’');
        return <span key={i}>{t}</span>;
      })}
    </>
  );
}

function kindName(b: Block) {
  switch (b.kind) {
    case 'title':
      return 'Title';
    case 'abstract':
      return 'Abstract';
    case 'heading':
      return `Heading ${b.level}`;
    case 'paragraph':
      return 'Paragraph';
    case 'equation':
      return 'Equation';
    case 'list':
      return 'List';
    case 'raw':
      return 'Raw LaTeX';
    case 'circuit':
      return 'Circuit';
  }
}

export type BlockMode = 'toolbar' | 'inspector';

function CircuitToolbar() {
  const ed = useEditor();
  return (
    <div className="block-toolbar" role="toolbar" aria-label="Circuit block">
      <button type="button" onClick={() => ed?.setOpen(true)}>
        <Pencil size={14} aria-hidden /> Edit circuit
      </button>
      <button type="button">
        <Copy size={14} aria-hidden /> Copy as quantikz
      </button>
      <button type="button">
        <FileDown size={14} aria-hidden /> Save as .tex figure
      </button>
      <span className="sep" />
      <button type="button" disabled title="Arrives in v0.3">
        <Play size={14} aria-hidden /> Run
      </button>
    </div>
  );
}

function ListToolbar({ style }: { style: ListStyle }) {
  const opts: { s: ListStyle; label: string; icon: React.ReactNode }[] = [
    { s: 'bullet', label: 'Bullets', icon: <List size={14} aria-hidden /> },
    { s: 'numbered', label: '1, 2, 3', icon: <ListOrdered size={14} aria-hidden /> },
    { s: 'lettered', label: '(a), (b), (c)', icon: null },
  ];
  return (
    <div className="block-toolbar" role="toolbar" aria-label="List block">
      {opts.map((o) => (
        <button key={o.s} type="button" aria-pressed={o.s === style} className={o.s === style ? 'on' : undefined}>
          {o.icon} {o.label}
        </button>
      ))}
      <span className="sep" />
      <button type="button" aria-label="Indent item" title="Indent item (Tab)">
        <ListIndentIncrease size={14} aria-hidden />
      </button>
      <button type="button" aria-label="Outdent item" title="Outdent item (Shift-Tab)">
        <ListIndentDecrease size={14} aria-hidden />
      </button>
    </div>
  );
}

function ListView({ style, items }: { style: ListStyle; items: ListItem[] }) {
  const marker = (i: number) =>
    style === 'bullet' ? '•' : style === 'numbered' ? `${i + 1}.` : `(${String.fromCharCode(97 + i)})`;
  return (
    <ul className="b-list">
      {items.map((it, i) => (
        <li key={i}>
          <span className="mk">{marker(i)}</span>
          <span>
            <Inline text={it.text} />
            {it.children && <ListView style={it.children.style} items={it.children.items} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

function BlockBody({ block, index, figureWidth }: { block: Block; index: number; figureWidth: number }) {
  const doc = useDoc();
  const n = useNumbers().per[index];
  const ed = useEditor();
  switch (block.kind) {
    case 'title':
      return (
        <div className="b-title">
          <div className="t">{doc.title.replace(/'/g, '’')}</div>
          <div className="a">{doc.author}</div>
          {doc.dateShown && <div className="d">{doc.dateShown}</div>}
        </div>
      );
    case 'abstract':
      return (
        <div className="b-abstract">
          <div className="h">Abstract</div>
          <p>
            <Inline text={block.text} />
          </p>
        </div>
      );
    case 'heading':
      return (
        <h2 className={`b-h${block.level}`}>
          {n && <span className="num">{n}</span>}
          {block.text}
        </h2>
      );
    case 'paragraph':
      return (
        <p className="b-p">
          <Inline text={block.text} />
        </p>
      );
    case 'equation': {
      const latex = block.env === 'align' ? `\\begin{aligned}${block.latex}\\end{aligned}` : block.latex;
      return (
        <div className="b-eq">
          <div className="m" dangerouslySetInnerHTML={{ __html: mathHtml(latex, true) }} />
          {block.numbered && <div className="eqn">({n})</div>}
        </div>
      );
    }
    case 'list':
      return <ListView style={block.style} items={block.items} />;
    case 'raw':
      return (
        <div className="b-raw">
          <CodeBox source={block.source} label="Raw LaTeX" />
        </div>
      );
    case 'circuit':
      return (
        <figure className="b-fig">
          {ed ? (
            <LiveFigure maxWidth={figureWidth} label="Circuit compiled by pdfLaTeX from quantikz" />
          ) : (
            doc.circuitPdf && <PdfPage url={doc.circuitPdf} width={figureWidth} label="Circuit compiled by pdfLaTeX from quantikz" />
          )}
          <figcaption>
            <span className="fl">Figure {n}:</span> <Inline text={block.caption} />
          </figcaption>
        </figure>
      );
  }
}

// The document as blocks. `selected` is the index of the selected block.
export function BlockList({ selected, mode, figureWidth }: { selected: number; mode: BlockMode; figureWidth: number }) {
  const doc = useDoc();
  const editing = !!useEditor()?.open;
  return (
    <div className="blocks">
      {doc.blocks.map(({ block, before }, i) => {
        const isSel = i === selected;
        return (
          <div key={i} className={`block k-${block.kind} gap-${before}${isSel ? ' selected' : ''}`}>
            {isSel && mode === 'toolbar' && block.kind === 'circuit' && !editing && <CircuitToolbar />}
            {isSel && block.kind === 'list' && <ListToolbar style={block.style} />}
            {isSel && (
              <div className="gutter" aria-hidden>
                <GripVertical size={14} />
                <span>{kindName(block)}</span>
              </div>
            )}
            <BlockBody block={block} index={i} figureWidth={figureWidth} />
          </div>
        );
      })}
    </div>
  );
}
