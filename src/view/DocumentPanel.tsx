// The Document panel (docs/SPEC.md, "The preamble"), opened from the file
// name in the toolbar, or with Enter or a double click on the title block.
// \title{} and \date{} show as fields when each sits on one line; the
// authors as a list (name, affiliation, email) when front.ts can read them,
// else \author{} as a field. They are wherever the file sets them: the
// preamble, or the front block after \begin{document} (IEEE's and APS's
// templates). IEEE's and REVTeX's layouts are chosen at the top (his answer
// of 2026-12-07: "you should be able to choose"). The document class and the
// rest of the preamble are a code box, with the lines shown above left out
// of it. Every change goes to the window, which saves and compiles it like
// any other edit; the title block redraws as you type. The code box has its
// own undo (⌘Z while typing in it).
//
// It is a column on the window's right (look B of three, his pick of
// 2026-12-05); in Three panes it takes the right pane's place while open.

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Plus, X } from 'lucide-react';
import { Annotation, EditorState, RangeSetBuilder, StateField } from '@codemirror/state';
import { Decoration, EditorView, keymap } from '@codemirror/view';
import type { DecorationSet } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { latexLanguage } from '../editor/codemirror.ts';
import { changeField, fieldLines, fieldProblem, splitPreamble } from '../latex/preamble.ts';
import type { FieldName } from '../latex/preamble.ts';
import { APS_JOURNALS, JOURNAL_NAMES, asJournal, authorForm, hasEmail, lookOf, readAuthors, setAuthors, setClassOption } from '../latex/front.ts';
import type { Author, AuthorForm, Look } from '../latex/front.ts';
import { lineContentEnd } from '../latex/scan.ts';
import { DocSyncSection, SyncSection } from './SyncSection.tsx';
import type { DocSync } from '../git/docSync.ts';
import type { PlacedError } from '../compile/place.ts';
import { ErrorNote } from './ErrorNote.tsx';
import { LOOK_NOW, gitScene, lookGithubLogin, lookPanelCard, lookSync } from '../looks/git.ts';

const LABELS: Record<FieldName, string> = { title: 'Title', author: 'Author', date: 'Date' };
const HINTS: Partial<Record<FieldName, string>> = {
  date: '\\today prints the day it compiles. Empty prints no date.',
};

// ---- The code box -------------------------------------------------------------

// A change that came from the editor's document (undo, a field), not typed here.
const syncing = Annotation.define<boolean>();

// The authors in `text` as the list shows them, and their form; `classText`
// holds the \documentclass line.
function authorsIn(text: string, classText: string): { authors: Author[]; form: AuthorForm; from: number; to: number } | null {
  const form = authorForm(lookOf(classText).cls, `${classText}\n${text}`);
  const read = readAuthors(text, form);
  return read && { ...read, form };
}

// The lines the panel shows above, as fields or the Authors list: hidden in
// the code box and kept from being changed there.
function shownAbove(text: string): { lineFrom: number; lineTo: number }[] {
  const out: { lineFrom: number; lineTo: number }[] = [];
  const list = authorsIn(text, text);
  if (list) {
    const lineFrom = text.lastIndexOf('\n', list.from - 1) + 1;
    const lineTo = lineContentEnd(text, list.to);
    if (text.slice(lineFrom, list.from).trim() === '' && text.slice(list.to, lineTo).trim() === '') out.push({ lineFrom, lineTo });
  }
  for (const f of fieldLines(text)) if (!(list && f.name === 'author')) out.push(f);
  return out.sort((x, y) => x.lineFrom - y.lineFrom);
}
function hide(text: string): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const f of shownAbove(text)) b.add(f.lineFrom, f.lineTo, Decoration.replace({ block: true }));
  return b.finish();
}
const fieldLinesHidden = StateField.define<DecorationSet>({
  create: (state) => hide(state.doc.toString()),
  update: (deco, tr) => (tr.docChanged ? hide(tr.state.doc.toString()) : deco),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});
const keepFieldLines = EditorState.changeFilter.of((tr) => {
  const ranges: number[] = [];
  tr.startState.field(fieldLinesHidden).between(0, tr.startState.doc.length, (from, to) => void ranges.push(from, to));
  return ranges.length ? ranges : true;
});

// The smallest change that turns `a` into `b`, so the cursor stays put.
function diff(a: string, b: string) {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { from: s, to: a.length - e, insert: b.slice(s, b.length - e) };
}

