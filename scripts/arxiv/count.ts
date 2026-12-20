// Counts what the papers fetched by fetch.ts use (docs/DECISIONS.md,
// 2026-12-08): theorem-like environments (which kinds, how they are numbered
// and styled, what their bodies hold), proofs, tables, and what the app's
// reader leaves as raw LaTeX, by blocks and by words (the words over the main
// file and the files it \input's). Reads `arxiv/` only; prints a report.
//
//   node scripts/arxiv/count.ts [--json]

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readDocument } from '../../src/latex/read.ts';
import { innerBlocks, type Block } from '../../src/latex/model.ts';
import { findEnvEnd, readEnvName } from '../../src/latex/scan.ts';
import { readTableWhy } from '../../src/latex/table.ts';

const root = resolve(import.meta.dirname, '../../arxiv');
const { papers } = JSON.parse(readFileSync(join(root, 'papers.json'), 'utf8')) as { papers: { id: string; folder: string }[] };
const asJson = process.argv.includes('--json');

const texFiles = (dir: string): string[] =>
  readdirSync(dir, { recursive: true })
    .map(String)
    .filter((f) => f.endsWith('.tex') && statSync(join(dir, f)).isFile())
    .map((f) => join(dir, f));

const decode = (b: Buffer) => {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('latin1').decode(b);
  }
};
const uncomment = (s: string) => s.replace(/(?<!\\)%[^\n]*/g, '');

// Tallies: key -> [papers using it, times used].
class Tally {
  m = new Map<string, { papers: Set<string>; n: number }>();
  add(key: string, paper: string, n = 1) {
    const e = this.m.get(key) ?? { papers: new Set(), n: 0 };
    e.papers.add(paper);
    e.n += n;
    this.m.set(key, e);
  }
  rows(min = 1) {
    return [...this.m.entries()]
      .map(([k, v]) => ({ key: k, papers: v.papers.size, uses: v.n }))
      .filter((r) => r.papers >= min)
      .sort((a, b) => b.papers - a.papers || b.uses - a.uses || a.key.localeCompare(b.key));
  }
}

const t = {
  classes: new Tally(),
  packages: new Tally(),
  defined: new Tally(), // printed title ("Theorem"), papers defining it
  used: new Tally(), // printed title, papers using it, times used
  envNames: new Tally(), // environment name -> title, as "lemma → Lemma"
  numbering: new Tally(), // own, shared, within section, unnumbered
  styles: new Tally(), // \theoremstyle per title
  sharedWith: new Tally(), // which counter a shared one steps
  notes: new Tally(), // \begin{theorem}[note]
  labels: new Tally(),
  body: new Tally(), // what a theorem's or proof's body holds
  proof: new Tally(),
  tables: new Tally(),
  tableRead: new Tally(), // each table environment: read as a table block, or why not
  tableCells: new Tally(), // the cells of tables read: inline markup or LaTeX kept
  raw: new Tally(), // raw blocks of the main file, by how they start
  kinds: new Tally(), // all blocks of the main file
  setups: new Tally(), // class and theorem package, papers with theorems
  schemes: new Tally(), // how a paper's \newtheorem lines number, together
  rawCmds: new Tally(), // commands in theorem and proof paragraphs left raw
  rawWords: new Tally(), // words (not blocks) in raw blocks, by how they start
};
const words = { all: 0, raw: 0 };
// The words a reader would see: LaTeX's commands, comments and pictures out.
const wordsIn = (latex: string) =>
  uncomment(latex)
    .replace(/\\begin\{(tikzpicture|quantikz|algorithmic|lstlisting|verbatim)\}[^]*?\\end\{\1\}/g, '')
    .replace(/\\[A-Za-z@]+\*?/g, ' ')
    .match(/[A-Za-z]{2,}/g)?.length ?? 0;
