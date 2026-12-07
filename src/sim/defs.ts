// The bodies of gate definitions (`gate name(a, b) q0, q1 { … }`), which the
// figure's reader skips (../circuit/qasm.ts keeps them as text). The simulator
// runs a defined gate by running its body, as Qiskit does: QSound's mcx is one.

export type BodyCall = { gate: string; params: string[]; args: number[] }; // args: places in the definition's qubit list

export type Definition = { name: string; params: string[]; qubits: number; body: BodyCall[] };

type Tok = { s: string; at: number };

function tokens(src: string): Tok[] {
  const out: Tok[] = [];
  const re = /(\/\/[^\n]*)|(\s+)|([A-Za-z_][A-Za-z0-9_]*|\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?|->|[^\sA-Za-z0-9_])/gy;
  for (let m = re.exec(src); m; m = re.exec(src)) if (m[3]) out.push({ s: m[3], at: m.index });
  return out;
}

// One definition, as ../circuit/qasm.ts keeps its text, or why it can't run.
export function readDefinition(src: string): Definition | { error: string } {
  const ts = tokens(src);
  const name = ts[1]?.s ?? '?';
  const fail = (why: string) => ({ error: `The definition of ${name} can’t be run: ${why}.` });
  if (ts[0]?.s !== 'gate' || !ts[1]) return fail('it doesn’t start with gate and a name');
  let i = 2;
  const params: string[] = [];
  if (ts[i]?.s === '(') {
    i++;
    while (ts[i] && ts[i].s !== ')') {
      if (ts[i].s !== ',') params.push(ts[i].s);
      i++;
    }
    i++;
  }
  const qubits: string[] = [];
  while (ts[i] && ts[i].s !== '{') {
    if (ts[i].s !== ',') qubits.push(ts[i].s);
    i++;
  }
  i++;
  const body: BodyCall[] = [];
  while (ts[i] && ts[i].s !== '}') {
    const gate = ts[i++].s;
    const callParams: string[] = [];
    if (ts[i]?.s === '(') {
      let depth = 0;
      let start = ts[i + 1]?.at ?? 0;
      for (i++; ts[i]; i++) {
        const t = ts[i];
        if (depth === 0 && (t.s === ',' || t.s === ')')) {
          callParams.push(src.slice(start, t.at).trim());
          start = ts[i + 1]?.at ?? 0;
          if (t.s === ')') break;
          continue;
        }
        if (t.s === '(') depth++;
        else if (t.s === ')') depth--;
      }
      i++;
    }
    const args: number[] = [];
    while (ts[i] && ts[i].s !== ';') {
      if (ts[i].s !== ',') {
        const k = qubits.indexOf(ts[i].s);
        if (k < 0) return fail(`${ts[i].s} isn’t one of its qubits`);
        args.push(k);
      }
      i++;
    }
    if (!ts[i]) return fail('a line doesn’t end with “;”');
    i++;
    if (gate !== 'barrier') body.push({ gate, params: callParams, args });
  }
  if (!ts[i]) return fail('it never closes');
  return { name, params, qubits: qubits.length, body };
}
