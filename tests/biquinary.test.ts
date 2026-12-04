import { describe, expect, it } from 'vitest';
import { biQuinary } from '../src/ui/biquinary';

describe('biQuinary', () => {
  it('maps every decimal digit onto one bi lamp and one quinary lamp', () => {
    const expected: Array<['0' | '5', 0 | 1 | 2 | 3 | 4]> = [
      ['0', 0],
      ['0', 1],
      ['0', 2],
      ['0', 3],
      ['0', 4],
      ['5', 0],
      ['5', 1],
      ['5', 2],
      ['5', 3],
      ['5', 4],
    ];
    for (let d = 0; d <= 9; d++) {
      const lit = biQuinary(d);
      expect(lit.bi).toBe(expected[d]![0]);
      expect(lit.quinary).toBe(expected[d]![1]);
    }
  });

  it('rejects a non-digit', () => {
    expect(() => biQuinary(-1)).toThrow(/out of range/);
    expect(() => biQuinary(10)).toThrow(/out of range/);
    expect(() => biQuinary(1.5)).toThrow(/out of range/);
  });
});
