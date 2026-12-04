/**
 * Drum timing for optimum programming.
 *
 * Manual of Operation (Form 22-6060-2): one revolution is 50 word times,
 * 12,500 rpm, so one word time is 96 µs and a revolution is 4.8 ms (p.79).
 * The sequence is Figure 78. The offsets below are Figures 81, 82 and 83
 * (pp. 84–85), checked against the worked example on pp. 82–83.
 *
 * Every numeric offset the emulator uses lives in `TIMING_TABLE`.
 *
 * Simplification (v1): a shift's next instruction is the first word time
 * >= n + iLower whose drum position matches I. The manual's iUpper is the
 * end of the zero-wait window for the optimizer; locations past it still
 * "hit" on a later revolution under this rule, which matches "earliest start".
 * Card read/punch (70, 71) are timed like a no-op (offset 4). The card-feed
 * interlock is not modeled.
 */

export const WORDS_PER_BAND = 50;
export const WORD_TIME_US = 96;

/**
 * One table, Figures 81–83.
 *
 * - data[op].dMin: [n even, n odd]. Earliest data read is n + dMin (Fig. 81).
 * - data[op].iBase: [data-time even, data-time odd]. Added to 2 * digitSum (Fig. 82).
 *   digitSum is Sm for multiply and Sq for divide; zero for every other op.
 * - branch[op]: [target even, fall even, target odd, fall odd], offsets from n (Fig. 83).
 *   `null` target means the op has no branch (NOP, HLT, and the card ops).
 * - shift: offsets from n. k is the units digit of D; for SRD, digit 0 means k = 10 (Fig. 83).
 */
export const TIMING_TABLE = {
  wordsPerBand: WORDS_PER_BAND,
  wordTimeUs: WORD_TIME_US,
  /** Add-type, MPY, DIV/DVR, LDD, STD. Fig. 81: dMin is 3 for either parity of n. */
  data: {
    10: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    11: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    15: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    16: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    17: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    18: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    60: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    61: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    65: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    66: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    67: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    68: { dMin: [3, 3], iBase: [5, 4], digitSum: 'none' },
    /** MPY. Fig. 82: iMin = (21 even / 20 odd) + 2*Sm. */
    19: { dMin: [3, 3], iBase: [21, 20], digitSum: 'multiplier' },
    /** DIV. Fig. 82: iMin = (61 even / 60 odd) + 2*Sq. */
    14: { dMin: [3, 3], iBase: [61, 60], digitSum: 'quotient' },
    64: { dMin: [3, 3], iBase: [61, 60], digitSum: 'quotient' },
    69: { dMin: [3, 3], iBase: [3, 3], digitSum: 'none' },
    24: { dMin: [3, 3], iBase: [3, 3], digitSum: 'none' },
    /** STL. Fig. 81: dMin 5 even / 4 odd. Fig. 82: iMin 3. */
    20: { dMin: [5, 4], iBase: [3, 3], digitSum: 'none' },
    /** STU. Fig. 81: dMin 4 even / 5 odd. */
    21: { dMin: [4, 5], iBase: [3, 3], digitSum: 'none' },
    /** SDA, SIA. Fig. 81: dMin 3 even / 4 odd. */
    22: { dMin: [3, 4], iBase: [3, 3], digitSum: 'none' },
    23: { dMin: [3, 4], iBase: [3, 3], digitSum: 'none' },
  },
  /**
   * Fig. 83. Offsets from n: target then fall-through, even n then odd n.
   * 47 and 91–98 share one row; 90 and 99 share the other.
   * 00 NOP and 01 HLT have no target. 70/71 are the v1 card simplification.
   */
  branch: {
    44: { target: [3, 4], fall: [4, 5] },
    45: { target: [4, 3], fall: [5, 4] },
    46: { target: [3, 3], fall: [4, 4] },
    47: { target: [3, 3], fall: [5, 5] },
    90: { target: [4, 4], fall: [5, 5] },
    99: { target: [4, 4], fall: [5, 5] },
    91: { target: [3, 3], fall: [5, 5] },
    92: { target: [3, 3], fall: [5, 5] },
    93: { target: [3, 3], fall: [5, 5] },
    94: { target: [3, 3], fall: [5, 5] },
    95: { target: [3, 3], fall: [5, 5] },
    96: { target: [3, 3], fall: [5, 5] },
    97: { target: [3, 3], fall: [5, 5] },
    98: { target: [3, 3], fall: [5, 5] },
    0: { target: [null, null], fall: [4, 4] },
    1: { target: [null, null], fall: [4, 4] },
    70: { target: [null, null], fall: [4, 4] },
    71: { target: [null, null], fall: [4, 4] },
  },
  /**
   * Fig. 83 shift window, offsets from n.
   * SRT 30, SLT 35, SCT 36:
   *   n even: iLower = 6 if k = 0 else 7; iUpper = max(iLower, 2k + 3)
   *   n odd:  iLower = 5 if k = 0 else 6; iUpper = max(iLower, 2k + 2)
   * SRD 31 (k = 1..10): n even iLower 7, iUpper 2k + 5; n odd iLower 6, iUpper 2k + 4.
   */
  shift: {
    plain: {
      even: { kZeroLower: 6, kNonZeroLower: 7, upperBias: 3 },
      odd: { kZeroLower: 5, kNonZeroLower: 6, upperBias: 2 },
    },
    round: {
      even: { lower: 7, upperBias: 5 },
      odd: { lower: 6, upperBias: 4 },
    },
  },
} as const;

