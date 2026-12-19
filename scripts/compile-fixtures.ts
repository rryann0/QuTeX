// Compiles, with the installed TeX (latexmk -pdf, pdfLaTeX), every .tex the
// round-trip tests write: each sample file saved unchanged, and saved with
// every block written fresh from its data (and, as the app does for a changed
// circuit or histogram, \usepackage{adjustbox} or pgfplots added when one
// needs it, graphicx for an image or a Bloch sphere). Build files go to a temporary folder,
// with a copy of the fixtures' figures/ for the image figures and their .bib
// files for BibTeX.
//
// Then the numbers: every \label pdfLaTeX wrote in the .aux must have the
// number the app shows for it (src/latex/numbering.ts), and every \bibcite
// the label the app shows in a cite chip (the file's thebibliography, or
// BibTeX's .bbl for a .bib). And what each cite chip shows (src/latex/cites.ts:
// \cite, natbib's \citep, \citet and the rest, their notes) must be in the
// PDF's text, read with macOS's PDFKit, with the text around it, and so must
// each entry of the references list as the app shows it (src/latex/bibtext.ts).
//
// Since v0.4 step 2, each is compiled again with the Tectonic the app ships
// (XeLaTeX; `npm run tectonic` fetches it), its build files in a folder of
// their own, and the same numbers, chips and entries checked against its
// .aux and PDF (decision of 2026-12-05: exported .tex is tested under both).
//
//   node scripts/compile-fixtures.ts          (all of them, both TeXs)
//   node scripts/compile-fixtures.ts natbib   (those whose names hold "natbib")
//   node scripts/compile-fixtures.ts --tex=pdflatex natbib   (one TeX only)

import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Block, Inline, List, TexDocument } from '../src/latex/model.ts';
import { readDocument } from '../src/latex/read.ts';
import { writeDocument } from '../src/latex/write.ts';
import { CIRCUIT_PACKAGES } from '../src/latex/circuit.ts';
import { HISTOGRAM_PACKAGES } from '../src/latex/histogram.ts';
import { IMAGE_PACKAGES } from '../src/latex/image.ts';
import { BLOCH_PACKAGES } from '../src/latex/bloch.ts';
import { addPackages, provides } from '../src/latex/preamble.ts';
import { counting, numbering } from '../src/latex/numbering.ts';
import { refText } from '../src/editor/plugins.ts';
import { printing, styleIn } from '../src/latex/references.ts';
import type { Printing } from '../src/latex/references.ts';
import { citeStyle, citeText, isCite, natbibSetup } from '../src/latex/cites.ts';
import { footnoteShown } from '../src/latex/footnotes.ts';
import { bibPlain } from '../src/latex/bibtext.ts';
import { existsSync, mkdirSync } from 'node:fs';
import { binaryPath as tectonic, devCache, prepareCache } from './tectonic.ts';

// Files that are meant not to compile on their own, and why.
const SKIP: Record<string, string> = {
  'broken.tex': "LaTeX errors on purpose, to test that the reader keeps every byte",
  'errors.tex': 'LaTeX errors on purpose, to test that errors go on their blocks (tests/compile.test.ts)',
  'empty-body.tex': 'an empty body gives no pages, so there is no PDF to make',
};
// Fragments (no \begin{document}) compile through a wrapper that \input's them.
const WRAPPER = '\\documentclass{article}\n\\usepackage{amsmath}\n\\usepackage{braket}\n\\begin{document}\n\\input{%s}\n\\end{document}\n';

const latexmk = '/Library/TeX/texbin/latexmk';
const fixtures = new URL('../tests/fixtures/', import.meta.url);
const work = mkdtempSync(join(tmpdir(), 'qutex-compile-'));
cpSync(new URL('figures/', fixtures), join(work, 'figures'), { recursive: true });
for (const bib of readdirSync(fixtures).filter((f) => f.endsWith('.bib'))) cpSync(new URL(bib, fixtures), join(work, bib));
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const allEdited = (doc: TexDocument): TexDocument => {
  const { preamble } = doc;
  const needs = [
    ...(doc.blocks.some((b) => b.kind === 'circuit') ? CIRCUIT_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'histogram') ? HISTOGRAM_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'image') ? IMAGE_PACKAGES : []),
    ...(doc.blocks.some((b) => b.kind === 'bloch') ? BLOCH_PACKAGES : []),
  ];
  return {
    ...doc,
    preamble: preamble === null ? null : addPackages(preamble, needs.filter((p) => !provides(preamble, p))),
    blocks: doc.blocks.map((b) => ({ ...b, source: undefined, sourceBefore: undefined })),
  };
};

