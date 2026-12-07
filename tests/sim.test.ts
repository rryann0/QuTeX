// The simulator (src/sim/) against Qiskit and Qiskit Aer, from the results
// scripts/sim/make_reference.py saved in tests/fixtures/sim/reference.json.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { angleValue } from '../src/sim/angle.ts';
import { random } from '../src/sim/random.ts';
import { drawShots, exactChances, runShots, stateAfter } from '../src/sim/run.ts';
import type { Chances, SimError } from '../src/sim/run.ts';
import { State } from '../src/sim/state.ts';

type Reference = {
  made_with: Record<string, string>;
  states: { name: string; qasm: string; re: number[]; im: number[] }[];
  runs: { name: string; qasm: string; clbits: number[]; chances: [string, number][]; aer: { shots: number; seed: number; counts: [string, number][] }[] }[];
};
const ref: Reference = JSON.parse(readFileSync(new URL('./fixtures/sim/reference.json', import.meta.url), 'utf8'));

const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';

function chances(qasm: string): Chances {
  const r = exactChances(qasm);
  if ('error' in r) throw new Error(r.error);
  return r;
}

// The largest difference between two states once the global phase is taken
// out (Qiskit and OpenQASM may differ by one, which nothing can measure).
function distance(s: State, re: number[], im: number[]): number {
  let k = 0;
  for (let i = 1; i < re.length; i++) if (re[i] ** 2 + im[i] ** 2 > re[k] ** 2 + im[k] ** 2) k = i;
  // phase = ref[k] / ours[k], as a unit complex number
  const [ar, ai, br, bi] = [re[k], im[k], s.re[k], s.im[k]];
  const d = br * br + bi * bi;
  let [pr, pi] = [(ar * br + ai * bi) / d, (ai * br - ar * bi) / d];
  const len = Math.hypot(pr, pi);
  [pr, pi] = [pr / len, pi / len];
  let worst = 0;
  for (let i = 0; i < re.length; i++) {
    const [xr, xi] = [s.re[i] * pr - s.im[i] * pi, s.re[i] * pi + s.im[i] * pr];
    worst = Math.max(worst, Math.hypot(xr - re[i], xi - im[i]));
  }
  return worst;
}

// Pearson's chi-squared test of counts against chances: true when the counts
// are what the chances lead one to expect (p above 0.001, or what `z` gives).
// Outcomes expected fewer than 5 times are pooled. The critical value is
// Wilson and Hilferty's approximation.
function fits(counts: number[], expected: number[], z = 3.09): boolean {
  const bins: [number, number][] = [];
  let pool: [number, number] = [0, 0];
  counts.forEach((c, i) => {
    if (expected[i] >= 5) bins.push([c, expected[i]]);
    else pool = [pool[0] + c, pool[1] + expected[i]];
  });
  if (pool[1] > 0) {
    if (pool[1] >= 5 || !bins.length) bins.push(pool);
    else bins[bins.length - 1] = [bins[bins.length - 1][0] + pool[0], bins[bins.length - 1][1] + pool[1]];
  }
  if (bins.length < 2) return counts.every((c, i) => (expected[i] === 0 ? c === 0 : true));
  const stat = bins.reduce((s, [c, e]) => s + (c - e) ** 2 / e, 0);
  const df = bins.length - 1;
  const critical = df * (1 - 2 / (9 * df) + z * Math.sqrt(2 / (9 * df))) ** 3;
  return stat < critical;
}

