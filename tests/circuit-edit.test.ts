// The circuit editor's rules (v0.2 step 3, docs/SPEC.md, "Circuit"): writing
// an edited circuit back as OpenQASM 2 with its registers, classical bits and
// gate definitions kept; where gates go when dropped or typed; the qubit
// count; angles typed in the settings; how gates show in the grid.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readQasm } from '../src/circuit/qasm.ts';
import { toQuantikz } from '../src/circuit/quantikz.ts';
import { toQasm } from '../src/circuit/write.ts';
import { readPasted } from '../src/circuit/paste.ts';
import type { Circuit, Op } from '../src/circuit/model.ts';
import {
  angleNames,
  angleProblem,
  angleText,
  defaultQubits,
  insertAt,
  isDefined,
  lastWireUsed,
  listGate,
  newOp,
  opAt,
  parts,
  removeOp,
  roles,
  setQubit,
  setQubitCount,
  shiftQubits,
} from '../src/circuit/edit.ts';
import { layout } from '../src/circuit/model.ts';

const fixture = (f: string) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

function circuit(qasm: string): Circuit {
  const r = readQasm(qasm);
  if ('error' in r) throw new Error(r.error);
  return r.circuit;
}
const HEAD = 'OPENQASM 2.0;\ninclude "qelib1.inc";\n';
const show = (o: Op) => `${o.gate}${o.params.length ? `(${o.params.join(',')})` : ''} ${o.qubits.join(',')}${o.clbit !== undefined ? ` -> ${o.clbit}` : ''}`;
const ops = (c: Circuit) => c.ops.map(show);
// The op ids each read makes are new, so circuits are compared by what they say.
const same = (c: Circuit) => ({ qubits: c.qubits, ops: ops(c), frame: c.frame });
const gate = (name: string) => listGate.get(name)!;

const SAMPLE = `${HEAD}qreg q[2];\ncreg c[2];\nh q;\ncz q[0],q[1];\nh q;\nx q;\ncz q[0],q[1];\nx q;\nh q;\nmeasure q -> c;`;

