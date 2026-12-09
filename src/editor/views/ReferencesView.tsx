// The References block (docs/SPEC.md, "Citations"; round 1's look A, his
// pick of 2026-12-07): the list as the PDF prints it, under the heading the
// document class gives it (none over REVTeX's APS lists, only a short rule,
// his pick of 2026-12-07). For a .bib, that is what BibTeX made of it at the
// last compile; for a thebibliography written in the file, its items.
//
// Selected in Page, it has a toolbar: Edit references, which opens the
// References panel on the window's right, and for a .bib the Style menu
// (plain or unsrt, and a style the file already had). In Three panes those
// are in the right pane.

import { useContext, useId } from 'react';
import type { Editor } from '@tiptap/core';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import { BookMarked } from 'lucide-react';
import { STYLES, bibFilesText, bibNames, listHead, listNumber } from '../../latex/references.ts';
import type { Printing } from '../../latex/references.ts';
import type { ReferencesData } from '../../latex/model.ts';
import { BibText } from '../../view/BibText.tsx';
import { changeReferences } from '../references.ts';
import { nodeData } from '../convert.ts';
import { CircuitContext } from './circuitContext.ts';
import type { ReferencesActions } from './circuitContext.ts';
import { keepFocusInView, selectBlock } from './blockView.ts';
import { PreambleContext } from './TitleView.tsx';

const keep = (e: React.MouseEvent) => e.preventDefault();

// The style the PDF uses: the block's own, else one set in the preamble.
export const styleShown = (data: ReferencesData, refs: ReferencesActions | null): string | null => data.style ?? refs?.preambleStyle ?? null;

// plain, unsrt, and a style the file already had (his pick of 2026-12-07).
export function StyleMenu({ editor, data, refs }: { editor: Editor; data: ReferencesData; refs: ReferencesActions | null }) {
  const now = styleShown(data, refs);
  const id = useId();
  const styles: string[] = [...STYLES];
  if (now && !styles.includes(now)) styles.push(now);
  const set = (style: string) => {
    if (style === now) return;
    if (data.style === null && refs?.preambleStyle) refs.setPreambleStyle(style);
    else changeReferences(editor.view, { style });
  };
  return (
    <span className="width-pick">
      <span className="tb-label" id={id}>
        Style
      </span>
      <span className="seg-pick" role="radiogroup" aria-labelledby={id}>
        {styles.map((s) => (
          <button
            key={s}
            type="button"
            tabIndex={0}
            role="radio"
            aria-checked={s === now}
            title={s === 'plain' ? 'By author, numbered [1], [2], …' : s === 'unsrt' ? 'In the order first cited' : `${s}, as the file has it`}
            onMouseDown={keep}
            onClick={() => set(s)}
          >
            {s}
          </button>
        ))}
      </span>
    </span>
  );
}

// What the toolbar and the right pane say about where the references are.
export function whereLine(data: ReferencesData, refs: ReferencesActions | null): string {
  const n = (k: number) => (k === 0 ? 'no references yet' : k === 1 ? '1 reference' : `${k} references`);
  if (data.form === 'list') return data.items.length ? `${n(data.items.length)} written in this file` : 'A list written in this file, no references yet';
  const file = refs?.bibName ?? bibFilesText(bibNames(data.name));
  if (refs?.bibMissing) return `${refs.bibMissing} isn’t beside the document yet`;
  return refs?.bibCount != null ? `${file}, ${n(refs.bibCount)}` : file;
}

// The list as it prints, or why it can't show yet.
function Printed({ data, printing, refs, preamble }: { data: ReferencesData; printing: Printing | null; refs: ReferencesActions | null; preamble: string | null }) {
  const bib = data.form === 'bib';
  let empty: string | null = null;
  if (bib && refs?.bibName === null) empty = 'Save the document to keep its references in a .bib file beside it.';
  else if (bib && refs?.bibMissing)
    empty =
      refs.bibMissing === refs.bibName
        ? `${refs.bibName} isn’t beside the document yet. Add references in References, and QuTeX makes it.`
        : `${refs.bibMissing} isn’t beside the document, so BibTeX stops. Put it there, or take it out of the References block’s LaTeX.`;
  else if (bib && !printing) empty = refs?.compiled === false ? 'The list shows here once the document has compiled.' : 'BibTeX made no list. The compile’s errors say why.';
  else if (printing && printing.entries.length === 0)
    empty = bib ? 'Nothing is cited yet, so the PDF lists nothing. Type [@ in the text to cite a reference.' : 'No references yet. Add one in References.';
  if (empty) return <p className="refs-empty">{empty}</p>;
  // natbib's list of authors and years has no numbers.
  const numbered = !printing!.style.authorYear;
  const form = listNumber(preamble);
  const label = (n: string) => (form === 'brackets' ? `[${n}]` : form === 'dot' ? `${n}.` : n);
  return (
    <ol className={numbered ? 'refs-list' : 'refs-list ay'}>
      {printing!.entries.map((e) => (
        <li key={e.key} data-key={e.key}>
          {numbered && <span className={form === 'raised' ? 'refs-n raised' : 'refs-n'}>{label(printing!.labels.get(e.key) ?? e.label ?? e.key)}</span>}
          <span className="refs-text">
            <BibText latex={e.text} />
          </span>
        </li>
      ))}
    </ol>
  );
}

// The heading over the list, REVTeX APS's short rule in its place, or
// nothing (AIP's reprint).
function Head({ preamble }: { preamble: string | null }) {
  const head = listHead(preamble);
  if (!head) return null;
  if ('text' in head) return <div className="refs-h">{head.text}</div>;
  return <div className="refs-rule" style={{ width: `${(head.rule * 100).toFixed(1)}%` }} aria-hidden />;
}

export function ReferencesView(props: ReactNodeViewProps) {
  const { node, editor, getPos, decorations } = props;
  const ctx = useContext(CircuitContext);
  const preamble = useContext(PreambleContext);
  const refs = ctx?.references ?? null;
  const data = nodeData(node) as ReferencesData;
  const printing = (decorations.find((x) => x.spec?.printing !== undefined)?.spec.printing ?? null) as Printing | null;
  const current = decorations.some((x) => x.spec?.current);
  const tools = current && ctx?.layout === 'page';
  const select = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select')) return;
    e.preventDefault();
    selectBlock(editor.view, getPos());
  };
  return (
    <NodeViewWrapper contentEditable={false} onMouseDown={select} onDoubleClick={() => refs?.openPanel()}>
      {tools && (
        <div className="circuit-tools" onFocus={keepFocusInView}>
          <div className="block-toolbar" role="toolbar" aria-label="References block">
            <button type="button" tabIndex={0} className={refs?.panelOpen ? 'on' : undefined} onMouseDown={keep} onClick={() => refs?.openPanel()}>
              <BookMarked size={14} aria-hidden /> Edit references
            </button>
            {data.form === 'bib' && (
              <>
                <span className="sep" />
                <StyleMenu editor={editor} data={data} refs={refs} />
              </>
            )}
            <span className="sep" />
            <span className="tb-note">{whereLine(data, refs)}</span>
          </div>
        </div>
      )}
      <div className="refs">
        <Head preamble={preamble} />
        <Printed data={data} printing={printing} refs={refs} preamble={preamble} />
      </div>
    </NodeViewWrapper>
  );
}
