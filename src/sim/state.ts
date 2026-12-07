// A state of n qubits as 2^n complex amplitudes, real and imaginary parts in
// two arrays. Qubit k is bit k of an amplitude's index, as in Qiskit: the
// amplitude of |q₂q₁q₀⟩ = |011⟩ is at index 3.

import type { M2 } from './gates.ts';

// The loops of State.apply. Each goes through the pairs of indices that
// differ only in the target bit (`bit`): i with it 0, i + bit with it 1.

// diag(1, d): only amplitudes with the target and every control 1 change.
function phase(re: Float64Array, im: Float64Array, size: number, bit: number, cmask: number, dr: number, di: number) {
  for (let base = bit; base < size; base += bit << 1) {
    const end = base + bit;
    for (let j = base; j < end; j++) {
      if ((j & cmask) !== cmask) continue;
      const yr = re[j];
      const yi = im[j];
      re[j] = dr * yr - di * yi;
      im[j] = dr * yi + di * yr;
    }
  }
}

// X: the pair swaps places.
function flip(re: Float64Array, im: Float64Array, size: number, bit: number, cmask: number) {
  for (let base = 0; base < size; base += bit << 1) {
    const end = base + bit;
    for (let i = base; i < end; i++) {
      if ((i & cmask) !== cmask) continue;
      const j = i + bit;
      const xr = re[i];
      const xi = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = xr;
      im[j] = xi;
    }
  }
}

// diag(a, d): each amplitude is multiplied by a or d.
function diagonal(re: Float64Array, im: Float64Array, size: number, bit: number, cmask: number, ar: number, ai: number, dr: number, di: number) {
  for (let base = 0; base < size; base += bit << 1) {
    const end = base + bit;
    for (let i = base; i < end; i++) {
      if ((i & cmask) !== cmask) continue;
      const j = i + bit;
      const xr = re[i];
      const xi = im[i];
      const yr = re[j];
      const yi = im[j];
      re[i] = ar * xr - ai * xi;
      im[i] = ar * xi + ai * xr;
      re[j] = dr * yr - di * yi;
      im[j] = dr * yi + di * yr;
    }
  }
}

