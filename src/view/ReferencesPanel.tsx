// The References panel (docs/SPEC.md, "Citations"; look A of round 1, his
// pick of 2026-12-07): a column on the window's right, as the Document panel
// is, in place of the right pane in Three panes.
//
// For a .bib beside the document: Paste BibTeX and Import .bib…, a search by
// author, title, year or key, and each reference with the number the PDF
// gives it and how often the document cites it. Opened, its BibTeX can be
// edited (with its own undo), cited at the cursor, or removed. Every change
// is written to the .bib at once, whatever Autosave says, so the next
// compile uses it; the document's ⌘Z doesn't take it back (his pick of
// 2026-12-07).
//
// For a thebibliography written in the file: the same list, each item as
// its key and its text in LaTeX, and Add a reference. Those are the
// document's own text, so they are changes to the document, undone with ⌘Z.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import { useEditorState } from '@tiptap/react';
import { BookMarked, ClipboardPaste, FileUp, Plus, Quote, Search, X } from 'lucide-react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { latexLanguage } from '../editor/codemirror.ts';
import { editedEntry, matches, pastedEntries, plainBib, removeEntry, replaceEntry, shown } from '../latex/bib.ts';
import type { BibEntry } from '../latex/bib.ts';
import type { BibItem, ReferencesData } from '../latex/model.ts';
import { addItem, bibFileName, changeItem, keyProblem, removeItem } from '../latex/references.ts';
import type { Printing } from '../latex/references.ts';
import { numbersKey } from '../editor/plugins.ts';
import { canCite, changeReferences, citedCounts, citedTimes, insertCite, referencesAt } from '../editor/references.ts';
import { BibText } from './BibText.tsx';
import type { BibFile } from './useBib.ts';

const WRITE_MS = 400; // typing in an entry's BibTeX: written this long after the last key

export interface ReferencesPanelProps {
  editor: Editor;
  bib: BibFile;
  sample: boolean; // the document has no folder yet
  newFile: string | null; // the .bib the first reference would make: paper.bib
  // Adds whole entries to the .bib (making it, and the References block,
  // when there is none); false when nothing was written.
  addEntries(entries: { key: string; text: string }[], from: string | null): Promise<boolean>;
  writeBib(text: string): Promise<boolean>; // the .bib changed in place
  importBib(): void; // Import .bib…
  note(text: string, problem?: boolean): void;
  onClose(): void;
}

// One row of the list: a reference in the .bib, or an item of the written list.
interface Row {
  key: string;
  entry: BibEntry | null;
  item: BibItem | null;
  index: number; // the item's place in the list
  who: string;
  year: string;
  title: string;
  text: string; // the written item's text
}

// ---- An entry's BibTeX, edited in place --------------------------------------------

