// The complexity package's names (\QAC, \BPP, \poly), as version 0.81a of
// 2017-09-16 defines them (Chris Bourke, LPPL): a class, a language or a
// function set in its font. Most print their own name.

import type { Macros } from './printed.ts';

const BASIC =
  'L P S AC ACC AH AL coAM AM AP BH BPE BPEE BPP coBPP BPSPACE BPTIME BQP BQTIME cc C CFL CH CSIZE DET DSPACE DTIME DTISP E EE EESPACE EEXP EH EEE EPTAS ' +
  'ESPACE EXP EXPSPACE FNL FNP FP FPRAS FQMA GA Gap GapAC GapL GapP GI Heur HSPACE HeurBPP HeurBPTIME IP K KT LIN LogFew LogFewNL MA coMA MAC mAL MaxNP ' +
  'MaxPB MaxSNP MinPB MIP mL mNC mNL mNP ModP mP MP MPC mTC NC coNE NE NEE NEEE NEEXP coNEXP NEXP coNL NL NLIN coNP NP NPC NPI NPSPACE coNQP NQP NSPACE ' +
  'NTIME Opt PAC PCD PCP PH PEXP PL PP PPSPACE p Promise PromiseBPP PromiseBQP PromiseP PromiseRP PrSPACE PSPACE PT PTAS QAC QACC QAM QCFL QCMA QH QIP ' +
  'QMA QMAM QMIP QNC QP QPSPACE R coRE RE REG RL coRNC RNC coRP RP RSPACE SAC SC SE SEH SKC SIZE SPACE SL coSL SPARSE SPL SPP SUBEXP SZK TC coUP UP W ZPE ' +
  'ZPP ZPTIME';
const BASIC_OTHERS: Record<string, string> = {
  parity: '\\oplus',
  llog: '\\f{log}',
  poly: '\\f{poly}',
  polylog: '\\f{polylog}',
  qpoly: '\\f{qpoly}',
  qlog: '\\f{qlog}',
  MOD: '\\f{MOD}',
  Mod: '\\f{Mod}',
  CVP: '\\l{CVP}',
  SAT: '\\l{SAT}',
  MaxSAT: '\\l{MaxSAT}',
  cL: '\\c{L}',
  cP: '\\c{P}',
  cS: '\\c{S}',
  AMEXP: '\\c{AM-EXP}',
  CeL: '\\c{C}_{=}\\c{L}',
  CeP: '\\c{C}_{=}\\c{P}',
  coCeP: '\\c{coC}_{=}\\c{P}',
  CkP: '\\c{C}_{\\c{k}}\\c{P}',
  MAE: '\\c{MA-E}',
  MAEXP: '\\c{MA-EXP}',
  mcoNL: '\\c{comNL}',
  ModkL: '{\\c{Mod}_k\\c{L}}',
  ModkP: '{\\c{Mod}_k\\c{P}}',
  OptP: '\\Opt\\P',
  Ppoly: '\\P/\\poly',
  PTWK: '\\c{PT/WK}',
};

const FULL =
  'A AlgP Amp AmpMP AmpPBQP APP APX AuxPDA AVBPP AvE AvP AW AWPP BP BPL BPQP BQNC BQNP CLOG CNP cofrIP Coh compIP compNP coUCC CP CSL CZK D DCFL DiffAC ' +
  'DisNP DistNP DP DQP Dyn EL ELEMENTARY EQP EQTIME EQBP ExistsBPP ExistsNISZK FBQP Few FewP FH FO FOLL FPR FPT FPTAS frIP G GC GCSL GPCD HVSZK IC IPP ' +
  'LOGCFL LOGNP LOGSNP LWPP M NAuxPDA NIPZK NIQPZK NIQSZK NISZK NLOG NPMV NPO NPOPB NPSV NT OBDD OCQ PBP PermUP PF PFCHK PhP PINC PIO PKC PLL PLS PODN ' +
  'polyL PostBQP PPA PPAD PPADS PPP PQUERY PR promiseBPP promiseBQP promiseP promiseRP PSK PTAPE PZK QPLIN Qpoly QSZK RevSPACE RNP RPP SAPTIME SBP Sel ' +
  'SelfNP SF SLICEWISEPSPACE SNP SP symP TALLY TFNP ThC TreeBQP UAP UCC UL UE US VNC VNP VP VQP WAPP WPP XP YACC';
