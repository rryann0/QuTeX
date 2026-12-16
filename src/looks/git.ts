// Round 1 of v0.5 step 6: Git sync's screens, with sample states, for
// pictures before anything syncs. On only in development, with
// ?git=<scene>; each hook in the app's own files is one guarded line marked
// "Round 1 of v0.5 step 6". Nothing here goes online or touches Git.
//
// Everything shown is sample content: the Overleaf project's id, the GitHub
// account (a-student), its repositories, the co-author and the token.

import type { Editor } from '@tiptap/core';
import type { Notice } from '../view/Notices.tsx';
import type { CardView, Repo } from '../view/GitCard.tsx';
import type { SyncState } from '../git/status.ts';
import type { SyncSettingsState } from '../view/SyncSettings.tsx';
import { readLink } from '../git/remote.ts';
import type { Remote } from '../git/remote.ts';
import { setGitMarks } from '../editor/gitMarks.ts';
import type { GitMark } from '../editor/gitMarks.ts';

export const gitScene: string | null = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('git') : null;

export const LOOK_NOW = Date.now();
const MIN = 60_000;

const OVERLEAF_LINK = 'https://www.overleaf.com/project/6571a2c4e9f1b0a3d2c8e4f7';
const overleaf = readLink(OVERLEAF_LINK) as Remote;
const github = readLink('https://github.com/a-student/grover-notes') as Remote;
const REPOS: Repo[] = [
  { name: 'a-student/grover-notes', private: true, updated: 'Updated today' },
  { name: 'a-student/thesis', private: true, updated: 'Updated yesterday' },
  { name: 'a-student/qec-reading-group', private: false, updated: 'Updated 2026-12-02' },
  { name: 'a-student/lab-website', private: false, updated: 'Updated 2026-11-20' },
];

// The first paragraph as changed on this Mac (opened by the pictures), and
// as a co-author changed it on Overleaf.
export const YOURS =
  'We are given $N = 2^n$ items, one of which is marked. A classical search checks them one at a time and takes about $N/2$ queries on average. Grover\'s algorithm finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries.';
export const BASE =
  'We are given $N = 2^n$ items, one of which is marked. Checking items one at a time takes about $N/2$ queries on average. Grover\'s algorithm finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries.';
const THEIRS =
  'We are given $N = 2^n$ items, exactly one of which is marked. Checking items one at a time takes about $N/2$ queries on average and $N$ in the worst case. Grover\'s algorithm finds the marked item with high probability after about $\\frac{\\pi}{4}\\sqrt{N}$ queries.';

const s = gitScene ?? '';

export function lookHomeCard(): CardView | null {
  switch (s) {
    case 'open':
      return { view: 'open', link: '', folder: '~/Documents', github: null };
    case 'open-overleaf':
      return { view: 'open', link: OVERLEAF_LINK, folder: '~/Documents', github: null };
    case 'token':
      return { view: 'login', label: 'Overleaf', host: 'git.overleaf.com', overleaf: true, typed: true };
    case 'token-refused':
      return { view: 'login', label: 'Overleaf', host: 'git.overleaf.com', overleaf: true, refused: 'Overleaf refused that token. Tokens last a year: an older one may have run out, or been deleted in Overleaf.' };
    case 'code':
      return { view: 'code', code: 'WDJB-MJHT' };
    case 'open-github':
      return { view: 'open', link: '', folder: '~/Documents', github: { login: 'a-student', repos: REPOS, picked: 'a-student/thesis' } };
    case 'getting':
      return { view: 'getting', what: 'the project', from: 'Overleaf', got: 1.2e6, size: 3.4e6 };
    default:
      return null;
  }
}

export function lookSync(): SyncState {
  switch (s) {
    case 'synced':
    case 'narrow':
    case 'panel-synced':
      return { state: 'idle', remote: overleaf, synced: LOOK_NOW - 2 * MIN, changed: false, incoming: false };
    case 'changed':
      return { state: 'idle', remote: overleaf, synced: LOOK_NOW - 20 * MIN, changed: true, incoming: false };
    case 'incoming':
      return { state: 'idle', remote: overleaf, synced: LOOK_NOW - 20 * MIN, changed: true, incoming: true };
    case 'syncing':
      return { state: 'syncing', remote: overleaf };
    case 'merged':
      return { state: 'idle', remote: overleaf, synced: LOOK_NOW, changed: false, incoming: false };
    case 'clash':
      return { state: 'clash', remote: overleaf, kinds: ['paragraph'] };
    case 'failed':
      return { state: 'failed', remote: overleaf, problem: 'no internet connection. Your changes are saved on this Mac.' };
    case 'github':
      return { state: 'idle', remote: github, synced: LOOK_NOW - 5 * MIN, changed: false, incoming: false };
    default:
      return { state: 'off' };
  }
}

export function lookPanelCard(): CardView | null {
  if (s === 'put') return { view: 'put', name: 'grover', owner: 'a-student', files: ['grover.tex'], isPrivate: true };
  if (s === 'connect') return { view: 'connect', link: OVERLEAF_LINK, name: 'grover.tex' };
  return null;
}

export const lookGithubLogin = (): string | null => (['put', 'panel-off', 'connect'].includes(s) ? 'a-student' : null);

export function lookSettings(): SyncSettingsState {
  const signedIn = s !== 'settings-out';
  return {
    github: signedIn ? { login: 'a-student', noreply: '12345678+a-student@users.noreply.github.com' } : null,
    name: 'A. Student',
    email: signedIn ? '12345678+a-student@users.noreply.github.com' : '',
    logins: [{ host: 'git.overleaf.com', what: 'Overleaf’s Git token' }],
  };
}

// The scene's notices, once the window is up.
export function gitLookNotices(note: (text: string, problem?: boolean) => void, ask: (key: string, text: string, actions: NonNullable<Notice['actions']>) => void): (() => void) | undefined {
  if (!gitScene) return;
  const t = setTimeout(() => {
    if (s === 'merged') note('Synced with Overleaf. Changed there: a paragraph in “One iteration” and Figure 1, marked in the margin. Yours are sent.');
    if (s === 'clash')
      ask('git-clash', 'A paragraph was changed here and on Overleaf. Their other changes are in. Pick the version to keep, and Sync sends the result.', [{ label: 'Show it', run: () => {} }]);
    if (s === 'failed') note('Couldn’t sync with Overleaf: no internet connection. Your changes are saved on this Mac; Sync again once you’re online.', true);
  }, 300);
  return () => clearTimeout(t);
}

// The scene's marks on the blocks: called by scripts/shoot.ts once the
// document is open (window.qutexGitLook).
function applyGitLook(editor: Editor): void {
  const marks: GitMark[] = [];
  editor.state.doc.forEach((node) => {
    const id = node.attrs.id as string | undefined;
    if (!id) return;
    if (s === 'merged' && (node.textContent.startsWith('After') || node.type.name === 'circuit')) marks.push({ id, came: 'Changed on Overleaf' });
    if (s === 'clash' && node.textContent.startsWith('We are given')) marks.push({ id, clash: { where: 'Overleaf', by: 'by A. Coauthor, 14 min ago', theirs: THEIRS } });
  });
  setGitMarks(editor, marks);
}

if (gitScene) (window as unknown as { qutexGitLook?: (e: Editor) => void }).qutexGitLook = applyGitLook;
