// OpenQASM 2 angles as numbers, for the simulator: numbers, pi, + - * / ^,
// a leading minus, brackets, and the functions sin, cos, tan, exp, ln and
// sqrt. Inside a gate's definition, its own angle names stand for the values
// it was called with. (The figure writes angles as the file has them, in
// ../circuit/model.ts; this only works out their value.)

const FUNCTIONS: Record<string, (x: number) => number> = { sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, ln: Math.log, sqrt: Math.sqrt };

type Tok = { t: 'num' | 'name' | 'sym'; s: string };

function tokens(src: string): Tok[] | null {
  const out: Tok[] = [];
  const re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*|π)|([+\-*/^()]))/y;
  let at = 0;
  while (at < src.length) {
    re.lastIndex = at;
    const m = re.exec(src);
    if (!m) break;
    if (m[1]) out.push({ t: 'num', s: m[1] });
    else if (m[2]) out.push({ t: 'name', s: m[2] });
    else if (m[3]) out.push({ t: 'sym', s: m[3] });
    at = re.lastIndex;
  }
  return src.slice(at).trim() === '' ? out : null;
}

// The value of an angle, or a reason it has none. `names` are the angles of
// the gate definition it is in.
export function angleValue(src: string, names: Record<string, number> = {}): number | { error: string } {
  const ts = tokens(src);
  if (!ts || !ts.length) return { error: `“${src.trim()}” isn’t an angle.` };
  let i = 0;
  const fail = (why: string): never => {
    throw new Error(why);
  };
  // sum := product (('+' | '-') product)*
  const sum = (): number => {
    let v = product();
    while (ts[i]?.s === '+' || ts[i]?.s === '-') v = ts[i++].s === '+' ? v + product() : v - product();
    return v;
  };
  // product := unary (('*' | '/') unary)*
  const product = (): number => {
    let v = unary();
    while (ts[i]?.s === '*' || ts[i]?.s === '/') v = ts[i++].s === '*' ? v * unary() : v / unary();
    return v;
  };
  // unary := '-' unary | '+' unary | power  (so -pi^2 is -(pi^2))
  const unary = (): number => {
    if (ts[i]?.s === '-') return i++, -unary();
    if (ts[i]?.s === '+') return i++, unary();
    return power();
  };
  // power := atom ('^' unary)?  (right to left: 2^3^2 is 2^9)
  const power = (): number => {
    const v = atom();
    if (ts[i]?.s === '^') return i++, v ** unary();
    return v;
  };
  const atom = (): number => {
    const t = ts[i++];
    if (!t) return fail('it ends too soon');
    if (t.t === 'num') return Number(t.s);
    if (t.s === '(') {
      const v = sum();
      if (ts[i++]?.s !== ')') fail('a bracket isn’t closed');
      return v;
    }
    if (t.t === 'name') {
      if (t.s === 'pi' || t.s === 'π') return Math.PI;
      const f = FUNCTIONS[t.s];
      if (f) {
        if (ts[i++]?.s !== '(') fail(`${t.s} needs brackets`);
        const v = sum();
        if (ts[i++]?.s !== ')') fail('a bracket isn’t closed');
        return f(v);
      }
      if (t.s in names) return names[t.s];
      return fail(`it uses ${t.s}, which isn’t a number`);
    }
    return fail(`“${t.s}” is out of place`);
  };
  try {
    const v = sum();
    if (i < ts.length) fail(`“${ts[i].s}” is out of place`);
    if (!Number.isFinite(v)) fail('its value isn’t a finite number');
    return v;
  } catch (e) {
    return { error: `The angle “${src.trim()}” can’t be worked out: ${(e as Error).message}.` };
  }
}