function PreambleCode({ preamble, onChange, focus, goLine }: { preamble: string; onChange: (p: string) => void; focus: boolean; goLine?: { line: number } }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  // The text after the code box's part, kept while the panel is open, so a
  // blank line typed at the end stays.
  const tail = useRef(splitPreamble(preamble).tail);
  const changed = useRef(onChange);
  useLayoutEffect(() => {
    changed.current = onChange;
  });

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: splitPreamble(preamble).code,
        extensions: [
          history(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          ...latexLanguage,
          fieldLinesHidden,
          keepFieldLines,
          EditorView.contentAttributes.of({ 'aria-label': 'Preamble, as LaTeX' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(syncing))) changed.current(u.state.doc.toString() + tail.current);
          }),
        ],
      }),
    });
    view.current = v;
    if (focus) v.focus();
    return () => v.destroy();
    // The view lives as long as the panel; later text arrives below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // An error picked in the toolbar's list: its line, selected.
  useEffect(() => {
    const v = view.current;
    if (!v || !goLine) return;
    const { from, to } = v.state.doc.line(Math.min(goLine.line, v.state.doc.lines));
    v.focus();
    v.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) });
    host.current!.scrollIntoView({ block: 'nearest' });
  }, [goLine]);

  // The preamble changed elsewhere (a field, undo): show it.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const now = v.state.doc.toString();
    if (now + tail.current === preamble) return;
    let code: string;
    if (preamble.endsWith(tail.current)) code = preamble.slice(0, preamble.length - tail.current.length);
    else ({ code, tail: tail.current } = splitPreamble(preamble));
    v.dispatch({ changes: diff(now, code), filter: false, annotations: syncing.of(true) });
  }, [preamble]);

  return <div className="codebox dp-code" ref={host} />;
}

// ---- Fields -----------------------------------------------------------------

// `text` is where the field sits: the preamble, or the front block's LaTeX.
function Field({ name, value, text, onChange, inputRef }: { name: FieldName; value: string; text: string; onChange: (t: string) => void; inputRef?: RefObject<HTMLInputElement | null> }) {
  // Text that can't go into the file yet stays here until it can.
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? value;
  const tried = draft === null ? null : changeField(text, name, draft);
  const problem = tried && 'problem' in tried ? tried.problem : null;
  return (
    <label className="field dp-field">
      <span>{LABELS[name]}</span>
      <input
        ref={inputRef}
        type="text"
        tabIndex={0}
        aria-label={LABELS[name]}
        spellCheck={name === 'title'}
        value={shown}
        aria-invalid={problem !== null}
        onChange={(e) => {
          const v = e.target.value;
          const next = changeField(text, name, v);
          if ('preamble' in next) {
            setDraft(null);
            onChange(next.preamble);
          } else setDraft(v);
        }}
      />
      {problem ? <em className="dp-problem">{problem}</em> : HINTS[name] && <em className="dp-hint">{HINTS[name]}</em>}
    </label>
  );
}

// ---- Authors ----------------------------------------------------------------

// One author as typed: the affiliation box holds one affiliation, or one
// line of IEEE's address, per line.
interface Row {
  name: string;
  aff: string;
  email: string;
}
const toRows = (authors: Author[]): Row[] => authors.map((a) => ({ name: a.name, aff: a.affiliations.join('\n'), email: a.email }));
const toAuthors = (rows: Row[]): Author[] =>
  rows.map((r) => ({
    name: r.name.trim(),
    affiliations: r.aff
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean),
    email: r.email.trim(),
  }));
const EMPTY: Row = { name: '', aff: '', email: '' };

// Why a row can't go into the file yet: the first piece LaTeX would misread.
function rowProblem(r: Row): string | null {
  for (const piece of [r.name, ...r.aff.split('\n'), r.email]) {
    const p = fieldProblem(piece);
    if (p) return p;
  }
  return null;
}

function AuthorFields({
  row,
  index,
  email,
  oneLine,
  focus,
  firstRef,
  onChange,
}: {
  row: Row;
  index: number;
  email: boolean;
  oneLine: boolean; // IEEE's journal form: the affiliation is one footnote
  focus: keyof Row | null; // the field to start in, when it was just opened
  firstRef?: RefObject<HTMLInputElement | null>;
  onChange: (r: Row, field: keyof Row) => void;
}) {
  const n = index + 1;
  return (
    <>
      <label className="field dp-field">
        <span>Name</span>
        <input ref={firstRef} type="text" tabIndex={0} aria-label={`Author ${n}, name`} autoFocus={focus === 'name'} value={row.name} onChange={(e) => onChange({ ...row, name: e.target.value }, 'name')} />
      </label>
      <label className="field dp-field">
        <span>Affiliation</span>
        {oneLine ? (
          <input type="text" tabIndex={0} aria-label={`Author ${n}, affiliation`} autoFocus={focus === 'aff'} value={row.aff} onChange={(e) => onChange({ ...row, aff: e.target.value }, 'aff')} />
        ) : (
          <textarea
            tabIndex={0}
            rows={Math.max(2, row.aff.split('\n').length)}
            aria-label={`Author ${n}, affiliation`}
            autoFocus={focus === 'aff'}
            value={row.aff}
            onChange={(e) => onChange({ ...row, aff: e.target.value }, 'aff')}
          />
        )}
      </label>
      {email && (
        <label className="field dp-field">
          <span>Email</span>
          <input type="text" tabIndex={0} aria-label={`Author ${n}, email`} spellCheck={false} value={row.email} onChange={(e) => onChange({ ...row, email: e.target.value }, 'email')} />
        </label>
      )}
    </>
  );
}

