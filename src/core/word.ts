/**
 * One IBM 650 word: ten decimal digits plus a sign.
 * `mag` is an integer 0..9_999_999_999 (exactly representable in a JS number).
 * Minus zero is `{ neg: true, mag: 0 }`.
 *
 * The 20-digit accumulator is not a Word. machine.ts keeps it as a BigInt.
 * Manual of Operation, p.10.
 */

export const MAG_MAX = 9_999_999_999;

export interface Word {
  readonly neg: boolean;
  readonly mag: number;
}

/** Build a word. `neg` defaults to plus. */
export function word(mag: number, neg = false): Word {
  if (!Number.isInteger(mag) || mag < 0 || mag > MAG_MAX) {
    throw new Error(`word magnitude out of range: ${mag}`);
  }
  return { neg, mag };
}

/** Parse ten digits and a trailing sign, e.g. `'0123456789-'`. */
export function parseWord(text: string): Word {
  const m = /^(\d{10})([+-])$/.exec(text);
  if (!m) throw new Error(`bad word: ${text}`);
  return word(Number(m[1]), m[2] === '-');
}

/** Ten digits, then `+` or `-`. */
export function formatWord(w: Word): string {
  return String(w.mag).padStart(10, '0') + (w.neg ? '-' : '+');
}

/**
 * Digit at `pos`, where 1 is the units place and 10 is the high-order digit.
 */
export function digitAt(w: Word, pos: number): number {
  if (!Number.isInteger(pos) || pos < 1 || pos > 10) {
    throw new Error(`digit position out of range: ${pos}`);
  }
  let mag = w.mag;
  for (let i = 1; i < pos; i++) mag = Math.floor(mag / 10);
  return mag % 10;
}

/**
 * Copy of `w` with `width` digits starting at `lowPos` (1 = units) replaced
 * by the low `width` digits of `value`. Sign is unchanged.
 * Digits 8–5 are the data address (`lowPos` 5, `width` 4); digits 4–1 are
 * the instruction address (`lowPos` 1, `width` 4).
 */
export function withDigits(w: Word, lowPos: number, width: number, value: number): Word {
  if (!Number.isInteger(lowPos) || !Number.isInteger(width) || width < 1 || lowPos < 1 || lowPos + width - 1 > 10) {
    throw new Error(`digit field out of range: pos ${lowPos} width ${width}`);
  }
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`digit field value out of range: ${value}`);
  }
  const digits: number[] = [];
  let mag = w.mag;
  for (let p = 1; p <= 10; p++) {
    digits[p] = mag % 10;
    mag = Math.floor(mag / 10);
  }
  let v = value;
  for (let p = lowPos; p < lowPos + width; p++) {
    digits[p] = v % 10;
    v = Math.floor(v / 10);
  }
  let next = 0;
  for (let p = 10; p >= 1; p--) next = next * 10 + digits[p]!;
  return word(next, w.neg);
}

/** Operation code: digits 10–9. Sign is ignored. */
export function opOf(w: Word): number {
  return Math.floor(w.mag / 100_000_000);
}

/** Data address: digits 8–5. */
export function dOf(w: Word): number {
  return Math.floor(w.mag / 10_000) % 10_000;
}

/** Next-instruction address: digits 4–1. */
export function iOf(w: Word): number {
  return w.mag % 10_000;
}

/** Instruction word. Sign is plus; the machine ignores it (p.10). */
export function makeInstr(op: number, d: number, i: number): Word {
  if (!Number.isInteger(op) || op < 0 || op > 99) throw new Error(`bad op: ${op}`);
  if (!Number.isInteger(d) || d < 0 || d > 9999) throw new Error(`bad D: ${d}`);
  if (!Number.isInteger(i) || i < 0 || i > 9999) throw new Error(`bad I: ${i}`);
  return word(op * 100_000_000 + d * 10_000 + i, false);
}
