import { describe, expect, it } from 'vitest';
import {
  WORD_TIME_US,
  WORDS_PER_BAND,
  dMin,
  describeTiming,
  iMinAfterData,
  instructionCost,
  shiftLimits,
  waitUntilPosition,
} from '../src/core/timing';

describe('timing', () => {
  it('uses the drum constants from p.79', () => {
    expect(WORDS_PER_BAND).toBe(50);
    expect(WORD_TIME_US).toBe(96);
  });

  it('add-lower at n=0001, data 0004, next 0009 is 8 word times and zero wait', () => {
    const c = instructionCost(15, 1, 4, 9);
    expect(c.dataWt).toBe(4);
    expect(c.nextStartWt).toBe(9);
    expect(c.totalWt).toBe(8);
    expect(c.totalWt * WORD_TIME_US).toBe(768);
    const sketch = describeTiming(15, 1);
    expect(sketch.earliestDataWt).toBe(4);
    expect(sketch.earliestNextWt).toBe(9);
    expect(sketch.minTotalWt).toBe(8);
  });

  it('gives an even n a 7 word-time minimum for an add', () => {
    expect(dMin(15, 0)).toBe(3);
    expect(iMinAfterData(15, 1)).toBe(4);
    const c = instructionCost(15, 2, 5, 9);
    expect(c.dataWt).toBe(5);
    expect(c.nextStartWt).toBe(9);
    expect(c.totalWt).toBe(7);
    expect(describeTiming(15, 2).minTotalWt).toBe(7);
  });

  it('charges at least 51 word times when the next instruction is at n+1', () => {
    const odd = instructionCost(15, 1, 4, 2);
    const even = instructionCost(15, 2, 5, 3);
    expect(odd.totalWt).toBe(51);
    expect(even.totalWt).toBe(51);
    expect(odd.nextStartWt).toBe(52);
  });

  it('reaches the 106 word-time worst case for an add', () => {
    // n even. Data sits one position before the earliest read, then I does too.
    // earliest data = 5, position 4 is read at 54; even data → iMin 5;
    // earliest next = 59, position 8 is read at 108. 108 - 2 = 106.
    const c = instructionCost(15, 2, 4, 8);
    expect(c.dataWt).toBe(54);
    expect(c.nextStartWt).toBe(108);
    expect(c.totalWt).toBe(106);
    expect(c.totalWt * WORD_TIME_US).toBe(10176);
  });

  it('places a shift-right of 3 at 0009 with zero wait on 0015, 0016 and 0017', () => {
    expect(shiftLimits(30, 3, 1)).toEqual({ iLower: 6, iUpper: 8 });
    for (const addr of [15, 16, 17]) {
      const c = instructionCost(30, 9, 3, addr);
      expect(c.nextStartWt).toBe(addr);
      expect(c.totalWt).toBe(addr - 9);
    }
    const sketch = describeTiming(30, 9, { shiftK: 3 });
    expect(sketch.shift).toEqual({ k: 3, iLower: 6, iUpper: 8 });
    expect(sketch.earliestNextWt).toBe(15);
  });

  it('gives multiply a 23 word-time minimum and divide a 63 word-time minimum', () => {
    const mpy = instructionCost(19, 2, 5, 25, { multiplierDigitSum: 0 });
    expect(iMinAfterData(19, 1, { multiplierDigitSum: 0 })).toBe(20);
    expect(mpy.totalWt).toBe(23);
    expect(describeTiming(19, 2, { multiplierDigitSum: 0 }).minTotalWt).toBe(23);

    const div = instructionCost(14, 2, 5, 65, { quotientDigitSum: 0 });
    expect(iMinAfterData(64, 1, { quotientDigitSum: 0 })).toBe(60);
    expect(div.totalWt).toBe(63);
    expect(describeTiming(64, 2, { quotientDigitSum: 0 }).minTotalWt).toBe(63);
  });

  it('reads console and register addresses with no search', () => {
    const c = instructionCost(69, 1, 8001, 7);
    expect(c.dataWt).toBe(4);
    expect(c.nextStartWt).toBe(7);
    expect(c.totalWt).toBe(6);
  });

  it('waits until the drum position comes around', () => {
    expect(waitUntilPosition(8, 9)).toBe(9);
    expect(waitUntilPosition(8, 2)).toBe(52);
    expect(waitUntilPosition(8, 58)).toBe(8);
  });

  it('follows the store and branch rows of figures 81 and 83', () => {
    expect(dMin(20, 0)).toBe(5);
    expect(dMin(20, 1)).toBe(4);
    expect(dMin(21, 0)).toBe(4);
    expect(dMin(21, 1)).toBe(5);
    expect(dMin(22, 0)).toBe(3);
    expect(dMin(23, 1)).toBe(4);
    expect(iMinAfterData(24, 0)).toBe(3);

    const nzu = describeTiming(44, 1);
    expect(nzu.branch).toEqual({ target: 4, fallthrough: 5 });
    expect(instructionCost(44, 1, 5, 6, { branchTaken: true }).totalWt).toBe(4);
    expect(instructionCost(0, 10, 0, 14).totalWt).toBe(4);
    expect(instructionCost(70, 4, 0, 8).nextStartWt).toBe(8);

    expect(shiftLimits(31, 10, 0)).toEqual({ iLower: 7, iUpper: 25 });
    expect(shiftLimits(35, 0, 0)).toEqual({ iLower: 6, iUpper: 6 });
  });
});