function countWords(blocks: Block[], paper: string) {
  for (const b of blocks) {
    if (b.kind === 'theorem') {
      countWords(b.blocks, paper);
      continue;
    }
    const n = wordsIn(b.source ?? '');
    words.all += n;
    for (const x of innerBlocks(b)) {
      if (x.kind !== 'raw') continue;
      words.raw += wordsIn(x.latex);
      t.rawWords.add('in a list', paper, wordsIn(x.latex));
    }
    if (b.kind !== 'raw') continue;
    words.raw += n;
    t.rawWords.add(/^\\begin\{[^}]+\}/.exec(b.latex.trimStart())?.[0] ?? 'text and commands', paper, n);
  }
}
const theoremPapers = new Set<string>();
let theoremInstances = 0;
let proofInstances = 0;

const DISPLAY = /\\begin\{(equation|align|gather|multline|eqnarray|flalign|alignat)\*?\}|(?<!\\)\\\[|\$\$/;
const LIST = /\\begin\{(itemize|enumerate|description)\}/;

function bodyParts(kind: string, body: string, paper: string) {
  const b = body.trim();
  t.body.add(`${kind}: any`, paper);
  if (DISPLAY.test(b)) t.body.add(`${kind}: display math`, paper);
  if (LIST.test(b)) t.body.add(`${kind}: a list`, paper);
  if (/\n[ \t]*\n/.test(b)) t.body.add(`${kind}: more than one paragraph`, paper);
  const other = [...b.matchAll(/\\begin\{([^}]+)\}/g)].map((m) => m[1]).filter((n) => !DISPLAY.test(`\\begin{${n}}`) && !LIST.test(`\\begin{${n}}`));
  for (const n of new Set(other)) t.body.add(`${kind}: other environment ${n}`, paper);
  if (/\\qedhere/.test(b)) t.body.add(`${kind}: \\qedhere`, paper);
  if (/^\\label\{/.test(b)) t.body.add(`${kind}: its own \\label first`, paper);
  else if (/^[^]*?\\label\{/.test(b.split(/\\begin\{/)[0])) t.body.add(`${kind}: its own \\label later in the text`, paper);
  // What the app's reader makes of the body, read as a fragment, its own
  // \label first taken out (the block would hold it).
  const blocks = readDocument(b.replace(/^\\label\{[^{}]*\}\s*/, '')).blocks;
  const raws = blocks.filter((x) => x.kind === 'raw');
  t.body.add(raws.length ? `${kind}: reads with raw LaTeX inside` : `${kind}: reads wholly as blocks`, paper);
  for (const r of raws) {
    const first = r.latex.trimStart();
    const why = /^\\begin\{([^}]+)\}/.exec(first)?.[1] ?? /^\\([A-Za-z@]+\*?)/.exec(first)?.[1] ?? 'text';
    t.body.add(`${kind}: raw inside, starting ${why}`, paper);
    if (why === 'text' || !/^\\begin/.test(first))
      for (const c of new Set([...r.latex.replace(/\$[^$]*\$|\\\([^]*?\\\)/g, '').matchAll(/\\([A-Za-z]+)/g)].map((m) => m[1]))) t.rawCmds.add(`\\${c}`, paper);
  }
  for (const k of new Set(blocks.map((x) => x.kind))) t.body.add(`${kind}: holds a ${k} block`, paper);
  if (/\\(cite|citep|citet)\b/.test(b)) t.body.add(`${kind}: a citation`, paper);
  if (/\\(ref|eqref|cref|Cref|autoref)\b/.test(b)) t.body.add(`${kind}: a reference`, paper);
  if (/\\footnote\b/.test(b)) t.body.add(`${kind}: a footnote`, paper);
}

for (const p of papers) {
  const dir = join(root, p.folder);
  const files = texFiles(dir).map((f) => ({ f, s: decode(readFileSync(f)) }));
  const main = files.find((x) => /\\documentclass/.test(uncomment(x.s)) && /\\begin\{document\}/.test(x.s)) ?? files[0];
  const all = files.map((x) => uncomment(x.s)).join('\n');
  const cls = /\\documentclass\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/.exec(all)?.[1].trim() ?? '(none)';
  t.classes.add(cls, p.id);
  for (const m of all.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}/g))
    for (const name of m[1].split(',').map((x) => x.trim()).filter(Boolean)) t.packages.add(name, p.id);

  // \newtheorem lines, in order, with the \theoremstyle in force.
  const envs = new Map<string, string>(); // env -> printed title
  let style = '(none given)';
  const DEF = /\\theoremstyle\s*\{(\w+)\}|\\newtheorem(\*?)\s*\{([^{}]+)\}\s*(?:\[([^\]]+)\])?\s*\{((?:[^{}]|\{[^{}]*\})*)\}\s*(?:\[([^\]]+)\])?|\\declaretheorem\s*(?:\[([^\]]*)\])?\s*\{([^{}]+)\}/g;
  for (const m of all.matchAll(DEF)) {
    if (m[1]) {
      style = m[1];
      continue;
    }
    if (m[8]) {
      const opts = m[7] ?? '';
      const name = m[8].trim();
      const title = /name\s*=\s*\{?([^,}]+)/.exec(opts)?.[1].trim() ?? name[0].toUpperCase() + name.slice(1);
      envs.set(name, title);
      t.defined.add(title, p.id);
      t.envNames.add(`${name} → ${title} (thmtools)`, p.id);
      t.numbering.add(/numbered\s*=\s*no/.test(opts) ? 'unnumbered (thmtools)' : /sibling|numberlike/.test(opts) ? 'shared (thmtools)' : /parent|numberwithin/.test(opts) ? 'within (thmtools)' : 'own (thmtools)', p.id);
      continue;
    }
    const [, , star, env, shared, title, within] = m;
    const name = env.trim();
    const shown = title.replace(/\\(textbf|textit|emph|textsc)\{([^}]*)\}/g, '$2').trim();
    envs.set(name, shown);
    t.defined.add(shown, p.id);
    t.envNames.add(`${name} → ${shown}`, p.id);
    t.styles.add(`${shown}: ${style}`, p.id);
    if (star) t.numbering.add('unnumbered (\\newtheorem*)', p.id);
    else if (shared) {
      t.numbering.add('shares a counter ([theorem])', p.id);
      t.sharedWith.add(shared.trim(), p.id);
    } else if (within) t.numbering.add(`own, within ${within.trim()}`, p.id);
    else t.numbering.add('own counter', p.id);
  }
  if (envs.size) {
    theoremPapers.add(p.id);
    const ams = /\\usepackage\s*(?:\[[^\]]*\])?\s*\{[^}]*\b(amsthm|ntheorem|thmtools)\b/.exec(all)?.[1] ?? 'no theorem package';
    t.setups.add(`${cls} with ${ams}`, p.id);
    const kinds = new Set(
      [...all.matchAll(/\\newtheorem(\*?)\s*\{[^{}]+\}\s*(\[[^\]]+\])?\s*\{(?:[^{}]|\{[^{}]*\})*\}\s*(\[[^\]]+\])?/g)].map((m) =>
        m[1] ? 'none' : m[2] ? 'shared' : m[3] ? 'within' : 'own',
      ),
    );
    t.schemes.add([...kinds].sort().join(' + '), p.id);
  }

  // Every use of a theorem-like environment and of proof, with its body.
  for (let i = all.indexOf('\\begin{'); i >= 0; i = all.indexOf('\\begin{', i + 1)) {
    const name = readEnvName(all, i + 7);
    if (!name || (!envs.has(name) && name !== 'proof')) continue;
    const after = i + 8 + name.length;
    const end = findEnvEnd(all, after, name);
    if (!end) continue;
    let body = all.slice(after, end.start);
    const note = /^\s*\[/.test(body);
    if (name === 'proof') {
      proofInstances++;
      t.proof.add('proof', p.id);
      if (note) t.proof.add('proof with its own title [..]', p.id);
    } else {
      theoremInstances++;
      t.used.add(envs.get(name)!, p.id);
      if (note) t.notes.add(envs.get(name)!, p.id);
    }
    if (note) body = body.replace(/^\s*\[[^\]]*\]/, '');
    if (name !== 'proof' && /\\label\{/.test(body)) t.labels.add(envs.get(name)!, p.id);
    bodyParts(name === 'proof' ? 'proof' : 'theorem', body, p.id);
  }

  // Tables, for step 4.
  for (const m of all.matchAll(/\\begin\{(table\*?|tabular\*?|tabularx|longtable|tabulary|array)\}/g)) t.tables.add(`\\begin{${m[1]}}`, p.id);
  for (const m of all.matchAll(/\\(toprule|midrule|bottomrule|hline|cline|multicolumn|multirow|cmidrule|rowcolor|cellcolor)\b/g)) t.tables.add(`\\${m[1]}`, p.id);
  // Step 4: each table and table* as the reader takes it (comments kept, as
  // a comment keeps a table raw), in every file of the paper.
  for (const { s } of files)
    for (const m of s.matchAll(/\\begin\{(table\*?)\}/g)) {
      const after = m.index + m[0].length;
      const end = findEnvEnd(s, after, m[1]);
      if (!end) continue;
      const inner = s.slice(after, end.start);
      const placement = /^\[([^\]\n]*)\]/.exec(inner);
      const r = readTableWhy(m[1] as 'table' | 'table*', placement?.[1] ?? null, inner.slice(placement?.[0].length ?? 0));
      t.tableRead.add('data' in r ? 'read as a table block' : `raw: ${r.why}`, p.id);
      if ('data' in r) for (const row of r.data.rows) for (const c of row.cells) if (c) t.tableCells.add('latex' in c ? 'LaTeX kept' : 'inline markup', p.id);
    }

  // The words, over the main file and the files it takes in.
  const taken = new Set([main]);
  for (const { s } of taken)
    for (const m of uncomment(s).matchAll(/\\(?:input|include|subfile)\s*\{([^}]+)\}/g)) {
      const name = join(dir, m[1].trim());
      const hit = files.find((x) => x.f === name || x.f === `${name}.tex`);
      if (hit && !/\\begin\{(tikzpicture|quantikz)\}/.test(hit.s)) taken.add(hit);
    }
  for (const { s } of taken) countWords(readDocument(s).blocks, p.id);

  // What the app reads the main file as.
  const doc = readDocument(main.s);
  for (const b of doc.blocks) {
    t.kinds.add(b.kind, p.id);
    if (b.kind !== 'raw') continue;
    const first = b.latex.trimStart();
    const env = /^\\begin\{([^}]+)\}/.exec(first)?.[1];
    const cmd = /^\\([A-Za-z@]+\*?)/.exec(first)?.[1];
    const key = env ? (envs.has(env) ? 'theorem-like environment' : env === 'proof' ? 'proof' : `\\begin{${env}}`) : cmd ? `\\${cmd}` : first.startsWith('%') ? '% comment' : 'text paragraph';
    t.raw.add(key, p.id);
  }
}

const report = {
  papers: papers.length,
  theoremPapers: theoremPapers.size,
  theoremInstances,
  proofInstances,
  words,
  ...Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v.rows()])),
};
if (asJson) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`${papers.length} papers; ${theoremPapers.size} define theorem-like environments; ${theoremInstances} theorem-like environments and ${proofInstances} proofs used.`);
  console.log(`${words.raw} of ${words.all} words in raw LaTeX: ${((100 * words.raw) / words.all).toFixed(1)}%`);
  for (const [name, tally] of Object.entries(t)) {
    console.log(`\n${name} (papers, uses)`);
    for (const r of tally.rows().slice(0, 40)) console.log(`  ${String(r.papers).padStart(3)} ${String(r.uses).padStart(5)}  ${r.key}`);
  }
}
