// The References panel (docs/SPEC.md, "Citations"; look A of round 1, his
// pick of 2026-12-07): a column on the window's right, as the Document panel
// is, in place of the right pane in Three panes.
//
// For a .bib beside the document (or several, \bibliography{refs,more}):
// Paste BibTeX and Import .bib…, a search by author, title, year or key,
// and each reference with the number the PDF gives it and how often the
// document cites it. Opened, its BibTeX can be edited (with its own undo),
// cited at the cursor, or removed. Every change is written to its .bib at
// once, whatever Autosave says, so the next compile uses it; the document's
// ⌘Z doesn't take it back (his pick of 2026-12-07).
//
// For a thebibliography written in the file: the same list, each item as
// its key and its text in LaTeX, and Add a reference. Those are the
// document's own text, so they are changes to the document, undone with ⌘Z.
//
// A key changed here is changed in the document's cites too, in the same
// change, with a note saying how many (his answer of 2026-12-07).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import { useEditorState } from '@tiptap/react';
import { BookMarked, ClipboardPaste, FileUp, Plus, Quote, Search, X } from 'lucide-react';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { latexLanguage } from '../editor/codemirror.ts';
import { editedEntry, matches, pastedEntries, plainBib, removeEntry, replaceEntry, shown } from '../latex/bib.ts';
import type { BibEntry } from '../latex/bib.ts';
import type { BibItem, ReferencesData } from '../latex/model.ts';
import { addItem, bibFileName, bibNames, changeItem, keyProblem, removeItem } from '../latex/references.ts';
import type { Printing } from '../latex/references.ts';
import { numbersKey } from '../editor/plugins.ts';
import { canCite, changeReferences, citedCounts, citedTimes, insertCite, listedKeys, mapRenamed, referencesAt, renameStep, renamedText } from '../editor/references.ts';
import type { Renamed } from '../editor/references.ts';
import { BibText } from './BibText.tsx';
import type { Bibs } from './useBib.ts';

const WRITE_MS = 400; // typing in an entry's BibTeX: written this long after the last key
const RENAME_NOTE = 'references-rename'; // the rename note's key: each step replaces it

export interface ReferencesPanelProps {
  editor: Editor;
  bib: Bibs;
  sample: boolean; // the document has no folder yet
  newFile: string | null; // the .bib the first reference would make: paper.bib
  // Adds whole entries to a .bib (`into`, one of the block's names; the
  // first by default), making it, and the References block, when there is
  // none; false when nothing was written.
  addEntries(entries: { key: string; text: string }[], from: string | null, into?: string): Promise<boolean>;
  writeBib(text: string, at: string, written?: () => void): Promise<boolean>; // a .bib changed in place; `written` runs before the compile
  importBib(): void; // Import .bib…
  note(text: string, problem?: boolean, key?: string): void;
  onClose(): void;
}

// One row of the list: a reference in a .bib, or an item of the written list.
interface Row {
  // Stays while its key is typed, so the row stays open and its box keeps
  // its focus and undo: the file and where the entry starts in it, or the
  // item's place.
  id: string;
  key: string;
  entry: BibEntry | null;
  file: number; // the entry's file, its index in bib.files
  item: BibItem | null;
  index: number; // the item's place in the list
  who: string;
  year: string;
  title: string;
  text: string; // the written item's text
  first: string | null; // for a key two files have: the file BibTeX takes it from
}

// File names as code, joined: refs.bib and more.bib.
function namesList(names: string[]): ReactNode {
  return names.map((n, i) => (
    <span key={n}>
      {i > 0 && (i === names.length - 1 ? ' and ' : ', ')}
      <code>{n}</code>
    </span>
  ));
}

// ---- An entry's BibTeX, edited in place --------------------------------------------

