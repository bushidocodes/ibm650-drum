import { describe, expect, it } from 'vitest';
import {
  digitAt,
  dOf,
  formatWord,
  iOf,
  makeInstr,
  opOf,
  parseWord,
  withDigits,
  word,
} from '../src/core/word';

describe('word', () => {
  it('keeps minus zero distinct from plus zero', () => {
    const minus = word(0, true);
    expect(minus).toEqual({ neg: true, mag: 0 });
    expect(formatWord(minus)).toBe('0000000000-');
    expect(formatWord(word(0))).toBe('0000000000+');
  });

  it('parses and formats a signed ten-digit word', () => {
    const w = parseWord('0123456789-');
    expect(w).toEqual({ neg: true, mag: 123456789 });
    expect(formatWord(w)).toBe('0123456789-');
    expect(formatWord(parseWord('9999999999+'))).toBe('9999999999+');
  });

  it('rejects a magnitude that is not an integer in range', () => {
    expect(() => word(-1)).toThrow();
    expect(() => word(10_000_000_000)).toThrow();
    expect(() => word(1.5)).toThrow();
    expect(() => parseWord('123+')).toThrow();
  });

  it('reads digits with position 1 at the units place', () => {
    const w = parseWord('9876543210+');
    expect(digitAt(w, 1)).toBe(0);
    expect(digitAt(w, 2)).toBe(1);
    expect(digitAt(w, 10)).toBe(9);
    expect(digitAt(word(0, true), 10)).toBe(0);
  });

  it('replaces a digit field without touching the sign', () => {
    const w = withDigits(parseWord('9876543210-'), 5, 4, 1234);
    expect(formatWord(w)).toBe('9812343210-');
    expect(dOf(w)).toBe(1234);
    expect(iOf(w)).toBe(3210);
    const low = withDigits(word(0), 1, 4, 9);
    expect(formatWord(low)).toBe('0000000009+');
  });

  it('splits and joins an instruction, ignoring sign', () => {
    const w = makeInstr(15, 4, 9);
    expect(formatWord(w)).toBe('1500040009+');
    expect(opOf(w)).toBe(15);
    expect(dOf(w)).toBe(4);
    expect(iOf(w)).toBe(9);
    expect(opOf(word(w.mag, true))).toBe(15);
    expect(opOf(parseWord('6900018001-'))).toBe(69);
    expect(dOf(parseWord('6900018001-'))).toBe(1);
    expect(iOf(parseWord('6900018001-'))).toBe(8001);
  });
});