const FULL_OTHERS: Record<string, string> = {
  AUCSPACE: '\\c{AUC-SPACE}',
  betaP: '\\beta\\c{P}',
  BPPpath: '{\\c{BPP}_{\\c{path}}}',
  BPHSPACE: '{\\c{BP_{H}SPACE}}',
  BPPOBDD: '\\c{BPP-OBDD}',
  kBQBP: 'k-\\c{BQBP}',
  BQPOBDD: '\\c{BQP-OBDD}',
  kBWBP: 'k-\\c{BWBP}',
  DynFO: '\\c{Dyn-FO}',
  ELkP: '{\\c{EL}_{k}\\c{P}}',
  kEQBP: 'k-\\c{EQBP}',
  FPTnu: '{\\c{FPT}_{\\c{nu}}}',
  FPTsu: '{\\c{FPT}_{\\c{su}}}',
  FTAPE: '\\c{F-TAPE}',
  FTIME: '\\c{F-TIME}',
  GANSPACE: '\\c{GAN-SPACE}',
  HkP: '{\\c{H}_k\\c{P}}',
  LkP: '{\\c{L}_k\\c{P}}',
  ModZkL: '{\\c{ModZ}_k\\c{L}}',
  MkP: '{\\c{(M}_k\\c{)P}}',
  NPMVsel: '\\c{NPMV-sel}',
  NPSVsel: '\\c{NPSV-sel}',
  kPBP: 'k-\\c{PBP}',
  Pclose: '\\c{P-close}',
  PLF: '\\c{PL}',
  POBDD: '\\c{P-OBDD}',
  PrHSPACE: '{\\c{Pr}_{\\c{H}}\\c{SPACE}}',
  PSel: '\\c{P-Sel}',
  QMIPle: '{\\c{QMIP}_{\\c{le}}}',
  QMIPne: '{\\c{QMIP}_{\\c{ne}}}',
  RHL: '{\\c{R}_{\\c{H}}\\c{L}}',
  RHSPACE: '{\\c{R}_{\\c{H}}\\c{SPACE}}',
  SOE: '\\c{SO-E}',
  spanP: '\\c{span}-\\c{P}',
  TREEREGULAR: '\\c{TREE-REGULAR}',
  XORMIP: '{\\c{XOR-MIP}^*[2,1]}',
  XPuniform: '{\\c{XP}_{\\c{uniform}}}',
};

const FONTS: Record<string, string> = { sanserif: '\\mathsf', roman: '\\mathrm', bold: '\\mathbf', typewriter: '\\mathtt', italic: '\\mathit' };

// Those a preamble gets that loads the package with `options`, and its own
// \newclass, \newlang and \newfunc. KaTeX has no small capitals or slanted
// letters in math: with those fonts chosen, the names stay LaTeX.
export function complexityCommands(preamble: string, options: string): Macros {
  const out: Macros = new Map();
  const font = { c: '\\mathsf', l: '\\mathsf', f: '\\mathsf' };
  const given = options.split(',').map((o) => o.trim());
  for (const o of given) {
    const [, which, name] = /^(?:(class|lang|func)font=)?([a-z]+)$/.exec(o) ?? [];
    if (name === 'caps' || name === 'slant') return out;
    if (!name || !FONTS[name]) continue;
    for (const k of ['c', 'l', 'f'] as const) if (!which || which[0] === k) font[k] = FONTS[name];
  }
  const set = (name: string, body: string, args = 0) =>
    out.set(name, { args, body: `\\ensuremath{${body.replace(/\\([clf])(?=\{)/g, (_, k: 'c' | 'l' | 'f') => font[k]).replace(/-/g, '\\text{-}')}}` });
  for (const [names, others] of [[BASIC, BASIC_OTHERS], ...(given.includes('basic') ? [] : [[FULL, FULL_OTHERS]])] as [string, Record<string, string>][]) {
    for (const n of names.split(' ')) set(n, `\\c{${n}}`);
    for (const n in others) set(n, others[n]);
  }
  set('co', '\\c{co}#1', 1);
  for (const [name, k] of [['class', 'c'], ['ComplexityFont', 'c'], ['lang', 'l'], ['func', 'f']]) set(name, `\\${k}{#1}`, 1);
  if (given.includes('disableredefinitions')) for (const n of LETTERS) out.delete(n);
  for (const m of preamble.matchAll(/\\(?:re)?new(class|lang|func)\s*\{?\s*\\([A-Za-z]+)\s*\}?\s*\{([^{}]*)\}/g)) set(m[2], `\\${m[1][0]}{${m[3]}}`);
  return out;
}

// TeX's own letters and signs the package gives another meaning: \S is a
// class there, not the section sign.
export const LETTERS = ['L', 'P', 'S'];
