import katex from 'katex';
import { Copy, FileDown, GripVertical, Pencil, Play } from 'lucide-react';
import { blocks, meta, type Block } from './sample.ts';
import { PdfPage } from './PdfCanvas.tsx';
import { CodeBox } from './RawLatex.tsx';

const circuitPdf = '/sample/circuit-grover-2q.pdf';

// Numbers LaTeX would give, worked out the same way: sections, equations, figures.
function numbering() {
  const labels = new Map<string, string>();
  let sec = 0;
  let eq = 0;
  let fig = 0;
  const per = blocks.map(({ block }) => {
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
export const numbers = numbering();

function mathHtml(latex: string, display: boolean) {
  return katex.renderToString(latex, { displayMode: display, throwOnError: false });
}

// Paragraph text: $...$ becomes KaTeX, \ref{} becomes its number, ~ a no-break space.
export function Inline({ text }: { text: string }) {
  const parts = text.split(/(\$[^$]+\$)/g);
  return (
    <>
      {parts.map((p, i) => {
        if (p.startsWith('$') && p.endsWith('$') && p.length > 1) {
          return <span key={i} dangerouslySetInnerHTML={{ __html: mathHtml(p.slice(1, -1), false) }} />;
        }
        const t = p
          .replace(/\\ref\{([^}]+)\}/g, (_, l) => numbers.labels.get(l) ?? '??')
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
    case 'raw':
      return 'Raw LaTeX';
    case 'circuit':
      return 'Circuit';
  }
}

export type BlockMode = 'toolbar' | 'inspector';

function CircuitToolbar() {
  return (
    <div className="block-toolbar" role="toolbar" aria-label="Circuit block">
      <button type="button">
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

function BlockBody({ block, index, figureWidth }: { block: Block; index: number; figureWidth: number }) {
  const n = numbers.per[index];
  switch (block.kind) {
    case 'title':
      return (
        <div className="b-title">
          <div className="t">{meta.title.replace(/'/g, '’')}</div>
          <div className="a">{meta.author}</div>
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
    case 'equation':
      return (
        <div className="b-eq">
          <div className="m" dangerouslySetInnerHTML={{ __html: mathHtml(block.latex, true) }} />
          {block.numbered && <div className="eqn">({n})</div>}
        </div>
      );
    case 'raw':
      return (
        <div className="b-raw">
          <CodeBox source={block.source} label="Raw LaTeX" />
        </div>
      );
    case 'circuit':
      return (
        <figure className="b-fig">
          <PdfPage url={circuitPdf} width={figureWidth} label="Circuit compiled by pdfLaTeX from quantikz" />
          <figcaption>
            <span className="fl">Figure {n}:</span> <Inline text={block.caption} />
          </figcaption>
        </figure>
      );
  }
}

// The document as blocks. `selected` is the index of the selected block.
export function BlockList({
  selected,
  mode,
  figureWidth,
  from = 0,
}: {
  selected: number;
  mode: BlockMode;
  figureWidth: number;
  from?: number;
}) {
  return (
    <div className="blocks">
      {blocks.slice(from).map(({ block, before }, j) => {
        const i = j + from;
        const isSel = i === selected;
        return (
          <div
            key={i}
            className={`block k-${block.kind} gap-${before}${isSel ? ' selected' : ''}`}
            data-kind={kindName(block)}
          >
            {isSel && mode === 'toolbar' && block.kind === 'circuit' && <CircuitToolbar />}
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

export const selectedCircuit = blocks.findIndex((p) => p.block.kind === 'circuit');
