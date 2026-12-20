// Git sync (v0.5 step 6): links read as remotes, the status bar's words, and
// the words that differ between two versions of a block.
import { describe, expect, it } from 'vitest';
import { readLink } from '../src/git/remote.ts';
import { agoLine, syncLine } from '../src/git/status.ts';
import type { SyncState } from '../src/git/status.ts';
import { runsAgainst, same, sameWords, wordsOf } from '../src/git/words.ts';

describe('readLink', () => {
  it('reads an Overleaf project as the browser shows it, and its Git address', () => {
    for (const link of ['https://www.overleaf.com/project/6571a2c4e9f1b0a3d2c8e4f7', 'overleaf.com/project/6571A2C4E9F1B0A3D2C8E4F7/', 'https://git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7'])
      expect(readLink(link)).toEqual({
        kind: 'overleaf',
        url: 'https://git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7',
        label: 'Overleaf',
        web: 'https://www.overleaf.com/project/6571a2c4e9f1b0a3d2c8e4f7',
        folder: 'overleaf-6571a2c4',
      });
  });
  it('says why another Overleaf page is not a project', () => {
    expect(readLink('https://www.overleaf.com/read/abcdefg')).toHaveProperty('problem');
  });
  it('reads GitHub and GitLab repositories by page, clone address or SSH', () => {
    for (const link of ['https://github.com/a-student/thesis', 'github.com/a-student/thesis.git', 'https://github.com/a-student/thesis/tree/main/figures'])
      expect(readLink(link)).toMatchObject({ kind: 'github', url: 'https://github.com/a-student/thesis.git', label: 'GitHub', web: 'https://github.com/a-student/thesis', folder: 'thesis' });
    expect(readLink('git@github.com:a-student/thesis.git')).toMatchObject({ kind: 'github', url: 'git@github.com:a-student/thesis.git', folder: 'thesis' });
    expect(readLink('https://gitlab.com/group/paper')).toMatchObject({ kind: 'gitlab', label: 'GitLab', url: 'https://gitlab.com/group/paper.git' });
  });
  it('takes any other Git address as it is, named by its host', () => {
    expect(readLink('https://git.physics.example.org/papers/grover.git')).toMatchObject({ kind: 'other', label: 'git.physics.example.org', folder: 'grover', web: null });
    expect(readLink('me@server.lab:papers/grover.git')).toMatchObject({ kind: 'other', label: 'server.lab', folder: 'grover' });
  });
  it('refuses what is not an address, and says nothing for an empty field', () => {
    expect(readLink('  ')).toBeNull();
    expect(readLink('my paper')).toHaveProperty('problem');
    expect(readLink('grover')).toHaveProperty('problem');
  });
});

