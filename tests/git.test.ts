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
