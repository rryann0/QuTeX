// Round 1 of v0.3's pictures (docs/DECISIONS.md, 2026-12-06): the looks for
// histograms, image figures, Bloch spheres and citations, shown on the
// sample in scripts/looks/v0.3/round1/ before any of it is built. Only in
// development, and only with ?v03=a or ?v03=b in the address: look A or B of
// each part. `&scene=…` sets up one picture (scripts/shoot.ts, set "v03").
//
// Until he picks, the new blocks are raw LaTeX blocks in the file, drawn here
// the way the new blocks would be. Nothing here writes to the file.

const params = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

export const ROUND = '/scripts/looks/v0.3/round1/';

export type Look = 'a' | 'b';
export const V03: Look | null = import.meta.env.DEV && params ? ((['a', 'b'] as const).find((l) => l === params.get('v03')) ?? null) : null;
export const scene = (): string => params?.get('scene') ?? '';
export const hasScene = (name: string): boolean => scene().split(',').includes(name);

export type LookKind = 'Histogram' | 'Figure' | 'Bloch sphere' | 'References';

// Which new block a raw LaTeX block stands for in round 1.
export function lookKind(latex: string): LookKind | null {
  if (!V03) return null;
  if (/\\begin\{thebibliography\}|\\bibliography\{/.test(latex)) return 'References';
  if (!/^\s*\\begin\{figure\}/.test(latex)) return null;
  if (/\\begin\{axis\}/.test(latex)) return 'Histogram';
  if (/\\includegraphics(\[[^\]]*\])?\{figures\/bloch/.test(latex)) return 'Bloch sphere';
  if (/\\includegraphics/.test(latex)) return 'Figure';
  return null;
}
