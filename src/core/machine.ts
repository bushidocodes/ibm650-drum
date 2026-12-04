/**
 * IBM 650 drum machine (basic instruction set).
 *
 * Semantics and word-time rules follow docs/MACHINE.md. The 20-digit
 * accumulator is a BigInt for arithmetic only; the halves exposed to a UI
 * are ordinary 10-digit numbers plus separate signs (minus zero included).
 *
 * Simplifications, all called out in MACHINE.md or forced by v1 scope:
 * - Table lookup (84) and any opcode outside the manual's basic set stop
 *   with reason `unsupported opcode NN`.
 * - Add, subtract, multiply and divide treat the accumulator as one sign
 *   (the lower sign) times the 20-digit magnitude `upper * 10^10 + lower`.
 *   After those ops both half-signs match. Divide then sets the two signs
 *   independently (remainder keeps the dividend sign, quotient gets the
 *   XOR sign). A zero add/subtract result keeps the previous lower sign.
 * - Card read/punch is one text line of up to 8 words. RD1 stores them in
 *   D..D+7, WR1 punches D..D+7. No card-feed interlock; timing is the
 *   no-op offset from timing.ts.
 * - A shift's next instruction is the earliest word time at or after
 *   n + iLower (timing.ts). SCT sets the overflow indicator when the
 *   counter would pass 10, and the overflow switch then stops the machine
 *   the same way an add overflow does.
 */

import {
  dMin,
  describeTiming,
  iMinAfterData,
  instructionCost,
  waitUntilPosition,
} from './timing';
import {
  digitAt,
  dOf,
  formatWord,
  iOf,
  opOf,
  parseWord,
  withDigits,
  word,
  type Word,
} from './word';

export type { Word };
export type ProgrammedSwitch = 'STOP' | 'RUN';
export type OverflowSwitch = 'STOP' | 'SENSE';

const DRUM_WORDS = 2000;
const TEN10 = 10n ** 10n;
const TEN20 = 10n ** 20n;

const DATA_OPS = new Set([
  10, 11, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 60, 61, 64, 65, 66, 67, 68, 69,
]);
const SHIFT_OPS = new Set([30, 31, 35, 36]);

const OP_NAME: Record<number, string> = {
  0: 'NOP',
  1: 'HLT',
  10: 'AUP',
  11: 'SUP',
  14: 'DIV',
  15: 'ALO',
  16: 'SLO',
  17: 'AML',
  18: 'SML',
  19: 'MPY',
  20: 'STL',
  21: 'STU',
  22: 'SDA',
  23: 'SIA',
  24: 'STD',
  30: 'SRT',
  31: 'SRD',
  35: 'SLT',
  36: 'SCT',
  44: 'NZU',
  45: 'NZE',
  46: 'BMI',
  47: 'BOV',
  60: 'RAU',
  61: 'RSU',
  64: 'DVR',
  65: 'RAL',
  66: 'RSL',
  67: 'RAM',
  68: 'RSM',
  69: 'LDD',
  70: 'RD1',
  71: 'WR1',
  84: 'TLU',
  90: 'BD10',
  91: 'BD1',
  92: 'BD2',
  93: 'BD3',
  94: 'BD4',
  95: 'BD5',
  96: 'BD6',
  97: 'BD7',
  98: 'BD8',
  99: 'BD9',
};

export interface TraceRecord {
  pc: number;
  word: Word;
  op: number;
  opName: string;
  d: number;
  i: number;
  startWt: number;
  /** startWt + 3: instruction read plus op and address setup. */
  decodeEndWt: number;
  dataWt: number | null;
  execEndWt: number;
  nextAddress: number;
  nextStartWt: number;
  /** Word times spent waiting for the data word beyond dMin. */
  dataWait: number;
  /** Word times spent waiting for the next instruction beyond the earliest. */
  nextWait: number;
  totalWt: number;
  branchTaken: boolean | null;
  stopped: boolean;
  stopReason: string | null;
}

