/**
 * Hand-computed programs for every basic opcode in docs/MACHINE.md.
 * Each case loads words with loadWord / setStart and runs step().
 */
import { describe, expect, it } from 'vitest';
import { Machine, type TraceRecord } from '../src/core/machine';
import { makeInstr, word } from '../src/core/word';

function fresh(): Machine {
  return new Machine();
}

/** One instruction at `at` (default 10), then a single step. */
function stepOp(
  op: number,
  d: number,
  i: number,
  prep?: (m: Machine) => void,
  at = 10,
): { m: Machine; trace: TraceRecord } {
  const m = fresh();
  prep?.(m);
  m.loadWord(at, makeInstr(op, d, i));
  m.setStart(at);
  const trace = m.step();
  return { m, trace };
}

function acc(m: Machine): { upper: number; lower: number; neg: boolean } {
  return { upper: m.upper, lower: m.lower, neg: m.lowerNeg };
}

describe('control', () => {
  it('NOP leaves the accumulator and falls through', () => {
    const { m, trace } = stepOp(0, 0, 11, (mach) => {
      mach.upper = 42;
      mach.lower = 7;
      mach.lowerNeg = true;
      mach.upperNeg = true;
    });
    expect(trace.opName).toBe('NOP');
    expect(trace.stopped).toBe(false);
    expect(trace.branchTaken).toBeNull();
    expect(m.halted).toBe(false);
    expect(m.addressRegister).toBe(11);
    expect(acc(m)).toEqual({ upper: 42, lower: 7, neg: true });
  });

  it('HLT stops when the programmed switch is STOP', () => {
    const { m, trace } = stepOp(1, 0, 11);
    expect(m.programmedSwitch).toBe('STOP');
    expect(trace.stopped).toBe(true);
    expect(trace.stopReason).toBe('halt');
    expect(m.halted).toBe(true);
    expect(m.stopReason).toBe('halt');
    expect(m.step().totalWt).toBe(0);
    expect(m.trace).toHaveLength(2);
  });

  it('HLT is a no-op when the programmed switch is RUN', () => {
    const { m, trace } = stepOp(1, 0, 11, (mach) => {
      mach.programmedSwitch = 'RUN';
      mach.lower = 5;
    });
    expect(trace.stopped).toBe(false);
    expect(m.halted).toBe(false);
    expect(m.addressRegister).toBe(11);
    expect(m.lower).toBe(5);
  });

  it('opcode 84 stops as an unsupported table-lookup', () => {
    const { m, trace } = stepOp(84, 100, 11);
    expect(trace.stopped).toBe(true);
    expect(trace.stopReason).toBe('unsupported opcode 84');
    expect(m.halted).toBe(true);
    expect(m.addressRegister).toBe(11);
  });
});

