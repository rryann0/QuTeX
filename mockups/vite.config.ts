import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// POST /__circuit with a standalone quantikz document: pdfLaTeX compiles it
// and the PDF comes back, with how long TeX took in X-Compile-Ms. Builds are
// kept by content in node_modules/.cache, so an unchanged circuit isn't
// compiled twice. The circuit editor's demo draws its picture this way.
function circuitCompile(): Plugin {
  const cache = fileURLToPath(new URL('./node_modules/.cache/circuit-builds/', import.meta.url));
  const env = { ...process.env, PATH: `/Library/TeX/texbin:${process.env.PATH}` };
  return {
    name: 'circuit-compile',
    configureServer(server) {
      server.middlewares.use('/__circuit', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          const tex = Buffer.concat(chunks).toString('utf8');
          const dir = join(cache, createHash('sha256').update(tex).digest('hex').slice(0, 20));
          const pdf = join(dir, 'circuit.pdf');
          const send = () => {
            res.setHeader('content-type', 'application/pdf');
            res.setHeader('x-compile-ms', readFileSync(join(dir, 'ms.txt'), 'utf8'));
            res.end(readFileSync(pdf));
          };
          if (existsSync(pdf) && existsSync(join(dir, 'ms.txt'))) return send();
          mkdirSync(dir, { recursive: true });
          writeFileSync(join(dir, 'circuit.tex'), tex);
          const t0 = performance.now();
          execFile(
            'pdflatex',
            ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', 'circuit.tex'],
            { cwd: dir, env, timeout: 60_000 },
            (err, stdout) => {
              if (err || !existsSync(pdf)) {
                const first = String(stdout)
                  .split('\n')
                  .find((l) => l.startsWith('!'));
                res.statusCode = 422;
                res.setHeader('content-type', 'text/plain');
                res.end(first ?? 'TeX stopped without an error message.');
                return;
              }
              writeFileSync(join(dir, 'ms.txt'), String(Math.round(performance.now() - t0)));
              send();
            },
          );
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), circuitCompile()],
  server: { port: 5191, strictPort: true },
});
