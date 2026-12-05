// Writes the sample paper and the circuit's standalone file from src/sample.ts.
// Run: node scripts/write-sample.ts  (then compile with scripts/compile-sample.sh)
import { writeFileSync, mkdirSync } from 'node:fs';
import { documentLatex, circuitStandalone } from '../src/sample.ts';

const dir = new URL('../public/sample/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL('grover-sample.tex', dir), documentLatex());
writeFileSync(new URL('circuit-grover-2q.tex', dir), circuitStandalone());
console.log('wrote public/sample/grover-sample.tex and circuit-grover-2q.tex');