describe('the OpenQASM the editor writes', () => {
  it('writes the sample one line per gate, in the same registers', () => {
    expect(toQasm(circuit(SAMPLE))).toBe(
      [
        'OPENQASM 2.0;',
        'include "qelib1.inc";',
        'qreg q[2];',
        'creg c[2];',
        'h q[0];',
        'h q[1];',
        'cz q[0],q[1];',
        'h q[0];',
        'h q[1];',
        'x q[0];',
        'x q[1];',
        'cz q[0],q[1];',
        'x q[0];',
        'x q[1];',
        'h q[0];',
        'h q[1];',
        'measure q[0] -> c[0];',
        'measure q[1] -> c[1];',
      ].join('\n'),
    );
  });

  it('writes QSound’s harmony walk as QSound did, its mcx definition included', () => {
    const walk = fixture('qsound/harmony-walk.qasm').trim();
    expect(toQasm(circuit(walk))).toBe(walk);
  });

  it('reads back as the circuit it was written from, and draws the same figure', () => {
    const pasted = readPasted(fixture('qsound/piece.qasm'));
    if (!pasted || 'error' in pasted) throw new Error('piece.qasm should read');
    const sources = [
      SAMPLE,
      fixture('qsound/harmony-walk.qasm'),
      ...pasted.circuits.map((c) => c.qasm),
      ...pasted.tooBig.map((c) => c.qasm),
      `${HEAD}qreg a[2];\nqreg b[1];\ncreg m[2];\ncreg n[1];\ncx a[1],b[0];\nh b;\nbarrier a;\nbarrier a[0],b;\nmeasure a -> m;\nmeasure b[0] -> n[0];\nreset a[1];`,
      `${HEAD}gate foo(t) x,y { rx(t) x; cx x,y; }\nqreg q[3];\nfoo(pi/3) q[2],q[0];\nu(pi/2, 0, -pi) q[1];\nry( 2*pi / 5 ) q[0]; // a comment\nmeasure q[2] -> c[0];\ncreg c[1];`.replace(
        'measure q[2] -> c[0];\ncreg c[1];',
        'creg c[1];\nmeasure q[2] -> c[0];',
      ),
    ];
    for (const src of sources) {
      const first = circuit(src);
      const again = circuit(toQasm(first));
      expect(same(again)).toEqual(same(first));
      expect(toQuantikz(again)).toBe(toQuantikz(first));
      expect(toQasm(again)).toBe(toQasm(first));
    }
  });

  it('keeps the classical bit each measure writes, and which register it is in', () => {
    const c = circuit(`${HEAD}qreg q[3];\ncreg a[1];\ncreg b[2];\nmeasure q[2] -> a[0];\nmeasure q[0] -> b[1];`);
    expect(ops(c)).toEqual(['measure 2 -> 0', 'measure 0 -> 2']);
    expect(toQasm(c).split('\n').slice(-2)).toEqual(['measure q[2] -> a[0];', 'measure q[0] -> b[1];']);
  });

  it('gives a circuit with no classical bits one per qubit when a measure is added', () => {
    const c = circuit(`${HEAD}qreg q[2];`);
    const m = insertAt(c, newOp(gate('measure'), [1]), 0);
    expect(toQasm(m)).toBe(`${HEAD}qreg q[2];\ncreg c[2];\nmeasure q[1] -> c[1];`);
  });

  it('grows the last classical register when a measure writes past it', () => {
    const c = circuit(`${HEAD}qreg q[3];\ncreg c[1];\nmeasure q[0] -> c[0];`);
    const m = insertAt(c, newOp(gate('measure'), [2]), 0);
    expect(toQasm(m)).toContain('creg c[3];');
    expect(toQasm(m)).toContain('measure q[2] -> c[2];');
  });

  it('names a new classical register so it differs from the qubits’', () => {
    const c = circuit(`${HEAD}qreg c[2];`);
    expect(toQasm(insertAt(c, newOp(gate('measure'), [0]), 0))).toBe(`${HEAD}qreg c[2];\ncreg c1[2];\nmeasure c[0] -> c1[0];`);
  });

  it('a measure moved to another wire writes that wire’s bit', () => {
    const c = circuit(`${HEAD}qreg q[3];\ncreg c[3];\nmeasure q[0] -> c[2];`);
    const moved = setQubit(c.ops[0], 0, 1);
    expect(show(moved)).toBe('measure 1');
    expect(toQasm({ ...c, ops: [moved] })).toContain('measure q[1] -> c[1];');
    // Set to the wire it already has, it keeps its bit.
    expect(show(setQubit(c.ops[0], 0, 0))).toBe('measure 0 -> 2');
  });

  it('writes a barrier over whole registers by their names', () => {
    const c = circuit(`${HEAD}qreg a[2];\nqreg b[2];\nbarrier a,b[1];\nbarrier a[1],b;\nbarrier b[0];`);
    expect(toQasm(c).split('\n').slice(-3)).toEqual(['barrier a,b[1];', 'barrier a[1],b;', 'barrier b[0];']);
  });
});

describe('the number of qubits', () => {
  it('adds a qubit to the last register, and a barrier across every wire grows with it', () => {
    const c = circuit(`${HEAD}qreg a[1];\nqreg b[1];\nh a[0];\nbarrier a,b;\nbarrier b;`);
    const more = setQubitCount(c, 3);
    expect(ops(more)).toEqual(['h 0', 'barrier 0,1,2', 'barrier 1']);
    expect(toQasm(more)).toBe(`${HEAD}qreg a[1];\nqreg b[2];\nh a[0];\nbarrier a,b;\nbarrier b[0];`);
  });

  it('takes a qubit from the end, dropping a register it empties and barriers left with no wires', () => {
    const c = circuit(`${HEAD}qreg a[1];\nqreg b[1];\nh a[0];\nbarrier a,b;\nbarrier b;`);
    expect(lastWireUsed(c)).toBe(false);
    const fewer = setQubitCount(c, 1);
    expect(ops(fewer)).toEqual(['h 0', 'barrier 0']);
    expect(toQasm(fewer)).toBe(`${HEAD}qreg a[1];\nh a[0];\nbarrier a;`);
  });

  it('knows when the last wire has a gate on it', () => {
    expect(lastWireUsed(circuit(`${HEAD}qreg q[2];\ncx q[1],q[0];`))).toBe(true);
    expect(lastWireUsed(circuit(`${HEAD}qreg q[2];\nh q[0];\nbarrier q;`))).toBe(false);
  });
});

