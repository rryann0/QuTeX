// The document as one page, as in the approved Page layout (layout A of the
// Phase 2 mockups), showing the blocks the reader found. Read-only: typing
// arrives with the editor in v0.1, step 2. Raw LaTeX blocks show their source,
// so what the reader didn't take apart stays visible.

import { createContext, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import katex from 'katex';
import type { Block, Inline, List, Mark, TexDocument } from '../latex/model.ts';
import { parseInline } from '../latex/inline.ts';
import { alignRows, numbering } from '../latex/numbering.ts';
import type { Numbers } from '../latex/numbering.ts';
import { preambleArgument, todayAsLatex } from '../latex/preamble.ts';
import { CodeBox } from './CodeBox.tsx';

const NumbersContext = createContext<Numbers | null>(null);
const useNumbers = () => useContext(NumbersContext)!;

// KaTeX's HTML for some LaTeX, or null when KaTeX can't draw it.
function mathHtml(latex: string, display: boolean): string | null {
  try {
    return katex.renderToString(latex, { displayMode: display, throwOnError: true });
  } catch {
    return null;
  }
}

// KaTeX doesn't know \label. It knows \nonumber only inside align, where it
// keeps KaTeX from numbering a row by itself.
const withoutLabels = (latex: string) => latex.replace(/\\label\{[^{}]*\}/g, '');
const withoutNonumber = (latex: string) => latex.replace(/\\nonumber\b|\\notag\b/g, '');

// What TeX prints for ' and ` in text.
const printed = (text: string) => text.replace(/'/g, '’').replace(/`/g, '‘');

function withMarks(marks: Mark[], child: ReactNode): ReactNode {
  return marks.reduceRight<ReactNode>((inner, m) => (m === 'bold' ? <strong>{inner}</strong> : <em>{inner}</em>), child);
}

function InlineView({ nodes }: { nodes: Inline[] }) {
  const { labels } = useNumbers();
  return (
    <>
      {nodes.map((n, i) => {
        let body: ReactNode;
        if (n.type === 'text') body = printed(n.text);
        else if (n.type === 'math') {
          const html = mathHtml(n.latex, false);
          body = html ? (
            <span dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <code className="tex-source">${n.latex}$</code>
          );
        } else if (n.command === 'cite') body = `[${n.key}]`;
        else {
          const num = labels.get(n.key) ?? '??'; // what LaTeX prints for an unknown label
          body = n.command === 'eqref' ? `(${num})` : num;
        }
        return <span key={i}>{withMarks(n.marks, body)}</span>;
      })}
    </>
  );
}

// A preamble argument (\title{} and the like) as inline content when it is
// plain inline markup, else as its LaTeX.
function PreambleText({ latex }: { latex: string }) {
  const nodes = parseInline(latex);
  return nodes ? <InlineView nodes={nodes} /> : <>{latex}</>;
}

function TitleBlock({ preamble }: { preamble: string | null }) {
  const title = preamble === null ? null : preambleArgument(preamble, 'title');
  const author = preamble === null ? null : preambleArgument(preamble, 'author');
  // No \date{} means today's date, as in LaTeX.
  const date = preamble === null ? null : preambleArgument(preamble, 'date');
  const dateShown = date === null || date.trim() === '\\today' ? todayAsLatex() : date;
  return (
    <div className="b-title">
      <div className="t">{title !== null && <PreambleText latex={title} />}</div>
      {author !== null && (
        <div className="a">
          <PreambleText latex={author} />
        </div>
      )}
      {dateShown.trim() !== '' && (
        <div className="d">
          <PreambleText latex={dateShown} />
        </div>
      )}
    </div>
  );
}

function ListView({ list }: { list: List }) {
  const marker = (i: number) =>
    list.style === 'bullet' ? '•' : list.style === 'numbered' ? `${i + 1}.` : `(${String.fromCharCode(97 + i)})`;
  return (
    <ul className="b-list">
      {list.items.map((item, i) => (
        <li key={i}>
          <span className="mk">{marker(i)}</span>
          <span>
            <InlineView nodes={item.content} />
            {item.children && <ListView list={item.children} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

function EquationView({ block }: { block: Extract<Block, { kind: 'equation' }> }) {
  const nums = useNumbers().equation.get(block.id) ?? [];
  const latex = withoutLabels(block.latex);
  let shown: string;
  let column = '';
  if (block.env === 'align') {
    // Each numbered row gets its number as a KaTeX tag; the others keep
    // their \nonumber.
    const rows = alignRows(latex);
    const tagged = block.numbered && rows.length === nums.length;
    shown = tagged
      ? `\\begin{align}${rows.map((r, i) => (nums[i] ? `${r}\\tag{${nums[i]}}` : r)).join('\\\\')}\\end{align}`
      : `\\begin{aligned}${withoutNonumber(latex)}\\end{aligned}`;
  } else {
    shown = withoutNonumber(latex);
    if (nums[0]) column = `(${nums[0]})`;
  }
  const html = mathHtml(shown, true);
  if (!html)
    return (
      <div className="b-eq">
        <div className="not-drawn">
          <code className="tex-source">{block.latex}</code>
          This equation can't be drawn here. It will show in the PDF.
        </div>
        {column && <div className="eqn">{column}</div>}
      </div>
    );
  return (
    <div className="b-eq">
      <div className="m" dangerouslySetInnerHTML={{ __html: html }} />
      {column && <div className="eqn">{column}</div>}
    </div>
  );
}

function BlockBody({ block, preamble }: { block: Block; preamble: string | null }) {
  const numbers = useNumbers();
  switch (block.kind) {
    case 'title':
      return <TitleBlock preamble={preamble} />;
    case 'abstract':
      return (
        <div className="b-abstract">
          <div className="h">Abstract</div>
          {block.paragraphs.map((p, i) => (
            <p key={i}>
              <InlineView nodes={p} />
            </p>
          ))}
        </div>
      );
    case 'heading': {
      const H = (['h2', 'h3', 'h4'] as const)[block.level - 1];
      const n = numbers.heading.get(block.id);
      return (
        <H className={`b-h${block.level}`}>
          {n && <span className="num">{n}</span>}
          <InlineView nodes={block.content} />
        </H>
      );
    }
    case 'paragraph':
      return (
        <p className="b-p">
          <InlineView nodes={block.content} />
        </p>
      );
    case 'equation':
      return <EquationView block={block} />;
    case 'list':
      return <ListView list={block.list} />;
    case 'raw':
      return (
        <div className="b-raw">
          <CodeBox source={block.latex} label="Raw LaTeX" />
        </div>
      );
  }
}

export function Page({ doc }: { doc: TexDocument }) {
  const numbers = useMemo(() => numbering(doc.blocks), [doc.blocks]);
  return (
    <NumbersContext.Provider value={numbers}>
      <main className="editor-scroll fill page-bg" tabIndex={0} aria-label="Document">
        <article className="sheet">
          <div className="blocks">
            {doc.blocks.map((b) => (
              <div key={b.id} className={`block k-${b.kind} gap-${b.before}`}>
                <BlockBody block={b} preamble={doc.preamble} />
              </div>
            ))}
          </div>
        </article>
      </main>
    </NumbersContext.Provider>
  );
}
