// A Git server on this Mac for the checks and trials of Git sync (v0.5 step
// 6): Git's own `git http-backend` behind Node's http server, asking for one
// login. It serves the bare repositories in <root>, on 127.0.0.1 only, over
// plain http: never for real use.
//
//   node scripts/git-server.ts <root> [port, 0 for any] [user:password] [--slow]
//
// Prints "ready <port>" once it listens. --slow sends answers in small
// pieces, about 40 KB a second, so a clone can be seen coming in (and
// stopped).

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';

const args = process.argv.slice(2).filter((a) => a !== '--slow');
const slow = process.argv.includes('--slow');
const [root, portArg = '0', login = 'student:right'] = args;
if (!root) {
  console.error('usage: node scripts/git-server.ts <root> [port] [user:password] [--slow]');
  process.exit(2);
}
const expected = 'Basic ' + Buffer.from(login).toString('base64');
const header = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : (v ?? ''));

const server = createServer((req, res) => {
  if (req.headers.authorization !== expected) {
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
  console.log(`ready ${typeof addr === 'object' && addr ? addr.port : portArg}`);
});
