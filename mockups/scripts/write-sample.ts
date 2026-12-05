// Writes the sample documents, the two templates and the circuit's standalone
// file from src/sample.ts. Run: node scripts/write-sample.ts
// (then compile with scripts/compile-sample.sh)
import { writeFileSync, mkdirSync } from 'node:fs';
import { documentLatex, circuitStandalone, grover, homework, paperTemplate, homeworkTemplate } from '../src/sample.ts';

const dir = new URL('../public/sample/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const d of [grover, homework, paperTemplate, homeworkTemplate]) {
  writeFileSync(new URL(d.fileName, dir), documentLatex(d));
  console.log('wrote public/sample/' + d.fileName);
}
writeFileSync(new URL('circuit-grover-2q.tex', dir), circuitStandalone());
console.log('wrote public/sample/circuit-grover-2q.tex');
