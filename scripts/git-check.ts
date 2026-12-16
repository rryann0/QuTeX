// v0.5 step 6, part a: Git sync with any address, in Playwright's WebKit,
// against a Git server on this Mac that asks for a login
// (scripts/git-server.ts, Git's own `git http-backend`). The page's Git calls
// run the app's own Rust (src-tauri/src/gitapp.rs) through the dev server
// (scripts/dev-git.ts), in a scratch home folder and a scratch keychain file,
// never the login keychain. "The other person" is Git on the command line,
// in another copy. Starts its own Vite server; deletes its scratch folder
// unless a check failed.
//
//   node scripts/git-check.ts          (SAY=1 lists the checks that passed)

import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import type { Page } from 'playwright';
import type { DevHooks } from '../src/App.tsx';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1437, strictPort: true } });
await server.listen();
const base = 'http://localhost:1437';
const browser = await webkit.launch();
let failed = 0;
let passed = 0;

// SAY=1 lists every check that passed too.
function check(name: string, ok: boolean, detail = '') {
  if (ok && process.env.SAY) console.log(`ok: ${name}`);
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAILED: ${name}${detail ? `\n  ${detail}` : ''}`);
  }
}

type Q = Required<DevHooks>['qutex'];
const inPage = <T, A>(page: Page, fn: (q: Q, arg: A) => T | Promise<T>, arg: A) =>
  page.evaluate(
    ([source, a]) => {
      const q = (window as unknown as Required<DevHooks>).qutex;
      return (0, eval)(`(${source})`)(q, a);
    },
    [fn.toString(), arg] as const,
  ) as Promise<T>;

const tmp = mkdtempSync(join(tmpdir(), 'qutex-git-check-'));
const served = join(tmp, 'served');
// The app's settings, scratch and keychain file are kept in tmp/app, its
// home folder is tmp/app/home (scripts/dev-git.ts).
const home = join(tmp, 'app', 'home');
const them = join(tmp, 'them');
mkdirSync(served, { recursive: true });
mkdirSync(join(home, 'Documents'), { recursive: true });

const sh = (args: string[], cwd?: string) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const as = ['-c', 'user.name=Co Author', '-c', 'user.email=co@example.org'];
const DOC = '\\documentclass{article}\n\\begin{document}\n\\section{First}\nAlpha paragraph here.\n\n\\section{Second}\nBeta paragraph here.\n\n\\section{Third}\nGamma paragraph here.\n\\end{document}\n';

// A bare repository in `served`, with `files` in its first commit (none: empty).
function repo(name: string, files: Record<string, string>) {
  sh(['init', '-q', '--bare', '-b', 'main', join(served, name)]);
  if (!Object.keys(files).length) return;
  const w = join(tmp, `seed-${name}`);
  sh(['clone', '-q', join(served, name), w]);
  for (const [f, t] of Object.entries(files)) {
    mkdirSync(join(w, f, '..'), { recursive: true });
    writeFileSync(join(w, f), t);
  }
  sh(['add', '-A'], w);
  sh([...as, 'commit', '-q', '-m', 'Started'], w);
  sh(['push', '-q', 'origin', 'main'], w);
  rmSync(w, { recursive: true, force: true });
}

// The other person's change to one file, pushed.
function theirChange(name: string, file: string, change: (t: string) => string) {
  rmSync(them, { recursive: true, force: true });
  sh(['clone', '-q', join(served, name), them]);
  writeFileSync(join(them, file), change(readFileSync(join(them, file), 'utf8')));
  sh(['add', '-A'], them);
  sh([...as, 'commit', '-q', '-m', 'Their change'], them);
  sh(['push', '-q', 'origin', 'main'], them);
}
const lastCommit = (name: string) => sh(['--git-dir', join(served, name), 'log', '-1', '--format=%s|%an <%ae>']);
const fileThere = (name: string, file: string) => sh(['--git-dir', join(served, name), 'show', `main:${file}`]);

function gitServer(...extra: string[]): Promise<{ child: ChildProcess; port: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn('node', [join(root, 'scripts', 'git-server.ts'), served, '0', 'student:right', ...extra], { stdio: ['ignore', 'pipe', 'inherit'] });
    child.stdout!.once('data', (b: Buffer) => {
      const m = /ready (\d+)/.exec(b.toString());
      if (m) resolve({ child, port: m[1] });
      else reject(new Error(b.toString()));
    });
    child.on('error', reject);
  });
}

repo('paper.git', { 'main.tex': DOC, 'refs.bib': '@misc{a, title={A}}\n' });
repo('empty.git', {});
// A project big enough to be stopped while it comes in from the slow server.
repo('big.git', { 'main.tex': DOC, 'data.txt': Array.from({ length: 150000 }, (_, i) => `${i} ${Math.random()}`).join('\n') });
const plain = await gitServer();
const slow = await gitServer('--slow');
const url = (name: string, s = plain) => `http://127.0.0.1:${s.port}/${name}`;

const post = (page: Page, route: string, body: unknown) =>
  page.evaluate(([r, b]) => fetch(`/__qutex/${r}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) }).then((x) => x.text()), [route, body] as const);

const card = (page: Page, label: string) => page.locator(`[role="dialog"][aria-label="${label}"]`);
const docName = (page: Page) =>
  page
    .locator('.titlebar .docname-text')
    .innerText()
    .catch(() => '');
const syncLine = (page: Page) =>
  page
    .locator('.sb-sync-line')
    .innerText({ timeout: 2000 })
    .catch(() => '');
const notices = (page: Page) => page.locator('.notice-text').allInnerTexts();
const tex = (page: Page) => page.evaluate(() => (window as unknown as { currentTex: () => string }).currentTex());
const waitFor = async (what: () => Promise<boolean>, ms = 20000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await what()) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
};
// Every notice seen while waiting, for a failure's detail.
const seen = new Set<string>();
const noticeHas = (page: Page, text: string, ms = 30000) =>
  waitFor(async () => {
    const now = await notices(page);
    now.forEach((n) => seen.add(n));
    return now.some((n) => n.includes(text));
  }, ms);

// Types `text` at the end of the paragraph that starts with `start`, and
// waits for the save.
async function typeInto(page: Page, start: string, text: string) {
  await page.evaluate(
    ([s, t]) => {
      const ed = (window as unknown as { qutexEditor: import('@tiptap/core').Editor }).qutexEditor;
      let at: number | null = null;
      ed.state.doc.descendants((n, p) => {
        if (at === null && n.isTextblock && n.textContent.startsWith(s)) at = p + n.nodeSize - 1;
        return at === null;
      });
      if (at === null) throw new Error(`no paragraph starting ${s}`);
      ed.chain().insertContentAt(at, t).run();
    },
    [start, text] as const,
  );
  await waitFor(() => inPage(page, (q) => !q.session().getStatus().dirty, null), 10000);
}

async function pressSync(page: Page) {
  await page.locator('.sb-sync button').click();
  await waitFor(async () => !(await page.locator('.sb-sync button').isDisabled()), 30000);
}

async function openDoc(page: Page, path: string, text: string) {
  await inPage(page, (q, [p, t]: string[]) => q.fake.put(p, t), [path, text]);
  await inPage(page, (q, p: string) => q.open(p), path);
  await page.waitForFunction((n) => document.querySelector('.titlebar .docname-text')?.textContent === n, path.split('/').pop(), { timeout: 10000 });
}

try {
  const context = await browser.newContext({ viewport: { width: 1470, height: 956 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => check('no page errors', false, e.message));
  await page.goto(base);
  await page.waitForSelector('.home');
  await post(page, 'git-test', { place: join(tmp, 'app'), fresh: true });

  // ---- Open from Git…, with a login --------------------------------------------
  const openBtn = page.locator('.home-git > button');
  check('Open from Git… is on the home screen', (await openBtn.innerText()).includes('Open from Git…'));
  await openBtn.click();
  const open = card(page, 'Open from Git');
  check('its card opens', await open.isVisible());
  check('Open waits for a link', await open.locator('button:has-text("Open")').isDisabled());
  check('no GitHub sign-in in part a', (await open.locator('text=Sign in with GitHub').count()) === 0);
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill('notalink');
  check('a wrong link is said to be one', (await open.locator('.git-said.warn').innerText()).includes('doesn’t read as a Git address'));
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill(url('nothing.git'));
  check('the link is read as a Git repository on its server', (await open.locator('.git-said').innerText()).includes('A Git repository on 127.0.0.1.'));
  check('the folder is named from the link', (await open.locator('input[aria-label="Folder name"]').inputValue()) === 'nothing');
  check('the folder is in ~/Documents', await waitFor(async () => (await open.locator('.git-path').innerText()) === '~/Documents/'), await open.locator('.git-path').innerText());
  await open.locator('button:has-text("Open")').click();
  // The server asks first, before saying there's no such repository.
  const login = card(page, 'Sign in to 127.0.0.1');
  await login.waitFor({ timeout: 60000 }).catch(async (e) => {
    throw new Error(`${e}\n  The card said: ${await page.locator('.home-git').innerText()}`);
  });
  check('a server that asks who you are gets the login card', (await login.innerText()).includes('127.0.0.1 asks who you are.'));
  await login.locator('button:has-text("Cancel")').click();
  check('Cancel goes back to the link', await open.isVisible());
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill(url('paper.git'));
  check('the name follows the link until typed', (await open.locator('input[aria-label="Folder name"]').inputValue()) === 'paper');
  await open.locator('button:has-text("Open")').click();
  await login.waitFor();
  await login.locator('input[type="text"]').fill('student');
  await login.locator('input[type="password"]').fill('wrong');
  await login.locator('button:has-text("Continue")').click();
  await page.waitForSelector('[aria-label="Sign in to 127.0.0.1"] .git-note.warn', { timeout: 20000 });
  check('a wrong password is refused, and said', (await login.locator('.git-note.warn').innerText()) === '127.0.0.1 refused that login.');
  check('nothing was left in Documents', !existsSync(join(home, 'Documents', 'paper')));
  check('…the user name kept, the password emptied and focused', (await login.locator('input[type="text"]').inputValue()) === 'student' && (await login.locator('input[type="password"]').inputValue()) === '' && (await page.evaluate(() => (document.activeElement as HTMLInputElement | null)?.type)) === 'password');
  await login.locator('input[type="password"]').fill('right');
  await login.locator('input[type="password"]').press('Enter');
  check('the right login opens the project’s document', await waitFor(async () => (await docName(page)) === 'main.tex'));
  const mainTex = join(home, 'Documents', 'paper', 'main.tex');
  check('the project is in ~/Documents/paper', existsSync(mainTex) && existsSync(join(home, 'Documents', 'paper', 'refs.bib')));
  check('the status bar says it is synced', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now'));

  // ---- No name for the history, then Settings' Sync pane -------------------------
  await typeInto(page, 'Alpha', ' Mine one.');
  check('a saved change is said to be not there yet', await waitFor(async () => (await syncLine(page)) === 'Your changes aren’t on 127.0.0.1 yet'));
  await pressSync(page);
  check('with no name for the history, the sync says so', await noticeHas(page, 'Git saves each sync under a name and email, and none is set.'));
  check('…with Open Settings', (await page.locator('.notice button:has-text("Open Settings")').count()) === 1);
  check('…and the status bar says it couldn’t', (await syncLine(page)) === 'Couldn’t sync');
  const settings = await context.newPage();
  await settings.goto(`${base}/?window=settings&pane=sync`);
  await settings.waitForSelector('legend:has-text("Your name in the history")');
  check('the Sync pane is a tab of Settings', (await settings.locator('[role="tab"]:has-text("Sync")').count()) === 1);
  check('the GitHub sign-in waits for part c', (await settings.locator('legend:has-text("GitHub")').count()) === 0);
  check('the login typed is listed as kept', await waitFor(async () => (await settings.locator('.git-logins li').innerText().catch(() => '')).includes('127.0.0.1') && (await settings.locator('.git-logins li').innerText()).includes('As student')));
  await settings.locator('label:has-text("Name") input').fill('A. Student');
  await settings.locator('label:has-text("Email") input').fill('student@example.org');
  await settings.locator('label:has-text("Email") input').press('Enter');
  await settings.waitForTimeout(800);

  // ---- Sync: sent ----------------------------------------------------------------
  await pressSync(page);
  check('Sync sends the change', await noticeHas(page, 'Synced with 127.0.0.1. Your changes are sent.'));
  check('its commit names the block that changed, under the name from Settings', lastCommit('paper.git') === 'Changed a paragraph in “First”|A. Student <student@example.org>', lastCommit('paper.git'));
  check('the server has the change', fileThere('paper.git', 'main.tex').includes('Alpha paragraph here. Mine one.'));
  check('the status bar says synced again', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now'));

  // Sync in the status bar is reached with Tab, its ring inside the window.
  await page.locator('.titlebar .docname').focus();
  let reached: { ring: boolean } | null = null;
  for (let i = 0; i < 80 && !reached; i++) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el?.matches('.sb-sync button')) return null;
      const s = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const out = parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth);
      return { ring: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 && r.bottom + out <= innerHeight };
    });
  }
  check('Tab reaches Sync in the status bar', reached !== null);
  check('…with its focus ring inside the window', !!reached?.ring);

  // ---- Their change: a look, then Sync brings it in with a tag -------------------
  theirChange('paper.git', 'main.tex', (t) => t.replace('Beta paragraph here.', 'Beta paragraph here, theirs.'));
  await inPage(page, (q) => q.gitSync().look(), null);
  check('a look says there are changes there', await waitFor(async () => (await syncLine(page)) === '127.0.0.1 has new changes'));
  check('…and merges nothing', !(await tex(page)).includes('theirs'));
  check('Sync is marked as news', (await page.locator('.sb-sync button.news').count()) === 1);
  await pressSync(page);
  check('Sync brings their change in, and says where', await noticeHas(page, 'Synced with 127.0.0.1. Changed there: a paragraph in “Second”, marked in the margin.'));
  check('the document shows it', await waitFor(async () => (await tex(page)).includes('Beta paragraph here, theirs.')));
  check('the file has it', readFileSync(mainTex, 'utf8').includes('Beta paragraph here, theirs.'));
  check('the block has its tag', await waitFor(async () => (await page.locator('.came-in[data-came="Changed on 127.0.0.1"]').count()) === 1));
  check('…on the block that came in', (await page.locator('.came-in').innerText().catch(() => '')).includes('theirs'));
  check('no “Reloaded” note for a merge', !(await page.locator('.statusbar').innerText()).includes('Reloaded'));
  await typeInto(page, 'Beta', ' Edited here.');
  check('the tag goes once the block is edited', await waitFor(async () => (await page.locator('.came-in').count()) === 0, 3000));

  // ---- Both: a merge, sent -----------------------------------------------------
  await typeInto(page, 'Alpha', ' Mine two.');
  // Git takes changes on lines next to each other for a clash: theirs is in
  // another section.
  theirChange('paper.git', 'main.tex', (t) => t.replace('Gamma paragraph here.', 'Gamma, theirs.'));
  await pressSync(page);
  check('changes on both sides merge, and both are sent', await noticeHas(page, 'Changed there: a paragraph in “Third”, marked in the margin. Yours are sent.'), (await notices(page)).join(' / '));
  check('the merge is committed and sent', lastCommit('paper.git').startsWith('Merged the changes from 127.0.0.1|A. Student'), lastCommit('paper.git'));
  const merged = await tex(page);
  check('the document has both', merged.includes('Mine two.') && merged.includes('Gamma, theirs.') && fileThere('paper.git', 'main.tex') === readFileSync(mainTex, 'utf8').trim());
  check('the block that came in has its tag', await waitFor(async () => (await page.locator('.came-in').count()) === 1, 10000));

  // ---- A clash changes nothing -----------------------------------------------
  theirChange('paper.git', 'main.tex', (t) => t.replace('Mine two.', 'Theirs two.'));
  await typeInto(page, 'Alpha', ' Mine three.');
  // The page's own disk is in memory; Sync puts its text on the real one.
  const mine = await inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? '', mainTex);
  await pressSync(page);
  check('a clash is said', await noticeHas(page, 'main.tex changed in the same lines here and on 127.0.0.1. Nothing here was changed: your version is kept, and nothing was sent.'));
  check('…and the file is as it was', readFileSync(mainTex, 'utf8') === mine);
  check('…and the status bar says it couldn’t sync', (await syncLine(page)) === 'Couldn’t sync');
  check('the tag from the sync before went when Sync was pressed', (await page.locator('.came-in').count()) === 0);

  // ---- A Git folder QuTeX hasn't synced: its first Sync asks ------------------
  // Got with Git itself, so QuTeX has no record of syncing it.
  const cloned = join(home, 'Documents', 'cloned');
  sh(['clone', '-q', join(served, 'paper.git'), cloned]);
  sh(['remote', 'set-url', 'origin', url('paper.git')], cloned);
  const clonedTex = join(cloned, 'main.tex');
  await openDoc(page, clonedTex, readFileSync(clonedTex, 'utf8'));
  check('a Git folder with an address shows Sync', await waitFor(async () => (await page.locator('.sb-sync button').count()) === 1, 10000));
  const question = `Sync main.tex with 127.0.0.1:${plain.port}/paper?`;
  const before = lastCommit('paper.git');
  await inPage(page, (q) => void (q.fake.asked.splice(0), q.fake.answers.push('cancel')), null);
  await page.locator('.sb-sync button').click();
  await page.waitForTimeout(800);
  const firstAsked = await inPage(page, (q) => q.fake.asked.splice(0), null);
  check('its first Sync asks, naming the address', firstAsked.includes(question), firstAsked.join(' / '));
  check('…and Cancel sends nothing', lastCommit('paper.git') === before && (await syncLine(page)) !== 'Synced with 127.0.0.1 just now');
  await pressSync(page);
  check('Sync, answered yes, goes on', await noticeHas(page, 'Synced with 127.0.0.1. Nothing new there.'), (await notices(page)).join(' / '));
  await inPage(page, (q) => void q.fake.asked.splice(0), null);
  await pressSync(page);
  check('…and isn’t asked again', !(await inPage(page, (q) => q.fake.asked.splice(0), null)).includes(question));

  // ---- File > Sync on a document that doesn't sync; Sync with a Git address… ----
  const notes = join(home, 'Documents', 'notes', 'notes.tex');
  mkdirSync(join(home, 'Documents', 'notes'), { recursive: true });
  await openDoc(page, notes, DOC.replace('Alpha', 'Notes'));
  check('no Sync in the status bar for a document that doesn’t sync', await waitFor(async () => (await page.locator('.sb-sync').count()) === 0, 3000));

  // A test file of this repository (which has an address), opened and
  // edited in the page: the dev server leaves Git and the real file alone.
  const fixture = join(root, 'tests', 'fixtures', 'grover-sample.tex');
  const fixtureText = readFileSync(fixture, 'utf8');
  await openDoc(page, fixture, fixtureText);
  await typeInto(page, 'We are given', ' Typed by the check.');
  await page.waitForTimeout(1500);
  check('a file outside the dev server’s home: no Sync', (await page.locator('.sb-sync').count()) === 0);
  check('…and the real file is untouched', readFileSync(fixture, 'utf8') === fixtureText);
  await openDoc(page, notes, DOC.replace('Alpha', 'Notes'));
  await page.evaluate(() => (window as unknown as { qutexSyncMenu: () => void }).qutexSyncMenu());
  const connect = card(page, 'Sync with a Git address');
  check('File > Sync opens the Document panel at Sync with a Git address…', await waitFor(() => connect.isVisible(), 5000));
  check('Connect waits for an address', await connect.locator('button:has-text("Connect")').isDisabled());
  await connect.locator('input').fill(url('empty.git'));
  await connect.locator('button:has-text("Connect")').click();
  check('an empty repository gets the document, with the login kept', await noticeHas(page, 'Synced with 127.0.0.1. Your changes are sent.'));
  check('…its first commit named for it', lastCommit('empty.git') === 'Started notes.tex|A. Student <student@example.org>', lastCommit('empty.git'));
  check('…and Sync is in the status bar now', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now'));
  check('…and the panel says where', (await page.locator('.dp-sync-line').innerText()).includes('With 127.0.0.1, branch main.'));

  // One that already has files.
  const other = join(home, 'Documents', 'other', 'other.tex');
  mkdirSync(join(home, 'Documents', 'other'), { recursive: true });
  await openDoc(page, other, DOC.replace('Alpha', 'Other'));
  await page.locator('.titlebar .docname').click();
  await page.locator('button:has-text("Sync with a Git address…")').click();
  await connect.locator('input').fill(url('empty.git'));
  await connect.locator('button:has-text("Connect")').click();
  const hasFiles = page.locator('.git-there');
  check('a repository with files shows them', await waitFor(() => hasFiles.isVisible(), 20000));
  check('…by name', (await hasFiles.innerText()).includes('notes.tex'));
  check('…and nothing was made here', !existsSync(join(home, 'Documents', 'other', '.git')));
  await page.locator('button:has-text("Put beside them")').click();
  check('Put beside them sends it beside them', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now', 30000));
  check('…both are there and here', fileThere('empty.git', 'other.tex').includes('Other paragraph') && existsSync(join(home, 'Documents', 'other', 'notes.tex')));

  // A document in Documents itself.
  const loose = join(home, 'Documents', 'loose.tex');
  await openDoc(page, loose, DOC);
  await page.evaluate(() => (window as unknown as { qutexSyncMenu: () => void }).qutexSyncMenu());
  await connect.locator('input').fill(url('empty.git'));
  await connect.locator('button:has-text("Connect")').click();
  check('Documents itself never becomes a repository', await waitFor(async () => (await connect.locator('.git-note.warn').innerText().catch(() => '')).includes('Move the document into a folder of its own first')));
  check('…nothing made there', !existsSync(join(home, 'Documents', '.git')));

  // ---- Forget, then a sync asks again ----------------------------------------
  await settings.reload();
  await settings.waitForSelector('.git-logins li');
  await settings.locator('.git-logins button:has-text("Forget")').click();
  check('Forget takes the login out', await waitFor(async () => (await settings.locator('text=None yet. QuTeX asks the first time a server wants one.').count()) === 1, 5000));
  await openDoc(page, notes, readFileSync(notes, 'utf8'));
  await typeInto(page, 'Notes', ' More.');
  await pressSync(page);
  const ask = card(page, 'Sign in to 127.0.0.1');
  check('a sync with no login kept opens the panel at the login card', await waitFor(() => ask.isVisible(), 20000));
  await ask.locator('input[type="text"]').fill('student');
  await ask.locator('input[type="password"]').fill('right');
  await ask.locator('button:has-text("Continue")').click();
  // other.tex was put beside notes.tex there above: it comes in.
  check('…and goes on with the login typed', await noticeHas(page, 'Synced with 127.0.0.1. Changed there: other.tex. Yours are sent.'), `${[...seen].join(' / ')} | ${await syncLine(page)} | ${await page.locator('.doc-panel').innerText().catch(() => 'no panel')}`);
  check('…which is kept again', (await post(page, 'git', { call: 'settings' })).includes('"host":"127.0.0.1"'));

  // ---- Stop, and a server that isn't there --------------------------------------
  // The Home button: the home screen in this window (his ask, 2026-12-15).
  await page.getByRole('button', { name: 'Home' }).first().click();
  check('the Home button shows the home screen here', await waitFor(async () => (await page.locator('.home').count()) === 1, 5000));
  await page.locator('.home-git > button').click();
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill(url('big.git', slow));
  await open.locator('button:has-text("Open")').click();
  const getting = card(page, 'Open from Git');
  check('the project coming in shows how much', await waitFor(async () => /so far\.$/.test(await getting.locator('.git-note').innerText().catch(() => '')), 60000), await page.locator('.home-git').innerText().catch(() => 'no card'));
  await getting.locator('button:has-text("Stop")').click();
  check('Stop goes back to the link', await waitFor(async () => (await open.locator('button:has-text("Open")').count()) === 1, 20000));
  check('…leaving no folder', !existsSync(join(home, 'Documents', 'big')));
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill(url('paper.git'));
  await open.locator('button:has-text("Open")').click();
  check('a folder that has files is refused, by its short name', await waitFor(async () => (await open.locator('.git-note.warn').innerText().catch(() => '')) === '~/Documents/paper already has files in it. Pick another name.', 20000), await page.locator('.home-git').innerText());
  await open.locator('input[placeholder="An Overleaf project, or a Git address"]').fill('http://127.0.0.1:9/elsewhere.git');
  await open.locator('button:has-text("Open")').click();
  check('a server that isn’t there is said', await waitFor(async () => (await open.locator('.git-note.warn').innerText().catch(() => '')).startsWith('QuTeX couldn’t reach 127.0.0.1.'), 40000), await page.locator('.home-git').innerText());
  await page.keyboard.press('Escape');
  check('Esc closes the card', (await open.count()) === 0);
  // File > Open from Git…, as the home window hears it from the back end.
  await inPage(page, (q) => q.openGitMenu(), null);
  check('File > Open from Git… opens the card', await waitFor(() => open.isVisible(), 3000));
  check('…its link field ready to type in', await waitFor(async () => (await page.evaluate(() => document.activeElement?.getAttribute('placeholder'))) === 'An Overleaf project, or a Git address', 3000));
  await page.keyboard.press('Escape');
} catch (e) {
  check('the check ran to the end', false, String(e instanceof Error ? e.stack : e));
} finally {
  plain.child.kill();
  slow.child.kill();
  await browser.close();
  await server.close();
  if (failed === 0) rmSync(tmp, { recursive: true, force: true });
  else console.log(`Kept for a look: ${tmp}`);
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