/** Card word: 1-10 digits with an optional leading or trailing sign. */
function parseCardWord(t: string): Word | null {
  const m = /^([+-]?)(\d{1,10})([+-]?)$/.exec(t);
  if (!m || (m[1] && m[3])) return null;
  return word(Number(m[2]), (m[1] || m[3]) === '-');
}

function opName(op: number): string {
  return OP_NAME[op] ?? `OP${String(op).padStart(2, '0')}`;
}

function digitSum(mag: number): number {
  let s = 0;
  let m = Math.abs(mag);
  while (m > 0) {
    s += m % 10;
    m = Math.floor(m / 10);
  }
  return s;
}

function copyWord(w: Word): Word {
  return word(w.mag, w.neg);
}

export class Machine {
  drum: Word[];
  distributor: Word;
  upper = 0;
  lower = 0;
  upperNeg = false;
  lowerNeg = false;
  overflow = false;
  programmedSwitch: ProgrammedSwitch = 'STOP';
  overflowSwitch: OverflowSwitch = 'STOP';
  storageEntry: Word;
  /** Absolute word time. Drum position is `wordTime % 50`. */
  wordTime = 0;
  addressRegister = 0;
  halted = false;
  stopReason: string | null = null;
  cardInput: string[] = [];
  punched: string[] = [];
  trace: TraceRecord[] = [];

  private program: Word;
  private operation = 0;

  constructor() {
    this.drum = Array.from({ length: DRUM_WORDS }, () => word(0));
    this.distributor = word(0);
    this.storageEntry = word(0);
    this.program = word(0);
  }

  /** Instruction just executed (or the reset word). */
  get programRegister(): Word {
    return this.program;
  }

  /** Operation code of `programRegister` (digits 10–9). */
  get operationRegister(): number {
    return this.operation;
  }

  /**
   * Signed 20-digit accumulator. Minus zero collapses to 0n.
   * When the half-signs disagree (after DIV), the value is
   * `sign(upper)*upper*10^10 + sign(lower)*lower`.
   */
  accumulator20(): bigint {
    const u = BigInt(this.upper);
    const l = BigInt(this.lower);
    if (this.upperNeg === this.lowerNeg) {
      const mag = u * TEN10 + l;
      return this.lowerNeg ? -mag : mag;
    }
    return (this.upperNeg ? -u : u) * TEN10 + (this.lowerNeg ? -l : l);
  }

  loadWord(addr: number, w: Word): void {
    if (addr >= 0 && addr < DRUM_WORDS) {
      this.drum[addr] = copyWord(w);
      return;
    }
    if (addr === 8000) {
      this.storageEntry = copyWord(w);
      return;
    }
    if (addr === 8001) {
      this.distributor = copyWord(w);
      return;
    }
    if (addr === 8002) {
      this.lower = w.mag;
      this.lowerNeg = w.neg;
      return;
    }
    if (addr === 8003) {
      this.upper = w.mag;
      this.upperNeg = w.neg;
      return;
    }
    throw new Error(`address out of range: ${addr}`);
  }

  peek(addr: number): Word {
    const w = this.read(addr);
    if (!w) throw new Error(`address out of range: ${addr}`);
    return w;
  }

  /**
   * Clear registers, the halt state, word time and the trace.
   * The drum, storage-entry switches, program switches and card buffers stay.
   * `reset(true)` also clears the drum back to +0.
   */
  reset(clearDrum = false): void {
    if (clearDrum) {
      this.drum = Array.from({ length: DRUM_WORDS }, () => word(0));
    }
    this.distributor = word(0);
    this.upper = 0;
    this.lower = 0;
    this.upperNeg = false;
    this.lowerNeg = false;
    this.overflow = false;
    this.wordTime = 0;
    this.addressRegister = 0;
    this.halted = false;
    this.stopReason = null;
    this.trace = [];
    this.program = word(0);
    this.operation = 0;
  }

