// The gates of qelib1.inc as the simulator applies them, each with the matrix
// Qiskit 2.2.1 gives it, so the state matches Qiskit's (checked against it in
// tests/sim.test.ts). A gate is a 2×2 matrix on its last qubit with the
// qubits before it as controls, a swap of its last two qubits (with controls),
// or a 4×4 matrix on two qubits. rccx and rc3x, whose matrices are long, run
// from their qelib1.inc definitions, as a file's own gates do.

// A 2×2 complex matrix [[a, b], [c, d]] as re a, im a, re b, im b, re c, im c, re d, im d.
export type M2 = readonly [number, number, number, number, number, number, number, number];

export type Kernel =
  | { k: 'u'; controls: number; m: M2 }
  | { k: 'swap'; controls: number }
  // A 4×4 matrix on two qubits, rows and columns in the order |00⟩, |01⟩,
  // |10⟩, |11⟩ with the first qubit as the right-hand bit; re and im of each
  // entry, row by row.
  | { k: 'm4'; m: Float64Array }
  | { k: 'none' };

const { cos, sin, PI, SQRT1_2: R } = Math;

export const X: M2 = [0, 0, 1, 0, 1, 0, 0, 0];
const Y: M2 = [0, 0, 0, -1, 0, 1, 0, 0];
const Z: M2 = [1, 0, 0, 0, 0, 0, -1, 0];
const H: M2 = [R, 0, R, 0, R, 0, -R, 0];
const S: M2 = [1, 0, 0, 0, 0, 0, 0, 1];
const SDG: M2 = [1, 0, 0, 0, 0, 0, 0, -1];
const T: M2 = [1, 0, 0, 0, 0, 0, R, R];
const TDG: M2 = [1, 0, 0, 0, 0, 0, R, -R];
const SX: M2 = [0.5, 0.5, 0.5, -0.5, 0.5, -0.5, 0.5, 0.5];
const SXDG: M2 = [0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5, -0.5];

// U(θ, φ, λ) = [[cos θ/2, −e^{iλ} sin θ/2], [e^{iφ} sin θ/2, e^{i(φ+λ)} cos θ/2]].
function u3(th: number, ph: number, la: number): M2 {
  const c = cos(th / 2);
  const s = sin(th / 2);
  return [c, 0, -cos(la) * s, -sin(la) * s, cos(ph) * s, sin(ph) * s, cos(ph + la) * c, sin(ph + la) * c];
}
const phase = (la: number): M2 => [1, 0, 0, 0, 0, 0, cos(la), sin(la)];
const rx = (th: number): M2 => [cos(th / 2), 0, 0, -sin(th / 2), 0, -sin(th / 2), cos(th / 2), 0];
const ry = (th: number): M2 => [cos(th / 2), 0, -sin(th / 2), 0, sin(th / 2), 0, cos(th / 2), 0];
const rz = (ph: number): M2 => [cos(ph / 2), -sin(ph / 2), 0, 0, 0, 0, cos(ph / 2), sin(ph / 2)];
// e^{iγ} times a matrix.
function times(g: number, m: M2): M2 {
  const [c, s] = [cos(g), sin(g)];
  const out = [...m];
  for (let k = 0; k < 8; k += 2) [out[k], out[k + 1]] = [m[k] * c - m[k + 1] * s, m[k] * s + m[k + 1] * c];
  return out as unknown as M2;
}

// RXX(θ) = exp(−iθ/2 X⊗X) and RZZ(θ) = exp(−iθ/2 Z⊗Z).
function rxx(th: number): Float64Array {
  const m = new Float64Array(32);
  const [c, s] = [cos(th / 2), sin(th / 2)];
  for (let r = 0; r < 4; r++) {
    m[(r * 4 + r) * 2] = c;
    m[(r * 4 + (3 - r)) * 2 + 1] = -s;
  }
  return m;
}
function rzz(th: number): Float64Array {
  const m = new Float64Array(32);
  const [c, s] = [cos(th / 2), sin(th / 2)];
  [1, -1, -1, 1].forEach((sign, r) => {
    m[(r * 4 + r) * 2] = c;
    m[(r * 4 + r) * 2 + 1] = -sign * s;
  });
  return m;
}

const u = (controls: number, m: M2): Kernel => ({ k: 'u', controls, m });

