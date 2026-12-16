// Git sync (v0.5 step 6): what a pasted link points at. Any Git address
// syncs (his pick of 2026-12-15); Overleaf's and GitHub's links are also
// taken as a browser shows them, since that is what people copy.
//
// - Overleaf: https://www.overleaf.com/project/<id> (or git.overleaf.com/<id>)
//   is cloned from https://git.overleaf.com/<id>, with "git" as the user and
//   the person's Git token as the password (Overleaf's docs, 2026-12-15).
// - GitHub and GitLab: https://github.com/<owner>/<repo>, with or without
//   .git or a path after it, or git@github.com:<owner>/<repo>.git.
// - Anything else that reads as a Git address (https://, ssh://, or
//   user@host:path) is taken as it is and named by its host.

export type RemoteKind = 'overleaf' | 'github' | 'gitlab' | 'other';

export interface Remote {
  kind: RemoteKind;
  url: string; // what Git clones, fetches and pushes
  label: string; // the name the window uses: Overleaf, GitHub, or the host
  web: string | null; // the page in a browser, for Open on Overleaf
  folder: string; // a folder name to suggest for a clone
}

const OVERLEAF = /^(?:https?:\/\/)?(?:www\.)?overleaf\.com\/project\/([0-9a-f]{12,40})\/?(?:[?#].*)?$/i;
const OVERLEAF_GIT = /^(?:https?:\/\/)?git\.overleaf\.com\/([0-9a-f]{12,40})\/?(?:\.git)?$/i;
const HOSTED = /^(?:https?:\/\/)?(?:www\.)?(github\.com|gitlab\.com)\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:\/.*)?$/i;
const HOSTED_SSH = /^git@(github\.com|gitlab\.com):([\w.-]+)\/([\w.-]+?)(?:\.git)?$/i;
const SCP = /^[\w.-]+@([\w.-]+):(.+)$/;

const kindOf = (host: string): RemoteKind => (host.toLowerCase() === 'github.com' ? 'github' : 'gitlab');
const labelOf = (kind: RemoteKind) => (kind === 'github' ? 'GitHub' : 'GitLab');
const tidyFolder = (name: string) => name.replace(/\.git$/i, '').replace(/[^\w.-]+/g, '-') || 'project';

// The remote a pasted link points at, a reason it doesn't read as one, or
// null for an empty field.
export function readLink(text: string): Remote | { problem: string } | null {
  const t = text.trim();
  if (!t) return null;
  let m = OVERLEAF.exec(t) ?? OVERLEAF_GIT.exec(t);
  if (m) {
    const id = m[1].toLowerCase();
    return { kind: 'overleaf', url: `https://git.overleaf.com/${id}`, label: 'Overleaf', web: `https://www.overleaf.com/project/${id}`, folder: `overleaf-${id.slice(0, 8)}` };
  }
  if (/overleaf\.com/i.test(t)) return { problem: 'That isn’t an Overleaf project’s address. Open the project in your browser and copy the address shown there.' };
  m = HOSTED.exec(t);
  if (m) {
    const kind = kindOf(m[1]);
    const host = m[1].toLowerCase();
    return { kind, url: `https://${host}/${m[2]}/${m[3]}.git`, label: labelOf(kind), web: `https://${host}/${m[2]}/${m[3]}`, folder: tidyFolder(m[3]) };
  }
  m = HOSTED_SSH.exec(t);
  if (m) {
    const kind = kindOf(m[1]);
    const host = m[1].toLowerCase();
    return { kind, url: t, label: labelOf(kind), web: `https://${host}/${m[2]}/${m[3]}`, folder: tidyFolder(m[3]) };
  }
  if (/\s/.test(t)) return { problem: 'A Git address has no spaces.' };
  try {
    const u = new URL(t);
    if (['https:', 'http:', 'ssh:', 'git:'].includes(u.protocol) && u.hostname) {
      const last = u.pathname.split('/').filter(Boolean).pop() ?? u.hostname;
      return { kind: 'other', url: t, label: u.hostname, web: null, folder: tidyFolder(last) };
    }
  } catch {
    // Not a URL: perhaps user@host:path.
  }
  m = SCP.exec(t);
  if (m) return { kind: 'other', url: t, label: m[1], web: null, folder: tidyFolder(m[2].split('/').filter(Boolean).pop() ?? m[1]) };
  return { problem: 'That doesn’t read as a Git address. Paste the address that starts with https:// or git@.' };
}