describe('add and subtract', () => {
  it('AUP adds D into the upper half', () => {
    const { m } = stepOp(10, 20, 11, (mach) => {
      mach.upper = 100;
      mach.lower = 5;
      mach.loadWord(20, word(3));
    });
    expect(acc(m)).toEqual({ upper: 103, lower: 5, neg: false });
    expect(m.distributor).toEqual(word(3));
  });

  it('SUP subtracts D from the upper half', () => {
    const { m } = stepOp(11, 20, 11, (mach) => {
      mach.upper = 100;
      mach.loadWord(20, word(40));
    });
    expect(acc(m)).toEqual({ upper: 60, lower: 0, neg: false });
  });

  it('ALO adds D into the lower half and carries into the upper', () => {
    const { m } = stepOp(15, 20, 11, (mach) => {
      mach.lower = 9_999_999_999;
      mach.loadWord(20, word(2));
    });
    expect(acc(m)).toEqual({ upper: 1, lower: 1, neg: false });
  });

  it('SLO subtracts D from the lower half', () => {
    const { m } = stepOp(16, 20, 11, (mach) => {
      mach.lower = 10;
      mach.loadWord(20, word(3, true));
    });
    // 10 - (-3) = 13
    expect(acc(m)).toEqual({ upper: 0, lower: 13, neg: false });
  });

  it('AML adds the absolute value of D into the lower half', () => {
    const { m } = stepOp(17, 20, 11, (mach) => {
      mach.lower = 5;
      mach.lowerNeg = true;
      mach.upperNeg = true;
      mach.loadWord(20, word(3, true));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 2, neg: true });
  });

  it('SML subtracts the absolute value of D from the lower half', () => {
    const { m } = stepOp(18, 20, 11, (mach) => {
      mach.lower = 5;
      mach.lowerNeg = true;
      mach.upperNeg = true;
      mach.loadWord(20, word(3, true));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 8, neg: true });
  });

  it('RAU resets the accumulator and adds D into the upper', () => {
    const { m } = stepOp(60, 20, 11, (mach) => {
      mach.upper = 99;
      mach.lower = 99;
      mach.lowerNeg = true;
      mach.upperNeg = true;
      mach.loadWord(20, word(12, true));
    });
    expect(acc(m)).toEqual({ upper: 12, lower: 0, neg: true });
    expect(m.upperNeg).toBe(true);
  });

  it('RSU resets and subtracts D from the upper', () => {
    const { m } = stepOp(61, 20, 11, (mach) => {
      mach.lower = 50;
      mach.loadWord(20, word(4));
    });
    expect(acc(m)).toEqual({ upper: 4, lower: 0, neg: true });
  });

  it('RAL resets and adds D into the lower', () => {
    const { m } = stepOp(65, 20, 11, (mach) => {
      mach.upper = 8;
      mach.loadWord(20, word(15));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 15, neg: false });
  });

  it('RSL resets and subtracts D from the lower', () => {
    const { m } = stepOp(66, 20, 11, (mach) => {
      mach.upper = 8;
      mach.loadWord(20, word(15));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 15, neg: true });
  });

  it('RAM resets and adds |D| into the lower', () => {
    const { m } = stepOp(67, 20, 11, (mach) => {
      mach.upper = 1;
      mach.loadWord(20, word(7, true));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 7, neg: false });
  });

  it('RSM resets and subtracts |D| from the lower', () => {
    const { m } = stepOp(68, 20, 11, (mach) => {
      mach.loadWord(20, word(7, true));
    });
    expect(acc(m)).toEqual({ upper: 0, lower: 7, neg: true });
  });

  it('an exact zero keeps the previous accumulator sign (minus zero)', () => {
    const { m } = stepOp(15, 20, 11, (mach) => {
      mach.lower = 0;
      mach.lowerNeg = true;
      mach.upperNeg = true;
      mach.loadWord(20, word(0));
    });
    expect(m.upper).toBe(0);
    expect(m.lower).toBe(0);
    expect(m.lowerNeg).toBe(true);
    expect(m.upperNeg).toBe(true);
  });

  it('overflow with the switch on STOP halts and keeps the low 20 digits', () => {
    const { m, trace } = stepOp(10, 20, 11, (mach) => {
      mach.upper = 2_000_000_000;
      mach.loadWord(20, word(9_000_000_000));
    });
    expect(m.overflowSwitch).toBe('STOP');
    expect(trace.stopReason).toBe('overflow');
    expect(m.halted).toBe(true);
    expect(m.overflow).toBe(true);
    expect(acc(m)).toEqual({ upper: 1_000_000_000, lower: 0, neg: false });
  });

  it('SENSE lets BOV see overflow, branch to D, and reset the indicator', () => {
    const m = fresh();
    m.overflowSwitch = 'SENSE';
    m.upper = 2_000_000_000;
    m.loadWord(20, word(9_000_000_000));
    m.loadWord(10, makeInstr(10, 20, 12));
    m.loadWord(12, makeInstr(47, 30, 40));
    m.setStart(10);
    const add = m.step();
    expect(add.stopped).toBe(false);
    expect(m.overflow).toBe(true);
    expect(m.addressRegister).toBe(12);
    const bov = m.step();
    expect(bov.branchTaken).toBe(true);
    expect(bov.nextAddress).toBe(30);
    expect(m.overflow).toBe(false);
    expect(m.halted).toBe(false);
    m.loadWord(30, makeInstr(47, 31, 32));
    const again = m.step();
    expect(again.branchTaken).toBe(false);
    expect(m.addressRegister).toBe(32);
  });
});