describe('the simulator against Qiskit', () => {
  it('was given results from Qiskit 2.2.1 and Qiskit Aer 0.17.2', () => {
    expect(ref.made_with.qiskit).toBe('2.2.1');
    expect(ref.made_with.qiskit_aer).toBe('0.17.2');
    expect(ref.states.length).toBe(56);
    expect(ref.runs.length).toBe(16);
  });

  // Every gate of qelib1.inc, after a 5-qubit state with different phases
  // everywhere, and the angle forms OpenQASM 2 allows.
  for (const s of ref.states) {
    it(`gives Qiskit's state for ${s.name}`, () => {
      const ours = stateAfter(s.qasm);
      if ('error' in ours) throw new Error(ours.error);
      expect(ours.re.length).toBe(s.re.length);
      expect(distance(ours, s.re, s.im)).toBeLessThan(1e-12);
    });
  }

  // Aer 0.17.2 with a seed, on a circuit with a reset: seeds 1, 7, 8 and 9
  // give counts within 3 of each other, and at 100,000 shots q0 reads 0 in
  // 81.56% of shots against an exact 81.08%, 3.9 standard deviations off
  // (checked 2026-12-06). With 1,000,000 shots (81.098%) or no seed it
  // agrees. Its counts here are held to p above 0.00001 instead.
  const AER_LOOSE = new Set(['reset']);

  for (const r of ref.runs) {
    it(`gives the exact chances for ${r.name}`, () => {
      const ours = chances(r.qasm);
      expect(ours.clbits).toEqual(r.clbits);
      const total = ours.chances.reduce((a, b) => a + b, 0);
      expect(Math.abs(total - 1)).toBeLessThan(1e-12);
      r.chances.forEach(([, p], i) => expect(Math.abs(ours.chances[i] - p)).toBeLessThan(1e-12));
    });

    it(`draws counts that fit those chances for ${r.name}, as Aer's do`, () => {
      const exact = r.chances.map(([, p]) => p);
      for (const { shots, seed, counts } of r.aer) {
        const ours = runShots(r.qasm, shots, seed);
        if ('error' in ours) throw new Error(ours.error);
        expect(ours.counts.map(([o]) => o)).toEqual(counts.map(([o]) => o));
        expect(ours.counts.reduce((s, [, n]) => s + n, 0)).toBe(shots);
        const expected = exact.map((p) => p * shots);
        expect(fits(ours.counts.map(([, n]) => n), expected)).toBe(true);
        expect(fits(counts.map(([, n]) => n), expected, AER_LOOSE.has(r.name) ? 4.265 : 3.09)).toBe(true);
        // An outcome that can't happen never comes up, for Aer or for us.
        ours.counts.forEach(([, n], i) => exact[i] < 1e-12 && expect(n).toBe(0));
        counts.forEach(([, n], i) => exact[i] < 1e-12 && expect(n).toBe(0));
      }
    });
  }

  it('gives the same counts as Aer where the outcome is certain', () => {
    const grover = ref.runs[0];
    const ours = runShots(grover.qasm, 1000, 1);
    if ('error' in ours) throw new Error(ours.error);
    expect(ours.counts).toEqual(grover.aer[0].counts);
    expect(ours.counts).toEqual([
      ['00', 0],
      ['01', 0],
      ['10', 0],
      ['11', 1000],
    ]);
  });

  it('names the qubit each bit of an outcome comes from', () => {
    const permuted = ref.runs.find((r) => r.name === 'measurements into other bits')!;
    const c = chances(permuted.qasm);
    expect(c.clbits).toEqual([2, 1, 0]);
    expect(c.from).toEqual([0, 2, 1]);
    const twice = chances(ref.runs.find((r) => r.name === 'a bit written twice')!.qasm);
    expect(twice.from).toEqual([null]);
    const cregs = chances(ref.runs.find((r) => r.name === 'two cregs')!.qasm);
    // a[0] is bit 0, b[0] bit 1, b[1] bit 2.
    expect(cregs.clbits).toEqual([2, 1, 0]);
    expect(cregs.from).toEqual([0, 2, 1]);
  });
});

