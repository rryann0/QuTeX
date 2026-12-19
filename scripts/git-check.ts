// v0.5 step 6, parts a to c: Git sync with any address, clashes settled
// block by block, and GitHub's sign-in, repositories and Put on GitHub
// (against the same server standing in for GitHub), in Playwright's WebKit,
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
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import zlib from 'node:zlib';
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
// For the clashes of part b: a preamble, a figure and a .bib.
const CLASH_DOC =
  '\\documentclass{article}\n\\usepackage{graphicx}\n\\begin{document}\n\\section{First}\nAlpha paragraph here.\n\n\\section{Second}\nBeta paragraph here.\n\n' +
  '\\begin{figure}[ht]\n  \\centering\n  \\includegraphics[width=0.5\\linewidth]{fig.png}\n  \\caption{A figure.}\n\\end{figure}\n\n\\section{Third}\nGamma paragraph here.\n\\end{document}\n';
const PARTS_DOC = '\\documentclass{article}\n\\begin{document}\n\\input{chapter}\n\nLast paragraph.\n\\end{document}\n';
const CHAPTER = '\\section{Chapter}\nChapter paragraph.\n\nSecond chapter paragraph.\n';
repo('parts.git', { 'main.tex': PARTS_DOC, 'chapter.tex': CHAPTER });
const BIB = '@misc{a,\n  title = {A},\n}\n\n@misc{b,\n  title = {B},\n}\n';
const [GREY, MINE_PNG, THEIRS_PNG] = [png(200, 200, 200), png(40, 90, 200), png(220, 120, 30)];
repo('clash.git', { 'main.tex': CLASH_DOC, 'refs.bib': BIB });
{
  // The picture, added as bytes.
  const w = join(tmp, 'seed-fig');
  sh(['clone', '-q', join(served, 'clash.git'), w]);
  writeFileSync(join(w, 'fig.png'), GREY);
  sh(['add', '-A'], w);
  sh([...as, 'commit', '-q', '-m', 'The figure'], w);
  sh(['push', '-q', 'origin', 'main'], w);
  rmSync(w, { recursive: true, force: true });
}
repo('empty.git', {});
// A project big enough to be stopped while it comes in from the slow server.
repo('big.git', { 'main.tex': DOC, 'data.txt': Array.from({ length: 150000 }, (_, i) => `${i} ${Math.random()}`).join('\n') });
let gh: ChildProcess | null = null;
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
  await page.locator('.sb-sync .sb-btn').click();
  await waitFor(async () => !(await page.locator('.sb-sync .sb-btn').isDisabled()), 30000);
}

// Sync, for one that ends in a clash (Sync then waits for the picks).
async function syncToClash(page: Page) {
  await page.locator('.sb-sync .sb-btn').click();
  await waitFor(async () => (await syncLine(page)).startsWith('Pick a version'), 30000);
}