  /** Address of the next instruction. Does not clear a halt. */
  setStart(addr: number): void {
    this.addressRegister = addr;
  }

  /**
   * Execute the instruction at `addressRegister`.
   * The instruction starts at the first word time >= `wordTime` whose
   * position matches that address. Appends one trace record.
   */
  step(): TraceRecord {
    if (this.halted) {
      return this.commit({
        pc: this.addressRegister,
        word: this.program,
        op: this.operation,
        opName: opName(this.operation),
        d: dOf(this.program),
        i: iOf(this.program),
        startWt: this.wordTime,
        decodeEndWt: this.wordTime + 3,
        dataWt: null,
        execEndWt: this.wordTime,
        nextAddress: this.addressRegister,
        nextStartWt: this.wordTime,
        dataWait: 0,
        nextWait: 0,
        totalWt: 0,
        branchTaken: null,
        stopped: true,
        stopReason: this.stopReason,
      });
    }

    const pc = this.addressRegister;
    const startWt = waitUntilPosition(this.wordTime, pc);
    const inst = this.read(pc);
    if (!inst) {
      return this.commit({
        pc,
        word: word(0),
        op: 0,
        opName: opName(0),
        d: 0,
        i: 0,
        startWt,
        decodeEndWt: startWt + 3,
        dataWt: null,
        execEndWt: startWt,
        nextAddress: pc,
        nextStartWt: startWt,
        dataWait: 0,
        nextWait: 0,
        totalWt: 0,
        branchTaken: null,
        stopped: true,
        stopReason: 'invalid address',
      });
    }

    this.program = inst;
    const op = opOf(inst);
    const d = dOf(inst);
    const i = iOf(inst);
    this.operation = op;

    const base = {
      pc,
      word: inst,
      op,
      opName: opName(op),
      d,
      i,
      startWt,
      decodeEndWt: startWt + 3,
    };

    if (!knownOp(op)) {
      const execEndWt = startWt + 3;
      return this.commit({
        ...base,
        dataWt: null,
        execEndWt,
        nextAddress: i,
        nextStartWt: execEndWt,
        dataWait: 0,
        nextWait: 0,
        totalWt: execEndWt - startWt,
        branchTaken: null,
        stopped: true,
        stopReason: `unsupported opcode ${String(op).padStart(2, '0')}`,
      });
    }

    const multiplierDigitSum = op === 19 ? digitSum(this.upper) : 0;
    const outcome = this.execute(op, d, i);
    const quotientDigitSum = outcome.quotientDigitSum;
    const branchTaken = outcome.branchTaken;

    const ctx = {
      multiplierDigitSum,
      quotientDigitSum,
      branchTaken: branchTaken === true,
    };
    const cost = instructionCost(op, startWt, d, i, ctx);

    let dataWt: number | null = null;
    let dataWait = 0;
    let execEndWt: number;
    if (DATA_OPS.has(op)) {
      dataWt = cost.dataWt;
      const dm = dMin(op, startWt % 2);
      dataWait = dataWt - (startWt + dm);
      const im = iMinAfterData(op, dataWt % 2, ctx);
      execEndWt = dataWt + im;
    } else if (SHIFT_OPS.has(op)) {
      const window = describeTiming(op, startWt, { shiftK: d }).shift;
      execEndWt = startWt + (window?.iLower ?? 0);
    } else {
      const offs = describeTiming(op, startWt).branch;
      const offset = branchTaken === true ? (offs?.target ?? offs?.fallthrough ?? 0) : (offs?.fallthrough ?? 0);
      execEndWt = startWt + offset;
    }
    const nextStartWt = cost.nextStartWt;
    const nextWait = nextStartWt - execEndWt;
    const nextAddress = branchTaken === true ? d : i;
    const stopped = outcome.stopReason !== null;

    return this.commit({
      ...base,
      dataWt,
      execEndWt,
      nextAddress,
      nextStartWt,
      dataWait,
      nextWait,
      totalWt: (stopped ? execEndWt : nextStartWt) - startWt,
      branchTaken,
      stopped,
      stopReason: outcome.stopReason,
    });
  }

