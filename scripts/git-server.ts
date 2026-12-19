// A Git server on this Mac for the checks and trials of Git sync (v0.5 step
// 6): Git's own `git http-backend` behind Node's http server, asking for one
// login. It serves the bare repositories in <root>, on 127.0.0.1 only, over
// plain http: never for real use.
//
//   node scripts/git-server.ts <root> [port, 0 for any] [user:password] [--slow] [--github [--expire=<seconds>]]
//
// Prints "ready <port>" once it listens. --slow sends answers in small
// pieces, about 40 KB a second, so a clone can be seen coming in (and
// stopped).
//
// --github stands in for GitHub as well (part c; QUTEX_GITHUB=http://127.0.0.1:<port>
// points QuTeX at it): the device flow's /login/device/code and
// /login/oauth/access_token, and an API under /api (/user, /user/repos,
// /repos/<owner>/<name>, making a repository). The user in user:password
// is the GitHub login; repositories are <root>/<login>/<name>.git. A code is
// answered by GET /login/device?code=<code>&answer=yes (or no), as typing it
// on GitHub's page would. Git takes a token the sign-in handed out as the
// password. --expire=<seconds> makes tokens run out, with a refresh token.

import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const flags = (a: string) => a === '--slow' || a === '--github' || a.startsWith('--expire=');
const args = process.argv.slice(2).filter((a) => !flags(a));
const slow = process.argv.includes('--slow');
const github = process.argv.includes('--github');
const expire = Number(process.argv.find((a) => a.startsWith('--expire='))?.split('=')[1] ?? 0);
const [root, portArg = '0', login = 'student:right'] = args;
if (!root) {
  console.error('usage: node scripts/git-server.ts <root> [port] [user:password] [--slow] [--github [--expire=<seconds>]]');
  process.exit(2);
}
const expected = 'Basic ' + Buffer.from(login).toString('base64');
const header = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : (v ?? ''));

// ---- GitHub's stand-in --------------------------------------------------------------
const owner = login.split(':')[0];
let base = '';
let n = 0;
const devices = new Map<string, { code: string; answer: 'pending' | 'yes' | 'no' }>();
const tokens = new Map<string, number>(); // token: when it runs out (Infinity: never)
const refreshes = new Set<string>();
const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};
const bodyOf = (req: IncomingMessage) =>
  new Promise<string>((done) => {
    const parts: Buffer[] = [];
    req.on('data', (b: Buffer) => parts.push(b));
    req.on('end', () => done(Buffer.concat(parts).toString()));
  });
const tokenOk = (t: string) => (tokens.get(t) ?? 0) > Date.now();
const issue = () => {
  const access = `gho_check${++n}`;
  tokens.set(access, expire ? Date.now() + expire * 1000 : Infinity);
  if (!expire) return { access_token: access, token_type: 'bearer', scope: 'repo' };
  const refresh = `ghr_check${n}`;
  refreshes.add(refresh);
  return { access_token: access, token_type: 'bearer', scope: 'repo', expires_in: expire, refresh_token: refresh, refresh_token_expires_in: 15897600 };
};
const repoDir = (name: string) => join(root, owner, `${name}.git`);
function repoJson(name: string) {
  const dir = repoDir(name);
  const heads = join(dir, 'refs', 'heads');
  const empty = !existsSync(heads) || readdirSync(heads).length === 0;
  return {
    full_name: `${owner}/${name}`,
    private: existsSync(join(dir, 'qutex-private')),
    size: empty ? 0 : 1,
    pushed_at: new Date(statSync(empty ? dir : heads).mtimeMs).toISOString().replace(/\.\d+Z$/, 'Z'),
    clone_url: `${base}/${owner}/${name}.git`,
    html_url: `${base}/${owner}/${name}`,
  };
}
async function gitHub(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
  const path = url.pathname;
  if (path === '/login/device/code' && req.method === 'POST') {
    const f = new URLSearchParams(await bodyOf(req));
    if (!f.get('client_id')) return (json(res, 200, { error: 'incorrect_client_credentials' }), true);
    const code = `QTX${++n}-CHEK`;
    devices.set(`device${n}`, { code, answer: 'pending' });
    json(res, 200, { device_code: `device${n}`, user_code: code, verification_uri: `${base}/login/device`, expires_in: 900, interval: 1 });
    return true;
  }
  if (path === '/login/device' && req.method === 'GET') {
    const d = [...devices.values()].find((v) => v.code === url.searchParams.get('code'));
    if (d) d.answer = url.searchParams.get('answer') === 'no' ? 'no' : 'yes';
    res.writeHead(d ? 200 : 404, { 'Content-Type': 'text/plain' });
    res.end(d ? `Answered ${d.answer}.\n` : 'No such code.\n');
    return true;
  }
  if (path === '/login/oauth/access_token' && req.method === 'POST') {
    const f = new URLSearchParams(await bodyOf(req));
    if (f.get('grant_type') === 'refresh_token') {
      const r = f.get('refresh_token') ?? '';
      if (!refreshes.delete(r)) return (json(res, 200, { error: 'bad_refresh_token' }), true);
      return (json(res, 200, issue()), true);
    }
    const d = devices.get(f.get('device_code') ?? '');
    if (!d) return (json(res, 200, { error: 'incorrect_device_code' }), true);
    if (d.answer === 'pending') return (json(res, 200, { error: 'authorization_pending' }), true);
    devices.delete(f.get('device_code')!);
    if (d.answer === 'no') return (json(res, 200, { error: 'access_denied' }), true);
    return (json(res, 200, issue()), true);
  }
  if (!path.startsWith('/api/')) return false;
  const token = header(req.headers.authorization).replace(/^Bearer /, '');
  if (!tokenOk(token)) return (json(res, 401, { message: 'Bad credentials' }), true);
  if (path === '/api/user') return (json(res, 200, { login: owner, id: 12345678 }), true);
  if (path === '/api/user/repos' && req.method === 'GET') {
    const dir = join(root, owner);
    const names = existsSync(dir) ? readdirSync(dir).filter((d) => d.endsWith('.git')).map((d) => d.slice(0, -4)) : [];
    const all = names.map(repoJson).sort((a, b) => b.pushed_at.localeCompare(a.pushed_at));
    const { searchParams: q } = new URL(req.url ?? '', 'http://x');
    const size = Number(q.get('per_page') ?? 30);
    const from = (Number(q.get('page') ?? 1) - 1) * size;
    return (json(res, 200, all.slice(from, from + size)), true);
  }
  if (path === '/api/user/repos' && req.method === 'POST') {
    const b = JSON.parse((await bodyOf(req)) || '{}') as { name?: string; private?: boolean };
    const name = b.name ?? '';
    if (!/^[\w.-]+$/.test(name)) return (json(res, 422, { message: 'Repository creation failed.', errors: [{ message: 'name is invalid' }] }), true);
    if (existsSync(repoDir(name))) return (json(res, 422, { message: 'Repository creation failed.', errors: [{ message: 'name already exists on this account' }] }), true);
    spawnSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', repoDir(name)]);
    if (b.private !== false) writeFileSync(join(repoDir(name), 'qutex-private'), '');
    return (json(res, 201, repoJson(name)), true);
  }
  const m = /^\/api\/repos\/([^/]+)\/([^/]+)$/.exec(path);
  if (m && req.method === 'GET') {
    if (m[1] !== owner || !existsSync(repoDir(m[2]))) return (json(res, 404, { message: 'Not Found' }), true);
    return (json(res, 200, repoJson(m[2])), true);
  }
  json(res, 404, { message: 'Not Found' });
  return true;
}