describe('distributor and stores', () => {
  it('LDD copies D into the distributor', () => {
    const { m } = stepOp(69, 20, 11, (mach) => {
      mach.loadWord(20, word(12345, true));
    });
    expect(m.distributor).toEqual(word(12345, true));
    expect(m.lower).toBe(0);
  });

  it('STD stores the distributor into D', () => {
    const { m } = stepOp(24, 20, 11, (mach) => {
      mach.distributor = word(999, true);
      mach.loadWord(20, word(1));
    });
    expect(m.peek(20)).toEqual(word(999, true));
    expect(m.distributor).toEqual(word(999, true));
  });

  it('STL stores the lower half and its sign', () => {
    const { m, trace } = stepOp(20, 20, 11, (mach) => {
      mach.lower = 4242;
      mach.lowerNeg = true;
      mach.upperNeg = false;
    });
    expect(m.peek(20)).toEqual(word(4242, true));
    expect(m.distributor).toEqual(word(4242, true));
    expect(trace.stopped).toBe(false);
  });

  it('STU stores the upper half and its sign', () => {
    const { m } = stepOp(21, 20, 11, (mach) => {
      mach.upper = 77;
      mach.upperNeg = true;
      mach.lowerNeg = false;
    });
    expect(m.peek(20)).toEqual(word(77, true));
    expect(m.distributor).toEqual(word(77, true));
  });

  it('STL refuses an address outside the drum', () => {
    const { m } = stepOp(20, 8002, 11, (mach) => {
      mach.lower = 5;
    });
    expect(m.halted).toBe(true);
    expect(m.stopReason).toBe('invalid store address');
    expect(m.lower).toBe(5);
  });

  it('SDA replaces the data address with lower digits 8-5 (manual p.33)', () => {
    // Lower 00 1234 5678, location 1976 holds 65 1111 2222+.
    const { m } = stepOp(22, 1976, 11, (mach) => {
      mach.lower = 12_345_678;
      mach.loadWord(1976, makeInstr(65, 1111, 2222));
    }, 50);
    const stored = m.peek(1976);
    expect(stored).toEqual(makeInstr(65, 1234, 2222));
    expect(stored.neg).toBe(false);
    expect(m.distributor).toEqual(stored);
  });

  it('SIA replaces the instruction address with lower digits 4-1 (manual p.33)', () => {
    const { m } = stepOp(23, 1976, 11, (mach) => {
      mach.lower = 12_345_678;
      mach.loadWord(1976, word(makeInstr(65, 1111, 2222).mag, true));
    }, 50);
    const stored = m.peek(1976);
    expect(stored.mag).toBe(makeInstr(65, 1111, 5678).mag);
    expect(stored.neg).toBe(true);
    expect(m.distributor).toEqual(stored);
  });
});

describe('multiply', () => {
  it('reproduces the manual p.35 product (multiplier in the upper)', () => {
    // 8942711365 × 0012345678 = 0011040383 4959230470
    const { m } = stepOp(19, 20, 11, (mach) => {
      mach.upper = 8_942_711_365;
      mach.lower = 0;
      mach.loadWord(20, word(12_345_678));
    });
    expect(m.distributor).toEqual(word(12_345_678));
    expect(m.upper).toBe(11_040_383);
    expect(m.lower).toBe(4_959_230_470);
    expect(m.lowerNeg).toBe(false);
    expect(m.overflow).toBe(false);
  });

  it('adds |lower| into the upper half of the product', () => {
    const { m } = stepOp(19, 20, 11, (mach) => {
      mach.upper = 8_942_711_365;
      mach.lower = 111;
      mach.loadWord(20, word(12_345_678));
    });
    expect(m.upper).toBe(11_040_383 + 111);
    expect(m.lower).toBe(4_959_230_470);
  });

  it('uses the XOR of the multiplier and multiplicand signs', () => {
    const { m } = stepOp(19, 20, 11, (mach) => {
      mach.upper = 4;
      mach.upperNeg = true;
      mach.lowerNeg = false;
      mach.loadWord(20, word(3, true));
    });
    expect(m.upper).toBe(0);
    expect(m.lower).toBe(12);
    expect(m.lowerNeg).toBe(false);
    expect(m.upperNeg).toBe(false);
  });

  it('minus zero times plus one yields minus zero (p.95)', () => {
    const { m } = stepOp(19, 20, 11, (mach) => {
      mach.upper = 1;
      mach.loadWord(20, word(0, true));
    });
    expect(m.upper).toBe(0);
    expect(m.lower).toBe(0);
    expect(m.upperNeg).toBe(true);
    expect(m.lowerNeg).toBe(true);
  });

  it('a product past 20 digits sets overflow', () => {
    // |lower| is added into the upper half, so a full lower half plus a
    // 10^18 partial product crosses 10^20.
    const { m, trace } = stepOp(19, 20, 11, (mach) => {
      mach.upper = 1_000_000_000;
      mach.lower = 9_999_999_999;
      mach.loadWord(20, word(1_000_000_000));
    });
    expect(trace.stopReason).toBe('overflow');
    expect(m.overflow).toBe(true);
    expect(m.upper).toBe(99_999_999);
    expect(m.lower).toBe(0);
  });
});