  /** Run until halt or `maxInstructions` steps. Returns how many `step` calls ran. */
  run(maxInstructions: number): number {
    let n = 0;
    while (n < maxInstructions && !this.halted) {
      this.step();
      n++;
    }
    return n;
  }

  private commit(rec: TraceRecord): TraceRecord {
    if (rec.stopped) {
      this.halted = true;
      this.stopReason = rec.stopReason;
      this.wordTime = rec.execEndWt;
    } else {
      this.wordTime = rec.nextStartWt;
    }
    this.addressRegister = rec.nextAddress;
    this.trace.push(rec);
    return rec;
  }

  private read(addr: number): Word | null {
    if (addr >= 0 && addr < DRUM_WORDS) return this.drum[addr] ?? word(0);
    if (addr === 8000) return this.storageEntry;
    if (addr === 8001) return this.distributor;
    if (addr === 8002) return word(this.lower, this.lowerNeg);
    if (addr === 8003) return word(this.upper, this.upperNeg);
    return null;
  }

  /**
   * Run the operation. Returns the branch decision and, for DIV/DVR, the
   * quotient digit sum (0 when the divide does not complete).
   */
  private execute(op: number, d: number, _i: number): {
    branchTaken: boolean | null;
    stopReason: string | null;
    quotientDigitSum: number;
  } {
    const none = { branchTaken: null as boolean | null, stopReason: null as string | null, quotientDigitSum: 0 };

    if (op === 0) return none;

    if (op === 1) {
      if (this.programmedSwitch === 'STOP') return { ...none, stopReason: 'halt' };
      return none;
    }

    if (isAddOp(op)) {
      const data = this.read(d);
      if (!data) return { ...none, stopReason: 'invalid address' };
      this.distributor = copyWord(data);
      if (isResetOp(op)) this.clearAcc();
      const aligned = align(op, data);
      const stop = this.applySigned(this.signedMagnitude() + aligned);
      return stop ? { ...none, stopReason: 'overflow' } : none;
    }

    if (op === 69) {
      const data = this.read(d);
      if (!data) return { ...none, stopReason: 'invalid address' };
      this.distributor = copyWord(data);
      return none;
    }

    if (op === 19) {
      const data = this.read(d);
      if (!data) return { ...none, stopReason: 'invalid address' };
      this.distributor = copyWord(data);
      const signNeg = this.upperNeg !== data.neg;
      let mag = BigInt(this.upper) * BigInt(data.mag) + BigInt(this.lower) * TEN10;
      if (mag >= TEN20) {
        this.overflow = true;
        mag %= TEN20;
        this.setBoth(mag, signNeg);
        if (this.overflowSwitch === 'STOP') return { ...none, stopReason: 'overflow' };
        return none;
      }
      this.setBoth(mag, signNeg);
      return none;
    }

    if (op === 14 || op === 64) {
      const data = this.read(d);
      if (!data) return { ...none, stopReason: 'invalid address' };
      this.distributor = copyWord(data);
      if (data.mag === 0 || data.mag <= this.upper) {
        return { ...none, stopReason: 'divide overflow' };
      }
      const dividendNeg = this.lowerNeg;
      const dividend = BigInt(this.upper) * TEN10 + BigInt(this.lower);
      const divisor = BigInt(data.mag);
      const quot = dividend / divisor;
      const rem = dividend % divisor;
      const quotNeg = dividendNeg !== data.neg;
      this.upper = Number(rem);
      this.upperNeg = dividendNeg;
      this.lower = Number(quot);
      this.lowerNeg = quotNeg;
      const qSum = digitSum(this.lower);
      if (op === 64) {
        this.upper = 0;
        this.upperNeg = false;
      }
      return { branchTaken: null, stopReason: null, quotientDigitSum: qSum };
    }

    if (op === 20 || op === 21 || op === 24) {
      if (!storeAddressOk(d)) return { ...none, stopReason: 'invalid store address' };
      let stored: Word;
      if (op === 20) stored = word(this.lower, this.lowerNeg);
      else if (op === 21) stored = word(this.upper, this.upperNeg);
      else stored = copyWord(this.distributor);
      this.distributor = copyWord(stored);
      this.drum[d] = stored;
      return none;
    }

    if (op === 22 || op === 23) {
      if (!storeAddressOk(d)) return { ...none, stopReason: 'invalid store address' };
      const current = this.drum[d] ?? word(0);
      const field = op === 22 ? Math.floor(this.lower / 10_000) % 10_000 : this.lower % 10_000;
      const lowPos = op === 22 ? 5 : 1;
      const next = withDigits(current, lowPos, 4, field);
      this.distributor = next;
      this.drum[d] = next;
      return none;
    }

    if (op === 30 || op === 31 || op === 35) {
      const k = op === 31 && d % 10 === 0 ? 10 : d % 10;
      if (op === 35) this.shiftLeft(k);
      else this.shiftRight(k, op === 31);
      return none;
    }

    if (op === 36) {
      const stop = this.shiftAndCount(d % 10);
      return stop ? { ...none, stopReason: 'overflow' } : none;
    }

    if (op === 44 || op === 45 || op === 46 || op === 47) {
      let taken = false;
      if (op === 44) taken = this.upper !== 0;
      else if (op === 45) taken = this.upper !== 0 || this.lower !== 0;
      else if (op === 46) taken = this.lowerNeg;
      else {
        taken = this.overflow;
        if (this.overflow) this.overflow = false;
      }
      return { branchTaken: taken, stopReason: null, quotientDigitSum: 0 };
    }

    if (op >= 90 && op <= 99) {
      const pos = op === 90 ? 10 : op - 90;
      const digit = digitAt(this.distributor, pos);
      if (digit === 8) return { branchTaken: true, stopReason: null, quotientDigitSum: 0 };
      if (digit === 9) return { branchTaken: false, stopReason: null, quotientDigitSum: 0 };
      return { branchTaken: null, stopReason: 'invalid branch digit', quotientDigitSum: 0 };
    }

    if (op === 70) {
      // SIMPLIFICATION: a card is one text line of up to 8 words (80 columns / 10); word k goes to D+k.
      const card = this.cardInput.shift();
      if (card === undefined) return { ...none, stopReason: 'no cards' };
      const tokens = card.trim().split(/\s+/).filter((t) => t.length > 0).slice(0, 8);
      if (d + 8 > DRUM_WORDS) return { ...none, stopReason: 'invalid address' };
      const parsed: Word[] = [];
      for (const t of tokens) {
        const w = parseCardWord(t);
        if (!w) return { ...none, stopReason: 'bad card' };
        parsed.push(w);
      }
      for (let k = 0; k < 8; k++) this.drum[d + k] = parsed[k] ?? word(0);
      return none;
    }

    if (op === 71) {
      if (d + 8 > DRUM_WORDS) return { ...none, stopReason: 'invalid address' };
      const out: string[] = [];
      for (let k = 0; k < 8; k++) out.push(formatWord(this.drum[d + k]));
      this.punched.push(out.join(' '));
      return none;
    }

    return { ...none, stopReason: `unsupported opcode ${String(op).padStart(2, '0')}` };
  }