// The labels and cites pdfLaTeX wrote: \newlabel{key}{{number}{page}…}
// and \bibcite{key}{label}, one brace taken off a number like {*}.
function auxNumbers(aux: string): { labels: Map<string, string>; cites: Map<string, string> } {
  const unbrace = (s: string) => (/^\{[^{}]*\}$/.test(s) ? s.slice(1, -1) : s);
  const labels = new Map<string, string>();
  // IEEEtran writes \mbox{I-A}1 and REVTeX I\,A (a thin space) for a section's number.
  const plain = (s: string) => s.replace(/\\mbox\s*\{([^{}]*)\}/g, '$1').replace(/\\,/g, '\u2009');
  for (const m of aux.matchAll(/\\newlabel\{([^{}@]*)\}\{\{((?:[^{}]|\{[^{}]*\})*)\}/g)) labels.set(m[1], plain(unbrace(m[2])));
  const cites = new Map<string, string>();
  // natbib's holds braces three deep and more: {{5}{1997{}}{{Bennett\ \emph
  // {et~al.}}}{{…}}} with REVTeX, so its argument is read to its closing brace.
  for (const m of aux.matchAll(/\\bibcite\{([^{}]*)\}\{/g)) {
    const from = m.index + m[0].length;
    let depth = 1;
    let i = from;
    for (; i < aux.length && depth > 0; i++) {
      if (aux[i] === '{') depth++;
      else if (aux[i] === '}') depth--;
    }
    if (depth === 0) cites.set(m[1], unbrace(aux.slice(from, i - 1)));
  }
  return { labels, cites };
}

// The PDF's text, every page, from macOS's PDFKit.
const PDF_TEXT = "ObjC.import('PDFKit'); function run(argv) { return ObjC.unwrap($.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0])).string); }";
const pdfText = (path: string): string => execFileSync('osascript', ['-l', 'JavaScript', '-e', PDF_TEXT, path], { encoding: 'utf8' });
const LIGATURES: Record<string, string> = { ﬁ: 'fi', ﬂ: 'fl', ﬀ: 'ff', ﬃ: 'ffi', ﬄ: 'ffl' };
// Text without spaces or line breaks, as a PDF's lines break anywhere.
const squash = (s: string) => s.replace(/[ﬁﬂﬀﬃﬄ]/g, (l) => LIGATURES[l]).replace(/\s+/g, '');
// And without the hyphens a line break may have put in a word.
const unhyphenate = (s: string) => s.replace(/-(?=[a-z])/g, '');

// Each line of text a block holds, as inline nodes.
function inlineRuns(doc: TexDocument): Inline[][] {
  const runs: Inline[][] = [];
  const list = (l: List) => {
    for (const it of l.items) {
      runs.push(it.content);
      walk(it.blocks ?? []);
    }
  };
  const walk = (blocks: Block[]) => blocks.forEach((b) => {
    if (b.kind === 'paragraph' || b.kind === 'heading') runs.push(b.content);
    else if (b.kind === 'abstract') runs.push(...b.paragraphs);
    else if (b.kind === 'list') list(b.list);
    else if (b.kind === 'theorem') walk(b.blocks);
    else if ('caption' in b && b.caption) runs.push(b.caption);
  });
  walk(doc.blocks);
  return runs;
}

// Each footnote's number as the app shows it, with the text either side of
// it, and before its own text.
function footnotesInText(doc: TexDocument, printed: Printing | null): { cite: string; text: string }[] {
  const refs = doc.blocks.find((b) => b.kind === 'references') ?? null;
  const style = printed?.style ?? citeStyle(natbibSetup(doc.preamble), null, null);
  const count = counting(doc.preamble);
  const numbers = numbering(doc.blocks, count).footnotes;
  const textOf = (n: Inline | undefined) => (n?.type === 'text' ? n.text : '');
  const out: { cite: string; text: string }[] = [];
  let nth = 0;
  for (const run of inlineRuns(doc))
    run.forEach((n, i) => {
      if (n.type !== 'footnote') return;
      const { num, known } = footnoteShown(numbers[nth++], count.footnotes, refs, printed, style);
      if (!known) return;
      out.push({ cite: `footnote ${nth}`, text: textOf(run[i - 1]).slice(-12) + num + textOf(run[i + 1]).slice(0, 12) });
      out.push({ cite: `footnote ${nth}'s text`, text: num + textOf(n.content.find((c) => c.type === 'text')).slice(0, 12) });
    });
  return out;
}

// What each cite chip, \cref and \autoref shows, with up to 12 characters of the text either
// side of it, where the PDF should have them; chips with a key LaTeX can't
// print (? in the PDF) left out.
function chipsInText(doc: TexDocument, printed: Printing | null): { cite: string; text: string }[] {
  const natbib = natbibSetup(doc.preamble);
  const style = printed?.style ?? citeStyle(natbib, null, null);
  const count = counting(doc.preamble);
  const numbers = numbering(doc.blocks, count);
  const out: { cite: string; text: string }[] = [];
  const textOf = (n: Inline | undefined) => (n?.type === 'text' ? n.text : null);
  for (const run of inlineRuns(doc)) {
    run.forEach((n, i) => {
      if (n.type !== 'ref' || n.command === 'nocite' || n.command === 'ref' || n.command === 'eqref') return;
      // cleveref's and hyperref's print a name with the number.
      const shown = isCite(n.command) ? citeText(n, printed?.cites ?? null, style) : { known: true, text: refText({ numbers, printing: printed, ctx: { counting: count, bbl: null } }, n.command, n.key) };
      if (!shown.known) return;
      const before = (textOf(run[i - 1]) ?? '').slice(-12);
      const after = (textOf(run[i + 1]) ?? '').slice(0, 12);
      out.push({ cite: `\\${n.command}${(n.notes ?? []).map((t) => `[${t}]`).join('')}{${n.key}}`, text: before + shown.text + after });
    });
  }
  return out;
}

// Where the app's numbers differ from pdfLaTeX's for a file just compiled
// from `text`. Labels the class makes itself (REVTeX's LastBibItem and
// LastPage) are left out: only those the text has a \label for count.
function numberProblems(doc: TexDocument, main: string, text: string, dir = work): string[] {
  const aux = join(dir, `${main}.aux`);
  if (!existsSync(aux)) return [];
  const tex = auxNumbers(readFileSync(aux, 'utf8'));
  const ours = numbering(doc.blocks, counting(doc.preamble)).labels;
  const problems: string[] = [];
  const labelled = (key: string) => new RegExp(`\\\\label\\s*\\{${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\}`).test(text);
  const labels = [...tex.labels].filter(([key]) => labelled(key));
  compared.labels += labels.length;
  compared.cites += tex.cites.size;
  for (const [key, n] of labels) if (ours.get(key) !== n) problems.push(`\\ref{${key}}: pdfLaTeX ${n}, QuTeX ${ours.get(key) ?? '??'}`);
  const refs = doc.blocks.find((b) => b.kind === 'references') ?? null;
  const bbl = join(dir, `${main}.bbl`);
  const natbib = natbibSetup(doc.preamble);
  const printed = refs && printing(refs, existsSync(bbl) ? readFileSync(bbl, 'utf8') : null, natbib, refs.style ?? styleIn(doc.preamble));
  const style = printed?.style ?? citeStyle(natbib, null, null);
  for (const [key, got] of tex.cites) {
    // natbib's \bibcite holds {number}{year}{{names}}{{full names}}.
    const n = natbib ? (/^\{([^{}]*)\}/.exec(got)?.[1] ?? got) : got;
    const note = /^Note(\d+)$/.exec(key);
    const mine = note ? footnoteShown(Number(note[1]), counting(doc.preamble).footnotes, refs, printed, { ...style, punct: { ...style.punct, open: '', close: '' } }).num : printed?.cites.get(key)?.num;
    if (mine !== n) problems.push(`\\cite{${key}}: pdfLaTeX ${n}, QuTeX ${mine ?? 'its key'}`);
  }
  const chips = [...chipsInText(doc, printed), ...footnotesInText(doc, printed)];
  const entries = printed?.entries ?? [];
  if (!chips.length && !entries.length) return problems;
  // A page's number is a line of its own, which may fall inside an entry
  // that runs on to the next page.
  const pdf = squash(pdfText(join(dir, `${main}.pdf`)).replace(/^\d{1,3}$/gm, ''));
  const unhyphenated = unhyphenate(pdf);
  compared.chips += chips.length;
  for (const c of chips) {
    const want = squash(c.text);
    // REVTeX prints its section headings in capitals.
    const capitals = c.cite.startsWith('footnote') && pdf.toLowerCase().includes(want.toLowerCase());
    if (!pdf.includes(want) && !unhyphenated.includes(want) && !capitals) problems.push(`${c.cite}: QuTeX shows “${c.text}”, not in the PDF`);
  }
  compared.entries += entries.length;
  for (const e of entries) {
    const shown = bibPlain(e.text);
    if (!unhyphenated.includes(unhyphenate(squash(shown)))) problems.push(`\\bibitem{${e.key}}: QuTeX shows “${shown}”, not in the PDF`);
  }
  return problems;
}

let passed = 0;
const compared = { labels: 0, cites: 0, chips: 0, entries: 0 };
const failed: string[] = [];
const args = process.argv.slice(2);
const texArg = args.find((a) => a.startsWith('--tex='))?.slice(6) ?? 'both';
const only = args.find((a) => !a.startsWith('--')) ?? '';
const withPdflatex = texArg !== 'tectonic';
const withTectonic = texArg !== 'pdflatex';
if (withTectonic && !existsSync(tectonic)) {
  console.log('No Tectonic in src-tauri/binaries: run npm run tectonic first.');
  process.exit(1);
}
const tectonicOut = join(work, 'tectonic');
mkdirSync(tectonicOut);
const extra = withTectonic ? prepareCache(devCache) : '';
const tectonicPassed = { n: 0 };
for (const file of readdirSync(fixtures).filter((f) => f.endsWith('.tex') && f.includes(only)).sort()) {
  if (file in SKIP) {
    console.log(`skip  ${file}: ${SKIP[file]}`);
    continue;
  }
  const doc = readDocument(decoder.decode(readFileSync(new URL(file, fixtures))));
  const base = file.replace(/\.tex$/, '');
  for (const [kind, text] of [
    ['unchanged', writeDocument(doc)],
    ['fresh', writeDocument(allEdited(doc))],
  ] as const) {
    const name = `${base}-${kind}`;
    writeFileSync(join(work, `${name}.tex`), text);
    let main = name;
    if (doc.preamble === null) {
      main = `${name}-wrapped`;
      writeFileSync(join(work, `${main}.tex`), WRAPPER.replace('%s', name));
    }
    let started = performance.now();
    if (withPdflatex)
      try {
        execFileSync(latexmk, ['-pdf', '-interaction=nonstopmode', '-halt-on-error', `${main}.tex`], {
          cwd: work,
          stdio: 'pipe',
          env: { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` },
        });
        passed++;
        console.log(`ok    ${name}.tex (${((performance.now() - started) / 1000).toFixed(1)} s)`);
        const problems = numberProblems(doc, main, text);
        if (problems.length) {
          failed.push(`${name} (numbers)`);
          for (const p of problems) console.log(`FAIL  ${name}.tex: ${p}`);
        }
      } catch {
        failed.push(name);
        console.log(`FAIL  ${name}.tex: see ${join(work, `${main}.log`)}`);
      }
    if (!withTectonic) continue;
    // Tectonic as the app runs it, stopping at the first error.
    started = performance.now();
    try {
      execFileSync(tectonic, ['-X', 'compile', '--keep-logs', '--keep-intermediates', '-Z', `search-path=${extra}`, '--outdir', tectonicOut, `${main}.tex`], {
        cwd: work,
        stdio: 'pipe',
        env: { ...process.env, TECTONIC_CACHE_DIR: devCache },
      });
      tectonicPassed.n++;
      console.log(`ok    ${name}.tex with Tectonic (${((performance.now() - started) / 1000).toFixed(1)} s)`);
      const problems = numberProblems(doc, main, text, tectonicOut);
      if (problems.length) {
        failed.push(`${name} (Tectonic, numbers)`);
        for (const p of problems) console.log(`FAIL  ${name}.tex with Tectonic: ${p}`);
      }
    } catch (e) {
      failed.push(`${name} (Tectonic)`);
      const said = String((e as { stderr?: Buffer }).stderr ?? e).split('\n').filter((l) => l.startsWith('error:')).slice(0, 3).join(' | ');
      console.log(`FAIL  ${name}.tex with Tectonic: ${said} (see ${join(tectonicOut, `${main}.log`)})`);
    }
  }
}
// The build folder goes when everything compiled; it stays for its logs
// when something failed.
if (!failed.length) rmSync(work, { recursive: true, force: true });
console.log(
  `\ncompiled: ${passed} with pdfLaTeX, ${tectonicPassed.n} with Tectonic; failed: ${failed.length}, skipped: ${Object.keys(SKIP).length} files${failed.length ? ` (logs in ${work})` : ''}`,
);
console.log(`numbers compared with the .aux of each: ${compared.labels} labels and ${compared.cites} cites`);
console.log(`cite chips found in the PDF's text: ${compared.chips}`);
console.log(`references list entries found in the PDF's text: ${compared.entries}`);
process.exitCode = failed.length ? 1 : 0;
