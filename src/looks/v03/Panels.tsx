// Round 1 of v0.3: the looks' parts outside the blocks. The circuit editor's
// Outcomes column (histogram look B), the References panel (look A), the cite
// picker opened by typing [@ or the toolbar's Cite button, the histogram's
// fields in Three panes, and the new insert buttons.

import { useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import type { EditorState } from '@tiptap/pm/state';
import { BookMarked, ChartColumn, ClipboardPaste, Copy, FileDown, FileUp, Image, Orbit, Play, Quote, RefreshCw, Search, TriangleAlert, X } from 'lucide-react';
import { numbersKey, storageOf } from '../../editor/plugins.ts';
import { circuitAt } from '../../editor/circuits.ts';
import { CodeBox } from '../../view/CodeBox.tsx';
import { V03, hasScene, lookKind } from './flag.ts';
import { Field, NumberBox, Select, figureParts, placementWords, useRound } from './parts.tsx';
import type { BibEntry } from './parts.tsx';
import { circuitQasm, countsOf, entriesOf, sameCircuit, useBibSource } from './Blocks.tsx';
import { setLook, useLook } from './store.ts';

// ---- The circuit editor's Outcomes column (histogram look B) ---------------------

// The chance of each outcome if the circuit were measured now, worked out
// exactly from its state (here Qiskit's, for the sample's circuit), beside
// the grid as gates change; and the button that runs it into the document.
export function OutcomesColumn({ editor, id, figure }: { editor: Editor; id: string; figure: string }) {
  const round = useRound();
  const qasm = useEditorState({ editor, selector: ({ editor: e }) => (circuitAt(e.state, id)?.node.attrs.qasm as string | undefined) ?? '' });
  if (V03 !== 'b' || !round) return null;
  const known = sameCircuit(qasm, round.data.qasm);
  const probs = Object.entries(round.data.probabilities).sort(([a], [b]) => a.localeCompare(b));
  const top = Math.max(...probs.map(([, p]) => p));
  const labels = numbersKey.getState(editor.state)?.numbers.labels;
  const histogram = labels?.get('fig:grover-3q-counts');
  return (
    <div className="ce-settings look-outcomes" aria-label="Outcomes">
      <div className="ce-set-h">Outcomes of Figure {figure}</div>
      {known ? (
        <>
          <p className="ce-hint">Exact chances before the measurements, read q₂q₁q₀.</p>
          <ul className="look-bars">
            {probs.map(([o, p]) => (
              <li key={o}>
                <code>{o}</code>
                <span className="look-bar">
                  <span style={{ width: `${(p / top) * 100}%` }} />
                </span>
                <span className="look-pct">{(p * 100).toFixed(1)}%</span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="ce-hint">Worked out again as the circuit changes.</p>
      )}
      <div className="look-run-row">
        <NumberBox label="Shots" value={String(round.data.shots)} />
        <NumberBox label="Seed" value={String(round.data.seed)} width={36} />
      </div>
      <button type="button" tabIndex={0} className="text-btn primary" title="The same seed gives the same counts every time" onMouseDown={(e) => e.preventDefault()}>
        <Play size={14} aria-hidden /> {histogram ? `Run into Figure ${histogram}` : 'Run into a histogram'}
      </button>
    </div>
  );
}

// Run on a circuit's toolbar. Look A puts the histogram under the circuit;
// look B opens the circuit editor with its Outcomes column.
export function RunButton({ onRun }: { onRun: () => void }) {
  if (!V03) return null;
  return (
    <button type="button" tabIndex={0} title="Run the circuit and put its counts under it as a histogram" onMouseDown={(e) => e.preventDefault()} onClick={onRun}>
      <Play size={14} aria-hidden /> Run
    </button>
  );
}

// ---- The References panel (look A) -----------------------------------------------

function fieldOf(bib: string, name: string): string {
  const m = new RegExp(`\\b${name}\\s*=\\s*\\{`).exec(bib);
  if (!m) return '';
  let depth = 1;
  for (let j = m.index + m[0].length; j < bib.length; j++) {
    if (bib[j] === '{') depth++;
    else if (bib[j] === '}' && --depth === 0) return bib.slice(m.index + m[0].length, j);
  }
  return '';
}
const clean = (s: string) => s.replace(/\{\\o\}/g, 'ø').replace(/[{}]/g, '').replace(/--/g, '–');
const surnames = (authors: string) => {
  const names = clean(authors).split(' and ').map((a) => a.trim().split(/\s+/).pop()!);
  return names.length > 2 ? `${names[0]} and others` : names.join(' and ');
};

// How many times the document cites each key.
function citedCounts(state: EditorState): Map<string, number> {
  const m = new Map<string, number>();
  state.doc.descendants((n) => {
    if (n.type.name === 'ref' && n.attrs.command === 'cite') m.set(n.attrs.key, (m.get(n.attrs.key) ?? 0) + 1);
  });
  return m;
}
const times = (n: number) => (n === 0 ? 'Not cited yet' : n === 1 ? 'Cited once' : n === 2 ? 'Cited twice' : `Cited ${n} times`);

export function ReferencesPanel({ editor }: { editor: Editor }) {
  const look = useLook();
  const round = useRound();
  const source = useBibSource();
  const cited = useEditorState({ editor, selector: ({ editor: e }) => [...citedCounts(e.state)], equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  if (V03 !== 'a' || !look.refs || !round) return null;
  const counts = new Map(cited);
  return (
    <aside className="doc-panel look-refs-panel" aria-label="References">
      <header className="dp-head">
        <BookMarked size={16} aria-hidden />
        <span className="pane-title" data-kind="References">
          References
        </span>
        <div className="spacer" />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => setLook({ refs: false })}>
          <X size={16} />
        </button>
      </header>
      <div className="dp-body">
        <p className="muted look-refs-where">
          From <code>round1.bib</code> beside the document: {round.bib.length} references, printed in BibTeX’s plain style.
        </p>
        <div className="insp-actions">
          <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
            <ClipboardPaste size={14} aria-hidden /> Paste BibTeX
          </button>
          <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(e) => e.preventDefault()}>
            <FileUp size={14} aria-hidden /> Import .bib…
          </button>
        </div>
        <label className="look-search">
          <Search size={14} aria-hidden />
          <input type="text" tabIndex={0} placeholder="Find by author, title, year or key" readOnly aria-label="Find a reference" />
        </label>
        <ul className="look-ref-list">
          {round.bib.map((e) => {
            const bib = source.get(e.key) ?? '';
            const open = look.entry === e.key;
            return (
              <li key={e.key} className={open ? 'open' : undefined}>
                <button type="button" tabIndex={0} aria-expanded={open} onClick={() => setLook({ entry: open ? null : e.key })}>
                  <span className="look-ref-top">
                    <span className="look-ref-who">
                      {surnames(fieldOf(bib, 'author'))}, {fieldOf(bib, 'year')}
                    </span>
                    <span className="look-ref-n">[{e.number}]</span>
                  </span>
                  <span className="look-ref-title">{clean(fieldOf(bib, 'title'))}</span>
                  <span className="look-ref-key">
                    <code>{e.key}</code> · {times(counts.get(e.key) ?? 0)}
                  </span>
                </button>
                {open && (
                  <div className="look-ref-open">
                    <CodeBox source={bib} label={`BibTeX for ${e.key}`} />
                    <div className="insp-actions">
                      <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(ev) => ev.preventDefault()}>
                        <Quote size={13} aria-hidden /> Cite here
                      </button>
                      <button type="button" tabIndex={0} className="text-btn bordered" onMouseDown={(ev) => ev.preventDefault()}>
                        Remove
                      </button>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}

// ---- The cite picker ---------------------------------------------------------------

// "[@" and up to 30 letters typed just before the cursor, in text.
function citeAt(state: EditorState): { query: string; from: number; to: number } | null {
  const { selection } = state;
  if (!selection.empty || !selection.$from.parent.isTextblock) return null;
  const before = selection.$from.parent.textBetween(0, selection.$from.parentOffset, undefined, '￼');
  const m = /\[@([\w:-]{0,30})$/.exec(before);
  return m ? { query: m[1], from: selection.from - m[0].length, to: selection.from } : null;
}

export function matchEntries(bib: BibEntry[], source: Map<string, string>, query: string): BibEntry[] {
  const q = query.toLowerCase();
  return bib.filter((e) => {
    const b = source.get(e.key) ?? '';
    return [e.key, fieldOf(b, 'author'), fieldOf(b, 'title'), fieldOf(b, 'year')].some((f) => clean(f).toLowerCase().includes(q));
  });
}

export function CitePicker({ editor, sheet }: { editor: Editor; sheet: HTMLElement | null }) {
  const at = useEditorState({ editor, selector: ({ editor: e }) => citeAt(e.state), equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  const round = useRound();
  const source = useBibSource();
  const [picked, setPicked] = useState(0);
  const items = round && at ? matchEntries(round.bib, source, at.query) : [];
  const open = V03 !== null && !!at && !!sheet;
  const index = Math.min(picked, Math.max(0, items.length - 1));
  const cite = (key: string) => {
    if (!at) return;
    const node = editor.schema.nodes.ref.create({ command: 'cite', key });
    editor.view.dispatch(editor.state.tr.replaceWith(at.from, at.to, node));
    editor.view.focus();
  };
  // While open, ↑ ↓ ↩ and Esc are the picker's, as in the / menu.
  useLayoutEffect(() => {
    const storage = storageOf(editor.storage);
    if (!open) return;
    storage.slashKeys = (e) => {
      if (e.key === 'ArrowDown' && items.length) setPicked((index + 1) % items.length);
      else if (e.key === 'ArrowUp' && items.length) setPicked((index - 1 + items.length) % items.length);
      else if (e.key === 'Enter' && items.length) cite(items[index].key);
      else return false;
      e.preventDefault();
      return true;
    };
    return () => {
      storage.slashKeys = null;
    };
  });
  if (!open || !at || !sheet) return null;
  const c = editor.view.coordsAtPos(at.from);
  const box = sheet.getBoundingClientRect();
  return (
    <div className="popover look-cite" style={{ top: c.bottom - box.top + 6, left: c.left - box.left - 4 }} role="listbox" aria-label="Cite a reference">
      <div className="look-cite-h">
        <Quote size={13} aria-hidden /> Cite <span className="muted">{at.query ? `matching “${at.query}”` : 'a reference'}</span>
      </div>
      {items.length === 0 && <div className="pop-empty">No reference matches. Paste its BibTeX in References.</div>}
      {items.map((e, i) => {
        const b = source.get(e.key) ?? '';
        return (
          <div
            key={e.key}
            role="option"
            aria-selected={i === index}
            className={i === index ? 'pop-item look-cite-item on' : 'pop-item look-cite-item'}
            onMouseDown={(ev) => ev.preventDefault()}
            onMouseEnter={() => setPicked(i)}
            onClick={() => cite(e.key)}
          >
            <span className="look-ref-top">
              <span className="look-ref-who">
                {surnames(fieldOf(b, 'author'))}, {fieldOf(b, 'year')}
              </span>
              <code>{e.key}</code>
            </span>
            <span className="look-ref-title">{clean(fieldOf(b, 'title'))}</span>
          </div>
        );
      })}
      <div className="look-cite-foot">
        <kbd>↩</kbd> cites it · <kbd>esc</kbd> closes · writes <code>\cite{'{'}key{'}'}</code>
      </div>
    </div>
  );
}

// ---- Three panes: the selected block's fields -------------------------------------------

export function LookInspector({ editor, latex }: { editor: Editor; latex: string }) {
  const kind = lookKind(latex);
  const round = useRound();
  if (!kind || !round) return null;
  const parts = figureParts(latex);
  const labels = numbersKey.getState(editor.state)?.numbers.labels ?? new Map<string, string>();
  const icon: Record<string, ReactNode> = {
    Histogram: <ChartColumn size={16} aria-hidden />,
    Figure: <Image size={16} aria-hidden />,
    'Bloch sphere': <Orbit size={16} aria-hidden />,
    References: <BookMarked size={16} aria-hidden />,
  };
  const head = (
    <div className="insp-h">
      {icon[kind]}
      <span className="pane-title" data-kind={kind}>
        {kind}
      </span>
      {parts.label && <span className="muted">Figure {labels.get(parts.label)}</span>}
    </div>
  );
  if (kind === 'Histogram') {
    const stale = !sameCircuit(circuitQasm(editor, 'fig:grover-3q'), round.data.qasm);
    const counts = countsOf(latex);
    const total = counts.reduce((s, [, n]) => s + n, 0);
    const marked = `% begin histogram ${parts.label} from fig:grover-3q shots=${round.data.shots} seed=${round.data.seed}\n${latex}\n% end histogram ${parts.label}`;
    return (
      <section className="inspector" aria-label="Selected block">
        {head}
        <div className="insp-actions">
          <button type="button" tabIndex={0} className="text-btn primary" onMouseDown={(e) => e.preventDefault()}>
            {stale ? <RefreshCw size={14} aria-hidden /> : <Play size={14} aria-hidden />} Run again
          </button>
          <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()}>
            <Copy size={14} aria-hidden /> Copy as pgfplots
          </button>
          <button type="button" tabIndex={0} className="text-btn" onMouseDown={(e) => e.preventDefault()}>
            <FileDown size={14} aria-hidden /> Save as .tex figure
          </button>
        </div>
        {stale && (
          <div className="look-stale in-pane" role="status">
            <TriangleAlert size={15} aria-hidden /> Figure {labels.get('fig:grover-3q')} changed after this run, so these counts are out of date.
          </div>
        )}
        <div className="field-row">
          <Select label="Counts of" value={`Figure ${labels.get('fig:grover-3q')}, circuit`} />
          <Field label="Shots" value={String(round.data.shots)} />
          <Field label="Seed" value={String(round.data.seed)} />
        </div>
        <div className="field">
          <span>Counts, simulated (outcomes read q₂q₁q₀)</span>
          <table className="look-counts">
            <tbody>
              {counts.map(([o, n]) => (
                <tr key={o}>
                  <td>
                    <code>{o}</code>
                  </td>
                  <td className="n">{n}</td>
                  <td className="n muted">{((n / total) * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Field label="Caption, as LaTeX" value={parts.caption} mono />
        <div className="field-row">
          <Field label="Label" value={parts.label} />
          <Select label="Placement" value={placementWords(parts.placement)} />
        </div>
        <div className="field">
          <span>LaTeX it writes</span>
          <CodeBox source={marked} label="LaTeX the block writes" />
        </div>
      </section>
    );
  }
  if (kind === 'References') {
    const { entries } = entriesOf(latex, round.bib);
    return (
      <section className="inspector" aria-label="Selected block">
        {head}
        <p className="muted">{entries.length} references. Edit them in References.</p>
        <div className="field">
          <span>LaTeX it writes</span>
          <CodeBox source={latex} label="LaTeX the block writes" />
        </div>
      </section>
    );
  }
  return (
    <section className="inspector" aria-label="Selected block">
      {head}
      <Field label="Caption, as LaTeX" value={parts.caption} mono />
      <div className="field-row">
        <Field label="Label" value={parts.label} />
        <Select label="Placement" value={placementWords(parts.placement)} />
      </div>
      <Field label="Width" value={`${Math.round(parts.width * 100)}% of the text width`} />
      <div className="field">
        <span>LaTeX it writes</span>
        <CodeBox source={latex} label="LaTeX the block writes" />
      </div>
    </section>
  );
}

// ---- The new buttons in the toolbar, the insert list and the / menu ------------------------

const keep = (e: React.MouseEvent) => e.preventDefault();

// Cite beside Inline math: it goes where the cursor is, as math does. It types
// "[@" for the picker to take over.
export function CiteButton({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  if (!V03) return null;
  return (
    <button
      type="button"
      tabIndex={0}
      className="icon-btn"
      aria-label="Cite"
      title="Cite a reference ([@)"
      disabled={disabled}
      onMouseDown={keep}
      onClick={() => editor.chain().focus().insertContent('[@').run()}
    >
      <Quote size={16} aria-hidden />
    </button>
  );
}

export function InsertButtons() {
  if (!V03) return null;
  return (
    <>
      <button type="button" tabIndex={0} className="text-btn" aria-label="Figure" title="Insert a figure from an image or PDF" onMouseDown={keep}>
        <Image size={15} aria-hidden /> <span className="lbl">Figure</span>
      </button>
      <button type="button" tabIndex={0} className="text-btn" aria-label="Bloch sphere" title="Insert a Bloch sphere" onMouseDown={keep}>
        <Orbit size={15} aria-hidden /> <span className="lbl">Bloch sphere</span>
      </button>
    </>
  );
}

export const LOOK_ITEMS: { kind: string; label: string; icon: ReactNode }[] = V03
  ? [
      { kind: 'figure', label: 'Figure', icon: <Image size={15} /> },
      { kind: 'bloch', label: 'Bloch sphere', icon: <Orbit size={15} /> },
      { kind: 'references', label: 'References', icon: <BookMarked size={15} /> },
    ]
  : [];

export const lookScene = hasScene;
