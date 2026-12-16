// Open from Git… on the home screen (v0.5 step 6, his pick of 2026-12-15:
// a project is got only from here). The card takes a link (an Overleaf
// project's page, a GitHub or GitLab repository, any Git address) and a
// folder, in Documents unless another is chosen; Open gets the project,
// with how much has come and Stop, and opens its document (main.tex first,
// git.rs `documents`). A server asking who it is gets the login card, and
// the project is asked for again with the login typed there. File > Open
// from Git… opens the card too (`asked`, counted up each time).

import { useEffect, useRef, useState } from 'react';
import { FolderGit2 } from 'lucide-react';
import { asProblem, git } from '../git/api.ts';
import type { Got, Login } from '../git/api.ts';
import { readLink } from '../git/remote.ts';
import { remoteOf } from '../git/docSync.ts';
import type { LoginAsk } from '../git/docSync.ts';
import { problemText } from '../git/problems.ts';
import { GettingCard, LoginCard, OpenCard, OVERLEAF_SETTINGS } from './GitCard.tsx';

type View = 'open' | 'getting' | 'login';

export function OpenFromGit({ onOpenPath, asked = 0 }: { onOpenPath: (path: string) => void; asked?: number }) {
  const [view, setView] = useState<View | null>(null);
  const [link, setLink] = useState('');
  const [name, setName] = useState('');
  const [named, setNamed] = useState(false); // the folder's name typed by hand
  const [documents, setDocuments] = useState<string | null>(null); // ~/Documents, in full
  const [folder, setFolder] = useState<string | null>(null); // another, chosen
  const [problem, setProblem] = useState<string | null>(null);
  const [got, setGot] = useState<Got | null>(null);
  const [ask, setAsk] = useState<LoginAsk | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const where = folder ?? documents ?? '';
  const home = documents?.replace(/\/Documents$/, '') ?? null;
  const shown = home && where.startsWith(home + '/') ? `~${where.slice(home.length)}` : where;
  const url = (() => {
    const read = readLink(link);
    return read && !('problem' in read) ? read.url : '';
  })();

  const open = () => {
    setView('open');
    setProblem(null);
  };
  // File > Open from Git…: the card, unless it is already up. An ask made
  // before this home screen showed (`asked` as it mounts) doesn't open it.
  const [seenAsk, setSeenAsk] = useState(asked);
  if (asked !== seenAsk) {
    setSeenAsk(asked);
    if (view === null) open();
  }
  // Where projects go unless another folder is chosen, once the card is up.
  useEffect(() => {
    if (view !== null && documents === null) void git.documentsFolder().then((d) => live.current && setDocuments(d));
  }, [view, documents]);
  const close = () => {
    setView(null);
    setAsk(null);
    button.current?.focus();
  };
  const onLink = (l: string) => {
    setLink(l);
    setProblem(null);
    const read = readLink(l);
    if (!named) setName(read && !('problem' in read) ? read.folder : '');
  };
  const choose = async () => {
    const picked = await git.pickFolder(where);
    if (picked && live.current) setFolder(picked);
  };

  const get = async (login: Login | null) => {
    const into = `${where.replace(/\/$/, '')}/${name.trim()}`;
    const label = remoteOf(url).label;
    setView('getting');
    setGot(null);
    setProblem(null);
    try {
      const docs = await git.clone(url, into, login, (g) => live.current && setGot(g));
      if (!live.current) return;
      if (docs.length) return onOpenPath(docs[0]);
      setProblem(`The project is in ${shown}/${name.trim()}, but it has no LaTeX document: no .tex file there starts one with \\documentclass.`);
      setView('open');
    } catch (e) {
      if (!live.current) return;
      const p = asProblem(e);
      if (p.kind === 'login-needed' || p.kind === 'login-refused') {
        const overleaf = p.host === 'git.overleaf.com';
        setAsk({
          host: p.host,
          label,
          overleaf,
          refused: p.kind === 'login-refused' ? (overleaf ? 'Overleaf refused that token. Tokens last a year: an older one may have run out, or been deleted in Overleaf.' : `${p.host} refused that login.`) : null,
          user: login && !overleaf ? login.user : undefined,
        });
        setView('login');
        return;
      }
      // The folder as the card shows it (~/Documents/…), not its full path.
      setProblem(p.kind === 'stopped' ? null : problemText(p, label).split(into).join(`${shown}/${name.trim()}`));
      setView('open');
    }
  };

  return (
    <span className="home-git" onKeyDown={(e) => e.key === 'Escape' && view !== 'getting' && (e.preventDefault(), close())}>
      <button ref={button} type="button" tabIndex={0} className="text-btn bordered" aria-expanded={view !== null} onClick={() => (view ? close() : open())}>
        <FolderGit2 size={15} aria-hidden /> Open from Git…
      </button>
      {view === 'open' && (
        <OpenCard
          link={link}
          onLink={onLink}
          folder={shown}
          name={name}
          onName={(n) => {
            setName(n);
            setNamed(true);
          }}
          onChoose={() => void choose()}
          problem={problem}
          github={null}
          signIn={false}
          onCancel={close}
          onOpen={() => void get(null)}
          className="home-git-card"
        />
      )}
      {view === 'getting' && <GettingCard what="the project" from={remoteOf(url).label} got={got} onStop={() => void git.stop()} className="home-git-card" />}
      {view === 'login' && ask && (
        <LoginCard
          key={`${ask.host}-${ask.refused ?? ''}`}
          label={ask.label}
          host={ask.host}
          overleaf={ask.overleaf}
          refused={ask.refused}
          user={ask.user}
          onOpenOverleaf={() => git.openPage(OVERLEAF_SETTINGS)}
          onCancel={() => setView('open')}
          onContinue={(l) => void get(l)}
          className="home-git-card"
        />
      )}
    </span>
  );
}