describe('where gates go', () => {
  const grid = (c: Circuit) => {
    const { col } = layout(c);
    return c.ops.map((o) => `${show(o)} @${col.get(o.id)}`);
  };

  it('slides a gate dropped right of empty space left, as the figure places it', () => {
    const c = circuit(`${HEAD}qreg q[2];\nh q[0];\nh q[0];\nh q[0];`);
    expect(grid(insertAt(c, newOp(gate('x'), [1]), 3))).toEqual(['h 0 @0', 'h 0 @1', 'h 0 @2', 'x 1 @0']);
  });

  it('puts a gate dropped on a gate before it, and moves the gates after it right', () => {
    const c = circuit(`${HEAD}qreg q[2];\nh q[0];\nx q[0];\ncz q[0],q[1];`);
    expect(grid(insertAt(c, newOp(gate('y'), [0]), 1))).toEqual(['h 0 @0', 'y 0 @1', 'x 0 @2', 'cz 0,1 @3']);
  });

  it('keeps gates after a barrier after it', () => {
    const c = circuit(`${HEAD}qreg q[2];\nh q[0];\nbarrier q;\nh q[1];`);
    expect(grid(insertAt(c, newOp(gate('x'), [1]), 1))).toEqual(['h 0 @0', 'barrier 0,1 @1', 'x 1 @1', 'h 1 @2']);
  });

  it('finds the gate in a cell, a gate across wires included', () => {
    const c = circuit(`${HEAD}qreg q[3];\ncx q[0],q[2];\nh q[1];`);
    expect(opAt(c, { q: 1, col: 0 })?.gate).toBe('cx');
    expect(opAt(c, { q: 1, col: 1 })?.gate).toBe('h');
    expect(opAt(c, { q: 2, col: 1 })).toBeUndefined();
  });

  it('starts a gate from the list on the wire it is put on, controls first, then the wires below, then above', () => {
    expect(defaultQubits(gate('h'), 1, 3)).toEqual([1]);
    expect(defaultQubits(gate('cx'), 0, 3)).toEqual([0, 1]);
    expect(defaultQubits(gate('cx'), 1, 3)).toEqual([1, 2]);
    expect(defaultQubits(gate('cx'), 2, 3)).toEqual([2, 1]);
    expect(defaultQubits(gate('ccx'), 0, 3)).toEqual([0, 1, 2]);
    expect(defaultQubits(gate('ccx'), 1, 4)).toEqual([1, 2, 3]);
    expect(defaultQubits(gate('ccx'), 1, 3)).toEqual([1, 2, 0]);
    expect(defaultQubits(gate('ccx'), 2, 3)).toEqual([1, 2, 0]);
    expect(defaultQubits(gate('swap'), 2, 3)).toEqual([1, 2]);
    expect(defaultQubits(gate('cswap'), 0, 3)).toEqual([0, 1, 2]);
    expect(defaultQubits(gate('barrier'), 0, 3)).toEqual([0, 1, 2]);
    expect(defaultQubits(gate('ccx'), 0, 2)).toBe('Toffoli (two controls, X) needs 3 qubits. Add one with Qubits +.');
  });

  it('moves a placed gate by the wire it was grabbed by, within the circuit; a barrier keeps its wires', () => {
    const c = circuit(`${HEAD}qreg q[3];\ncx q[0],q[1];\nbarrier q;`);
    expect(shiftQubits(c.ops[0], 1, 2, 3)).toEqual([1, 2]);
    expect(shiftQubits(c.ops[0], 0, 2, 3)).toBeNull();
    expect(shiftQubits(c.ops[1], 0, 2, 3)).toEqual([0, 1, 2]);
  });

  it('trades two qubits of a gate when one is set to the other’s wire', () => {
    const c = circuit(`${HEAD}qreg q[3];\nccx q[0],q[1],q[2];`);
    expect(show(setQubit(c.ops[0], 2, 0))).toBe('ccx 2,1,0');
    expect(show(setQubit(c.ops[0], 0, 0))).toBe('ccx 0,1,2');
  });

  it('removes a gate', () => {
    const c = circuit(`${HEAD}qreg q[1];\nh q[0];\nx q[0];`);
    expect(ops(removeOp(c, c.ops[0].id))).toEqual(['x 0']);
  });
});