// The authors as a list, every author open one under the other (look A, his
// pick of 2026-12-08). One author with no affiliation or email is one field
// until Add author, or Affiliation, opens the rest (his pick the same day).
// `apply` writes them to the file, or says why it can't; a row LaTeX would
// misread stays here, marked, until it can.
function AuthorsList({
  authors,
  form,
  apply,
  firstRef,
}: {
  authors: Author[];
  form: AuthorForm;
  apply: (a: Author[], what: string) => string | null; // `what`: the field or action
  firstRef?: RefObject<HTMLInputElement | null>;
}) {
  const key = JSON.stringify(authors);
  // The rows as typed, while they agree with the file (or can't go in yet).
  const [mine, setMine] = useState<{ rows: Row[]; problem: { row: number; text: string } | null } | null>(null);
  const rows = mine && (mine.problem || JSON.stringify(toAuthors(mine.rows)) === key) ? mine.rows : toRows(authors);
  const problem = mine && rows === mine.rows ? mine.problem : null;
  const [focus, setFocus] = useState<{ row: number; field: keyof Row } | null>(null);
  const [full, setFull] = useState(false);
  const compact = !full && rows.length === 1 && !rows[0].aff.trim() && !rows[0].email.trim();

  const change = (next: Row[], at: number, what: string) => {
    const typed = next[at] ? rowProblem(next[at]) : null;
    const text = typed ?? apply(toAuthors(next), what);
    setMine({ rows: next, problem: text === null ? null : { row: at, text } });
  };
  const add = () => {
    const next = [...rows, { ...EMPTY }];
    change(next, next.length - 1, `add ${next.length}`);
    setFull(true);
    setFocus({ row: next.length - 1, field: 'name' });
  };
  // Removed: the list stays open, and the author now in that place (or the
  // last) has the focus, so Esc and Tab go on from there.
  const box = useRef<HTMLDivElement>(null);
  const remove = (i: number) => {
    change(
      rows.filter((_, k) => k !== i),
      Math.max(0, i - 1),
      `remove ${i} of ${rows.length}`,
    );
    setFull(true);
    const n = Math.min(i, rows.length - 2) + 1;
    requestAnimationFrame(() => box.current?.querySelector<HTMLInputElement>(`[aria-label="Author ${n}, name"]`)?.focus());
  };
  const addButton = (
    <button type="button" tabIndex={0} className="text-btn dp-add" onClick={add}>
      <Plus size={14} aria-hidden /> Add author
    </button>
  );

  if (compact)
    return (
      <div className="dp-authors">
        <label className="field dp-field">
          <span>Author</span>
          <input ref={firstRef} type="text" tabIndex={0} aria-label="Author" value={rows[0].name} onChange={(e) => change([{ ...rows[0], name: e.target.value }], 0, 'author 0 name')} />
        </label>
        {problem && <em className="dp-problem">{problem.text}</em>}
        <div className="dp-more">
          {addButton}
          <button
            type="button"
            tabIndex={0}
            className="text-btn"
            onClick={() => {
              setFull(true);
              setFocus({ row: 0, field: 'aff' });
            }}
          >
            {hasEmail(form) ? 'Affiliation and email' : 'Affiliation'}
          </button>
        </div>
      </div>
    );

  return (
    <div className="dp-authors" role="group" aria-labelledby="dp-authors-h" ref={box}>
      <span className="dp-label" id="dp-authors-h">
        Authors
      </span>
      {rows.map((r, i) => (
        <div className="dp-author" key={i}>
          <div className="dp-author-head">
            <span>Author {i + 1}</span>
            {rows.length > 1 && (
              <button type="button" tabIndex={0} className="text-btn dp-remove" aria-label={`Remove author ${i + 1}`} onClick={() => remove(i)}>
                Remove
              </button>
            )}
          </div>
          <AuthorFields
            row={r}
            index={i}
            email={hasEmail(form)}
            oneLine={form === 'ieeejournal'}
            focus={focus?.row === i ? focus.field : null}
            firstRef={i === 0 ? firstRef : undefined}
            onChange={(x, field) =>
              change(
                rows.map((y, k) => (k === i ? x : y)),
                i,
                `author ${i} ${field}`,
              )
            }
          />
          {problem?.row === i && <em className="dp-problem">{problem.text}</em>}
        </div>
      ))}
      {addButton}
      <em className="dp-hint">
        {form === 'authblk'
          ? 'Each line of an affiliation is one affiliation. authblk numbers them when there are several.'
          : form === 'ieeejournal'
            ? 'IEEE’s journal layout prints each author’s affiliation and email as a footnote.'
            : 'Each line of an affiliation prints on a line of its own.'}
      </em>
    </div>
  );
}

