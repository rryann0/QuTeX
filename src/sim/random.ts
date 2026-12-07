// Random numbers from a seed, for the simulator's shots. The same seed always
// gives the same numbers, so a histogram's counts can be made again from its
// shots and seed. They are QuTeX's own: Qiskit Aer, given the same seed, draws
// different numbers, so its counts differ from QuTeX's (docs/SPEC.md,
// "Histogram").
//
// The generator is sfc32 (Chris Doty-Humphrey's Small Fast Counting
// generator, 32-bit), its four words filled from the seed by splitmix32 and
// stepped 12 times before use.

export const MAX_SEED = 0xffffffff;

function splitmix32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) | 0;
    let t = a ^ (a >>> 16);
    t = Math.imul(t, 0x21f0aaad);
    t ^= t >>> 15;
    t = Math.imul(t, 0x735a2d97);
    return (t ^ (t >>> 15)) >>> 0;
  };
}

// A function giving numbers in [0, 1), each with 53 random bits.
export function random(seed: number): () => number {
  const fill = splitmix32(seed);
  let a = fill();
  let b = fill();
  let c = fill();
  let d = fill();
  const next = (): number => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let k = 0; k < 12; k++) next();
  return () => ((next() >>> 5) * 67108864 + (next() >>> 6)) / 9007199254740992;
}