describe('divide', () => {
  it('DIV puts the quotient in the lower and the remainder in the upper, with the documented signs', () => {
    // |10^10 / 3| = 3_333_333_333 rem 1. Dividend minus, divisor minus → quotient plus, remainder minus.
    const { m } = stepOp(14, 20, 11, (mach) => {
      mach.upper = 1;
      mach.lower = 0;
      mach.upperNeg = true;
      mach.lowerNeg = true;
      mach.loadWord(20, word(3, true));
    });
    expect(m.lower).toBe(3_333_333_333);
    expect(m.lowerNeg).toBe(false);
    expect(m.upper).toBe(1);
    expect(m.upperNeg).toBe(true);
    expect(m.halted).toBe(false);
  });

  it('BMI after DIV tests the quotient sign', () => {
    const m = fresh();
    m.upper = 1;
    m.lower = 0;
    m.lowerNeg = true;
    m.upperNeg = true;
    m.loadWord(20, word(3));
    m.loadWord(10, makeInstr(14, 20, 12));
    m.loadWord(12, makeInstr(46, 30, 40));
    m.setStart(10);
    m.step();
    expect(m.lowerNeg).toBe(true);
    const bmi = m.step();
    expect(bmi.branchTaken).toBe(true);
    expect(m.addressRegister).toBe(30);
  });

  it('DVR zeros the remainder after the same division', () => {
    const { m } = stepOp(64, 20, 11, (mach) => {
      mach.upper = 1;
      mach.lowerNeg = true;
      mach.upperNeg = true;
      mach.loadWord(20, word(3));
    });
    expect(m.lower).toBe(3_333_333_333);
    expect(m.lowerNeg).toBe(true);
    expect(m.upper).toBe(0);
    expect(m.upperNeg).toBe(false);
  });

  it('division by zero stops', () => {
    const { m } = stepOp(14, 20, 11, (mach) => {
      mach.lower = 50;
      mach.loadWord(20, word(0));
    });
    expect(m.halted).toBe(true);
    expect(m.stopReason).toBe('divide overflow');
    expect(m.lower).toBe(50);
  });

  it('a divisor that does not exceed the upper half stops (quotient overflow)', () => {
    const { m } = stepOp(14, 20, 11, (mach) => {
      mach.upper = 5;
      mach.lower = 1;
      mach.loadWord(20, word(5));
    });
    expect(m.stopReason).toBe('divide overflow');
    expect(m.upper).toBe(5);
  });
});