describe('syncLine', () => {
  const remote = readLink('https://www.overleaf.com/project/6571a2c4e9f1b0a3d2c8e4f7') as Exclude<ReturnType<typeof readLink>, null | { problem: string }>;
  const now = Date.UTC(2026, 11, 15, 12, 0);
  const idle = (o: Partial<Extract<SyncState, { state: 'idle' }>>): SyncState => ({ state: 'idle', remote, synced: now - 2 * 60_000, changed: false, incoming: false, ...o });
  it('says nothing for a document that does not sync', () => {
    expect(syncLine({ state: 'off' }, now)).toBeNull();
  });
  it('words each state', () => {
    expect(syncLine(idle({}), now)).toEqual({ text: 'Synced with Overleaf 2 min ago', tone: 'plain' });
    expect(syncLine(idle({ changed: true }), now)?.short).toBe('Your changes aren’t on Overleaf yet');
    expect(syncLine(idle({ changed: true, incoming: true }), now)).toMatchObject({ short: 'Overleaf has new changes', tone: 'news' });
    expect(syncLine({ state: 'syncing', remote }, now)?.text).toBe('Syncing with Overleaf…');
    expect(syncLine({ state: 'clash', remote, kinds: ['paragraph', 'paragraph', 'equation'] }, now)?.short).toBe('Pick a version: 2 paragraphs and 1 equation');
    expect(syncLine({ state: 'failed', remote, problem: 'no internet connection.' }, now)).toMatchObject({ short: 'Couldn’t sync', tone: 'warn' });
  });
  it('counts what is left to pick, and says when all is picked', () => {
    expect(syncLine({ state: 'clash', remote, kinds: ['preamble', 'reference', 'picture', 'picture'] }, now)?.short).toBe('Pick a version: the preamble, 1 reference and 2 pictures');
    expect(syncLine({ state: 'clash', remote, kinds: ['LaTeX', 'LaTeX'] }, now)?.short).toBe('Pick a version: 2 pieces of LaTeX');
    expect(syncLine({ state: 'picked', remote }, now)).toEqual({ text: 'Every version is picked. Sync sends the result to Overleaf.', short: 'Picked: Sync sends the result', tone: 'news' });
  });
  it('says how long ago', () => {
    expect(agoLine(now - 20_000, now)).toBe('just now');
    expect(agoLine(now - 59 * 60_000, now)).toBe('59 min ago');
    expect(agoLine(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(agoLine(Date.UTC(2026, 11, 2, 12, 0), now)).toBe('on 2026-12-02');
  });
});

describe('the words that differ', () => {
  it('keeps inline math one word', () => {
    expect(wordsOf('Given $N = 2^n$ items, \\(x\\) too').map((w) => w.text)).toEqual(['Given', '$N = 2^n$', 'items,', '\\(x\\)', 'too']);
  });
  it('finds the longest run in common', () => {
    expect(sameWords(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'd', 'e'])).toEqual({ a: [true, false, true, true], b: [true, false, true, true, false] });
  });
  it('cuts a version into runs, with the spaces between them kept apart', () => {
    const theirs = 'one of which, exactly one, is $x$ marked.';
    expect(runsAgainst(theirs, wordsOf('one of which is $x$ marked.').map((w) => w.text))).toEqual([
      { text: 'one of', changed: false, space: false },
      { text: 'which, exactly one,', changed: true, space: true },
      { text: 'is $x$ marked.', changed: false, space: true },
    ]);
  });
  it('compares the editor’s curly quotes with the LaTeX’s straight ones', () => {
    expect(same('Grover’s')).toBe(same("Grover's"));
    expect(same('“quoted”')).toBe("``quoted''");
  });
});

// ---- Part a: the document's files, the commit message, the wording --------------

import { docFiles } from '../src/git/files.ts';
import { pack } from '../src/latex/inputs.ts';
import { blockChanges, cameText, commitMessage } from '../src/git/changes.ts';
import { problemText } from '../src/git/problems.ts';
import { remoteOf, shownAddress } from '../src/git/docSync.ts';
import grover from './fixtures/grover-sample.tex?raw';

describe('docFiles', () => {
  it('lists the .tex, its .bib files, its images and the files it brings in, from the document’s folder', () => {
    const text = [
      '\\documentclass{article}',
      '\\addbibresource[label=x]{more.bib}',
      '% \\includegraphics{commented-out}',
      '\\begin{document}',
      '\\includegraphics[width=0.8\\linewidth]{figures/bloch-1.pdf}',
      '\\includegraphics{figures/circuit}',
      '\\input{part}',
      '\\include{chapters/two.tex}',
      '\\includegraphics{/abs/plot.png}',
      '\\bibliography{refs, other}',
      '\\end{document}',
    ].join('\n');
    expect(docFiles('/p/paper.tex', text)).toEqual([
      '/p/paper.tex',
      '/p/refs.bib',
      '/p/other.bib',
      '/p/more.bib',
      '/p/figures/bloch-1.pdf',
      '/p/figures/circuit.pdf',
      '/p/figures/circuit.png',
      '/p/figures/circuit.jpg',
      '/p/figures/circuit.jpeg',
      '/p/figures/circuit.eps',
      '/abs/plot.png',
      '/p/part.tex',
      '/p/chapters/two.tex',
    ]);
  });
  it('looks for what a \\subfile chapter names in its folder too', () => {
    const text = pack({ main: '\\subfile{ch/one}', files: [{ path: 'ch/one.tex', text: '\\documentclass[../a]{subfiles}\n\\begin{document}\n\\includegraphics{x.png}\n\\end{document}\n' }] });
    expect(docFiles('/p/a.tex', text)).toEqual(['/p/a.tex', '/p/ch/one.tex', '/p/ch/x.png', '/p/x.png']);
  });
  it('leaves out names made by macros', () => {
    expect(docFiles('/p/a.tex', '\\includegraphics{\\figdir/x}\\includegraphics{#1}')).toEqual(['/p/a.tex']);
  });
});

describe('blockChanges and the messages from them', () => {
  const para = 'We are given $N = 2^n$ items, one of which is marked.';
  it('names a paragraph by its section, an equation by its number, and a figure by its number', () => {
    const after = grover.replace(para, 'We are given $N = 2^n$ items, exactly one of which is marked.').replace('D = 2\\ket{s}\\bra{s} - I.', 'D = 2\\ket{s}\\bra{s} - \\mathbb{1}.');
    const changes = blockChanges(grover, after);
    expect(changes.map((c) => `${c.verb} ${c.name}`)).toEqual(['changed a paragraph in “The search problem”', 'changed equation (2)']);
    expect(commitMessage(changes)).toBe('Changed a paragraph in “The search problem” and equation (2)');
  });
  it('says what was added and removed, with each block’s place in the newer version', () => {
    const after = grover.replace('\\section{One iteration}\n\n', '\\section{One iteration}\n\nA new paragraph.\n\n').replace(/\nAfter \$k\$ iterations[^\n]*\n/, '\n');
    const changes = blockChanges(grover, after);
    expect(changes.map((c) => `${c.verb} ${c.name}`)).toEqual(['added a paragraph in “One iteration”', 'removed a paragraph in “One iteration”']);
    const added = changes[0];
    expect(added.at).not.toBeNull();
    expect(commitMessage(changes)).toBe('Added a paragraph in “One iteration”; removed a paragraph in “One iteration”');
  });
  it('names the preamble and the title block, and counts more than four by kind', () => {
    const after = grover.replace('\\usepackage{amsmath}', '\\usepackage{amsmath,amssymb}').replace("\\title{Grover's search on two qubits}", "\\title{Grover's search}");
    expect(commitMessage(blockChanges(grover, after))).toBe('Changed the preamble');
    let many = grover;
    for (const w of ['We are given', 'Start from', 'Each iteration', 'After $k$', 'The circuit in']) many = many.replace(w, `${w} (changed)`);
    expect(commitMessage(blockChanges(grover, many))).toBe('Changed 5 paragraphs');
    expect(commitMessage(blockChanges(grover, grover))).toBe('');
  });
  it('says what came in, with other files after the blocks', () => {
    const changes = blockChanges(grover, grover.replace(para, para.replace('marked', 'flagged')));
    expect(cameText(changes, ['refs.bib'])).toBe('a paragraph in “The search problem” and refs.bib');
    expect(cameText([], ['a.pdf', 'b.pdf', 'c.pdf', 'd.pdf'])).toBe('4 other files');
  });
});

describe('problemText and remoteOf', () => {
  it('puts each problem in words, naming the other side', () => {
    expect(problemText({ kind: 'clash', files: ['main.tex'] }, 'Overleaf')).toBe('main.tex changed in the same lines here and on Overleaf. Nothing here was changed: your version is kept, and nothing was sent.');
    expect(problemText({ kind: 'unreachable', host: 'git.overleaf.com', why: 'x' }, 'Overleaf')).toBe('QuTeX couldn’t reach git.overleaf.com. Your changes are saved on this Mac; Sync again once you’re online.');
    expect(problemText({ kind: 'in-the-way', files: ['figures/x.pdf'] }, 'GitHub')).toBe('GitHub added figures/x.pdf, which is here already but not in Git. Move or rename yours, then Sync again.');
    expect(problemText({ kind: 'other', message: 'Something broke' }, 'x')).toBe('Something broke.');
  });
  it('names a remote by its service, else its server', () => {
    expect(remoteOf('https://git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7').label).toBe('Overleaf');
    expect(remoteOf('http://127.0.0.1:8123/paper.git').label).toBe('127.0.0.1');
    expect(remoteOf('git@git.example.org:group/paper.git').label).toBe('git.example.org');
    expect(remoteOf('file:///tmp/paper.git').label).toBe('the other copy');
  });
  it('names the address in the first Sync’s question without its scheme, login or .git', () => {
    expect(shownAddress('https://github.com/rryann0/QuTeX.git')).toBe('github.com/rryann0/QuTeX');
    expect(shownAddress('https://student:secret@gitlab.example.edu/group/paper.git/')).toBe('gitlab.example.edu/group/paper');
    expect(shownAddress('git@github.com:rryann0/QuTeX.git')).toBe('github.com:rryann0/QuTeX');
    expect(shownAddress('ssh://git@git.example.org:2222/paper')).toBe('git.example.org:2222/paper');
    expect(shownAddress('https://git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7')).toBe('git.overleaf.com/6571a2c4e9f1b0a3d2c8e4f7');
    expect(shownAddress('http://127.0.0.1:8941/grover.git')).toBe('127.0.0.1:8941/grover');
  });
});