function matrix(re: Float64Array, im: Float64Array, size: number, bit: number, ar: number, ai: number, br: number, bi: number, cr: number, ci: number, dr: number, di: number) {
  for (let base = 0; base < size; base += bit << 1) {
    const end = base + bit;
    for (let i = base; i < end; i++) {
      const j = i + bit;
      const xr = re[i];
      const xi = im[i];
      const yr = re[j];
      const yi = im[j];
      re[i] = ar * xr - ai * xi + br * yr - bi * yi;
      im[i] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi;
      im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
  }
}

function controlled(re: Float64Array, im: Float64Array, size: number, bit: number, cmask: number, ar: number, ai: number, br: number, bi: number, cr: number, ci: number, dr: number, di: number) {
  for (let base = 0; base < size; base += bit << 1) {
    const end = base + bit;
    for (let i = base; i < end; i++) {
      if ((i & cmask) !== cmask) continue;
      const j = i + bit;
      const xr = re[i];
      const xi = im[i];
      const yr = re[j];
      const yi = im[j];
      re[i] = ar * xr - ai * xi + br * yr - bi * yi;
      im[i] = ar * xi + ai * xr + br * yi + bi * yr;
      re[j] = cr * xr - ci * xi + dr * yr - di * yi;
      im[j] = cr * xi + ci * xr + dr * yi + di * yr;
    }
  }
}

export class State {
  readonly n: number;
  readonly re: Float64Array;
  readonly im: Float64Array;

  constructor(n: number, re?: Float64Array, im?: Float64Array) {
    this.n = n;
    this.re = re ?? new Float64Array(2 ** n);
    this.im = im ?? new Float64Array(2 ** n);
    if (!re) this.re[0] = 1; // |0…0⟩
  }

  copy(): State {
    return new State(this.n, this.re.slice(), this.im.slice());
  }

  // A 2×2 matrix on qubit `t`, where every qubit in `controls` is 1. Phase
  // gates (only |1⟩ changes), other diagonal ones and X have loops of their
  // own, as they are most of a circuit and do less.
  apply(t: number, controls: number[], m: M2): void {
    const re = this.re;
    const im = this.im;
    const size = re.length | 0;
    const bit = 1 << t;
    let cmask = 0;
    for (let k = 0; k < controls.length; k++) cmask |= 1 << controls[k];
    const [ar, ai, br, bi, cr, ci, dr, di] = m;
    const offDiagonal = br !== 0 || bi !== 0 || cr !== 0 || ci !== 0;
    if (!offDiagonal && ar === 1 && ai === 0) phase(re, im, size, bit, cmask, dr, di);
    else if (!offDiagonal) diagonal(re, im, size, bit, cmask, ar, ai, dr, di);
    else if (ar === 0 && ai === 0 && dr === 0 && di === 0 && br === 1 && bi === 0 && cr === 1 && ci === 0) flip(re, im, size, bit, cmask);
    else if (cmask === 0) matrix(re, im, size, bit, ar, ai, br, bi, cr, ci, dr, di);
    else controlled(re, im, size, bit, cmask, ar, ai, br, bi, cr, ci, dr, di);
  }

  // Swaps qubits a and b where every qubit in `controls` is 1.
  swap(a: number, b: number, controls: number[]): void {
    const { re, im } = this;
    const ba = 1 << a;
    const bb = 1 << b;
    let cmask = 0;
    for (const c of controls) cmask |= 1 << c;
    for (let i = 0; i < re.length; i++) {
      if (!(i & ba) || i & bb || (i & cmask) !== cmask) continue;
      const j = i - ba + bb;
      const r = re[i];
      const m = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = r;
      im[j] = m;
    }
  }

  // A 4×4 matrix on qubits a (the right-hand bit of its rows) and b.
  apply4(a: number, b: number, m: Float64Array): void {
    const { re, im } = this;
    const ba = 1 << a;
    const bb = 1 << b;
    const xr = new Float64Array(4);
    const xi = new Float64Array(4);
    const idx = new Int32Array(4);
    for (let i = 0; i < re.length; i++) {
      if (i & ba || i & bb) continue;
      idx[0] = i;
      idx[1] = i + ba;
      idx[2] = i + bb;
      idx[3] = i + ba + bb;
      for (let r = 0; r < 4; r++) {
        xr[r] = re[idx[r]];
        xi[r] = im[idx[r]];
      }
      for (let r = 0; r < 4; r++) {
        let sr = 0;
        let si = 0;
        for (let c = 0; c < 4; c++) {
          const [mr, mi] = [m[(r * 4 + c) * 2], m[(r * 4 + c) * 2 + 1]];
          sr += mr * xr[c] - mi * xi[c];
          si += mr * xi[c] + mi * xr[c];
        }
        re[idx[r]] = sr;
        im[idx[r]] = si;
      }
    }
  }

  // The chance that qubit q reads 1.
  chanceOfOne(q: number): number {
    const { re, im } = this;
    const bit = 1 << q;
    let p = 0;
    for (let base = bit; base < re.length; base += bit << 1) for (let i = base; i < base + bit; i++) p += re[i] * re[i] + im[i] * im[i];
    return p;
  }

  // Keeps only the part where qubit q reads `value`, scaled back to length 1;
  // `chance` is that part's chance.
  collapse(q: number, value: 0 | 1, chance: number): void {
    const { re, im } = this;
    const bit = 1 << q;
    const scale = 1 / Math.sqrt(chance);
    for (let i = 0; i < re.length; i++) {
      if ((i & bit ? 1 : 0) === value) {
        re[i] *= scale;
        im[i] *= scale;
      } else {
        re[i] = 0;
        im[i] = 0;
      }
    }
  }
}