describe('shifts', () => {
  it('SRT shifts right and drops digits, keeping the sign', () => {
    const { m } = stepOp(30, 1, 11, (mach) => {
      mach.upper = 1_234_567_890;
      mach.lower = 1_234_567_895;
      mach.lowerNeg = true;
      mach.upperNeg = true;
    });
    expect(m.upper).toBe(123_456_789);
    expect(m.lower).toBe(123_456_789);
    expect(m.lowerNeg).toBe(true);
    expect(m.overflow).toBe(false);
  });

  it('SRD rounds by adding 5 in the blind position (manual p.40 style)', () => {
    // +1234567890 1234567895 shifted 1: the units 5 rounds the next digit up.
    const { m } = stepOp(31, 1, 11, (mach) => {
      mach.upper = 1_234_567_890;
      mach.lower = 1_234_567_895;
    });
    expect(m.upper).toBe(123_456_789);
    expect(m.lower).toBe(123_456_790);
    expect(m.lowerNeg).toBe(false);
  });

  it('SRD rounds a negative magnitude and a units digit of 0 means ten places', () => {
    const neg = stepOp(31, 1, 11, (mach) => {
      mach.lower = 15;
      mach.lowerNeg = true;
      mach.upperNeg = true;
    });
    expect(neg.m.lower).toBe(2);
    expect(neg.m.lowerNeg).toBe(true);

    // k = 10. High digit of the lower half is 5, so the upper 1 rounds to 2.
    const ten = stepOp(31, 10, 11, (mach) => {
      mach.upper = 1;
      mach.lower = 5_000_000_000;
    });
    expect(ten.m.upper).toBe(0);
    expect(ten.m.lower).toBe(2);
  });

  it('SLT shifts left without setting overflow', () => {
    const { m } = stepOp(35, 1, 11, (mach) => {
      mach.upper = 1_000_000_000;
      mach.lower = 6;
    });
    expect(m.upper).toBe(0);
    expect(m.lower).toBe(60);
    expect(m.overflow).toBe(false);
  });

  it('SCT with D = 0000 shifts five places (manual p.41)', () => {
    const { m } = stepOp(36, 0, 11, (mach) => {
      mach.upper = 12345;
      mach.lower = 2_222_255_555;
    });
    expect(m.upper).toBe(1_234_522_222);
    expect(m.lower).toBe(5_555_500_005);
    expect(m.overflow).toBe(false);
  });

  it('SCT shifts ten places and inserts 10 (manual p.41)', () => {
    const { m } = stepOp(36, 0, 11, (mach) => {
      mach.upper = 0;
      mach.lower = 1_234_522_222;
    });
    expect(m.upper).toBe(1_234_522_222);
    expect(m.lower).toBe(10);
    expect(m.overflow).toBe(false);
    expect(m.halted).toBe(false);
  });

  it('SCT sets overflow when another shift would push the count past ten', () => {
    const sensed = stepOp(36, 0, 11, (mach) => {
      mach.overflowSwitch = 'SENSE';
    });
    expect(sensed.m.upper).toBe(0);
    expect(sensed.m.lower).toBe(10);
    expect(sensed.m.overflow).toBe(true);
    expect(sensed.m.halted).toBe(false);

    const stopped = stepOp(36, 0, 11);
    expect(stopped.m.halted).toBe(true);
    expect(stopped.trace.stopReason).toBe('overflow');
    expect(stopped.m.lower).toBe(10);
  });

  it('SCT stores 00 when the top digit is already non-zero (manual p.41)', () => {
    const { m } = stepOp(36, 0, 11, (mach) => {
      mach.upper = 1_234_567_890;
      mach.lower = 9_999_999_999;
    });
    expect(m.upper).toBe(1_234_567_890);
    expect(m.lower).toBe(9_999_999_900);
  });

  it('SCT shifts once and writes count 01 (manual p.41)', () => {
    const { m } = stepOp(36, 0, 11, (mach) => {
      mach.upper = 123_456_789;
      mach.lower = 0;
    });
    expect(m.upper).toBe(1_234_567_890);
    expect(m.lower).toBe(1);
  });
});

describe('branches on the accumulator', () => {
  it('NZU branches only when the upper half is non-zero', () => {
    const taken = stepOp(44, 30, 40, (mach) => {
      mach.upper = 1;
    });
    expect(taken.trace.branchTaken).toBe(true);
    expect(taken.m.addressRegister).toBe(30);

    const fall = stepOp(44, 30, 40, (mach) => {
      mach.lower = 9;
    });
    expect(fall.trace.branchTaken).toBe(false);
    expect(fall.m.addressRegister).toBe(40);
  });

  it('NZE sees either half', () => {
    const { trace, m } = stepOp(45, 30, 40, (mach) => {
      mach.lower = 1;
    });
    expect(trace.branchTaken).toBe(true);
    expect(m.addressRegister).toBe(30);
    const zero = stepOp(45, 30, 40);
    expect(zero.trace.branchTaken).toBe(false);
    expect(zero.m.addressRegister).toBe(40);
  });

  it('BMI branches on a minus accumulator sign', () => {
    const { trace } = stepOp(46, 30, 40, (mach) => {
      mach.lowerNeg = true;
    });
    expect(trace.branchTaken).toBe(true);
    const plus = stepOp(46, 30, 40);
    expect(plus.trace.branchTaken).toBe(false);
  });
});

