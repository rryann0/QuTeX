// A .bib file and BibTeX's .bbl (docs/SPEC.md, "Citations").
//
// The .bib's entries are read with their exact place in the file, so one can
// be changed or taken out and everything else in the file (comments,
// @string lines, other entries, their spacing) stays byte for byte. The
// References panel shows each entry's authors, year and title, read from its
// fields; the search and the cite picker look through them.
//
// The .bbl is what BibTeX wrote for the last compile: a thebibliography with
// the cited entries in the style's order. It gives each key the number (or
// label) the PDF prints, and the text each entry prints as.

export interface BibEntry {
  type: string; // article, book, … in lower case
  key: string;
  from: number; // the entry's text in the file: from its @ …
  to: number; // … to after its closing brace
  fields: Map<string, string>; // lower-case names; values as LaTeX, without their outer braces or quotes
}

// Not entries: they hold no reference.
const NOT_ENTRIES = new Set(['comment', 'string', 'preamble']);

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n' || c === '\r';

// The index after the group that opens at `open` ("{" or "("), or null when
// it doesn't close. Braces nest; inside parentheses only braces count.
function groupEnd(s: string, open: number): number | null {
  const close = s[open] === '(' ? ')' : '}';
  let depth = 0;
  for (let i = open + 1; i < s.length; i++) {
    const c = s[i];
    if (c === '{') depth++;
    else if (c === '}') {
      if (depth === 0) return close === '}' ? i + 1 : null;
      depth--;
    } else if (c === ')' && close === ')' && depth === 0) return i + 1;
  }
  return null;
}

// One field's value: {…}, "…", a number or a @string name, joined by #.
function readValue(s: string, i: number, to: number): { value: string; next: number } | null {
  const parts: string[] = [];
  for (;;) {
    while (i < to && isSpace(s[i])) i++;
    if (s[i] === '{') {
      const end = groupEnd(s, i);
      if (end === null || end > to) return null;
      parts.push(s.slice(i + 1, end - 1));
      i = end;
    } else if (s[i] === '"') {
      let depth = 0;
      let j = i + 1;
      for (; j < to; j++) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}') depth--;
        else if (s[j] === '"' && depth === 0) break;
      }
      if (j >= to) return null;
      parts.push(s.slice(i + 1, j));
      i = j + 1;
    } else {
      const m = /^[^\s,#}){]+/.exec(s.slice(i, to));
      if (!m) return null;
      parts.push(m[0]);
      i += m[0].length;
    }
    while (i < to && isSpace(s[i])) i++;
    if (s[i] !== '#') return { value: parts.join(''), next: i };
    i++;
  }
}

