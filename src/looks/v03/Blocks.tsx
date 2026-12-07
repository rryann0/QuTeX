// Round 1 of v0.3: the new blocks on the page, drawn from the raw LaTeX the
// sample holds for them (flag.ts). Each takes the circuit block's shape: its
// picture, "Figure n:" and the caption under it, and in Page a toolbar on the
// selected block with a settings panel under it.
//
// The histogram's look became the real block in step 2 (src/editor/views/
// HistogramView.tsx), the image figure's in step 3 (ImageView.tsx) and the
// Bloch sphere's in step 4 (BlochView.tsx). References: BibTeX's printed
// entries, or the file's own thebibliography.

import { useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { NodeViewWrapper } from '@tiptap/react';
import type { ReactNodeViewProps } from '@tiptap/react';
import {
  ClipboardPaste,
  FileUp,
  Pencil,
  Plus,
} from 'lucide-react';
import { CircuitContext } from '../../editor/views/circuitContext.ts';
import { selectBlock } from '../../editor/views/blockView.ts';
import { CodeBox } from '../../view/CodeBox.tsx';
import { V03, lookKind } from './flag.ts';
import type { LookKind } from './flag.ts';
import { BibText, Field, useRound } from './parts.tsx';
import type { RoundData } from './parts.tsx';
import { setLook, useLook } from './store.ts';



function ToolButton({ icon, children, onClick, on, title }: { icon: ReactNode; children?: ReactNode; onClick?: () => void; on?: boolean; title?: string }) {
  return (
    <button type="button" tabIndex={0} className={on ? 'on' : undefined} title={title} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
      {icon} {children}
    </button>
  );
}

// ---- The block -------------------------------------------------------------------

export function LookBlock(props: ReactNodeViewProps) {
  const latex = props.node.attrs.latex as string;
  const kind = lookKind(latex)!;
  const current = props.decorations.some((d) => d.spec?.current);
  const ctx = useContext(CircuitContext);
  const tools = current && ctx?.layout === 'page';
  const select = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest('button, input, select, textarea, .look-settings, .look-entry-edit, .codebox')) return;
    e.preventDefault();
    selectBlock(props.editor.view, props.getPos());
  };
  const body: Record<LookKind, ReactNode> = {
    References: <References latex={latex} tools={tools} current={current} />,
  };
  return (
    <NodeViewWrapper className="look-block" data-look-kind={kind} onMouseDown={select} contentEditable={false}>
      {body[kind]}
    </NodeViewWrapper>
  );
}

// ---- References ----------------------------------------------------------------------------

export interface Entry {
  key: string;
  number: number;
  printed: string;
}

// The entries a References block shows: BibTeX's (from the .bib), or the
// file's own thebibliography.
export function entriesOf(latex: string, bib: { key: string; number: number; printed: string }[]): { source: 'bib' | 'thebibliography'; entries: Entry[] } {
  if (/\\bibliography\{/.test(latex)) return { source: 'bib', entries: bib };
  const items = [...latex.matchAll(/\\bibitem\{([^}]*)\}\s*([\s\S]*?)(?=\n\s*\n|\\end\{thebibliography\})/g)];
  return { source: 'thebibliography', entries: items.map((m, i) => ({ key: m[1], number: i + 1, printed: m[2].replace(/\s*\n\s*/g, ' ').trim() })) };
}

export function useBibSource(): Map<string, string> {
  const [got, setGot] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    if (!V03) return;
    void fetch('/scripts/looks/v0.3/round1/round1.bib')
      .then((r) => r.text())
      .then((t) => {
        const m = new Map<string, string>();
        for (const e of t.split(/\n(?=@)/)) {
          const key = /^@\w+\{([^,]+),/.exec(e.trim())?.[1];
          if (key) m.set(key, e.trim());
        }
        setGot(m);
      });
  }, []);
  return got ?? new Map();
}

function References({ latex, tools, current }: { latex: string; tools: boolean; current: boolean }) {
  const round = useRound();
  const look = useLook();
  const bibSource = useBibSource();
  if (!round) return null;
  const { source, entries } = entriesOf(latex, round.bib);
  const open = V03 === 'b' && current ? look.entry : null;
  return (
    <>
      {tools && (
        <div className="circuit-tools" contentEditable={false}>
          <div className="block-toolbar" role="toolbar" aria-label="References block">
            {V03 === 'a' ? (
              <ToolButton icon={<Pencil size={14} aria-hidden />} on={look.refs} onClick={() => setLook({ refs: !look.refs })}>
                Edit references
              </ToolButton>
            ) : (
              <>
                {source === 'bib' ? (
                  <>
                    <ToolButton icon={<ClipboardPaste size={14} aria-hidden />}>Paste BibTeX</ToolButton>
                    <ToolButton icon={<FileUp size={14} aria-hidden />}>Import .bib…</ToolButton>
                  </>
                ) : (
                  <ToolButton icon={<Plus size={14} aria-hidden />}>Add a reference</ToolButton>
                )}
              </>
            )}
            <span className="sep" />
            <span className="look-tb-note">{source === 'bib' ? `round1.bib, ${entries.length} references, BibTeX’s plain style` : `${entries.length} references written in this file`}</span>
          </div>
        </div>
      )}
      <div className="look-refs">
        <div className="look-refs-h">References</div>
        <ol>
          {entries.map((e) => (
            <li key={e.key} className={open === e.key ? 'open' : undefined}>
              <span className="look-refs-n">[{e.number}]</span>
              <div className="look-refs-body">
                <div
                  className="look-refs-text"
                  onMouseDown={(ev) => {
                    if (V03 !== 'b' || !current) return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    setLook({ entry: look.entry === e.key ? null : e.key });
                  }}
                >
                  <BibText latex={e.printed} />
                </div>
                {open === e.key && (
                  <div className="look-entry-edit" contentEditable={false}>
                    {source === 'bib' ? (
                      <>
                        <div className="look-entry-h">
                          <span className="muted">In round1.bib as</span> <code>{e.key}</code>
                          <div className="spacer" />
                          <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(ev) => ev.preventDefault()}>
                            Remove
                          </button>
                        </div>
                        <CodeBox source={bibSource.get(e.key) ?? ''} label={`BibTeX for ${e.key}`} />
                      </>
                    ) : (
                      <>
                        <Field label="Key" value={e.key} mono />
                        <label className="field">
                          <span>Text, as LaTeX</span>
                          <textarea tabIndex={0} readOnly value={e.printed} rows={3} className="mono" />
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

export type { RoundData };
