// The title block, drawn as the PDF prints it (decisions of 2026-12-05 and
// 2026-12-07): the title, the authors with their affiliations and emails,
// and the date, wherever the file sets them (front.ts). article's \maketitle
// draws the preamble's; a front block draws the lines it holds, as IEEE's
// and APS's templates set them after \begin{document}, and a \maketitle
// after a front block draws nothing. Each class has its own look: IEEE's
// author blocks side by side and no date; REVTeX's names over their
// affiliation in italics, "(Dated: …)" and the email as a footnote; authblk's
// groups, or its numbered affiliations.
//
// Bold, italic and typewriter type and sizes (\small and the like) show;
// \vspace is left out; \thanks shows as its footnote mark. A piece holding
// anything else shows its LaTeX. The fields are edited in the Document panel,
// which a double click here opens.

import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import { NodeViewWrapper, useEditorState } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import type { Editor } from '@tiptap/core';
import { storageOf } from '../plugins.ts';
import { frontBefore } from '../front.ts';
import { parseTitleField } from '../../latex/inline.ts';
import { isCite } from '../../latex/cites.ts';
import type { TitleMark, TitleNode } from '../../latex/inline.ts';
import { preambleArgument, todayAsLatex } from '../../latex/preamble.ts';
import { authorForm, frontArgument, journalThanksText, lookOf, readAuthors } from '../../latex/front.ts';
import type { Author, Look } from '../../latex/front.ts';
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

// One piece of LaTeX; its first \thanks gets mark number `first`.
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

// Draws pieces in order, counting \thanks marks on from piece to piece, as
// LaTeX does.
function pieces() {
  let marks = 0;
  return (latex: string, label: string, inline = false): ReactNode => {
    const nodes = parseTitleField(latex);
    if (!nodes) return inline ? <code className="tex-source">{latex}</code> : <CodeBox source={latex} label={label} />;
    const first = marks;
    marks += thanksIn(nodes);
    return <Field nodes={nodes} first={first} />;
  };
}

// The date as the class prints it: \today is today; no \date{} is today in
// article and nothing in REVTeX; IEEE prints none.
function dateShown(look: Look, date: string | null): string {
  if (look.cls === 'ieee') return '';
  if (date === null) return look.cls === 'article' ? todayAsLatex() : '';
  return date.trim() === '\\today' ? todayAsLatex() : date;
}

// Consecutive authors with the same affiliations, as REVTeX groups them.
function groups(authors: Author[]): Author[][] {
  const out: Author[][] = [];
  for (const a of authors) {
    const last = out[out.length - 1];
    if (last && last[0].affiliations.join('\n') === a.affiliations.join('\n')) last.push(a);
    else out.push([a]);
  }
  return out;
}

// "A, B, and C", as REVTeX and authblk join names.
function joined(items: ReactNode[], serial: boolean): ReactNode[] {
  const out: ReactNode[] = [];
  items.forEach((it, i) => {
    if (i > 0) out.push(i === items.length - 1 ? (items.length > 2 && serial ? ', and ' : ' and ') : ', ');
    out.push(<span key={i}>{it}</span>);
  });
  return out;
}