// The entries of a .bib file's text, in order. Text between entries is a
// comment to BibTeX, and an entry that doesn't close ends the reading.
export function readBib(text: string): BibEntry[] {
  const entries: BibEntry[] = [];
  let i = 0;
  while ((i = text.indexOf('@', i)) !== -1) {
    const m = /^@\s*([A-Za-z]+)\s*([{(])/.exec(text.slice(i, i + 40));
    if (!m) {
      i++;
      continue;
    }
    const open = i + m[0].length - 1;
    const end = groupEnd(text, open);
    if (end === null) break;
    const type = m[1].toLowerCase();
    if (!NOT_ENTRIES.has(type)) {
      const body = text.slice(open + 1, end - 1);
      const comma = body.indexOf(',');
      const key = (comma === -1 ? body : body.slice(0, comma)).trim();
      if (key && !/[\s{}]/.test(key)) entries.push({ type, key, from: i, to: end, fields: comma === -1 ? new Map() : readFields(text, open + 2 + comma, end - 1) });
    }
    i = end;
  }
  return entries;
}

function readFields(s: string, from: number, to: number): Map<string, string> {
  const fields = new Map<string, string>();
  let i = from;
  while (i < to) {
    const m = /^[\s,]*([A-Za-z][\w:.+-]*)\s*=/.exec(s.slice(i, to));
    if (!m) break;
    const v = readValue(s, i + m[0].length, to);
    if (!v) break;
    fields.set(m[1].toLowerCase(), v.value);
    i = v.next;
  }
  return fields;
}

// ---- What an entry shows -------------------------------------------------------

const ACCENTS: Record<string, Record<string, string>> = {
  '"': { a: 'ä', o: 'ö', u: 'ü', e: 'ë', i: 'ï', A: 'Ä', O: 'Ö', U: 'Ü' },
  "'": { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', c: 'ć', n: 'ń', s: 'ś', z: 'ź', E: 'É' },
  '`': { a: 'à', e: 'è', i: 'ì', o: 'ò', u: 'ù' },
  '^': { a: 'â', e: 'ê', i: 'î', o: 'ô', u: 'û' },
  '~': { a: 'ã', n: 'ñ', o: 'õ' },
  '=': { a: 'ā', e: 'ē', i: 'ī', o: 'ō', u: 'ū' },
  '.': { z: 'ż', Z: 'Ż', I: 'İ' },
  c: { c: 'ç', s: 'ş', C: 'Ç', S: 'Ş' },
  v: { c: 'č', s: 'š', z: 'ž', r: 'ř', e: 'ě', n: 'ň', C: 'Č', S: 'Š', Z: 'Ž', R: 'Ř' },
  H: { o: 'ő', u: 'ű', O: 'Ő', U: 'Ű' },
  u: { a: 'ă', g: 'ğ', A: 'Ă' },
  k: { a: 'ą', e: 'ę' },
};
const LETTERS: Record<string, string> = { o: 'ø', O: 'Ø', ss: 'ß', ae: 'æ', AE: 'Æ', aa: 'å', AA: 'Å', l: 'ł', L: 'Ł', i: 'ı' };

// A field's LaTeX as plain text, for the panel and the search: accents made
// letters, braces dropped, -- an en dash, ~ a space.
export function plainBib(latex: string): string {
  return latex
    .replace(/\{?\\([`'^"~=.]|[cvHuk](?=[\s{]))\s*\{?([A-Za-z])\}?\}?/g, (_all, accent: string, letter: string) => ACCENTS[accent]?.[letter] ?? letter)
    .replace(/\{?\\(ss|ae|AE|aa|AA|o|O|l|L|i)(?![A-Za-z])\s*\}?/g, (_all, name: string) => LETTERS[name] ?? name)
    .replace(/\\([&%$#_])/g, '$1')
    .replace(/\\(?:emph|textit|textbf|textrm|textsc|mathrm|url|texttt)\s*/g, '')
    .replace(/[{}]/g, '')
    .replace(/---/g, '—')
    .replace(/--/g, '–')
    .replace(/~/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The surnames in an author list ("Lov K. Grover and Michel Boyer"), split
// at " and " outside braces; "Last, First" or "First Last".
export function surnames(authors: string): string[] {
  const names: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < authors.length; i++) {
    const c = authors[i];
    if (c === '{') depth++;
    else if (c === '}') depth--;
    else if (depth === 0 && isSpace(c)) {
      const m = /^\s+and\s+/i.exec(authors.slice(i));
      if (m) {
        names.push(authors.slice(start, i));
        start = i + m[0].length;
        i = start - 1;
      }
    }
  }
  names.push(authors.slice(start));
  return names
    .map((n) => n.trim())
    .filter(Boolean)
    .map((n) => {
      if (n === 'others') return 'others';
      const comma = topLevelComma(n);
      if (comma !== -1) return plainBib(n.slice(0, comma));
      // The last word, a braced group counting as one ({van der Waals}).
      const words = n.match(/\{[^{}]*\}|[^\s{}]+(?:\{[^{}]*\}[^\s{}]*)*/g) ?? [n];
      return plainBib(words[words.length - 1]);
    });
}

function topLevelComma(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') depth--;
    else if (s[i] === ',' && depth === 0) return i;
  }
  return -1;
}

// "Grover", "Nielsen and Chuang", "Bennett and others".
export function whoShort(authors: string): string {
  const names = surnames(authors);
  if (names.length === 0) return '';
  if (names.length > 2 || names[1] === 'others') return `${names[0]} and others`;
  return names.join(' and ');
}

// What the panel and the picker show for an entry.
export interface EntryShown {
  key: string;
  who: string; // "Grover", or the editors, or ''
  year: string;
  title: string;
}

export function shown(e: BibEntry): EntryShown {
  const f = (name: string) => e.fields.get(name) ?? '';
  return { key: e.key, who: whoShort(f('author') || f('editor')), year: plainBib(f('year')), title: plainBib(f('title')) };
}

// Does an entry match what was typed into a search? By author, title, year or key.
export function matches(s: EntryShown, query: string, more = ''): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [s.key, s.who, s.year, s.title, more].some((t) => t.toLowerCase().includes(q));
}

// ---- Changing the file ---------------------------------------------------------

const lineStart = (s: string, i: number) => s.lastIndexOf('\n', i - 1) + 1;

// The file with one entry's text put in place of the entry.
export function replaceEntry(text: string, e: BibEntry, entryText: string): string {
  return text.slice(0, e.from) + entryText + text.slice(e.to);
}

// The file without the entry, and without the line it stood on when nothing
// else was on it, and with no more blank lines than were around it.
export function removeEntry(text: string, e: BibEntry): string {
  let from = e.from;
  let to = e.to;
  const start = lineStart(text, from);
  const alone = /^[ \t]*$/.test(text.slice(start, from)) && /^[ \t]*(\r?\n|$)/.test(text.slice(to));
  if (alone) {
    from = start;
    to += /^[ \t]*(\r?\n)?/.exec(text.slice(to))![0].length;
    // A blank line before and after: one goes with the entry.
    const before = text.slice(0, from);
    const after = text.slice(to);
    if ((before === '' || /(^|\n)[ \t]*\r?\n$/.test(before)) && /^[ \t]*\r?\n/.test(after)) to += /^[ \t]*\r?\n/.exec(after)![0].length;
    // The last entry of the file: the blank line before it goes too.
    else if (after === '' && /\n[ \t]*\r?\n$/.test(before)) from -= /[ \t]*\r?\n$/.exec(before)![0].length;
  }
  return text.slice(0, from) + text.slice(to);
}

// The file with entries added at its end, after a blank line, in the file's
// own line breaks.
export function appendEntries(text: string, entries: string[]): string {
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  const added = entries.map((t) => t.trim().replace(/\r?\n/g, nl)).join(nl + nl) + nl;
  if (!text.trim()) return added;
  const ends = text.endsWith(nl + nl) || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? nl : nl + nl;
  return text + ends + added;
}

// Typed or pasted BibTeX: its entries, each with its own text, or why it
// can't go in.
export function pastedEntries(text: string): { entries: { key: string; text: string }[] } | { problem: string } {
  const found = readBib(text);
  if (!found.length) {
    if (/@\s*[A-Za-z]+\s*[{(]/.test(text)) return { problem: 'Its braces don’t match, so BibTeX couldn’t read it.' };
    return { problem: 'It holds no BibTeX entry: one starts like @article{key, …}.' };
  }
  const keys = new Set<string>();
  for (const e of found) {
    if (keys.has(e.key)) return { problem: `${e.key} is in it twice.` };
    keys.add(e.key);
  }
  return { entries: found.map((e) => ({ key: e.key, text: text.slice(e.from, e.to) })) };
}

// An entry's BibTeX as edited in the panel: one entry, or why it can't be saved.
export function editedEntry(text: string): { key: string } | { problem: string } {
  const got = pastedEntries(text);
  if ('problem' in got) return got;
  if (got.entries.length > 1) return { problem: 'It holds more than one entry. Add the others with Paste BibTeX.' };
  // Anything outside the entry would be lost from view, so it isn't saved.
  const only = readBib(text)[0];
  if (text.slice(0, only.from).trim() || text.slice(only.to).trim()) return { problem: 'Only the entry itself can be here.' };
  return { key: got.entries[0].key };
}

// ---- The .bbl ------------------------------------------------------------------

// One \bibitem of a thebibliography, as BibTeX writes it in the .bbl or as a
// document holds it: its key, the label given in [ ] (alpha style's [Gro96])
// and its text.
export interface Printed {
  key: string;
  label: string | null;
  text: string;
}

// The \bibitems of a thebibliography's text, as written, up to its last
// \end{thebibliography}. One after a % on its line is in a comment. Braces
// aren't counted: a % in a URL would throw the count off.
export function bibitems(text: string): { key: string; label: string | null; at: number; textFrom: number; textTo: number; next: number }[] {
  const last = text.lastIndexOf('\\end{thebibliography}');
  const end = last === -1 ? text.length : last;
  const found: { key: string; label: string | null; at: number; textFrom: number }[] = [];
  for (const m of text.slice(0, end).matchAll(/\\bibitem(?![A-Za-z])\s*(?:\[([^\]]*)\])?\s*\{([^{}]*)\}/g)) {
    const before = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
    if (/(^|[^\\])%/.test(before)) continue;
    found.push({ key: m[2].trim(), label: m[1] ?? null, at: m.index, textFrom: m.index + m[0].length });
  }
  return found.map((f, n) => {
    const next = n + 1 < found.length ? found[n + 1].at : end;
    let textTo = next;
    while (textTo > f.textFrom && isSpace(text[textTo - 1])) textTo--;
    return { ...f, textTo, next };
  });
}

// What BibTeX wrote: the cited entries in print order.
export function readBbl(bbl: string): Printed[] {
  return bibitems(bbl).map((b) => ({ key: b.key, label: b.label, text: bbl.slice(b.textFrom, b.textTo).trim() }));
}

// What each key prints as in a cite: its label, or its number in the list.
// LaTeX steps the number only for a \bibitem without a label.
export function citeLabels(items: { key: string; label: string | null }[]): Map<string, string> {
  const labels = new Map<string, string>();
  let n = 0;
  for (const it of items) {
    const label = it.label ?? String(++n);
    if (!labels.has(it.key)) labels.set(it.key, label);
  }
  return labels;
}

// The keys of a \cite: "a, b" is a and b, as LaTeX takes the spaces off.
export const citeKeys = (key: string): string[] =>
  key
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);

// What a \cite{…} prints: [1, 2], with a key that has no number yet shown as itself.
export function citeText(key: string, labels: Map<string, string> | null): string {
  return `[${citeKeys(key)
    .map((k) => labels?.get(k) ?? k)
    .join(', ')}]`;
}