describe('branch on distributor digit', () => {
  it('BD8 takes D on an 8 and I on a 9', () => {
    // Position 1 is the units digit. 91 is BD1.
    const eight = stepOp(91, 30, 40, (mach) => {
      mach.distributor = word(8);
    });
    expect(eight.trace.branchTaken).toBe(true);
    expect(eight.m.addressRegister).toBe(30);

    const nine = stepOp(91, 30, 40, (mach) => {
      mach.distributor = word(9);
    });
    expect(nine.trace.branchTaken).toBe(false);
    expect(nine.m.addressRegister).toBe(40);
  });

  it('BD10 reads digit position 10', () => {
    const { trace, m } = stepOp(90, 30, 40, (mach) => {
      mach.distributor = word(8_000_000_000);
    });
    expect(trace.opName).toBe('BD10');
    expect(trace.branchTaken).toBe(true);
    expect(m.addressRegister).toBe(30);
  });

  it('a distributor digit other than 8 or 9 stops the machine', () => {
    const { m, trace } = stepOp(95, 30, 40, (mach) => {
      mach.distributor = word(7_000);
    });
    expect(trace.stopped).toBe(true);
    expect(trace.stopReason).toBe('invalid branch digit');
    expect(m.halted).toBe(true);
  });
});

describe('cards', () => {
  it('RD1 reads one line of up to 8 words into D..D+7', () => {
    const { m } = stepOp(70, 100, 11, (mach) => {
      mach.cardInput = ['123+ -45 6 0000000007- +8', 'should stay'];
    });
    expect(m.peek(100)).toEqual(word(123));
    expect(m.peek(101)).toEqual(word(45, true));
    expect(m.peek(102)).toEqual(word(6));
    expect(m.peek(103)).toEqual(word(7, true));
    expect(m.peek(104)).toEqual(word(8));
    expect(m.peek(105)).toEqual(word(0));
    expect(m.peek(107)).toEqual(word(0));
    expect(m.cardInput).toEqual(['should stay']);
    expect(m.halted).toBe(false);
  });

  it('RD1 stops when the hopper is empty or the line is not a word', () => {
    const empty = stepOp(70, 100, 11);
    expect(empty.m.stopReason).toBe('no cards');
    const bad = stepOp(70, 100, 11, (mach) => {
      mach.cardInput = ['12x'];
    });
    expect(bad.m.stopReason).toBe('bad card');
  });

  it('WR1 punches D..D+7 as ten-digit signed words', () => {
    const { m } = stepOp(71, 100, 11, (mach) => {
      mach.loadWord(100, word(1, true));
      mach.loadWord(107, word(8));
    });
    expect(m.punched).toEqual([
      '0000000001- 0000000000+ 0000000000+ 0000000000+ 0000000000+ 0000000000+ 0000000000+ 0000000008+',
    ]);
    expect(m.halted).toBe(false);
  });
});

describe('8000-series addresses', () => {
  it('reads the storage entry, distributor, lower, and upper as data', () => {
    const entry = stepOp(60, 8000, 11, (mach) => {
      mach.loadWord(8000, word(4, true));
      mach.upper = 9;
    });
    expect(acc(entry.m)).toEqual({ upper: 4, lower: 0, neg: true });

    const dist = stepOp(15, 8001, 11, (mach) => {
      mach.loadWord(8001, word(9));
      mach.lower = 1;
    });
    expect(dist.m.lower).toBe(10);
    expect(dist.m.distributor).toEqual(word(9));

    const lower = stepOp(10, 8002, 11, (mach) => {
      mach.lower = 7;
      mach.upper = 1;
    });
    // AUP reads the lower half as a data word and adds it into the upper.
    expect(lower.m.upper).toBe(8);
    expect(lower.m.lower).toBe(7);
    expect(lower.m.lowerNeg).toBe(false);

    const upper = stepOp(65, 8003, 11, (mach) => {
      mach.upper = 6;
      mach.upperNeg = true;
      mach.lower = 3;
    });
    expect(upper.m.upper).toBe(0);
    expect(upper.m.lower).toBe(6);
    expect(upper.m.lowerNeg).toBe(true);
  });
});