  /** Single sign (lower) times the 20-digit magnitude. */
  private signedMagnitude(): bigint {
    const mag = BigInt(this.upper) * TEN10 + BigInt(this.lower);
    return this.lowerNeg ? -mag : mag;
  }

  private clearAcc(): void {
    this.upper = 0;
    this.lower = 0;
    this.upperNeg = false;
    this.lowerNeg = false;
  }

  /**
   * Store a signed 20-digit result. An exact zero keeps `prevNeg`.
   * A magnitude past 20 digits keeps the low 20, sets overflow, and
   * halts when the overflow switch is STOP.
   */
  /** @returns true when the overflow switch says this result stops the machine. */
  private applySigned(raw: bigint): boolean {
    const prevNeg = this.lowerNeg;
    if (raw === 0n) {
      this.setBoth(0n, prevNeg);
      return false;
    }
    const neg = raw < 0n;
    let mag = neg ? -raw : raw;
    if (mag >= TEN20) {
      this.overflow = true;
      mag %= TEN20;
      this.setBoth(mag, neg);
      return this.overflowSwitch === 'STOP';
    }
    this.setBoth(mag, neg);
    return false;
  }

  private setBoth(mag: bigint, neg: boolean): void {
    this.upper = Number(mag / TEN10);
    this.lower = Number(mag % TEN10);
    this.upperNeg = neg;
    this.lowerNeg = neg;
  }

