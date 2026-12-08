// What TeX's log says went wrong (docs/SPEC.md, "Compiling"). The app runs
// TeX with -file-line-error and long log lines (src-tauri/src/compile.rs), so
// an error found while reading a file is one line naming the file and line:
//
//   /…/builds/paper-1f…/paper.tex:23: Undefined control sequence.
//   l.23 An error: \foo
//
// An error found with no file open (the end of the input, say) starts with
// "! " instead, and has no line.

export interface TexError {
  file: string; // as the log names it; '' when it names none
  line: number | null;
  message: string; // TeX's own words: "Undefined control sequence."
  // The first line TeX shows under the message, without its "l.23 " or
  // "<argument> " at the start: what it had read when it stopped. It ends
  // with the command TeX didn't know, for that error ("The \Oracle").
  context?: string;
}

const AT_LINE = /^(.+?\.[A-Za-z0-9]{1,8}):(\d+): (.+)$/;
const NO_FILE = /^! (.+)$/;
export const CONTEXT = /^(?:l\.\d+ |<[^>]+> ?)(.*)$/;

// Lines TeX prints after a real error, which aren't errors of their own.
export const FOLLOW_ON = [/^Emergency stop\.?$/, /^==> Fatal error occurred/];

export function readLog(log: string): TexError[] {
  const lines = log.split(/\r?\n/);
  const found: TexError[] = [];
  lines.forEach((text, i) => {
    let error: TexError | null = null;
    const at = AT_LINE.exec(text);
    const bare = at ? null : NO_FILE.exec(text);
    if (at) error = { file: at[1], line: Number(at[2]), message: at[3].trim() };
    else if (bare && !bare[1].startsWith(' ')) error = { file: '', line: null, message: bare[1].trim() };
    if (!error) return;
    // The line under it shows what TeX had read.
    const under = CONTEXT.exec(lines[i + 1] ?? '');
    if (under && under[1].trim()) error.context = under[1].trimEnd();
    found.push(error);
  });
  // A follow-on line may carry the place its error lacked: a package not
  // found is "! LaTeX Error: File `x.sty' not found.", then
  // "paper.tex:3: Emergency stop.".
  const real: TexError[] = [];
  for (const e of found) {
    if (!FOLLOW_ON.some((re) => re.test(e.message))) real.push(e);
    else {
      const before = real[real.length - 1];
      if (before && before.line === null && e.line !== null) Object.assign(before, { file: e.file, line: e.line });
    }
  }
  const errors = real.length ? real : found;
  // The same error twice (a second pass, a message TeX repeats) is shown once.
  const seen = new Set<string>();
  return errors.filter((e) => {
    const key = `${e.file}\0${e.line}\0${e.message}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// For an undefined command, the command TeX didn't know: the last one in
// the context ("The \Oracle" gives "\Oracle").
export function culprit(e: TexError): string | null {
  if (!/^Undefined control sequence/.test(e.message) || !e.context) return null;
  const m = /(\\(?:[A-Za-z@]+|.))\s*$/.exec(e.context);
  return m ? m[1] : null;
}
