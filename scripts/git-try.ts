// A Git server on this Mac with one sample project, for trying Git sync in
// the real app by hand (v0.5 step 6):
//
//   node scripts/git-try.ts
//
// Serves http://127.0.0.1:8941/grover.git (user name student, password
// right) from a temporary folder, through scripts/git-server.ts, until
// Ctrl-C; the folder goes when it stops. The project is the Grover sample
// (tests/fixtures/grover-sample.tex), committed by "Co Author". Each Return
// pressed here sends a change as that co-author (a note in the paragraph
// "Start from the uniform superposition"), for Sync to bring in.

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const PORT = '8941';
const here = import.meta.dirname;
const tmp = mkdtempSync(join(tmpdir(), 'qutex-git-try-'));
const served = join(tmp, 'served');
const work = join(tmp, 'work');
const as = ['-c', 'user.name=Co Author', '-c', 'user.email=co@example.org'];
const git = (cwd: string, ...args: string[]) => execFileSync('git', [...as, ...args], { cwd, stdio: 'pipe' });

mkdirSync(work);
writeFileSync(join(work, 'grover.tex'), readFileSync(join(here, '../tests/fixtures/grover-sample.tex')));
git(work, 'init', '-q', '-b', 'main');
git(work, 'add', '.');
git(work, 'commit', '-q', '-m', 'Started');
mkdirSync(served);
git(tmp, 'clone', '-q', '--bare', work, join(served, 'grover.git'));
git(work, 'remote', 'add', 'origin', join(served, 'grover.git'));

const server = spawn('node', [join(here, 'git-server.ts'), served, PORT, 'student:right'], { stdio: ['ignore', 'pipe', 'inherit'] });
let notes = 0;
server.stdout.on('data', (b: Buffer) => {
  if (!String(b).startsWith('ready')) return;
  console.log(`Serving http://127.0.0.1:${PORT}/grover.git (user name student, password right).`);
  console.log('Press Return to send a co-author’s change, Ctrl-C to stop.');
});

const lines = createInterface({ input: process.stdin });
lines.on('line', () => {
  try {
    git(work, 'pull', '-q', '--no-rebase', 'origin', 'main');
    const file = join(work, 'grover.tex');
    notes += 1;
    const text = readFileSync(file, 'utf8').replace('Start from the uniform superposition', (m) => `${m} (co-author’s note ${notes})`);
    writeFileSync(file, text);
    git(work, 'commit', '-q', '-am', `Co-author’s note ${notes}`);
    git(work, 'push', '-q', 'origin', 'HEAD:main');
    console.log(`Sent the co-author’s note ${notes}. Press Sync in QuTeX to bring it in.`);
  } catch (e) {
    console.log(`Couldn’t send it: ${(e as { stderr?: Buffer }).stderr?.toString().trim() || String(e)}`);
  }
});

const stop = () => {
  server.kill();
  rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.on('exit', (code) => {
  rmSync(tmp, { recursive: true, force: true });
  process.exit(code ?? 0);
});