function EntryBox({ text, label, onText }: { text: string; label: string; onText: (t: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const changed = useRef(onText);
  useLayoutEffect(() => {
    changed.current = onText;
  });
  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          ...latexLanguage,
          EditorView.contentAttributes.of({ 'aria-label': label }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    return () => v.destroy();
    // The box keeps its own text and undo while open; the file follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <div className="codebox refs-bibtex" ref={host} />;
}

// ---- Asking before removing a cited reference ------------------------------------------

function RemoveButton({ cited, onRemove }: { cited: number; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  if (asking)
    return (
      <span className="refs-ask" role="group" aria-label="Remove a cited reference">
        <span>{citedTimes(cited)}. Remove it anyway?</span>
        <button type="button" tabIndex={0} className="text-btn bordered danger" onClick={onRemove}>
          Remove
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" autoFocus onClick={() => setAsking(false)}>
          Keep
        </button>
      </span>
    );
  return (
    <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => (cited ? setAsking(true) : onRemove())}>
      Remove
    </button>
  );
}

// ---- Paste BibTeX and Add a reference ------------------------------------------------

// A box to paste into (⌘V): what parses goes in at once; what doesn't stays,
// with the reason, to be fixed and added.
function PasteBox({ taken, file, onAdd, onClose }: { taken: Set<string>; file: string; onAdd: (entries: { key: string; text: string }[]) => Promise<boolean>; onClose: () => void }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => area.current?.focus(), []);
  const add = async (t: string) => {
    const got = pastedEntries(t);
    if ('problem' in got) return setProblem(got.problem);
    const fresh = got.entries.filter((e) => !taken.has(e.key));
    if (!fresh.length) return setProblem(got.entries.length === 1 ? `${got.entries[0].key} is already in ${file}.` : `They are all in ${file} already.`);
    setProblem(null);
    if (await onAdd(fresh)) onClose();
  };
  return (
    <div className="refs-form" role="group" aria-label="Paste BibTeX">
      <textarea
        ref={area}
        tabIndex={0}
        className="mono"
        rows={6}
        placeholder={'Paste BibTeX here (⌘V): @article{key, …}'}
        aria-label="BibTeX to add"
        aria-invalid={problem !== null}
        spellCheck={false}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setProblem(null);
        }}
        onPaste={(e) => {
          const pasted = e.clipboardData.getData('text/plain');
          if (!pasted || text.trim()) return;
          e.preventDefault();
          setText(pasted);
          void add(pasted);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.metaKey) {
            e.preventDefault();
            void add(text);
          }
        }}
      />
      {problem ? <em className="dp-problem">{problem}</em> : <em className="dp-hint">From Google Scholar, arXiv or a publisher’s page. It goes into {file} as it is.</em>}
      <div className="insp-actions">
        <button type="button" tabIndex={0} className="text-btn bordered" disabled={!text.trim()} onClick={() => void add(text)}>
          Add
        </button>
        <button type="button" tabIndex={0} className="text-btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function AddItemBox({ taken, onAdd, onClose }: { taken: string[]; onAdd: (key: string, text: string) => void; onClose: () => void }) {
  const [key, setKey] = useState('');
  const [text, setText] = useState('');
  const [tried, setTried] = useState(false);
  const problem = keyProblem(key, taken);
  return (
    <div className="refs-form" role="group" aria-label="Add a reference">
      <label className="field dp-field">
        <span>Key</span>
        <input
          type="text"
          tabIndex={0}
          className="mono"
          autoFocus
          spellCheck={false}
          value={key}
          aria-invalid={tried && problem !== null}
          onChange={(e) => setKey(e.target.value)}
        />
        {tried && problem ? <em className="dp-problem">{problem}</em> : <em className="dp-hint">The name \cite uses for it.</em>}
      </label>
      <label className="field dp-field">
        <span>Text, as LaTeX</span>
        <textarea tabIndex={0} className="mono" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="insp-actions">
        <button
          type="button"
          tabIndex={0}
          className="text-btn bordered"
          onClick={() => {
            setTried(true);
            if (problem === null) {
              onAdd(key.trim(), text);
              onClose();
            }
          }}
        >
          Add
        </button>
        <button type="button" tabIndex={0} className="text-btn" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// A written item's key and text, each change a change to the document.
function ItemFields({ editor, item, index, items, nl }: { editor: Editor; item: BibItem; index: number; items: BibItem[]; nl: string }) {
  const [key, setKey] = useState(item.key);
  const taken = items.filter((_, i) => i !== index).map((it) => it.key);
  const problem = key === item.key ? null : keyProblem(key, taken);
  return (
    <>
      <label className="field dp-field">
        <span>Key</span>
        <input
          type="text"
          tabIndex={0}
          className="mono"
          spellCheck={false}
          value={key}
          aria-invalid={problem !== null}
          onChange={(e) => {
            const next = e.target.value;
            setKey(next);
            if (!keyProblem(next, taken)) changeReferences(editor.view, { items: changeItem(items, index, { key: next }) });
          }}
        />
        {problem ? <em className="dp-problem">{problem}</em> : <em className="dp-hint">A new key doesn’t change the \cite commands that use the old one.</em>}
      </label>
      <label className="field dp-field">
        <span>Text, as LaTeX</span>
        <textarea
          tabIndex={0}
          className="mono"
          rows={4}
          spellCheck={false}
          value={item.text}
          onChange={(e) => changeReferences(editor.view, { items: changeItem(items, index, { text: e.target.value.replace(/\r?\n/g, nl) }) })}
        />
      </label>
    </>
  );
}

// ---- The panel ------------------------------------------------------------------

export function ReferencesPanel(props: ReferencesPanelProps) {
  const { editor, bib, note, onClose } = props;
  const got = useEditorState({
    editor,
    selector: ({ editor: e }) => {
      const at = referencesAt(e.state);
      return {
        data: at?.data ?? null,
        printing: numbersKey.getState(e.state)?.printing ?? null,
        counts: [...citedCounts(e.state.doc)],
      };
    },
    equalityFn: (a, b) => !!b && a.printing === b.printing && JSON.stringify([a.data, a.counts]) === JSON.stringify([b.data, b.counts]),
  });
  const data: ReferencesData | null = got.data;
  const printing: Printing | null = got.printing;
  const counts = useMemo(() => new Map(got.counts), [got.counts]);
  const list = data?.form === 'list';
  const nl = data?.head.includes('\r\n') ? '\r\n' : '\n';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [entryProblem, setEntryProblem] = useState<string | null>(null);
  const file = data?.form === 'bib' ? bibFileName(data.name) : bib.path ? bibFileName(bib.path) : null;

  // The newest .bib, for a write that comes a moment after typing.
  const bibNow = useRef(bib);
  useLayoutEffect(() => {
    bibNow.current = bib;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const openNow = useRef(open);
  useLayoutEffect(() => {
    openNow.current = open;
  });

  // The rows, in the order the PDF lists them, then the rest in file order.
  const rows: Row[] = useMemo(() => {
    if (list && data) return data.items.map((it, index) => ({ key: it.key, entry: null, item: it, index, who: '', year: '', title: plainBib(it.text), text: it.text }));
    const order = new Map((printing?.entries ?? []).map((e, i) => [e.key, i]));
    return bib.entries
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (order.get(a.e.key) ?? order.size + a.i) - (order.get(b.e.key) ?? order.size + b.i))
      .map(({ e }) => ({ ...shown(e), entry: e, item: null, index: -1, text: '' }));
  }, [list, data, bib.entries, printing]);
  const found = rows.filter((r) => matches({ key: r.key, who: r.who, year: r.year, title: r.title }, query));
  const numberOf = (key: string): string | null => printing?.labels.get(key) ?? null;

  // An entry's BibTeX typed: written once it reads as one entry.
  const typed = (key: string, text: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const now = bibNow.current;
      const entry = now.entries.find((e) => e.key === key);
      if (!entry || now.text === null) return;
      const got = editedEntry(text);
      if ('problem' in got) return setEntryProblem(got.problem);
      if (got.key !== key && now.entries.some((e) => e.key === got.key)) return setEntryProblem(`${got.key} is already a key in ${file}.`);
      setEntryProblem(null);
      void props.writeBib(replaceEntry(now.text, entry, text.trim())).then((ok) => {
        if (ok && got.key !== key && openNow.current === key) setOpen(got.key);
      });
    }, WRITE_MS);
  };

  const cite = (key: string) => {
    if (!canCite(editor.state)) return note('Put the cursor in the text first, where the citation goes.');
    insertCite(editor.view, key);
  };
  const remove = (row: Row) => {
    if (row.item && data) changeReferences(editor.view, { items: removeItem(data.items, row.index) });
    else if (row.entry && bib.text !== null) {
      clearTimeout(timer.current);
      void props.writeBib(removeEntry(bib.text, row.entry)).then((ok) => ok && note(`Removed ${row.key} from ${file}`));
    }
    setOpen(null);
  };

  const where = (() => {
    const n = (k: number) => (k === 0 ? 'no references yet' : k === 1 ? '1 reference' : `${k} references`);
    if (list && data) return <>Written in this file as a thebibliography: {n(data.items.length)}, numbered in order.</>;
    if (props.sample) return <>Its references go in a .bib file beside the document, so adding the first one asks where to save it.</>;
    if (!data) return props.newFile ? <>Adding a reference puts it in <code>{props.newFile}</code> beside the document, and a References block at the end.</> : null;
    if (bib.read && bib.text === null) return <><code>{file}</code> isn’t beside the document yet: adding a reference makes it.</>;
    return (
      <>
        From <code>{file}</code> beside the document: {n(bib.entries.length)}
        {data.style && bib.entries.length ? <>, printed in BibTeX’s {data.style} style.</> : '.'}
      </>
    );
  })();

  return (
    <aside
      className="doc-panel refs-panel"
      aria-label="References"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="dp-head">
        <BookMarked size={16} aria-hidden className="refs-icon" />
        <span className="pane-title" data-kind="References">
          References
        </span>
        <div className="spacer" />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="dp-body">
        {where && <p className="muted refs-where">{where}</p>}
        {!adding && (
          <div className="insp-actions">
            {list ? (
              <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => setAdding(true)}>
                <Plus size={14} aria-hidden /> Add a reference
              </button>
            ) : (
              <>
                <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => setAdding(true)}>
                  <ClipboardPaste size={14} aria-hidden /> Paste BibTeX
                </button>
                <button type="button" tabIndex={0} className="text-btn bordered" onClick={props.importBib}>
                  <FileUp size={14} aria-hidden /> Import .bib…
                </button>
              </>
            )}
          </div>
        )}
        {adding &&
          (list && data ? (
            <AddItemBox
              taken={data.items.map((it) => it.key)}
              onAdd={(key, text) => changeReferences(editor.view, { items: addItem(data.items, key, text.trim().replace(/\r?\n/g, nl), nl) })}
              onClose={() => setAdding(false)}
            />
          ) : (
            <PasteBox taken={new Set(bib.entries.map((e) => e.key))} file={file ?? 'the .bib'} onAdd={(entries) => props.addEntries(entries, null)} onClose={() => setAdding(false)} />
          ))}
        {rows.length > 0 && (
          <label className="refs-search">
            <Search size={14} aria-hidden />
            <input type="text" tabIndex={0} placeholder="Find by author, title, year or key" aria-label="Find a reference" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
        )}
        {rows.length === 0 && !adding && (data || !props.sample) && (
          <p className="muted refs-none">{list ? 'No references in the list yet.' : 'No references yet. Paste one’s BibTeX from Google Scholar or a publisher’s page, or import a .bib file.'}</p>
        )}
        {rows.length > 0 && found.length === 0 && <p className="muted refs-none">No reference matches “{query.trim()}”.</p>}
        <ul className="refs-rows">
          {found.map((r) => {
            const isOpen = open === r.key;
            const n = numberOf(r.key);
            const cited = counts.get(r.key) ?? 0;
            return (
              <li key={r.key} className={isOpen ? 'open' : undefined}>
                <button
                  type="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => {
                    setEntryProblem(null);
                    setOpen(isOpen ? null : r.key);
                  }}
                >
                  <span className="refs-top">
                    {r.item ? (
                      <span className="refs-who refs-item-text">
                        <BibText latex={r.text} />
                      </span>
                    ) : (
                      <span className="refs-who">
                        {r.who || r.title}
                        {r.year && `, ${r.year}`}
                      </span>
                    )}
                    {n && <span className="refs-num">[{n}]</span>}
                  </span>
                  {!r.item && r.who && <span className="refs-title">{r.title}</span>}
                  <span className="refs-key">
                    <code>{r.key}</code> · {citedTimes(cited)}
                  </span>
                </button>
                {isOpen && (
                  <div className="refs-open">
                    {r.entry && bib.text !== null && (
                      <>
                        <EntryBox key={r.key} text={bib.text.slice(r.entry.from, r.entry.to)} label={`BibTeX for ${r.key}`} onText={(t) => typed(r.key, t)} />
                        {entryProblem && <em className="dp-problem">Not saved: {entryProblem}</em>}
                      </>
                    )}
                    {r.item && data && <ItemFields key={r.key} editor={editor} item={r.item} index={r.index} items={data.items} nl={nl} />}
                    <div className="insp-actions">
                      <button type="button" tabIndex={0} className="text-btn bordered" title="Put \cite at the cursor in the text" onClick={() => cite(r.key)}>
                        <Quote size={13} aria-hidden /> Cite here
                      </button>
                      <RemoveButton cited={cited} onRemove={() => remove(r)} />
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