// Each gate's angles and qubits, and what it does given its angles.
export const GATES: Record<string, { params: number; qubits: number; kernel: (p: number[]) => Kernel }> = {
  U: { params: 3, qubits: 1, kernel: ([a, b, c]) => u(0, u3(a, b, c)) },
  u3: { params: 3, qubits: 1, kernel: ([a, b, c]) => u(0, u3(a, b, c)) },
  u: { params: 3, qubits: 1, kernel: ([a, b, c]) => u(0, u3(a, b, c)) },
  u2: { params: 2, qubits: 1, kernel: ([b, c]) => u(0, u3(PI / 2, b, c)) },
  u1: { params: 1, qubits: 1, kernel: ([a]) => u(0, phase(a)) },
  p: { params: 1, qubits: 1, kernel: ([a]) => u(0, phase(a)) },
  id: { params: 0, qubits: 1, kernel: () => ({ k: 'none' }) },
  u0: { params: 1, qubits: 1, kernel: () => ({ k: 'none' }) },
  x: { params: 0, qubits: 1, kernel: () => u(0, X) },
  y: { params: 0, qubits: 1, kernel: () => u(0, Y) },
  z: { params: 0, qubits: 1, kernel: () => u(0, Z) },
  h: { params: 0, qubits: 1, kernel: () => u(0, H) },
  s: { params: 0, qubits: 1, kernel: () => u(0, S) },
  sdg: { params: 0, qubits: 1, kernel: () => u(0, SDG) },
  t: { params: 0, qubits: 1, kernel: () => u(0, T) },
  tdg: { params: 0, qubits: 1, kernel: () => u(0, TDG) },
  rx: { params: 1, qubits: 1, kernel: ([a]) => u(0, rx(a)) },
  ry: { params: 1, qubits: 1, kernel: ([a]) => u(0, ry(a)) },
  rz: { params: 1, qubits: 1, kernel: ([a]) => u(0, rz(a)) },
  sx: { params: 0, qubits: 1, kernel: () => u(0, SX) },
  sxdg: { params: 0, qubits: 1, kernel: () => u(0, SXDG) },
  CX: { params: 0, qubits: 2, kernel: () => u(1, X) },
  cx: { params: 0, qubits: 2, kernel: () => u(1, X) },
  cy: { params: 0, qubits: 2, kernel: () => u(1, Y) },
  cz: { params: 0, qubits: 2, kernel: () => u(1, Z) },
  ch: { params: 0, qubits: 2, kernel: () => u(1, H) },
  csx: { params: 0, qubits: 2, kernel: () => u(1, SX) },
  crx: { params: 1, qubits: 2, kernel: ([a]) => u(1, rx(a)) },
  cry: { params: 1, qubits: 2, kernel: ([a]) => u(1, ry(a)) },
  crz: { params: 1, qubits: 2, kernel: ([a]) => u(1, rz(a)) },
  cu1: { params: 1, qubits: 2, kernel: ([a]) => u(1, phase(a)) },
  cp: { params: 1, qubits: 2, kernel: ([a]) => u(1, phase(a)) },
  cu3: { params: 3, qubits: 2, kernel: ([a, b, c]) => u(1, u3(a, b, c)) },
  cu: { params: 4, qubits: 2, kernel: ([a, b, c, g]) => u(1, times(g, u3(a, b, c))) },
  swap: { params: 0, qubits: 2, kernel: () => ({ k: 'swap', controls: 0 }) },
  cswap: { params: 0, qubits: 3, kernel: () => ({ k: 'swap', controls: 1 }) },
  ccx: { params: 0, qubits: 3, kernel: () => u(2, X) },
  c3x: { params: 0, qubits: 4, kernel: () => u(3, X) },
  c4x: { params: 0, qubits: 5, kernel: () => u(4, X) },
  c3sqrtx: { params: 0, qubits: 4, kernel: () => u(3, SX) },
  rxx: { params: 1, qubits: 2, kernel: ([a]) => ({ k: 'm4', m: rxx(a) }) },
  rzz: { params: 1, qubits: 2, kernel: ([a]) => ({ k: 'm4', m: rzz(a) }) },
};

// rccx and rc3x as qelib1.inc (Qiskit 2.2.1's copy) defines them.
export const QELIB1_DEFINITIONS = [
  'gate rccx a,b,c { u2(0,pi) c; u1(pi/4) c; cx b, c; u1(-pi/4) c; cx a, c; u1(pi/4) c; cx b, c; u1(-pi/4) c; u2(0,pi) c; }',
  'gate rc3x a,b,c,d { u2(0,pi) d; u1(pi/4) d; cx c,d; u1(-pi/4) d; u2(0,pi) d; cx a,d; u1(pi/4) d; cx b,d; u1(-pi/4) d; cx a,d; u1(pi/4) d; cx b,d; u1(-pi/4) d; u2(0,pi) d; u1(pi/4) d; cx c,d; u1(-pi/4) d; u2(0,pi) d; }',
];
