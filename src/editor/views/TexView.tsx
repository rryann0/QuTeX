// A piece of LaTeX in a line of text that the editor has no node for (v0.5
// step 7), drawn as printed where src/latex/printed.ts can work that out; one
// that prints nothing there (a comment, \label, \footnote's text) as a small
// tag with its LaTeX; any other as its LaTeX in code type. Clicked, or ↩ on
// it selected, it opens to type its LaTeX; ↩, Esc or a click elsewhere closes
// it. A piece typed into something the editor knows becomes that.

import { useLayoutEffect, useRef, useState } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { Fragment, Node as PMNode } from '@tiptap/pm/model';
import { parseInline, withNames } from '../../latex/inline.ts';
import { printed } from '../../latex/printed.ts';
import type { Macros, Printed } from '../../latex/printed.ts';
import { bracesBalanced, hasComment } from '../../latex/scan.ts';
import { inlineJSON } from '../convert.ts';
import { storageOf } from '../plugins.ts';
import type { PieceContext } from '../plugins.ts';
import { printedHtml } from '../texCells.ts';
import { cursorBeside, removeNode } from './blockView.ts';

// Small moves of the type that nobody needs to see marked.
const NUDGE = /^\\(?:[/@]|(?:xspace|protect|nobreak|allowbreak|leavevmode|unskip|relax|null)\b)\s*$/;
const ELSEWHERE = /^(?:%|\\(footnote|footnotetext|marginpar|thanks|index|todo)\b)/;
const prints = (p: Printed): boolean => (typeof p === 'string' ? p !== '' : 'children' in p ? p.children.some(prints) : true);

// How a piece shows: 'drawn' with its HTML, 'tag', 'code', or 'none'.
export function pieceLook(latex: string, refs: Record<string, string>, macros?: Macros): { look: 'drawn' | 'tag' | 'code' | 'none'; html?: string } {
  if (NUDGE.test(latex)) return { look: 'none' };
  const away = ELSEWHERE.exec(latex);
  if (away && !(away[1] && macros?.has(away[1]))) return { look: 'tag' };
  // The space a command takes with it isn't printed; "\ " is one.
  const list = printed(/^\\[A-Za-z@]/.test(latex) ? latex.trimEnd() : latex, macros);
  if (!list) return { look: 'code' };
  if (!list.some(prints)) return { look: 'tag' };
  const html = printedHtml(list, (command, key) => refs[`${command}:${key}`] ?? null);
  return html === null ? { look: 'code' } : { look: 'drawn', html };
}

const CUT = 32;
const short = (latex: string) => {
  const t = latex.trim();
  return t.length > CUT ? `${t.slice(0, CUT - 1)}…` : t;
};

export function TexView({ node, editor, getPos, selected, decorations }: ReactNodeViewProps) {
  const latex = node.attrs.latex as string;
  const [editing, setEditing] = useState(false);
  const [bad, setBad] = useState(false);
  const wrapper = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const pm = editor.view;
  const storage = storageOf(editor.storage);

  const nodeHere = () => {
    const pos = getPos();
    const cur = pos === undefined ? null : pm.state.doc.nodeAt(pos);
    return cur?.type.name === 'tex' ? { pos: pos!, cur } : null;
  };
  // Typed text goes into the document while its braces match, so an open
  // brace never swallows the rest of the file. A comment ends its line.
  const type = (text: string) => {
    const line = text.replace(/\s*\n\s*/g, ' ');
    const good = bracesBalanced(line);
    setBad(!good);
    const at = nodeHere();
    const next = hasComment(line) ? `${line}\n` : line;
    if (good && at && at.cur.attrs.latex !== next) pm.dispatch(pm.state.tr.setNodeMarkup(at.pos, undefined, { latex: next }, at.cur.marks));
  };
  const ctx = (decorations as readonly { spec?: { piece?: PieceContext } }[]).find((d) => d.spec?.piece)?.spec?.piece;
  const close = (where: 'before' | 'after' | 'none') => {
    setEditing(false);
    setBad(false);
    const at = nodeHere();
    if (!at) return;
    const text = at.cur.attrs.latex as string;
    if (text.trim() === '') return removeNode(pm, at.pos);
    const read = withNames(ctx?.macros?.keys() ?? [], () => parseInline(text));
    if (read && !(read.length === 1 && read[0].type === 'tex')) {
      const nodes = inlineJSON(read).map((n) => PMNode.fromJSON(pm.state.schema, n));
      const marked = nodes.map((n) => n.mark(at.cur.marks.reduce((set, m) => m.addToSet(set), n.marks)));
      pm.dispatch(pm.state.tr.replaceWith(at.pos, at.pos + at.cur.nodeSize, Fragment.from(marked)));
      if (where !== 'none') pm.focus();
      return;
    }
    if (where !== 'none') cursorBeside(pm, at.pos, where);
  };

  useLayoutEffect(() => {
    if (!editing) return;
    const f = field.current!;
    f.focus();
    f.setSelectionRange(0, 0); // the start, as every block opens (his pick, 2026-12-18)
  }, [editing]);
  useLayoutEffect(() => {
    const dom = wrapper.current?.parentElement;
    if (!dom) return;
    storage.handles.set(dom, { enter: () => setEditing(true) });
    return () => void storage.handles.delete(dom);
  }, [storage]);

  if (editing) {
    const length = latex.trim().length;
    const cols = Math.min(56, Math.max(6, length + 2));
    return (
      <NodeViewWrapper as="span" ref={wrapper} className="tex-piece editing">
        <textarea
          ref={field}
          className="tex-input"
          defaultValue={latex.trimEnd()}
          cols={cols}
          rows={length <= cols ? 1 : Math.ceil((length + 8) / cols)}
          spellCheck={false}
          aria-label="LaTeX"
          aria-invalid={bad || undefined}
          title={bad ? 'A brace isn’t closed yet, so this isn’t in the document.' : undefined}
          onChange={(e) => type(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            const f = e.currentTarget;
            const at = f.selectionStart === f.selectionEnd ? f.selectionStart : null;
            const plain = !e.shiftKey && !e.metaKey && !e.altKey && !e.ctrlKey;
            const where = e.key === 'Enter' || e.key === 'Escape' || (plain && e.key === 'ArrowRight' && at === f.value.length) ? 'after' : plain && e.key === 'ArrowLeft' && at === 0 ? 'before' : null;
            if (!where && !(e.key === 'Backspace' && f.value === '')) return;
            e.preventDefault();
            if (!bad) close(where ?? 'after');
          }}
          onBlur={() => close('none')}
        />
      </NodeViewWrapper>
    );
  }
  const { look, html } = pieceLook(latex, ctx?.refs ?? {}, ctx?.macros);
  return (
    <NodeViewWrapper
      as="span"
      ref={wrapper}
      className={`tex-piece${look === 'drawn' ? ' tex-printed' : ''}${selected ? ' picked' : ''}`}
      data-look={look}
      title={look === 'none' ? undefined : latex.trim()}
    >
      {look === 'drawn' ? <span dangerouslySetInnerHTML={{ __html: html! }} /> : look === 'none' ? null : <span>{look === 'tag' ? short(latex) : latex.trim()}</span>}
    </NodeViewWrapper>
  );
}