function Drawing({ front, editor }: { front: string | null; editor: Editor }) {
  const preamble = useContext(PreambleContext);
  const look = lookOf(preamble);
  const get = (name: string) => (front !== null ? frontArgument(front, name) : null) ?? (preamble === null ? null : preambleArgument(preamble, name));
  const title = get('title');
  const where = front !== null && /\\author(?![A-Za-z])/.test(front) ? front : (preamble ?? '');
  const form = authorForm(look.cls, `${preamble ?? ''}\n${where}`);
  const read = readAuthors(where, form);
  const rawAuthor = get('author');
  const date = dateShown(look, get('date'));
  const piece = pieces();

  let authors: ReactNode = null;
  const footnotes: ReactNode[] = [];
  let marked = true; // footnotes with marks (REVTeX's), or without (IEEE journal's)
  if (read && read.authors.length) {
    const list = read.authors;
    if (form === 'ieeejournal') {
      // IEEE's journal form: the names in a line, each affiliation and email
      // a footnote without a mark (checked against the PDF, 2026-12-08).
      authors = <div className="a ieee-journal">{joined(list.map((a) => piece(a.name, 'Author, as LaTeX', true)), true)}</div>;
      marked = false;
      list.forEach((a, i) => {
        const t = journalThanksText(a);
        if (t) footnotes.push(<div key={i}>{piece(t, 'Footnote, as LaTeX', true)}</div>);
      });
    } else if (look.cls === 'ieee' && look.ieee === 'journal') {
      // Journal mode sets the blocks as one run of text: each name, then its
      // lines, \\ breaking them; the next name follows on the same line
      // (checked against the PDF, 2026-12-07).
      const run: ReactNode[] = [];
      list.forEach((a, i) => {
        if (i > 0) run.push(' ');
        run.push(<span key={`n${i}`}>{piece(a.name, 'Author, as LaTeX', true)}</span>);
        [...a.affiliations, ...(a.email ? [a.email] : [])].forEach((l, k) => {
          run.push(k === 0 ? ' ' : <br key={`b${i}-${k}`} />, <span key={`l${i}-${k}`}>{piece(l, 'Affiliation, as LaTeX', true)}</span>);
        });
      });
      authors = <div className="a ieee-journal">{run}</div>;
    } else if (look.cls === 'ieee' || form === 'plain') {
      // Side by side, each author's lines under their name.
      authors = (
        <div className="a cols">
          {list.map((a, i) => (
            <div className="col" key={i}>
              <div className="n">{piece(a.name, 'Author, as LaTeX', true)}</div>
              {a.affiliations.map((l, k) => (
                <div className="l" key={k}>
                  {piece(l, 'Affiliation, as LaTeX', true)}
                </div>
              ))}
              {a.email && <div className="l">{look.cls === 'ieee' ? piece(a.email, 'Email', true) : <span className="tt">{a.email}</span>}</div>}
            </div>
          ))}
        </div>
      );
    } else if (form === 'revtex') {
      let mark = 0;
      authors = (
        <div className="a revtex">
          {groups(list).map((g, i) => (
            <div className="group" key={i}>
              <div className="n">
                {joined(
                  g.map((a) => (
                    <>
                      {piece(a.name, 'Author, as LaTeX', true)}
                      {a.email && <sup>{MARKS[mark++ % MARKS.length]}</sup>}
                    </>
                  )),
                  true,
                )}
              </div>
              {g[0].affiliations.map((l, k) => (
                <div className="l" key={k}>
                  {piece(l, 'Affiliation, as LaTeX', true)}
                </div>
              ))}
            </div>
          ))}
        </div>
      );
      let fn = 0;
      for (const a of list)
        if (a.email)
          footnotes.push(
            <div key={fn}>
              <sup>{MARKS[fn++ % MARKS.length]}</sup> {piece(a.email, 'Email', true)}
            </div>,
          );
    } else if (!/\\author\s*\[/.test(where)) {
      // authblk without marks: each run of authors over its affiliations, as
      // REVTeX groups them (checked 2026-12-07).
      authors = (
        <div className="a authblk">
          {groups(list).map((g, i) => (
            <div className="group" key={i}>
              <div className="n">{joined(g.map((a) => piece(a.name, 'Author, as LaTeX', true)), true)}</div>
              {g[0].affiliations.map((l, k) => (
                <div className="l" key={k}>
                  {piece(l, 'Affiliation, as LaTeX', true)}
                </div>
              ))}
            </div>
          ))}
        </div>
      );
    } else {
      // authblk with marks: each name with its affiliations' numbers, then
      // the affiliations numbered, as authblk prints them even when there is
      // one (checked 2026-12-07).
      const order: string[] = [];
      for (const a of list) for (const x of a.affiliations) if (!order.includes(x)) order.push(x);
      authors = (
        <div className="a authblk">
          <div className="n">
            {joined(
              list.map((a) => (
                <>
                  {piece(a.name, 'Author, as LaTeX', true)}
                  <sup>{a.affiliations.map((x) => order.indexOf(x) + 1).join(',')}</sup>
                </>
              )),
              true,
            )}
          </div>
          <div className="ls">
            {order.map((x, k) => (
              <div className="l" key={k}>
                <sup>{k + 1}</sup>
                {piece(x, 'Affiliation, as LaTeX', true)}
              </div>
            ))}
          </div>
        </div>
      );
    }
  } else if (rawAuthor !== null) authors = <div className="a">{piece(rawAuthor, 'Author, as LaTeX')}</div>;

  return (
    <NodeViewWrapper
      className={`b-title-view look-${look.cls}`}
      contentEditable={false}
      onDoubleClick={(e: React.MouseEvent) => {
        const at = (e.target as HTMLElement).closest('.a, .d');
        storageOf(editor.storage).openDocument?.(at?.classList.contains('a') ? 'author' : at ? 'date' : 'title');
      }}
    >
      <div className="t">{title !== null && piece(title, 'Title, as LaTeX')}</div>
      {authors}
      {date.trim() !== '' && <div className="d">{look.cls === 'revtex' ? <>(Dated: {piece(date, 'Date, as LaTeX', true)})</> : piece(date, 'Date, as LaTeX')}</div>}
      {footnotes.length > 0 && <div className={marked ? 'fn' : 'fn unmarked'}>{footnotes}</div>}
    </NodeViewWrapper>
  );
}

// \maketitle: the preamble's title, or nothing after a front block.
export function TitleView({ editor, getPos }: ReactNodeViewProps) {
  const hidden = useEditorState({ editor, selector: ({ editor: e }) => frontBefore(e.state.doc, getPos() ?? 0) });
  if (hidden) return <NodeViewWrapper className="b-title-view b-title-hidden" contentEditable={false} />;
  return <Drawing front={null} editor={editor} />;
}

// The title, authors and date set after \begin{document}.
export function FrontView({ editor, node }: ReactNodeViewProps) {
  return <Drawing front={node.attrs.latex as string} editor={editor} />;
}