const DATA_OPS = TIMING_TABLE.data;
const BRANCH_OPS = TIMING_TABLE.branch;

export interface TimingCtx {
  /** Sum of the multiplier's digits (upper accumulator). Fig. 82, MPY. */
  multiplierDigitSum?: number;
  /** Sum of the quotient's digits. Fig. 82, DIV/DVR. */
  quotientDigitSum?: number;
  /** Branches: true reads D, false reads I. Default false. */
  branchTaken?: boolean;
  /** Units digit of D for a shift, when describing a shift without a full instruction. */
  shiftK?: number;
}

export interface InstructionCost {
  /** Word time the data word is read. Ops with no drum address report the instruction start. */
  dataWt: number;
  /** Word time the next instruction starts to be read. */
  nextStartWt: number;
  /** nextStartWt minus the word time this instruction started. */
  totalWt: number;
}

export interface ShiftWindow {
  k: number;
  iLower: number;
  iUpper: number;
}

/** Earliest word times. The optimizer places D and I on these drum positions. */
export interface TimingDescription {
  op: number;
  n: number;
  startWt: number;
  kind: 'data' | 'shift' | 'branch' | 'control';
  /** Minimum word times to the next instruction with no drum wait. */
  minTotalWt: number;
  earliestDataWt: number | null;
  earliestNextWt: number;
  /** Position 0..49 of the zero-wait data address, or null. */
  dataPosition: number | null;
  /** Position 0..49 of the earliest next-instruction address. */
  nextPosition: number;
  shift: ShiftWindow | null;
  /** Branch offsets from n. `target` is null when the op cannot branch. */
  branch: { target: number | null; fallthrough: number } | null;
}

function mod(a: number, m: number): number {
  return ((a % m) + m) % m;
}

function parityIndex(parity: number): 0 | 1 {
  return mod(parity, 2) === 1 ? 1 : 0;
}

function isDataOp(op: number): op is keyof typeof DATA_OPS {
  return Object.prototype.hasOwnProperty.call(DATA_OPS, op);
}

function isBranchOp(op: number): op is keyof typeof BRANCH_OPS {
  return Object.prototype.hasOwnProperty.call(BRANCH_OPS, op);
}

function isShiftOp(op: number): boolean {
  return op === 30 || op === 31 || op === 35 || op === 36;
}

/** Addresses 8000–8003 are always accessible (console, distributor, lower, upper). */
export function isImmediateAddress(address: number): boolean {
  return address >= 8000 && address <= 8003;
}

/**
 * Earliest data-address offset from n. `nParity` is 0 when n is even and 1 when n is odd.
 * Fig. 81. Throws for ops that do not read a drum data address.
 */
export function dMin(op: number, nParity: number): number {
  if (!isDataOp(op)) throw new Error(`op ${op} has no data-address minimum`);
  return DATA_OPS[op].dMin[parityIndex(nParity)];
}

/**
 * Offset from the word time the data word was actually read to the earliest
 * next-instruction read. `dParity` is the parity of that word time.
 * Fig. 82. `ctx.multiplierDigitSum` / `ctx.quotientDigitSum` supply Sm and Sq.
 */
export function iMinAfterData(op: number, dParity: number, ctx: TimingCtx = {}): number {
  if (!isDataOp(op)) throw new Error(`op ${op} has no data-relative I minimum`);
  const row = DATA_OPS[op];
  const base = row.iBase[parityIndex(dParity)];
  if (row.digitSum === 'multiplier') {
    return base + 2 * (ctx.multiplierDigitSum ?? 0);
  }
  if (row.digitSum === 'quotient') {
    return base + 2 * (ctx.quotientDigitSum ?? 0);
  }
  return base;
}

/**
 * Fig. 83. `k` is the shift count (for SRD the caller passes 10 when the units digit is 0).
 * Returns offsets from n. Any I in [n + iLower, n + iUpper] is zero-wait.
 */
export function shiftLimits(op: number, k: number, nParity: number): { iLower: number; iUpper: number } {
  const odd = parityIndex(nParity) === 1;
  if (op === 31) {
    const row = odd ? TIMING_TABLE.shift.round.odd : TIMING_TABLE.shift.round.even;
    return { iLower: row.lower, iUpper: 2 * k + row.upperBias };
  }
  if (op === 30 || op === 35 || op === 36) {
    const row = odd ? TIMING_TABLE.shift.plain.odd : TIMING_TABLE.shift.plain.even;
    const iLower = k === 0 ? row.kZeroLower : row.kNonZeroLower;
    return { iLower, iUpper: Math.max(iLower, 2 * k + row.upperBias) };
  }
  throw new Error(`op ${op} is not a shift`);
}