describe('timing through step()', () => {
  it('add-lower at n=1, d=4, i=9 takes 8 word times (pp. 82-83)', () => {
    const m = fresh();
    m.loadWord(4, word(25));
    m.loadWord(1, makeInstr(15, 4, 9));
    m.setStart(1);
    const trace = m.step();
    expect(trace.pc).toBe(1);
    expect(trace.op).toBe(15);
    expect(trace.opName).toBe('ALO');
    expect(trace.d).toBe(4);
    expect(trace.i).toBe(9);
    expect(trace.startWt).toBe(1);
    expect(trace.decodeEndWt).toBe(4);
    expect(trace.dataWt).toBe(4);
    expect(trace.dataWait).toBe(0);
    expect(trace.execEndWt).toBe(9);
    expect(trace.nextStartWt).toBe(9);
    expect(trace.nextWait).toBe(0);
    expect(trace.totalWt).toBe(8);
    expect(trace.branchTaken).toBeNull();
    expect(trace.stopped).toBe(false);
    expect(m.wordTime).toBe(9);
    expect(m.lower).toBe(25);
  });

  it('a sequential next instruction (i = n+1) costs at least 51 word times', () => {
    const m = fresh();
    // n = 100 even, data at 103, next at 101. Search wraps almost a revolution.
    m.loadWord(103, word(1));
    m.loadWord(100, makeInstr(15, 103, 101));
    m.loadWord(101, makeInstr(1, 0, 102));
    m.setStart(100);
    const trace = m.step();
    expect(trace.totalWt).toBeGreaterThanOrEqual(51);
    expect(trace.nextAddress).toBe(101);
    expect(m.wordTime - trace.startWt).toBeGreaterThanOrEqual(51);
  });

  it('the first instruction waits until the drum reaches its address', () => {
    const m = fresh();
    m.wordTime = 3;
    m.loadWord(1, makeInstr(0, 0, 5));
    m.setStart(1);
    const trace = m.step();
    // Position 3 → position 1 is 48 word times later.
    expect(trace.startWt).toBe(51);
    expect(trace.totalWt).toBe(trace.nextStartWt - 51);
    expect(m.wordTime).toBe(trace.nextStartWt);
  });

  it('MPY total time grows by two word times per multiplier digit', () => {
    function mpy(multiplier: number, next: number): TraceRecord {
      const m = fresh();
      m.upper = multiplier;
      m.loadWord(13, word(2));
      m.loadWord(10, makeInstr(19, 13, next));
      m.setStart(10);
      return m.step();
    }
    // n = 10 even, data at 13 (odd). iMin = 20 + 2*Sm.
    const one = mpy(1, 35);
    const two = mpy(2, 37);
    expect(one.execEndWt).toBe(13 + 20 + 2 * 1);
    expect(two.execEndWt).toBe(13 + 20 + 2 * 2);
    expect(one.totalWt).toBe(25);
    expect(two.totalWt).toBe(27);
    expect(two.totalWt - one.totalWt).toBe(2);
  });

  it('DIV total time grows by two word times per quotient digit', () => {
    function div(dividendLower: number, next: number): TraceRecord {
      const m = fresh();
      m.lower = dividendLower;
      m.loadWord(7, word(2));
      m.loadWord(4, makeInstr(14, 7, next));
      m.setStart(4);
      return m.step();
    }
    // Quotients 1000000000 (digit sum 1) and 2000000000 (digit sum 2).
    // n = 4, data at 7 (odd). iMin = 60 + 2*Sq.
    const one = div(2_000_000_000, 69);
    const two = div(4_000_000_000, 73);
    expect(one.execEndWt).toBe(7 + 60 + 2);
    expect(two.execEndWt).toBe(7 + 60 + 4);
    expect(one.totalWt).toBe(65);
    expect(two.totalWt).toBe(69);
  });
});