// ---- The class's layout -----------------------------------------------------

// IEEE's conference or journal layout; REVTeX's reprint or preprint, and the
// journal. Each is an option of the \documentclass line; `onPick` takes the
// options to drop and the one to put in.
function LayoutFields({ look, onPick }: { look: Look; onPick: (drop: string[], value: string) => void }) {
  const choices =
    look.cls === 'ieee'
      ? { drop: ['conference', 'journal'], now: look.ieee, items: [['conference', 'Conference'], ['journal', 'Journal']] }
      : look.cls === 'revtex'
        ? { drop: ['reprint', 'preprint'], now: look.layout, items: [['reprint', 'Reprint'], ['preprint', 'Preprint']] }
        : null;
  if (!choices) return null;
  const hint =
    look.cls === 'ieee'
      ? look.ieee === 'conference'
        ? 'For a conference paper: two columns, the authors side by side.'
        : 'For a journal paper: two columns, the authors’ names in a line, each affiliation a footnote.'
      : look.layout === 'reprint'
        ? 'Two columns, close to the printed journal.'
        : 'One column, larger type and spacing.';
  return (
    <>
      <div className="field dp-field">
        <span id="dp-layout">Layout</span>
        <span className="seg-pick" role="radiogroup" aria-labelledby="dp-layout">
          {choices.items.map(([value, label]) => (
            <button key={value} type="button" tabIndex={0} role="radio" aria-checked={choices.now === value} onClick={() => choices.now !== value && onPick(choices.drop, value)}>
              {label}
            </button>
          ))}
        </span>
        <em className="dp-hint">{hint}</em>
      </div>
      {/* APS's journals only: another society's journal is left as the
          file names it (an APS option beside `aip` would break the line). */}
      {look.cls === 'revtex' && look.society === 'aps' && (
        <label className="field dp-field">
          <span>Journal</span>
          <select tabIndex={0} value={look.journal} onChange={(e) => onPick([...APS_JOURNALS], e.target.value)}>
            {APS_JOURNALS.map((j) => (
              <option key={j} value={j}>
                {JOURNAL_NAMES[j]}
              </option>
            ))}
          </select>
          {look.journal === 'prl' && <em className="dp-hint">Physical Review Letters numbers no sections.</em>}
        </label>
      )}
    </>
  );
}

// ---- The panel --------------------------------------------------------------