function EntryBox({ text, label, onText }: { text: string; label: string; onText: (t: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const named = useRef(new Compartment());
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
          named.current.of(EditorView.contentAttributes.of({ 'aria-label': label })),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => {
      view.current = null;
      v.destroy();
    };
    // The box keeps its own text and undo while open; the file follows it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Its name follows a key typed in it.
  useEffect(() => {
    view.current?.dispatch({ effects: named.current.reconfigure(EditorView.contentAttributes.of({ 'aria-label': label })) });
  }, [label]);
  return <div className="codebox refs-bibtex" ref={host} />;
}

// ---- Asking before removing a cited reference ------------------------------------------

// `cited`: how often the document cites it; `listed`: a \nocite names it.
function RemoveButton({ cited, listed, onRemove }: { cited: number; listed: boolean; onRemove: () => void }) {
  const [asking, setAsking] = useState(false);
  if (asking)
    return (
      <span className="refs-ask" role="group" aria-label="Remove a cited reference">
        <span>{citedTimes(cited, listed)}. Remove it anyway?</span>
        <button type="button" tabIndex={0} className="text-btn bordered danger" onClick={onRemove}>
          Remove
        </button>
        <button type="button" tabIndex={0} className="text-btn bordered" autoFocus onClick={() => setAsking(false)}>
          Keep
        </button>
      </span>
    );
  return (
    <button type="button" tabIndex={0} className="text-btn bordered" onClick={() => (cited || listed ? setAsking(true) : onRemove())}>
      Remove
    </button>
  );
}

// ---- Paste BibTeX and Add a reference ------------------------------------------------

// A box to paste into (⌘V): what parses goes in at once; what doesn't stays,
// with the reason, to be fixed and added. With two .bib files or more, a
// pick of the one it goes into.
function PasteBox({
  taken,
  files,
  onAdd,
  onClose,
}: {
  taken: Set<string>;
  files: string[];
  onAdd: (entries: { key: string; text: string }[], into: string | undefined) => Promise<boolean>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [into, setInto] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => area.current?.focus(), []);
  const name = files[into] ?? files[0];
  const file = name ? bibFileName(name) : 'the .bib';
  const add = async (t: string) => {
    const got = pastedEntries(t);
    if ('problem' in got) return setProblem(got.problem);
    const fresh = got.entries.filter((e) => !taken.has(e.key));
    const where = files.length > 1 ? 'the .bib files' : file;
    if (!fresh.length) return setProblem(got.entries.length === 1 ? `${got.entries[0].key} is already in ${where}.` : `They are all in ${where} already.`);
    setProblem(null);
    if (await onAdd(fresh, files.length > 1 ? files[into] : undefined)) onClose();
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
      {files.length > 1 && (
        <label className="field dp-field refs-into">
          <span>Into</span>
          <select tabIndex={0} value={into} onChange={(e) => setInto(Number(e.target.value))}>
            {files.map((f, i) => (
              <option key={f} value={i}>
                {bibFileName(f)}
              </option>
            ))}
          </select>
        </label>
      )}
      {problem ? (
        <em className="dp-problem">{problem}</em>
      ) : (
        <em className="dp-hint">From Google Scholar, arXiv or a publisher’s page. It goes into {file} as it is.</em>
      )}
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

// A written item's key and text, each change a change to the document; a
// new key is changed in the document's cites in the same change.
function ItemFields({
  editor,
  item,
  index,
  items,
  nl,
  renamed,
  onRenamed,
}: {
  editor: Editor;
  item: BibItem;
  index: number;
  items: BibItem[];
  nl: string;
  renamed: () => Renamed | null;
  onRenamed: (r: Renamed | null) => void;
}) {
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
            if (keyProblem(next, taken) || next === item.key) return;
            onRenamed(changeReferences(editor.view, { items: changeItem(items, index, { key: next }) }, { from: item.key, to: next, last: renamed() }));
          }}
        />
        {problem ? <em className="dp-problem">{problem}</em> : <em className="dp-hint">The document’s cites follow a new key.</em>}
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
        listed: [...listedKeys(e.state.doc)],
      };
    },
    equalityFn: (a, b) => !!b && a.printing === b.printing && JSON.stringify([a.data, a.counts, a.listed]) === JSON.stringify([b.data, b.counts, b.listed]),
  });
  const data: ReferencesData | null = got.data;
  const printing: Printing | null = got.printing;
  const counts = useMemo(() => new Map(got.counts), [got.counts]);
  const listed = useMemo(() => new Set(got.listed), [got.listed]);
  const list = data?.form === 'list';
  const nl = data?.head.includes('\r\n') ? '\r\n' : '\n';
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [entryProblem, setEntryProblem] = useState<string | null>(null);
  const names = data?.form === 'bib' ? bibNames(data.name) : [];
  const files = bib.files.map((f) => f.name);
  const file = files[0] ?? (names[0] ? bibFileName(names[0]) : null);

  // The newest .bib files, for a write that comes a moment after typing.
  const bibNow = useRef(bib);
  useLayoutEffect(() => {
    bibNow.current = bib;
  });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The cites renamed so far while one row's key is typed, followed through
  // the document's changes; a fresh start once a row is opened or closed.
  const renamed = useRef<Renamed | null>(null);
  useEffect(() => {
    const follow = ({ transaction }: { transaction: Transaction }) => {
      if (renamed.current && transaction.docChanged) renamed.current = mapRenamed(renamed.current, transaction);
    };
    editor.on('transaction', follow);
    return () => {
      editor.off('transaction', follow);
    };
  }, [editor]);
  const tellRenamed = (r: Renamed | null) => {
    renamed.current = r;
    if (r?.at.length) note(renamedText(r), false, RENAME_NOTE);
  };
  // A row whose key is being typed keeps its place by the key it started
  // as, which the last compile's list still has: moved, it would lose the keys.
  const [startedAs, setStartedAs] = useState<{ id: string; key: string } | null>(null);

  // The rows, in the order the PDF lists them, then the rest in file order.
  const rows: Row[] = useMemo(() => {
    if (list && data)
      return data.items.map((it, index) => ({ id: `item:${index}`, key: it.key, entry: null, file: -1, item: it, index, who: '', year: '', title: plainBib(it.text), text: it.text, first: null }));
    const order = new Map((printing?.entries ?? []).map((e, i) => [e.key, i]));
    const firstFile = new Map<string, number>();
    for (const { entry, file: f } of bib.entries) if (!firstFile.has(entry.key)) firstFile.set(entry.key, f);
    const place = (e: { entry: BibEntry; file: number; i: number }) =>
      order.get(e.entry.key) ?? (startedAs?.id === `${e.file}:${e.entry.from}` ? order.get(startedAs.key) : undefined) ?? order.size + e.i;
    return bib.entries
      .map((e, i) => ({ ...e, i }))
      .sort((a, b) => place(a) - place(b))
      .map(({ entry, file: f }) => {
        const first = firstFile.get(entry.key)!;
        return {
          ...shown(entry),
          id: `${f}:${entry.from}`,
          entry,
          file: f,
          item: null,
          index: -1,
          text: '',
          first: first === f ? null : (bib.files[first]?.name ?? null),
        };
      });
  }, [list, data, bib.entries, bib.files, printing, startedAs]);
  const found = rows.filter((r) => matches({ key: r.key, who: r.who, year: r.year, title: r.title }, query));
  const numberOf = (key: string): string | null => printing?.labels.get(key) ?? null;

  // An entry's BibTeX typed: written once it reads as one entry; a new key
  // renames the document's cites of the old one.
  const typed = (id: string, fileAt: number, key: string, text: string) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const now = bibNow.current;
      const f = now.files[fileAt];
      const entry = f?.entries.find((e) => e.key === key);
      if (!f || !entry || f.text === null) return;
      const got = editedEntry(text);
      if ('problem' in got) return setEntryProblem(got.problem);
      const other = got.key !== key ? now.files.find((g) => g.entries.some((e) => e.key === got.key)) : undefined;
      if (other) return setEntryProblem(`${got.key} is already a key in ${other.name}.`);
      setEntryProblem(null);
      // The cites are renamed once the file is written, before the compile.
      const rename = () => {
        if (got.key === key || editor.isDestroyed) return;
        const tr = editor.state.tr;
        const r = renameStep(tr, key, got.key, renamed.current);
        if (tr.docChanged) editor.view.dispatch(tr);
        tellRenamed(r);
        setStartedAs({ id, key: r.from });
      };
      void props.writeBib(replaceEntry(f.text, entry, text.trim()), f.path, rename);
    }, WRITE_MS);
  };

  const cite = (key: string) => {
    if (!canCite(editor.state)) return note('Put the cursor in the text first, where the citation goes.');
    // A new cite of this key: the next rename takes it along.
    renamed.current = null;
    insertCite(editor.view, key);
  };
  const remove = (row: Row) => {
    if (row.item && data) changeReferences(editor.view, { items: removeItem(data.items, row.index) });
    else if (row.entry) {
      const f = bib.files[row.file];
      if (!f || f.text === null) return;
      clearTimeout(timer.current);
      void props.writeBib(removeEntry(f.text, row.entry), f.path).then((ok) => ok && note(`Removed ${row.key} from ${f.name}`));
    }
    setOpen(null);
  };

  const where = (() => {
    const n = (k: number) => (k === 0 ? 'no references yet' : k === 1 ? '1 reference' : `${k} references`);
    if (list && data) return <>Written in this file as a thebibliography: {n(data.items.length)}, numbered in order.</>;
    if (props.sample) return <>Its references go in a .bib file beside the document, so adding the first one asks where to save it.</>;
    if (!data) return props.newFile ? <>Adding a reference puts it in <code>{props.newFile}</code> beside the document, and a References block at the end.</> : null;
    const missing = bib.files.filter((f) => f.read && f.text === null).map((f) => f.name);
    if (bib.files.length === 1 && missing.length === 1) return <><code>{file}</code> isn’t beside the document yet: adding a reference makes it.</>;
    return (
      <>
        From {namesList(files.length ? files : names.map(bibFileName))} beside the document: {n(bib.entries.length)}
        {data.style && bib.entries.length ? <>, printed in BibTeX’s {data.style} style.</> : '.'}
        {missing.length > 0 && (
          <>
            {' '}
            <code>{missing[0]}</code> isn’t there, so BibTeX stops.
          </>
        )}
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
            <PasteBox
              taken={new Set(bib.entries.map((e) => e.entry.key))}
              files={names.length ? names : file ? [file] : []}
              onAdd={(entries, into) => props.addEntries(entries, null, into)}
              onClose={() => setAdding(false)}
            />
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
            const isOpen = open === r.id;
            const n = numberOf(r.key);
            const cited = counts.get(r.key) ?? 0;
            const named = listed.has(r.key);
            return (
              <li key={r.id} className={isOpen ? 'open' : undefined}>
                <button
                  type="button"
                  tabIndex={0}
                  aria-expanded={isOpen}
                  onClick={() => {
                    setEntryProblem(null);
                    renamed.current = null;
                    setOpen(isOpen ? null : r.id);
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
                    <code>{r.key}</code>
                    {files.length > 1 && r.entry && <> · {files[r.file]}</>} · {citedTimes(cited, named || listed.has('*'))}
                  </span>
                  {r.first && <span className="refs-key dp-problem">{r.first} has this key too, and BibTeX takes it from there.</span>}
                </button>
                {isOpen && (
                  <div className="refs-open">
                    {r.entry && bib.files[r.file]?.text != null && (
                      <>
                        <EntryBox
                          key={r.id}
                          text={bib.files[r.file].text!.slice(r.entry.from, r.entry.to)}
                          label={`BibTeX for ${r.key}`}
                          onText={(t) => typed(r.id, r.file, r.key, t)}
                        />
                        {entryProblem && <em className="dp-problem">Not saved: {entryProblem}</em>}
                      </>
                    )}
                    {r.item && data && (
                      <ItemFields
                        key={r.id}
                        editor={editor}
                        item={r.item}
                        index={r.index}
                        items={data.items}
                        nl={nl}
                        renamed={() => renamed.current}
                        onRenamed={tellRenamed}
                      />
                    )}
                    <div className="insp-actions">
                      <button type="button" tabIndex={0} className="text-btn bordered" title="Put \cite at the cursor in the text" onClick={() => cite(r.key)}>
                        <Quote size={13} aria-hidden /> Cite here
                      </button>
                      <RemoveButton cited={cited} listed={named} onRemove={() => remove(r)} />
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