  private shiftRight(k: number, round: boolean): void {
    if (k === 0) return;
    let mag = BigInt(this.upper) * TEN10 + BigInt(this.lower);
    if (round) mag += 5n * 10n ** BigInt(k - 1);
    mag /= 10n ** BigInt(k);
    if (mag >= TEN20) mag %= TEN20;
    this.upper = Number(mag / TEN10);
    this.lower = Number(mag % TEN10);
  }

  private shiftLeft(k: number): void {
    if (k === 0) return;
    let mag = BigInt(this.upper) * TEN10 + BigInt(this.lower);
    mag = (mag * 10n ** BigInt(k)) % TEN20;
    this.upper = Number(mag / TEN10);
    this.lower = Number(mag % TEN10);
  }

  /**
   * SCT. Counter starts at the tens complement of `digit` (0 stays 0).
   * @returns true when the counter would pass 10 and the overflow switch is STOP.
   */
  private shiftAndCount(digit: number): boolean {
    let count = digit === 0 ? 0 : 10 - digit;
    let mag = BigInt(this.upper) * TEN10 + BigInt(this.lower);
    const top = (): number => Number(mag / 10n ** 19n);
    let forced = false;
    if (top() === 0) {
      while (top() === 0) {
        if (count >= 10) {
          forced = true;
          count = 10;
          break;
        }
        mag = (mag * 10n) % TEN20;
        count += 1;
      }
    } else {
      count = 0;
    }
    mag = (mag / 100n) * 100n + BigInt(count);
    this.upper = Number(mag / TEN10);
    this.lower = Number(mag % TEN10);
    if (forced) {
      this.overflow = true;
      return this.overflowSwitch === 'STOP';
    }
    return false;
  }
}

function knownOp(op: number): boolean {
  return Object.prototype.hasOwnProperty.call(OP_NAME, op) && op !== 84;
}

function isAddOp(op: number): boolean {
  return (
    op === 10 || op === 11 || op === 15 || op === 16 || op === 17 || op === 18 ||
    op === 60 || op === 61 || op === 65 || op === 66 || op === 67 || op === 68
  );
}

function isResetOp(op: number): boolean {
  return op === 60 || op === 61 || op === 65 || op === 66 || op === 67 || op === 68;
}

function storeAddressOk(addr: number): boolean {
  return addr >= 0 && addr < DRUM_WORDS;
}

/** Signed amount an add-class op contributes. Absolute ops use |D|. */
function align(op: number, data: Word): bigint {
  const abs = BigInt(data.mag);
  const signed = data.neg ? -abs : abs;
  const upperish = op === 10 || op === 11 || op === 60 || op === 61;
  const absolute = op === 17 || op === 18 || op === 67 || op === 68;
  const subtract = op === 11 || op === 16 || op === 18 || op === 61 || op === 66 || op === 68;
  let value = absolute ? abs : signed;
  if (subtract) value = -value;
  if (upperish) value *= TEN10;
  return value;
}