export function DocumentPanel(props: {
  preamble: string | null; // null: the file has none
  onChange: (preamble: string) => void;
  front: string | null; // the front block's LaTeX, when there is one
  // A change to it; `what` names the field or action (each its own undo step).
  onFront: (latex: string, what: string) => void;
  field: FieldName | null; // the field to start in
  onClose: () => void; // Esc or ×, which put the focus back
  // Git sync (v0.5 step 6): the document's, its file name, whether it is
  // saved anywhere, and whether the panel opened for it (a login asked for),
  // when no field takes the keyboard: the card does.
  sync: DocSync;
  name: string;
  saved: boolean;
  toSync?: boolean;
  errors: PlacedError[]; // the last compile's, in the preamble
  goLine?: { line: number }; // one picked in the toolbar's list
}) {
  const { preamble, front, onClose } = props;
  const first = useRef<HTMLInputElement>(null);
  const setPreamble = props.onChange;

  // Where each of the title, the authors and the date sits: the front block
  // when it sets it, else the preamble.
  const sets = (name: string) => front !== null && new RegExp(`\\\\${name}(?![A-Za-z])`).test(front);
  const textOf = (name: FieldName, what: string = name) =>
    sets(name) ? { text: front!, change: (t: string) => props.onFront(t, what) } : { text: preamble ?? '', change: setPreamble };
  const list = preamble === null ? null : authorsIn(textOf('author').text, preamble);
  const fields = (preamble === null ? [] : (['title', 'author', 'date'] as FieldName[]))
    .filter((name) => !(name === 'author' && list))
    .flatMap((name) => {
      const at = textOf(name);
      const f = fieldLines(at.text).find((x) => x.name === name);
      return f ? [{ ...f, ...at }] : [];
    });
  const startAt = props.field === 'author' && list ? 'author' : props.field && fields.some((f) => f.name === props.field) ? props.field : (fields[0]?.name ?? (list ? 'author' : null));
  // The authors written in `to` (by default their form now), or null when
  // they wouldn't read back as they are: IEEE's journal form keeps one
  // affiliation per author, its lines joined.
  const writtenAuthors = (text: string, authors: Author[], to: AuthorForm): string | null => {
    const nl = text.includes('\r\n') ? '\r\n' : '\n';
    const next = list && setAuthors(text, list.form, authors, nl, to);
    const back = next === null ? null : readAuthors(next, to);
    const want = to === 'ieeejournal' ? asJournal(authors) : authors;
    return next !== null && back && JSON.stringify(back.authors) === JSON.stringify(want) ? next : null;
  };
  const applyAuthors = (authors: Author[], what: string): string | null => {
    const at = textOf('author', what);
    const next = list && writtenAuthors(at.text, authors, list.form);
    if (!next) return 'LaTeX would read these authors differently. Check their \\ commands and braces.';
    at.change(next);
    return null;
  };
  // A layout picked. In IEEE the authors follow it: author blocks for a
  // conference, the journal form for a journal (his pick of 2026-12-08).
  const pickLayout = (drop: string[], value: string) => {
    if (preamble === null) return;
    let pre = setClassOption(preamble, drop, value);
    const to: AuthorForm | null = drop.includes('journal') ? (value === 'journal' ? 'ieeejournal' : 'ieee') : null;
    if (list && to && list.form !== to && (list.form === 'ieee' || list.form === 'ieeejournal')) {
      const inFront = sets('author');
      const next = writtenAuthors(inFront ? front! : pre, list.authors, to);
      if (next && inFront) props.onFront(next, 'layout');
      else if (next) pre = next;
    }
    setPreamble(pre);
  };
  const field = (f: (typeof fields)[number]) => (
    <Field key={f.name} name={f.name} value={f.value} text={f.text} inputRef={f.name === startAt ? first : undefined} onChange={f.change} />
  );

  useLayoutEffect(() => {
    if (props.toSync || props.goLine) return;
    first.current?.focus();
    first.current?.select();
    // Where the keyboard starts is settled when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const body: ReactNode =
    preamble === null ? (
      <p className="muted">This file has no preamble: it has no \begin{'{document}'}, as with a part of a document meant for \input.</p>
    ) : (
      <>
        {/* Git sync (v0.5 step 6); round 1's sample states with ?git= (src/looks/git.ts). */}
        {gitScene ? <SyncSection status={lookSync()} now={LOOK_NOW} github={lookGithubLogin()} card={lookPanelCard()} /> : <DocSyncSection sync={props.sync} name={props.name} saved={props.saved} />}
        <LayoutFields look={lookOf(preamble)} onPick={pickLayout} />
        {fields.filter((f) => f.name === 'title').map(field)}
        {list ? (
          <AuthorsList authors={list.authors} form={list.form} apply={applyAuthors} firstRef={startAt === 'author' ? first : undefined} />
        ) : (
          fields.filter((f) => f.name === 'author').map(field)
        )}
        {fields.filter((f) => f.name === 'date').map(field)}
        <div className="field dp-field">
          <span>Preamble</span>
          <PreambleCode preamble={preamble} onChange={setPreamble} focus={startAt === null} goLine={props.goLine} />
          {props.errors.length > 0 && (
            <div className="block-error" role="note">
              <ErrorNote errors={props.errors} />
            </div>
          )}
          <em className="dp-hint">
            {fields.length || list ? 'The document class and packages. What shows above is left out here.' : 'The document class and packages.'} QuTeX adds a
            \usepackage line when a block needs one.
          </em>
        </div>
      </>
    );

  return (
    <div
      className="doc-panel"
      role="dialog"
      aria-label="Document"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <header className="dp-head">
        <span className="pane-title">Document</span>
        <div className="spacer" />
        <button type="button" tabIndex={0} className="icon-btn" aria-label="Close" title="Close (Esc)" onClick={onClose}>
          <X size={16} aria-hidden />
        </button>
      </header>
      <div className="dp-body">{body}</div>
    </div>
  );
}
