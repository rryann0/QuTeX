// Signs QuTeX's builds with a certificate made on this Mac (his pick,
// 2026-12-15). macOS lets a program read a login kept in the Keychain if it
// meets the rule written when the login was kept. For an unsigned build that
// rule is the build's own hash, so every new build was a stranger and macOS
// asked for the keychain's password. Signed, the rule is QuTeX's id and this
// certificate, which every later build signed here meets.
//
//   npm run signing      once: makes the certificate
//   npm run build:app    builds the app (npx tauri build), then signs it
//   node scripts/signing.ts sign <path to QuTeX.app>
//
// The certificate and its key live in a keychain file of their own,
// .signing/signing.keychain-db, never in the login keychain or on macOS's
// keychain list. Its password is QUTEX_SIGNING_PASSWORD in .env. Git ignores
// both. It is not an Apple certificate: to Gatekeeper on another Mac a build
// signed with it is as unknown as an unsigned one, so npm run apps leaves the
// downloads as they are (no signed download, 2026-12-07). Nothing here goes
// to Apple or anywhere else (no timestamp is asked for). The certificate lasts
// ten years; a new one would make macOS ask once more for each kept login.

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const folder = join(root, '.signing');
const keychain = join(folder, 'signing.keychain-db'); // `security` needs the whole path
const envFile = join(root, '.env');
const NAME = 'QuTeX local signing';
const KEY = 'QUTEX_SIGNING_PASSWORD';
const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const built = join(root, 'src-tauri/target/release/bundle/macos', `${conf.productName}.app`);

const run = (cmd: string, args: string[], opts: { quiet?: boolean; cwd?: string } = {}) =>
  execFileSync(cmd, args, { cwd: opts.cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', opts.quiet ? 'pipe' : 'inherit'] });

function password(): string | null {
  if (!existsSync(envFile)) return null;
  const line = readFileSync(envFile, 'utf8')
    .split('\n')
    .find((l) => l.startsWith(`${KEY}=`));
  return line ? line.slice(KEY.length + 1).trim() : null;
}

function fingerprint(): string {
  const out = run('/usr/bin/security', ['find-certificate', '-c', NAME, '-Z', keychain], { quiet: true });
  const sha1 = /SHA-1 hash: ([0-9A-F]{40})/.exec(out)?.[1];
  if (!sha1) throw new Error(`No "${NAME}" certificate in ${keychain}.`);
  return sha1;
}

// SecKeychainCreate makes the file without putting it on the keychain list,
// which `security create-keychain` would.
const MAKE_KEYCHAIN = `import Foundation
import Security
let a = CommandLine.arguments
var kc: SecKeychain?
let status = SecKeychainCreate(a[1], UInt32(a[2].utf8.count), a[2], false, nil, &kc)
if status != errSecSuccess { FileHandle.standardError.write("SecKeychainCreate: \\(status)\\n".data(using: .utf8)!); exit(1) }
`;

function make() {
  if (existsSync(keychain)) {
    console.log(`Already made: ${keychain}, certificate ${fingerprint()}.`);
    return;
  }
  const pw = password() ?? randomBytes(24).toString('base64url');
  if (!password()) {
    const before = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
    const gap = before && !before.endsWith('\n') ? '\n' : '';
    writeFileSync(envFile, `${before}${gap}# The password of .signing/signing.keychain-db (scripts/signing.ts)\n${KEY}=${pw}\n`, { mode: 0o600 });
  }
  mkdirSync(folder, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), 'qutex-signing-'));
  try {
    writeFileSync(
      join(tmp, 'cert.cnf'),
      `[req]\ndistinguished_name = dn\nprompt = no\nx509_extensions = ext\n[dn]\nCN = ${NAME}\n[ext]\nbasicConstraints = critical, CA:false\nkeyUsage = critical, digitalSignature\nextendedKeyUsage = critical, codeSigning\nsubjectKeyIdentifier = hash\n`,
    );
    run('/usr/bin/openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'key.pem', '-out', 'cert.pem', '-days', '3650', '-config', 'cert.cnf'], { cwd: tmp, quiet: true });
    const p12pw = randomBytes(16).toString('hex');
    run('/usr/bin/openssl', ['pkcs12', '-export', '-inkey', 'key.pem', '-in', 'cert.pem', '-name', NAME, '-out', 'id.p12', '-passout', `pass:${p12pw}`], { cwd: tmp, quiet: true });
    writeFileSync(join(tmp, 'make.swift'), MAKE_KEYCHAIN);
    run('/usr/bin/swiftc', ['-o', 'make', 'make.swift'], { cwd: tmp, quiet: true });
    run(join(tmp, 'make'), [keychain, pw]);
    run('/usr/bin/security', ['unlock-keychain', '-p', pw, keychain]);
    // codesign may use the key without asking.
    run('/usr/bin/security', ['import', join(tmp, 'id.p12'), '-k', keychain, '-P', p12pw, '-T', '/usr/bin/codesign'], { quiet: true });
    run('/usr/bin/security', ['set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', pw, keychain], { quiet: true });
    run('/usr/bin/security', ['lock-keychain', keychain]);
  } catch (e) {
    rmSync(keychain, { force: true }); // half made: the next run starts again
    throw e;
  } finally {
    rmSync(tmp, { recursive: true, force: true }); // the key now lives only in the keychain file
  }
  console.log(`Made ${keychain}, certificate "${NAME}", ${fingerprint()}.`);
}

function sign(app: string) {
  const pw = password();
  if (!existsSync(keychain) || !pw) throw new Error('No certificate yet: run npm run signing first.');
  if (!existsSync(join(app, 'Contents/Info.plist'))) throw new Error(`Not an app: ${app}`);
  const sha1 = fingerprint();
  const codesign = (target: string, extra: string[] = []) =>
    run('/usr/bin/codesign', ['--force', '--sign', sha1, '--keychain', keychain, '--timestamp=none', ...extra, target], { quiet: true });
  run('/usr/bin/security', ['unlock-keychain', '-p', pw, keychain]);
  try {
    // The program inside first, then the app, which seals it.
    const tectonic = join(app, 'Contents/MacOS/tectonic');
    if (existsSync(tectonic)) codesign(tectonic, ['--identifier', `${conf.identifier}.tectonic`]);
    codesign(app);
  } finally {
    run('/usr/bin/security', ['lock-keychain', keychain]);
  }
  run('/usr/bin/codesign', ['--verify', '--strict', '--deep', app], { quiet: true });
  const rule = run('/usr/bin/codesign', ['--display', '-r-', app], { quiet: true }).trim().split('\n').pop();
  console.log(`Signed ${app}\n  ${rule}`);
}

const [what, path] = process.argv.slice(2);
if (what === 'make') make();
else if (what === 'sign') sign(resolve(path ?? built));
else if (what === 'build') {
  execFileSync('npx', ['tauri', 'build', ...process.argv.slice(3)], { cwd: root, stdio: 'inherit' });
  sign(built);
} else {
  console.error('Usage: node scripts/signing.ts make | sign [QuTeX.app] | build [tauri build options]');
  process.exit(1);
}