describe('shots and seeds', () => {
  const grover3 = ref.runs[1].qasm;

  it('gives the same counts for the same seed, and others for another', () => {
    const a = runShots(grover3, 1000, 1);
    const b = runShots(grover3, 1000, 1);
    const c = runShots(grover3, 1000, 2);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  // Pinned, so a change to the random numbers or to how a shot picks its
  // outcome shows here: it would change every histogram's counts.
  it('keeps the counts the seed gave when this was written', () => {
    const run = runShots(grover3, 1000, 1);
    if ('error' in run) throw new Error(run.error);
    // Round 1's Grover circuit; Aer gave 24, 25, 26, 801, 30, 25, 35, 34.
    expect(run.counts).toEqual([
      ['000', 37],
      ['001', 18],
      ['010', 30],
      ['011', 804],
      ['100', 17],
      ['101', 37],
      ['110', 33],
      ['111', 24],
    ]);
    const numbers = random(1);
    expect(Array.from({ length: 4 }, numbers)).toEqual([0.2632282197728907, 0.7019734399297498, 0.6365781926529196, 0.3386631133327709]);
  });

  it('draws only outcomes that can happen', () => {
    const ch = new Float64Array([0, 0.25, 0, 0.75]);
    const counts = drawShots(ch, 10000, 3);
    expect(counts[0]).toBe(0);
    expect(counts[2]).toBe(0);
    expect(counts[1] + counts[3]).toBe(10000);
  });

  it('refuses shots and seeds out of range', () => {
    expect(runShots(grover3, 0, 1)).toMatchObject({ why: 'shots' });
    expect(runShots(grover3, 1.5, 1)).toMatchObject({ why: 'shots' });
    expect(runShots(grover3, 1_000_001, 1)).toMatchObject({ why: 'shots' });
    expect(runShots(grover3, 1000, -1)).toMatchObject({ why: 'seed' });
    expect(runShots(grover3, 1000, 2 ** 32)).toMatchObject({ why: 'seed' });
    expect(runShots(grover3, 1000, 2 ** 32 - 1)).not.toHaveProperty('error');
  });
});

describe('what the simulator refuses', () => {
  const refuse = (qasm: string): SimError => {
    const r = exactChances(qasm);
    if (!('error' in r)) throw new Error('it ran');
    return r;
  };

  it('a circuit with no measurement (his pick of 2026-12-06)', () => {
    expect(refuse(HEAD + 'qreg q[2];\nh q[0];\ncx q[0],q[1];\n')).toEqual({
      error: 'The circuit has no measurement, so there is nothing to count. Add one first.',
      why: 'no-measure',
    });
  });

  it('more than 24 qubits (his pick of 2026-12-06)', () => {
    expect(refuse(HEAD + 'qreg q[25];\ncreg c[1];\nmeasure q[0] -> c[0];\n')).toMatchObject({ why: 'too-many-qubits' });
  });

  it('OpenQASM that doesn’t read, with the reader’s reason', () => {
    expect(refuse(HEAD + 'qreg q[1];\nfoo q[0];\n')).toMatchObject({ why: 'qasm', error: expect.stringContaining('Line 4') });
  });

  it('a definition that uses a gate nobody defines', () => {
    expect(refuse(HEAD + 'gate g a { nope a; }\nqreg q[1];\ncreg c[1];\ng q[0];\nmeasure q -> c;\n')).toMatchObject({
      why: 'definition',
      error: 'The definition of g uses nope, which isn’t a gate qelib1.inc or the file defines.',
    });
  });

  it('measurements in the middle of a circuit too big to split', () => {
    const qasm = HEAD + 'qreg q[24];\ncreg c[2];\nh q[0];\nmeasure q[0] -> c[0];\nh q[0];\nmeasure q[0] -> c[1];\n';
    expect(refuse(qasm)).toMatchObject({ why: 'memory' });
  });
});

describe('angles', () => {
  const v = (s: string, names?: Record<string, number>) => angleValue(s, names);
  it('works out OpenQASM 2 angles', () => {
    expect(v('pi/2')).toBeCloseTo(Math.PI / 2, 15);
    expect(v('3*pi/4')).toBeCloseTo((3 * Math.PI) / 4, 15);
    expect(v('-pi^2')).toBeCloseTo(-(Math.PI ** 2), 12);
    expect(v('2^3^2')).toBe(512);
    expect(v('2^-1')).toBe(0.5);
    expect(v('sqrt(2)/2')).toBeCloseTo(Math.SQRT1_2, 15);
    expect(v('.5e1')).toBe(5);
    expect(v('a*2 - b', { a: 1.5, b: 1 })).toBe(2);
  });
  it('says why an angle can’t be worked out', () => {
    expect(v('pi/')).toEqual({ error: 'The angle “pi/” can’t be worked out: it ends too soon.' });
    expect(v('theta')).toEqual({ error: 'The angle “theta” can’t be worked out: it uses theta, which isn’t a number.' });
    expect(v('(1')).toEqual({ error: 'The angle “(1” can’t be worked out: a bracket isn’t closed.' });
    expect(v('1/0')).toEqual({ error: 'The angle “1/0” can’t be worked out: its value isn’t a finite number.' });
  });
});
