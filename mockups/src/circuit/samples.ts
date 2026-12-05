// Sample circuits for the grid mockups (public textbook examples, marked as
// samples wherever they show).
import { op, type Circuit, type Op } from './model.ts';

const both = (g: 'h' | 'x' | 'measure', n: number): Op[] => [...Array(n).keys()].map((q) => op(g, [q]));

// The sample page's circuit: Grover's search for |11> on two qubits, one
// iteration. Its quantikz is the one docs/SPEC.md shows.
export function grover2(): Circuit {
  return {
    qubits: 2,
    ops: [
      ...both('h', 2),
      op('cz', [0, 1]),
      ...both('h', 2),
      ...both('x', 2),
      op('cz', [0, 1]),
      ...both('x', 2),
      ...both('h', 2),
      ...both('measure', 2),
    ],
  };
}

// A longer one, to see a circuit wider than the page: Grover's search for
// |111> on three qubits, two iterations. The oracle and the diffusion step
// each use a controlled-controlled-Z made of H, Toffoli, H; barriers keep
// the steps apart.
export function grover3(): Circuit {
  const ccz = () => [op('h', [2]), op('ccx', [0, 1, 2]), op('h', [2])];
  const iteration = () => [
    ...ccz(),
    op('barrier', []),
    ...both('h', 3),
    ...both('x', 3),
    ...ccz(),
    ...both('x', 3),
    ...both('h', 3),
    op('barrier', []),
  ];
  return {
    qubits: 3,
    ops: [...both('h', 3), op('barrier', []), ...iteration(), ...iteration(), ...both('measure', 3)],
  };
}

// A new circuit block: two wires, no gates.
export function empty(): Circuit {
  return { qubits: 2, ops: [] };
}

export const circuits = { grover2, grover3, new: empty };
export type CircuitKey = keyof typeof circuits;
