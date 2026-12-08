// What Tectonic says went wrong (v0.4 step 2; docs/SPEC.md, "Compiling"),
// read into the same errors as pdfLaTeX's log gives (log.ts), so they go on
// their blocks the same way.
//
// Tectonic's TeX writes its log in TeX's classic form, without file names:
//
//   ! Undefined control sequence.
//   <argument> \sqrtt
//
// and says on its standard error which file and line each error was on:
//
//   error: errors.tex:23: Undefined control sequence
//
// once for every pass it made. Its log is the last pass's, so the last of
// those lines, in order, are the log's errors, which carry the context.

import { CONTEXT, FOLLOW_ON } from './log.ts';
import type { TexError } from './log.ts';

// The file is named as TeX was asked for it: `\input{part}` gives "part".
const AT_LINE = /^error: (.+?):(\d+): (.+)$/;
const NO_PLACE = /^error: !\s*(.+)$/;

// "! LaTeX Error: File `x.sty' not found.." gives "LaTeX Error: File
// `x.sty' not found."; "Undefined control sequence" gives it its full stop.
function tidy(message: string): string {
  const m = message.trim().replace(/^!\s*/, '').replace(/\.\.$/, '.');
  return /[.!?)]$/.test(m) ? m : `${m}.`;
}

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);

// Every "! " error in the log, in order, with the line under it (log.ts's
// readLog would merge ones that name no file and line, as all of these do).
function logged(log: string): TexError[] {
  const lines = log.split(/\r?\n/);
  const found: TexError[] = [];
  lines.forEach((text, i) => {
    const m = /^! (.+)$/.exec(text);
    if (!m || m[1].startsWith(' ')) return;
    const e: TexError = { file: '', line: null, message: tidy(m[1]) };
    const under = CONTEXT.exec(lines[i + 1] ?? '');
    if (under && under[1].trim()) e.context = under[1].trimEnd();
    found.push(e);
  });
  return found;
}

// `source` is the build copy's path; Tectonic names it by its bare name.
export function readTectonic(log: string, diagnostics: string, source: string): TexError[] {
  const placed: TexError[] = [];
  for (const line of diagnostics.split(/\r?\n/)) {
    const at = AT_LINE.exec(line);
    if (at) {
      const file = at[1] === baseName(source) ? source : /\.[A-Za-z0-9]{1,8}$/.test(at[1]) ? at[1] : `${at[1]}.tex`;
      placed.push({ file, line: Number(at[2]), message: tidy(at[3]) });
      continue;
    }
    const bare = NO_PLACE.exec(line);
    if (bare) placed.push({ file: '', line: null, message: tidy(bare[1]) });
  }
  const inLog = logged(log);
  let errors: TexError[];
  if (inLog.length > 0 && placed.length >= inLog.length) {
    const last = placed.slice(placed.length - inLog.length);
    errors = inLog.map((e, i) => ({ ...e, file: last[i].file, line: last[i].line }));
  } else {
    errors = placed;
  }
  errors = errors.filter((e) => !FOLLOW_ON.some((re) => re.test(e.message)));
  // pdfLaTeX stops at a missing file ("Emergency stop"); Tectonic carries
  // on, and what follows is only what the missing file left undefined.
  const missing = errors.findIndex((e) => /^(?:LaTeX Error: )?File `[^']*' not found/.test(e.message));
  if (missing >= 0) errors = errors.slice(0, missing + 1);
  const seen = new Set<string>();
  return errors.filter((e) => {
    const key = `${e.file}\0${e.line}\0${e.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Why a compile with Tectonic stopped when it couldn't fetch TeX files:
// none at all (no internet on its first run), or the files named.
export function notFetchedLine(files: string[]): string {
  if (files.length === 0)
    return 'QuTeX’s own TeX needs the internet once, to get its TeX files (about 23 MB). Connect to the internet, then press Compile.';
  const names = files.length === 1 ? `the TeX file ${files[0]}` : `the TeX files ${files.join(', ')}`;
  return `QuTeX couldn’t get ${names}. It gets a package from the internet the first time a document uses it. Connect to the internet, then press Compile.`;
}