// A PNG of one colour, made here, for a picture both sides change.
function png(r: number, g: number, b: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const w = 40;
  const h = 24;
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => [r, g, b]).flat())]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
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
  await page.getByRole('button', { name: /^Paper/ }).focus();
  check('and closes once the keyboard is elsewhere', await waitFor(async () => !(await open.isVisible()), 3000));
  await openBtn.click();
  check('Open waits for a link', await open.locator('button:has-text("Open")').isDisabled());
  check('with QuTeX’s Client ID, Open from Git… offers Sign in with GitHub…', await waitFor(async () => (await open.locator('text=Sign in with GitHub').count()) === 1, 10000));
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
  check('Settings has a GitHub group, signed out', await waitFor(async () => (await settings.locator('legend:has-text("GitHub")').count()) === 1, 10000));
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
      if (!el?.matches('.sb-sync .sb-btn')) return null;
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
  check('Sync is marked as news', (await page.locator('.sb-sync .sb-btn.news').count()) === 1);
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

  // ---- Part b: a paragraph changed on both sides, Keep theirs ------------------
  theirChange('paper.git', 'main.tex', (t) => t.replace('Mine two.', 'Theirs two.'));
  await typeInto(page, 'Alpha', ' Mine three.');
  const sentBefore = lastCommit('paper.git');
  await syncToClash(page);
  check('a clash is said, with Show it', await noticeHas(page, 'A paragraph was changed both here and on 127.0.0.1. Their other changes are in. Pick the version to keep, and Sync sends the result.'), [...seen].join(' / '));
  check('…the status bar counts what to pick', (await syncLine(page)) === 'Pick a version: 1 paragraph', await syncLine(page));
  check('…Sync waits for the pick', await page.locator('.sb-sync .sb-btn').isDisabled());
  check('…nothing was sent', lastCommit('paper.git') === sentBefore);
  check('the tag from the sync before went when Sync was pressed', (await page.locator('.came-in').count()) === 0);
  check('this side’s paragraph is outlined as Yours', await waitFor(async () => (await page.locator('.block.clash[data-clash="Yours"]').innerText().catch(() => '')).includes('Mine three.'), 10000));
  const box = page.locator('.clash-theirs');
  check('…their version under it, who and when', (await box.locator('.clash-head').innerText()) === 'On 127.0.0.1, by Co Author, just now', await box.locator('.clash-head').innerText());
  check('…the words that differ marked', (await box.locator('mark.clash-word').allInnerTexts()).join(' ').includes('Theirs'), (await box.locator('mark.clash-word').allInnerTexts()).join(' | '));
  check('…with Keep yours and Keep 127.0.0.1’s', (await box.locator('button').allInnerTexts()).join('|') === 'Keep yours|Keep 127.0.0.1’s', (await box.locator('button').allInnerTexts()).join('|'));
  // The buttons are reached with Tab, with a visible ring.
  await page.locator('.titlebar .docname').focus();
  let ringed: boolean | null = null;
  for (let i = 0; i < 120 && ringed === null; i++) {
    await page.keyboard.press('Tab');
    ringed = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el?.closest('.clash-theirs') || el.tagName !== 'BUTTON') return null;
      const st = getComputedStyle(el);
      return st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0;
    });
  }
  check('Tab reaches Keep yours on the page', ringed !== null);
  check('…with its focus ring', !!ringed);
  // The status bar's "Pick a version…" is a button, reached with Tab too.
  await page.locator('.titlebar .docname').focus();
  let lineRing: boolean | null = null;
  for (let i = 0; i < 160 && lineRing === null; i++) {
    await page.keyboard.press('Tab');
    lineRing = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el?.classList.contains('sb-line-btn')) return null;
      const st = getComputedStyle(el);
      return st.outlineStyle !== 'none' && parseFloat(st.outlineWidth) > 0;
    });
  }
  check('Tab reaches the status bar’s Pick a version…', lineRing !== null);
  check('…with its focus ring', !!lineRing);
  await box.locator('button:has-text("Keep 127.0.0.1’s")').click();
  check('Keep theirs puts their paragraph in', await waitFor(async () => (await tex(page)).includes('Alpha paragraph here. Mine one. Theirs two.') && !(await tex(page)).includes('Mine three.')), await tex(page));
  check('…the outline goes', (await page.locator('.block.clash, .clash-theirs').count()) === 0);
  check('…and the status bar says Sync sends it', await waitFor(async () => (await syncLine(page)) === 'Picked: Sync sends the result'));
  await pressSync(page);
  check('Sync sends the merge', await noticeHas(page, 'Synced with 127.0.0.1. The versions you picked are sent.'), [...seen].join(' / '));
  check('…committed with both sides as parents', lastCommit('paper.git').startsWith('Merged the changes from 127.0.0.1|A. Student') && sh(['--git-dir', join(served, 'paper.git'), 'log', '-1', '--format=%p']).split(' ').length === 2, lastCommit('paper.git'));
  check('…the server has the file as it is here', fileThere('paper.git', 'main.tex') === readFileSync(mainTex, 'utf8').trim());
  check('…and the merge is over', !existsSync(join(home, 'Documents', 'paper', '.git', 'MERGE_HEAD')) && !existsSync(join(home, 'Documents', 'paper', '.git', 'QUTEX_PICKS')));
  check('…and the status bar says synced', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now'));

  // ---- Part b: the preamble, a paragraph deleted there, paragraphs added at the
  // same spot, a .bib reference and a picture, all at once ------------------------
  const clashDir = join(home, 'Documents', 'clash');
  sh(['clone', '-q', join(served, 'clash.git'), clashDir]);
  sh(['remote', 'set-url', 'origin', url('clash.git')], clashDir);
  const clashTex = join(clashDir, 'main.tex');
  await openDoc(page, clashTex, CLASH_DOC);
  await pressSync(page);
  check('the second project syncs', await noticeHas(page, 'Synced with 127.0.0.1. Nothing new there.'), [...seen].join(' / '));
  // Theirs.
  rmSync(them, { recursive: true, force: true });
  sh(['clone', '-q', join(served, 'clash.git'), them]);
  writeFileSync(
    join(them, 'main.tex'),
    CLASH_DOC.replace('\\usepackage{graphicx}\n', '\\usepackage{graphicx}\n\\usepackage{braket}\n')
      .replace('Alpha paragraph here.', 'Alpha, theirs.')
      .replace('\\section{Second}\nBeta paragraph here.\n\n', '\\section{Second}\n')
      .replace('Gamma paragraph here.\n', 'Gamma paragraph here.\n\nDelta, theirs.\n'),
  );
  writeFileSync(join(them, 'refs.bib'), BIB.replace('{A}', '{A, theirs}'));
  writeFileSync(join(them, 'fig.png'), THEIRS_PNG);
  sh(['add', '-A'], them);
  sh([...as, 'commit', '-q', '-m', 'Their changes'], them);
  sh(['push', '-q', 'origin', 'main'], them);
  // Mine: the document through the page, the others on disk.
  const minePut = CLASH_DOC.replace('\\usepackage{graphicx}\n', '\\usepackage{graphicx}\n\\usepackage{amsmath}\n')
    .replace('Beta paragraph here.', 'Beta paragraph here, mine.')
    .replace('Gamma paragraph here.\n', 'Gamma paragraph here.\n\nDelta, mine.\n');
  await inPage(page, (q, [p, t]: string[]) => q.fake.put(p, t), [clashTex, minePut]);
  check('my changes are in the page', await waitFor(async () => (await tex(page)) === minePut, 10000), await tex(page));
  writeFileSync(join(clashDir, 'refs.bib'), BIB.replace('{A}', '{A, mine}'));
  writeFileSync(join(clashDir, 'fig.png'), MINE_PNG);
  await syncToClash(page);
  check('the clashes are said', await noticeHas(page, 'were changed both here and on 127.0.0.1. Their other changes are in.'), [...seen].join(' / '));
  check('…counted in the status bar', (await syncLine(page)) === 'Pick a version: 1 picture, the preamble, 2 paragraphs and 1 reference', await syncLine(page));
  check('their change that didn’t clash is in, with its tag', (await tex(page)).includes('Alpha, theirs.') && (await page.locator('.came-in[data-came="Changed on 127.0.0.1"]').innerText().catch(() => '')).includes('Alpha, theirs.'));
  check('the paragraph deleted there is outlined, Keep it and Delete it', await waitFor(async () => (await page.locator('.clash-theirs[data-kind="deleted-there"] button').allInnerTexts()).join('|') === 'Keep it|Delete it', 5000));
  check('…its head says deleted there', (await page.locator('.clash-theirs[data-kind="deleted-there"] .clash-head').innerText()).startsWith('Deleted on 127.0.0.1'));
  const added = page.locator('.clash-theirs[data-kind="added"]');
  check('the paragraphs added at the same spot: Keep yours, theirs or both', (await added.locator('button').allInnerTexts()).join('|') === 'Keep yours|Keep 127.0.0.1’s|Keep both');
  const figBox = page.locator('.block.clash + .clash-theirs, .clash-theirs:has(.clash-picture-box)');
  check('their picture is under the figure', await waitFor(async () => (await page.locator('.clash-theirs img.clash-picture').count()) === 1, 10000), await figBox.innerText().catch(() => 'no box'));
  // Show it, then the status bar's "Pick a version…": each one waiting in
  // reading order, on the page and then in the Document panel, and round
  // again. What is brought into view is noted as it scrolls.
  await page.evaluate(() => {
    const w = window as unknown as { shown: string[] };
    w.shown = [];
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element, how?: boolean | ScrollIntoViewOptions) {
      w.shown.push(this.textContent ?? '');
      return scroll.call(this, how);
    };
  });
  const lastShown = () => page.evaluate(() => (window as unknown as { shown: string[] }).shown.at(-1) ?? '');
  await page.locator('.notice button:has-text("Show it")').first().click();
  check('Show it brings the first one in reading order into view', await waitFor(async () => (await lastShown()).startsWith('Beta paragraph here, mine.'), 5000), await lastShown());
  check('…and its notice goes', await waitFor(async () => (await page.locator('.notice:has-text("Show it")').count()) === 0, 3000));
  for (const [what, text] of [
    ['the figure', 'A figure.'],
    ['the paragraphs added at the same spot', 'Delta, mine.'],
    ['the preamble, in the Document panel', 'The preamble'],
    ['the reference, in the Document panel', 'in refs.bib'],
    ['round again to the first', 'Beta paragraph here, mine.'],
  ]) {
    await page.locator('.sb-line-btn').click();
    check(`Pick a version… in the status bar shows the next: ${what}`, await waitFor(async () => (await lastShown()).includes(text), 5000), (await lastShown()).slice(0, 80));
  }
  // The Document panel lists them all.
  if (!(await page.locator('.dp-picks').count())) await page.locator('.titlebar .docname').click();
  const picks = page.locator('.dp-pick');
  check('the Document panel lists each pick', await waitFor(async () => (await picks.count()) === 5, 5000), String(await picks.count()));
  check('…Sync now waits for them', await page.locator('.dp-sync-acts button:has-text("Sync now")').isDisabled());
  const pre = picks.filter({ hasText: 'The preamble' });
  check('…the preamble with both versions as LaTeX', (await pre.locator('pre.clash-latex').allInnerTexts()).join('|') === '\\usepackage{amsmath}|\\usepackage{braket}', (await pre.locator('pre.clash-latex').allInnerTexts()).join('|'));
  const ref = picks.filter({ hasText: 'in refs.bib' });
  check('…the reference, who changed it there', (await ref.locator('.dp-pick-by').innerText()).startsWith('By Co Author there'), await ref.innerText());
  check('…a pick on the page has Show on the page', (await picks.filter({ hasText: 'Changed here, deleted on 127.0.0.1' }).locator('button:has-text("Show on the page")').count()) === 1);
  // Picks: Keep both in the preamble, Delete it, Keep both on the page, and
  // Keep theirs for the reference.
  await pre.locator('button:has-text("Keep both")').click();
  check('Keep both in the preamble puts theirs first', await waitFor(async () => (await tex(page)).includes('\\usepackage{graphicx}\n\\usepackage{braket}\n\\usepackage{amsmath}\n'), 5000));
  check('…and says what was kept', await waitFor(async () => (await pre.locator('.dp-pick-line').innerText().catch(() => '')) === 'Kept both.', 3000));
  await page.locator('.clash-theirs[data-kind="deleted-there"] button:has-text("Delete it")').click();
  check('Delete it takes the paragraph out', await waitFor(async () => !(await tex(page)).includes('Beta paragraph'), 5000));
  await page.locator('.clash-theirs[data-kind="added"] button:has-text("Keep both")').click();
  check('Keep both on the page: theirs, then mine', await waitFor(async () => (await tex(page)).includes('Delta, theirs.\n\nDelta, mine.'), 5000), await tex(page));
  await ref.locator('button:has-text("Keep 127.0.0.1’s")').click();
  check('Keep theirs for the reference writes the .bib', await waitFor(async () => readFileSync(join(clashDir, 'refs.bib'), 'utf8') === BIB.replace('{A}', '{A, theirs}'), 5000), readFileSync(join(clashDir, 'refs.bib'), 'utf8'));
  check('one left in the status bar', await waitFor(async () => (await syncLine(page)) === 'Pick a version: 1 picture', 3000), await syncLine(page));
  // Closed and opened again: the merge waits, the picks kept. (The file as
  // the window saved it on closing.)
  await page.getByRole('button', { name: 'Home' }).first().click();
  await page.waitForSelector('.home');
  const keptText = await inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? '', clashTex);
  check('the picks on the page were saved', keptText.includes('\\usepackage{braket}\n\\usepackage{amsmath}') && !keptText.includes('Beta') && keptText.includes('Delta, theirs.\n\nDelta, mine.'), keptText);
  await openDoc(page, clashTex, keptText);
  check('opened again, the picks are kept', await waitFor(async () => (await syncLine(page)) === 'Pick a version: 1 picture', 10000), await syncLine(page));
  check('…and the picture still waits under its figure', await waitFor(async () => (await page.locator('.clash-theirs img.clash-picture').count()) === 1, 10000));
  await page.locator('.clash-theirs:has(img.clash-picture) button:has-text("Keep 127.0.0.1’s")').click();
  check('Keep theirs for the picture puts their file in', await waitFor(async () => readFileSync(join(clashDir, 'fig.png')).equals(THEIRS_PNG), 5000));
  check('…and every version is picked', await waitFor(async () => (await syncLine(page)) === 'Picked: Sync sends the result', 3000), await syncLine(page));
  await pressSync(page);
  check('Sync sends them all', await noticeHas(page, 'Synced with 127.0.0.1. The versions you picked are sent.'), [...seen].join(' / '));
  const there = fileThere('clash.git', 'main.tex');
  check('…the server has the document as it is here', there === readFileSync(clashTex, 'utf8').trim(), there);
  check('…with every pick', there.includes('\\usepackage{braket}\n\\usepackage{amsmath}') && there.includes('Alpha, theirs.') && !there.includes('Beta') && there.includes('Delta, theirs.\n\nDelta, mine.'));
  check('…their reference and their picture', fileThere('clash.git', 'refs.bib').includes('{A, theirs}') && execFileSync('git', ['--git-dir', join(served, 'clash.git'), 'show', 'main:fig.png']).equals(THEIRS_PNG));

  // ---- A document in several files (v0.5 step 7): one it brings in is sent,
  // and a clash in it is picked in the Document panel ------------------------------
  const partsDir = join(home, 'Documents', 'parts');
  sh(['clone', '-q', join(served, 'parts.git'), partsDir]);
  sh(['remote', 'set-url', 'origin', url('parts.git')], partsDir);
  const partsTex = join(partsDir, 'main.tex');
  await inPage(page, (q, [p, t]: string[]) => q.fake.put(p, t), [join(partsDir, 'chapter.tex'), CHAPTER]);
  await openDoc(page, partsTex, PARTS_DOC);
  check('the file it brings in is on the page', await waitFor(async () => (await page.locator('.ProseMirror h2').allInnerTexts()).join().includes('Chapter'), 5000));
  await pressSync(page);
  await typeInto(page, 'Chapter paragraph', ' Mine.');
  theirChange('parts.git', 'main.tex', (t) => t.replace('Last paragraph.', 'Last paragraph, theirs.'));
  await pressSync(page);
  check('a change in a file it brings in is sent', await waitFor(async () => fileThere('parts.git', 'chapter.tex').includes('Chapter paragraph. Mine.'), 5000), fileThere('parts.git', 'chapter.tex'));
  check('…and theirs in the document is tagged on its own block', await waitFor(async () => (await page.locator('.came-in').allInnerTexts()).join('|').includes('Last paragraph, theirs.') && (await page.locator('.came-in').count()) === 1, 5000), (await page.locator('.came-in').allInnerTexts()).join('|'));
  theirChange('parts.git', 'chapter.tex', (t) => t.replace('Mine.', 'Theirs now.'));
  await typeInto(page, 'Chapter paragraph', ' Mine too.');
  await syncToClash(page);
  if (!(await page.locator('.dp-picks').count())) await page.locator('.titlebar .docname').click();
  const chapterPick = page.locator('.dp-pick').filter({ hasText: 'chapter.tex' });
  check('a clash in that file waits in the Document panel', await waitFor(async () => (await chapterPick.count()) === 1, 5000));
  await typeInto(page, 'Second chapter', ' Typed while it waited.');
  await chapterPick.locator('button:has-text("Keep 127.0.0.1’s")').click();
  const chapterNow = () => inPage(page, (q, p: string) => q.fake.files.get(p)?.text ?? '', join(partsDir, 'chapter.tex'));
  check('Keep theirs changes that file and keeps what was typed since', await waitFor(async () => /Theirs now\./.test(await chapterNow()) && !/Mine too/.test(await chapterNow()) && (await chapterNow()).includes('Typed while it waited.'), 5000), await chapterNow());
  check('…and the page shows it', await waitFor(async () => (await page.locator('.ProseMirror').innerText()).includes('Theirs now.'), 5000));
  await pressSync(page);
  check('Sync sends it', await waitFor(async () => fileThere('parts.git', 'chapter.tex') === readFileSync(join(partsDir, 'chapter.tex'), 'utf8').trim() && fileThere('parts.git', 'chapter.tex').includes('Theirs now.'), 5000), fileThere('parts.git', 'chapter.tex'));

  // ---- A Git folder QuTeX hasn't synced: its first Sync asks ------------------
  // Got with Git itself, so QuTeX has no record of syncing it.
  const cloned = join(home, 'Documents', 'cloned');
  sh(['clone', '-q', join(served, 'paper.git'), cloned]);
  sh(['remote', 'set-url', 'origin', url('paper.git')], cloned);
  const clonedTex = join(cloned, 'main.tex');
  await openDoc(page, clonedTex, readFileSync(clonedTex, 'utf8'));
  check('a Git folder with an address shows Sync', await waitFor(async () => (await page.locator('.sb-sync .sb-btn').count()) === 1, 10000));
  const question = `Sync main.tex with 127.0.0.1:${plain.port}/paper?`;
  const before = lastCommit('paper.git');
  await inPage(page, (q) => void (q.fake.asked.splice(0), q.fake.answers.push('cancel')), null);
  await page.locator('.sb-sync .sb-btn').click();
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

  // ---- Part c: GitHub, against the server standing in for it ----------------------
  // Its own home and keychain; tokens run out after 3 seconds, so Git's
  // login has to be refreshed.
  const ghRoot = join(tmp, 'github');
  const seedGh = (name: string, isPrivate: boolean) => {
    sh(['init', '-q', '--bare', '-b', 'main', join(ghRoot, 'a-student', `${name}.git`)]);
    if (isPrivate) writeFileSync(join(ghRoot, 'a-student', `${name}.git`, 'qutex-private'), '');
    const w = join(tmp, `seed-gh-${name}`);
    sh(['clone', '-q', join(ghRoot, 'a-student', `${name}.git`), w]);
    writeFileSync(join(w, 'main.tex'), DOC);
    sh(['add', '-A'], w);
    sh([...as, 'commit', '-q', '-m', 'Started'], w);
    sh(['push', '-q', 'origin', 'main'], w);
    rmSync(w, { recursive: true, force: true });
  };
  mkdirSync(join(ghRoot, 'a-student'), { recursive: true });
  seedGh('notes', false);
  seedGh('thesis', true);
  const ghPort = await new Promise<string>((resolve, reject) => {
    gh = spawn('node', [join(root, 'scripts', 'git-server.ts'), ghRoot, '0', 'a-student:unused', '--github', '--expire=3'], { stdio: ['ignore', 'pipe', 'inherit'] });
    gh.stdout!.once('data', (b: Buffer) => (/ready (\d+)/.exec(b.toString()) ? resolve(/ready (\d+)/.exec(b.toString())![1]) : reject(new Error(b.toString()))));
  });
  const ghBase = `http://127.0.0.1:${ghPort}`;
  const ghHome = join(tmp, 'gh', 'home');
  mkdirSync(join(ghHome, 'Documents'), { recursive: true });
  await post(page, 'git-test', { place: join(tmp, 'gh'), fresh: true, github: ghBase });
  const answer = (code: string, yes: boolean) => fetch(`${ghBase}/login/device?code=${encodeURIComponent(code)}&answer=${yes ? 'yes' : 'no'}`).then((r) => r.text());
  const codeShown = (where: Page) =>
    waitFor(async () => (await where.locator('.git-code-text').count()) === 1, 15000).then(async (ok) => (ok ? where.locator('.git-code-text').innerText() : ''));

  await page.getByRole('button', { name: 'Home' }).first().click();
  await waitFor(async () => (await page.locator('.home').count()) === 1, 5000);
  await page.locator('.home-git > button').click();
  const signInBtn = open.locator('button:has-text("Sign in with GitHub…")');
  check('with a Client ID, Open from Git… offers Sign in with GitHub…', await waitFor(async () => (await signInBtn.count()) === 1, 10000), await open.innerText());
  // Cancel while waiting for the code to be typed.
  await signInBtn.click();
  const codeCard = card(page, 'Sign in with GitHub');
  let code = await codeShown(page);
  check('the sign-in shows a code to type on GitHub', /^QTX\d+-CHEK$/.test(code), code);
  check('…and opens GitHub’s page', (await inPage(page, (q) => q.gitPages(), null)).includes(`${ghBase}/login/device`));
  await codeCard.locator('button:has-text("Copy")').click();
  check('Copy puts the code on the pasteboard, and says so', (await inPage(page, (q) => q.gitCopied(), null)).includes(code) && (await codeCard.locator('button:has-text("Copied")').count()) === 1);
  await codeCard.locator('button:has-text("Cancel")').click();
  check('Cancel goes back to the card', await waitFor(async () => (await signInBtn.count()) === 1, 5000));
  check('…and the code no longer signs in', (await answer(code, true)).includes('Answered') && (await post(page, 'git', { call: 'settings' })).includes('"github":null'));
  // Said no on GitHub's page.
  await signInBtn.click();
  code = await codeShown(page);
  await answer(code, false);
  check('a no on GitHub’s page is said', await waitFor(async () => (await codeCard.locator('.git-note.warn').innerText().catch(() => '')).startsWith('GitHub’s page was told not to let QuTeX in'), 15000), await codeCard.innerText().catch(() => 'no card'));
  await codeCard.locator('button:has-text("Close")').click();
  // Signed in: the repositories.
  await signInBtn.click();
  code = await codeShown(page);
  await answer(code, true);
  const repos = open.locator('.git-repos [role="option"]');
  check('signed in, the card lists the repositories', await waitFor(async () => (await repos.count()) === 2, 15000), await open.innerText().catch(() => 'no card'));
  check('…signed in as a-student', (await open.innerText()).includes('Or one of your repositories on GitHub, signed in as a-student'));
  check('…private ones marked', (await open.locator('.git-repos li:has-text("a-student/thesis") .tag').innerText()).includes('Private') && (await open.locator('.git-repos li:has-text("a-student/notes") .tag').count()) === 0);
  await open.locator('input[aria-label="Find a repository"]').fill('the');
  check('Find narrows the list', (await repos.count()) === 1);
  await page.keyboard.press('Tab');
  check('the list is the next Tab stop', await page.evaluate(() => document.activeElement?.getAttribute('role') === 'listbox'));
  await page.keyboard.press('ArrowDown');
  check('↓ picks a repository, and the folder follows its name', (await open.locator('[aria-selected="true"]').innerText()).includes('a-student/thesis') && (await open.locator('input[aria-label="Folder name"]').inputValue()) === 'thesis');
  await page.keyboard.press('Enter');
  check('Return opens it, with the sign-in as its login', await waitFor(async () => (await docName(page)) === 'main.tex', 30000), await page.locator('.home-git').innerText().catch(() => ''));
  check('…into ~/Documents/thesis, synced', existsSync(join(ghHome, 'Documents', 'thesis', 'main.tex')) && (await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now')));
  // The token runs out after 3 seconds: Sync refreshes it.
  await page.waitForTimeout(3500);
  await typeInto(page, 'Alpha', ' From GitHub.');
  await pressSync(page);
  const thesisLast = () => sh(['--git-dir', join(ghRoot, 'a-student', 'thesis.git'), 'log', '-1', '--format=%s|%an <%ae>']);
  check('Sync sends with the token refreshed, under GitHub’s private address', await waitFor(async () => thesisLast().endsWith('|a-student <12345678+a-student@users.noreply.github.com>'), 20000), thesisLast());

  // Put on GitHub…, from the Document panel.
  const grover = join(ghHome, 'Documents', 'grover', 'grover.tex');
  mkdirSync(join(grover, '..'), { recursive: true });
  await openDoc(page, grover, DOC);
  await page.locator('.titlebar .docname').click();
  await page.waitForSelector('.doc-panel');
  const putBtn = page.locator('.dp-sync button:has-text("Put on GitHub…")');
  check('the Document panel offers Put on GitHub…', await waitFor(async () => (await putBtn.count()) === 1, 10000));
  await putBtn.click();
  const putCard = card(page, 'Put on GitHub');
  check('signed in, it opens the Put card, private, named from the file', (await putCard.isVisible()) && (await putCard.locator('input[type="text"]').inputValue()) === 'grover' && (await putCard.locator('input[type="radio"]').first().isChecked()) && (await putCard.innerText()).includes('a-student/'));
  check('…saying what it sends', (await putCard.innerText()).includes('Sends grover.tex. Compile’s PDF stays on this Mac.'));
  await putCard.locator('input[type="text"]').fill('my notes');
  check('a name GitHub wouldn’t take is said, and Put waits', (await putCard.locator('.git-said.warn').innerText()).includes('letters, digits') && (await putCard.locator('button:has-text("Put on GitHub")').isDisabled()));
  await putCard.locator('input[type="text"]').fill('thesis');
  await putCard.locator('button:has-text("Put on GitHub")').click();
  check('a name already on GitHub is said', await waitFor(async () => (await putCard.locator('.git-note.warn').innerText().catch(() => '')) === 'a-student/thesis is already on GitHub. Pick another name.', 20000), await page.locator('.dp-sync').innerText());
  await putCard.locator('input[type="text"]').fill('grover');
  await putCard.locator('button:has-text("Put on GitHub")').click();
  check('Put on GitHub makes the repository and syncs with it', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now', 30000), `${await syncLine(page)} | ${await page.locator('.dp-sync').innerText()}`);
  const groverGit = join(ghRoot, 'a-student', 'grover.git');
  check('…private, with the document in it', existsSync(join(groverGit, 'qutex-private')) && sh(['--git-dir', groverGit, 'show', 'main:grover.tex']).includes('Alpha paragraph here.'));
  check('…its first commit named for the document', sh(['--git-dir', groverGit, 'log', '-1', '--format=%s']) === 'Started grover.tex');
  await page.keyboard.press('Escape');

  // Settings: signed in, the private address, Sign out, and a sign-in there.
  await settings.goto(`${base}/?window=settings&pane=sync`);
  await settings.waitForSelector('legend:has-text("Your name in the history")');
  check('Settings says who is signed in', await waitFor(async () => (await settings.locator('fieldset:has(legend:has-text("GitHub"))').innerText().catch(() => '')).includes('Signed in as a-student'), 5000));
  check('…the email is GitHub’s private address, not to be typed', (await settings.locator('label:has-text("Email") input').inputValue()) === '12345678+a-student@users.noreply.github.com' && (await settings.locator('label:has-text("Email") input').getAttribute('readonly')) !== null);
  check('…and the sign-in isn’t listed again with the logins', !(await settings.locator('.git-logins').innerText().catch(() => '')).includes('127.0.0.1'));
  await settings.locator('button:has-text("Sign out")').click();
  check('Sign out forgets it', await waitFor(async () => (await settings.locator('button:has-text("Sign in with GitHub…")').count()) === 1, 5000) && (await post(page, 'git', { call: 'settings' })).includes('"github":null'));
  await settings.locator('button:has-text("Sign in with GitHub…")').click();
  code = await codeShown(settings);
  await answer(code, true);
  check('signing in from Settings works too', await waitFor(async () => (await settings.locator('fieldset:has(legend:has-text("GitHub"))').innerText().catch(() => '')).includes('Signed in as a-student'), 15000));

  // GitHub gives its list a hundred at a time.
  for (let i = 0; i < 120; i++) cpSync(join(ghRoot, 'a-student', 'notes.git'), join(ghRoot, 'a-student', `many-${i}.git`), { recursive: true });
  const listed = ((JSON.parse(await post(page, 'git', { call: 'github-repos' })) as { ok?: { name: string }[] }).ok ?? []).map((r) => r.name);
  check('every repository is listed, past the first hundred', listed.length === readdirSync(join(ghRoot, 'a-student')).length && new Set(listed).size === listed.length, `${listed.length} of ${readdirSync(join(ghRoot, 'a-student')).length}`);

  // Git refused the sign-in’s token while GitHub itself takes it (an
  // organization can ask for a login of its own): one typed in the card is used.
  writeFileSync(join(ghRoot, 'no-tokens'), '');
  const barred = join(ghHome, 'Documents', 'barred', 'barred.tex');
  mkdirSync(join(barred, '..'), { recursive: true });
  await openDoc(page, barred, DOC);
  await page.locator('.titlebar .docname').click();
  await waitFor(async () => (await putBtn.count()) === 1, 10000);
  await putBtn.click();
  await putCard.locator('button:has-text("Put on GitHub")').click();
  const again = card(page, 'Sign in to GitHub');
  check('a token Git refuses brings the login card', await waitFor(() => again.isVisible(), 30000), await page.locator('.dp-sync').innerText());
  await again.locator('input[type="text"]').fill('a-student');
  await again.locator('input[type="password"]').fill('unused');
  await again.locator('button:has-text("Continue")').click();
  check('and the login typed there puts the document on GitHub', await waitFor(async () => (await syncLine(page)) === 'Synced with 127.0.0.1 just now', 30000) && sh(['--git-dir', join(ghRoot, 'a-student', 'barred.git'), 'show', 'main:barred.tex']).includes('Alpha paragraph here.'), `${await syncLine(page)} | ${await page.locator('.dp-sync').innerText()}`);
  await post(page, 'git-test', { github: null });
} catch (e) {
  check('the check ran to the end', false, String(e instanceof Error ? e.stack : e));
} finally {
  plain.child.kill();
  (gh as ChildProcess | null)?.kill();
  slow.child.kill();
  await browser.close();
  await server.close();
  if (failed === 0) rmSync(tmp, { recursive: true, force: true });
  else console.log(`Kept for a look: ${tmp}`);
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
