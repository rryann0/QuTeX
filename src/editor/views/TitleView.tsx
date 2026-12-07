// The title block (\maketitle): the preamble's \title, \author and \date,
// drawn as the PDF prints them (decisions of 2026-12-05). Bold, italic and
// typewriter type and sizes (\small and the like) show; \vspace is left out; \thanks shows as its footnote
// mark. A field holding anything else shows its LaTeX. The fields are edited
// in the Document panel (step 5), which a double click here opens.

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { storageOf } from '../plugins.ts';
import { parseTitleField } from '../../latex/inline.ts';
import { isCite } from '../../latex/cites.ts';
import type { TitleMark, TitleNode } from '../../latex/inline.ts';
import { preambleArgument, todayAsLatex } from '../../latex/preamble.ts';
import { mathHtml } from '../katex.ts';
import { CodeBox } from '../../view/CodeBox.tsx';

export const PreambleContext = createContext<string | null>(null);

// LaTeX's footnote marks for \thanks, in order: \fnsymbol.
const MARKS = ['∗', '†', '‡', '§', '¶', '‖', '∗∗', '††', '‡‡'];

function styled(marks: TitleMark[], child: ReactNode): ReactNode {
  return marks.reduceRight<ReactNode>((inner, m) => {
    if (m === 'bold') return <strong>{inner}</strong>;
    if (m === 'typewriter') return <span className="tt">{inner}</span>;
    if (m === 'italic' || m === 'emph') return <em>{inner}</em>;
    return <span className={`size-${m}`}>{inner}</span>;
  }, child);
}

const thanksIn = (nodes: TitleNode[] | null) => (nodes ?? []).filter((n) => n.type === 'thanks').length;

// One field; its first \thanks gets mark number `first`.
function Field({ nodes, first }: { nodes: TitleNode[]; first: number }) {
  let mark = first;
  return (
    <>
      {nodes.map((n, i) => {
        if (n.type === 'break') return <br key={i} />;
        if (n.type === 'thanks') return <sup key={i}>{MARKS[mark++ % MARKS.length]}</sup>;
        let body: ReactNode;
        if (n.type === 'text') body = n.text;
        else if (n.type === 'math') {
          const html = mathHtml(n.latex, false);
          body = html ? <span dangerouslySetInnerHTML={{ __html: html }} /> : <code className="tex-source">${n.latex}$</code>;
        } else body = n.command === 'nocite' ? '' : isCite(n.command) ? `[${n.key}]` : '??';
        return <span key={i}>{styled(n.marks, body)}</span>;
      })}
    </>
  );
}

export function TitleView({ editor }: ReactNodeViewProps) {
  const preamble = useContext(PreambleContext);
  const arg = (name: string) => (preamble === null ? null : preambleArgument(preamble, name));
  const title = arg('title');
  const author = arg('author');
  // No \date{} means today's date, as in LaTeX.
  const date = arg('date');
  const dateShown = date === null || date.trim() === '\\today' ? todayAsLatex() : date;
  // The \thanks marks count on from field to field, as in LaTeX.
  const titleNodes = title === null ? null : parseTitleField(title);
  const authorNodes = author === null ? null : parseTitleField(author);
  const dateNodes = parseTitleField(dateShown);
  const field = (latex: string, nodes: TitleNode[] | null, first: number, label: string) =>
    nodes ? <Field nodes={nodes} first={first} /> : <CodeBox source={latex} label={label} />;
  const afterTitle = thanksIn(titleNodes);
  const afterAuthor = afterTitle + thanksIn(authorNodes);
  return (
    <NodeViewWrapper
      className="b-title-view"
      contentEditable={false}
      onDoubleClick={(e: React.MouseEvent) => {
        const at = (e.target as HTMLElement).closest('.a, .d');
        storageOf(editor.storage).openDocument?.(at?.classList.contains('a') ? 'author' : at ? 'date' : 'title');
      }}
    >
      <div className="t">{title !== null && field(title, titleNodes, 0, 'Title, as LaTeX')}</div>
      {author !== null && <div className="a">{field(author, authorNodes, afterTitle, 'Author, as LaTeX')}</div>}
      {dateShown.trim() !== '' && <div className="d">{field(dateShown, dateNodes, afterAuthor, 'Date, as LaTeX')}</div>}
    </NodeViewWrapper>
  );
}