/**
 * First word time >= `fromWt` whose position (wt mod 50) equals `address` mod 50.
 * Fig. 78 search. Does not special-case 8000–8003; callers skip the search for those.
 */
export function waitUntilPosition(fromWt: number, address: number): number {
  const need = mod(address, WORDS_PER_BAND);
  const have = mod(fromWt, WORDS_PER_BAND);
  return fromWt + mod(need - have, WORDS_PER_BAND);
}

function branchOffsets(op: number, nParity: number): { target: number | null; fallthrough: number } {
  if (!isBranchOp(op)) throw new Error(`op ${op} is not a branch or control op`);
  const row = BRANCH_OPS[op];
  const p = parityIndex(nParity);
  return { target: row.target[p], fallthrough: row.fall[p] };
}

function shiftK(op: number, d: number): number {
  const digit = mod(d, 10);
  if (op === 31 && digit === 0) return 10;
  return digit;
}

/**
 * Word-time cost of one instruction that starts being read at word time `n`
 * (so a drum address and the word time it is read share a residue mod 50).
 */
export function instructionCost(
  op: number,
  n: number,
  d: number,
  i: number,
  ctx: TimingCtx = {},
): InstructionCost {
  const start = n;
  const nParity = mod(n, 2);

  if (isDataOp(op)) {
    const earliestData = start + dMin(op, nParity);
    const dataWt = isImmediateAddress(d) ? earliestData : waitUntilPosition(earliestData, d);
    const earliestNext = dataWt + iMinAfterData(op, mod(dataWt, 2), ctx);
    const nextStartWt = waitUntilPosition(earliestNext, i);
    return { dataWt, nextStartWt, totalWt: nextStartWt - start };
  }

  if (isShiftOp(op)) {
    const k = shiftK(op, d);
    const { iLower } = shiftLimits(op, k, nParity);
    const nextStartWt = waitUntilPosition(start + iLower, i);
    return { dataWt: start, nextStartWt, totalWt: nextStartWt - start };
  }

  if (isBranchOp(op)) {
    const offs = branchOffsets(op, nParity);
    const taken = ctx.branchTaken === true;
    if (taken && offs.target === null) {
      throw new Error(`op ${op} has no branch target`);
    }
    const offset = taken ? offs.target! : offs.fallthrough;
    const nextAddr = taken ? d : i;
    const nextStartWt = waitUntilPosition(start + offset, nextAddr);
    return { dataWt: start, nextStartWt, totalWt: nextStartWt - start };
  }

  throw new Error(`op ${op} is not timed`);
}

/**
 * Earliest word times for `op` stored at `n`, assuming the data word (when
 * there is one) is read with no extra revolution and digit sums come from `ctx`.
 * For a shift, pass `ctx.shiftK` (units digit; SRD treats 0 as 10) or leave it 0.
 */
export function describeTiming(op: number, n: number, ctx: TimingCtx = {}): TimingDescription {
  const startWt = n;
  const nParity = mod(n, 2);

  if (isDataOp(op)) {
    const dm = dMin(op, nParity);
    const earliestDataWt = startWt + dm;
    const im = iMinAfterData(op, mod(earliestDataWt, 2), ctx);
    const earliestNextWt = earliestDataWt + im;
    return {
      op,
      n,
      startWt,
      kind: 'data',
      minTotalWt: earliestNextWt - startWt,
      earliestDataWt,
      earliestNextWt,
      dataPosition: mod(earliestDataWt, WORDS_PER_BAND),
      nextPosition: mod(earliestNextWt, WORDS_PER_BAND),
      shift: null,
      branch: null,
    };
  }

  if (isShiftOp(op)) {
    const k = shiftK(op, ctx.shiftK ?? 0);
    const window = shiftLimits(op, k, nParity);
    const earliestNextWt = startWt + window.iLower;
    return {
      op,
      n,
      startWt,
      kind: 'shift',
      minTotalWt: window.iLower,
      earliestDataWt: null,
      earliestNextWt,
      dataPosition: null,
      nextPosition: mod(earliestNextWt, WORDS_PER_BAND),
      shift: { k, iLower: window.iLower, iUpper: window.iUpper },
      branch: null,
    };
  }

  if (isBranchOp(op)) {
    const offs = branchOffsets(op, nParity);
    const control = offs.target === null;
    const offset = control ? offs.fallthrough : Math.min(offs.target!, offs.fallthrough);
    const earliestNextWt = startWt + offset;
    return {
      op,
      n,
      startWt,
      kind: control ? 'control' : 'branch',
      minTotalWt: offset,
      earliestDataWt: null,
      earliestNextWt,
      dataPosition: null,
      nextPosition: mod(earliestNextWt, WORDS_PER_BAND),
      shift: null,
      branch: offs,
    };
  }

  throw new Error(`op ${op} is not timed`);
}