describe('angles typed in the settings', () => {
  it('takes what OpenQASM 2 takes', () => {
    for (const ok of ['pi/2', '3*pi/4', '-pi', ' 2*pi / 5 ', '0.8', '1e-3', '.5', 'sqrt(2)/2', 'cos(pi/3)^2', '(pi+1)/2', 'π/4', '-(pi)'])
      expect(angleProblem(ok), ok).toBeNull();
  });
  it('says why when it doesn’t', () => {
    for (const bad of ['', ' ', 'pi/', 'theta', '(pi', 'pi)', 'pi pi', '2pi', 'sqrt 2', '*pi', 'pi,0'])
      expect(angleProblem(bad), bad).toBe('Use numbers, pi, + - * / and brackets, as in pi/2 or 3*pi/4.');
  });
  it('writes π as pi', () => expect(angleText(' 3*π/4 ')).toBe('3*pi/4'));
});

describe('a gate in the grid and its settings', () => {
  const op = (src: string) => circuit(`${HEAD}${src}`).ops.at(-1)!;
  it('draws controls as dots over a box with the gate they control', () => {
    expect(parts(op('qreg q[2];\ncx q[0],q[1];'))).toEqual({ controls: [0], swap: null, box: { lo: 1, hi: 1, label: 'X' } });
    expect(parts(op('qreg q[2];\ncz q[1],q[0];'))).toEqual({ controls: [1], swap: null, box: { lo: 0, hi: 0, label: 'Z' } });
    expect(parts(op('qreg q[2];\ncp(pi/4) q[0],q[1];')).box?.label).toBe('P(\\pi/4)');
    expect(parts(op('gate mcx a,b,c,d { h d; }\nqreg q[4];\nmcx q[3],q[0],q[1],q[2];'))).toEqual({
      controls: [3, 0, 1],
      swap: null,
      box: { lo: 2, hi: 2, label: 'X' },
    });
  });
  it('draws a swap’s ends, a measure as M, a reset as |0⟩, and other gates as a box across their wires', () => {
    expect(parts(op('qreg q[3];\ncswap q[2],q[0],q[1];'))).toEqual({ controls: [2], swap: [0, 1], box: null });
    expect(parts(op('qreg q[1];\ncreg c[1];\nmeasure q[0] -> c[0];')).box?.label).toBe('M');
    expect(parts(op('qreg q[1];\nreset q[0];')).box?.label).toBe('\\ket{0}');
    expect(parts(op('qreg q[3];\nrzz(pi/4) q[2],q[0];')).box).toEqual({ lo: 0, hi: 2, label: '\\mathrm{rzz}(\\pi/4)' });
  });
  it('names each qubit and angle by its role', () => {
    expect(roles(op('qreg q[2];\ncx q[0],q[1];'))).toEqual(['Control', 'Target']);
    expect(roles(op('qreg q[1];\nh q[0];'))).toEqual(['Qubit']);
    expect(roles(op('qreg q[3];\ncswap q[0],q[1],q[2];'))).toEqual(['Control', 'Swaps', 'With']);
    expect(roles(op('gate mcx a,b,c,d { h d; }\nqreg q[4];\nmcx q[3],q[0],q[1],q[2];'))).toEqual(['Control', 'Control', 'Control', 'Target']);
    expect(roles(op('qreg q[2];\nrzz(1) q[0],q[1];'))).toEqual(['Qubit 1', 'Qubit 2']);
    expect(angleNames(op('qreg q[1];\nu(1,2,3) q[0];'))).toEqual(['θ', 'φ', 'λ']);
    expect(angleNames(op('qreg q[1];\nu2(1,2) q[0];'))).toEqual(['φ', 'λ']);
    expect(angleNames(op('qreg q[1];\nrx(1) q[0];'))).toEqual(['Angle']);
    expect(angleNames(op('gate g(a,b) x { rx(a) x; }\nqreg q[1];\ng(1,2) q[0];'))).toEqual(['Angle 1', 'Angle 2']);
  });
  it('knows a gate the OpenQASM defines', () => {
    const c = circuit(fixture('qsound/harmony-walk.qasm'));
    expect(isDefined(c, 'mcx')).toBe(true);
    expect(isDefined(c, 'cx')).toBe(false);
  });
});
