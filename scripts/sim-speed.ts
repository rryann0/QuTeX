// How long the simulator takes (docs/SPEC.md, "Histogram"), in Node and in
// Playwright's WebKit, the engine the app runs it in. Each circuit has n
// qubits and 10 layers of a rotation on every qubit and a line of CNOTs,
// measures 4 qubits, and is run for 1000 shots. Starts its own Vite server.
//
//   node scripts/sim-speed.ts [n ...]     (default: 12 16 20 22 24)

import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { webkit } from 'playwright';
import { runShots } from '../src/sim/run.ts';

const sizes = process.argv.slice(2).map(Number);
const ns = sizes.length ? sizes : [12, 16, 20, 22, 24];
const LAYERS = 10;

function circuit(n: number): { qasm: string; gates: number } {
  const lines = ['OPENQASM 2.0;', 'include "qelib1.inc";', `qreg q[${n}];`, 'creg c[4];'];
  for (let l = 0; l < LAYERS; l++) {
    for (let k = 0; k < n; k++) lines.push(`${['rx', 'ry', 'rz'][(k + l) % 3]}(${(0.1 + 0.37 * k + 0.11 * l).toFixed(2)}) q[${k}];`);
    for (let k = 0; k < n - 1; k++) lines.push(`cx q[${k}],q[${k + 1}];`);
  }
  for (let k = 0; k < 4; k++) lines.push(`measure q[${n - 4 + k}] -> c[${k}];`);
  return { qasm: lines.join('\n') + '\n', gates: LAYERS * (2 * n - 1) };
}

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({ root, logLevel: 'error', server: { port: 1431, strictPort: true } });
await server.listen();
const browser = await webkit.launch();
const page = await browser.newPage();
await page.goto('http://localhost:1431/scripts/sim-speed.html');

console.log('qubits  gates   Node      WebKit');
for (const n of ns) {
  const { qasm, gates } = circuit(n);
  const t0 = performance.now();
  const ours = runShots(qasm, 1000, 1);
  const node = performance.now() - t0;
  if ('error' in ours) throw new Error(ours.error);
  const web = await page.evaluate(
    async ([q, module]) => {
      const sim: typeof import('../src/sim/run.ts') = await import(module);
      const t = performance.now();
      const r = sim.runShots(q, 1000, 1);
      return { ms: performance.now() - t, counts: 'error' in r ? r.error : r.counts };
    },
    [qasm, '/src/sim/run.ts'],
  );
  const same = JSON.stringify(web.counts) === JSON.stringify(ours.counts);
  console.log(`${String(n).padStart(6)}  ${String(gates).padStart(5)}  ${(node / 1000).toFixed(2).padStart(6)} s  ${(web.ms / 1000).toFixed(2).padStart(6)} s${same ? '' : '  (WebKit counts differ from Node’s)'}`);
}
await browser.close();
await server.close();