// Git takes the one login, or (standing in for GitHub) a token handed out.
const gitLoginOk = (auth: string) => {
  if (auth === expected) return true;
  if (!github || !auth.startsWith('Basic ')) return false;
  if (existsSync(join(root, 'no-tokens'))) return false; // as an organization that hasn't let the app in
  const pass = Buffer.from(auth.slice(6), 'base64').toString().split(':').slice(1).join(':');
  return tokenOk(pass);
};

const server = createServer(async (req, res) => {
  if (github && (await gitHub(req, res, new URL(req.url ?? '/', 'http://127.0.0.1')))) return;
  if (!gitLoginOk(header(req.headers.authorization))) {
    req.resume();
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="QuTeX check"', 'Content-Type': 'text/plain' });
    res.end('Who are you?\n');
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  const cgi = spawn('git', ['http-backend'], {
    env: {
      PATH: process.env.PATH ?? '/usr/bin:/bin',
      GIT_PROJECT_ROOT: root,
      GIT_HTTP_EXPORT_ALL: '1',
      REMOTE_USER: login.split(':')[0],
      REMOTE_ADDR: '127.0.0.1',
      REQUEST_METHOD: req.method ?? 'GET',
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.slice(1),
      CONTENT_TYPE: header(req.headers['content-type']),
      HTTP_CONTENT_ENCODING: header(req.headers['content-encoding']),
      GIT_PROTOCOL: header(req.headers['git-protocol']),
    },
  });
  req.pipe(cgi.stdin);
  const out: Buffer[] = [];
  cgi.stdout.on('data', (b: Buffer) => out.push(b));
  cgi.stderr.on('data', (b: Buffer) => process.stderr.write(b));
  cgi.on('close', () => {
    const all = Buffer.concat(out);
    let end = all.indexOf('\r\n\r\n');
    let skip = 4;
    if (end < 0) {
      end = all.indexOf('\n\n');
      skip = 2;
    }
    if (end < 0) {
      res.writeHead(500);
      res.end('git http-backend gave no headers\n');
      return;
    }
    let status = 200;
    const headers: Record<string, string> = {};
    for (const line of all.subarray(0, end).toString('latin1').split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at < 0) continue;
      const name = line.slice(0, at).trim();
      const value = line.slice(at + 1).trim();
      if (name.toLowerCase() === 'status') status = parseInt(value, 10) || 200;
      else headers[name] = value;
    }
    const body = all.subarray(end + skip);
    headers['Content-Length'] = String(body.length);
    res.writeHead(status, headers);
    if (!slow) return void res.end(body);
    let at = 0;
    const step = () => {
      if (res.destroyed) return;
      if (at >= body.length) return void res.end();
      res.write(body.subarray(at, at + 4096));
      at += 4096;
      setTimeout(step, 100);
    };
    step();
  });
});

server.listen(Number(portArg), '127.0.0.1', () => {
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : portArg;
  base = `http://127.0.0.1:${port}`;
  console.log(`ready ${port}`);
});
