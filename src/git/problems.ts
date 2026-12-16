// Git sync (v0.5 step 6): why a sync, a look or Open from Git… didn't work,
// in words. `label` names the other side ("Overleaf", "GitHub", a server).
// The text follows "Couldn’t sync with Overleaf: " in the status bar and its
// notice, and stands alone in a card.

import type { Problem } from './api.ts';
import { listed } from './changes.ts';

const files = (list: string[]) => (list.length <= 3 ? listed(list) : `${listed(list.slice(0, 3))} and ${list.length - 3} more`);

export function problemText(p: Problem, label: string): string {
  switch (p.kind) {
    case 'login-needed':
      return `${p.host} asks who you are.`;
    case 'login-refused':
      return `${p.host} refused the login.`;
    case 'unreachable':
      return `QuTeX couldn’t reach ${p.host || label}. Your changes are saved on this Mac; Sync again once you’re online.`;
    case 'not-found':
      return `${p.host} has no repository at that address, or it isn’t yours to see.`;
    case 'clash':
      return `${files(p.files)} changed in the same lines here and on ${label}. Nothing here was changed: your version is kept, and nothing was sent.`;
    case 'in-the-way':
      return `${label} added ${files(p.files)}, which ${p.files.length === 1 ? 'is' : 'are'} here already but not in Git. Move or rename yours, then Sync again.`;
    case 'has-files':
      return `That repository already has files: ${files(p.files)}.`;
    case 'no-name':
      return 'Git saves each sync under a name and email, and none is set. Put yours in Settings’ Sync pane.';
    case 'not-here':
      return p.why;
    case 'stopped':
      return 'Stopped.';
    case 'other':
      return p.message.endsWith('.') ? p.message : `${p.message}.`;
  }
}
