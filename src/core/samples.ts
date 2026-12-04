/**
 * Demo programs. The string for each `source` is the same text as
 * `samples/<id>.asm` (see tests/samples.test.ts).
 *
 * `;SUM=` is the multiplier digit sum the placer should assume. Leaving it
 * off would use the assembler's default of 30 (a simplification: the real
 * upper-accumulator digits are not known at assemble time).
 */

export interface SampleExpect {
  lower?: number;
  upper?: number;
  /** Magnitude left at a data symbol (plus words). */
  symbols?: Record<string, number>;
  /** `values.length` words beginning at `symbol`, in order. */
  table?: { symbol: string; values: number[] };
}

export interface Sample {
  id: string;
  title: string;
  description: string;
  source: string;
  expected?: SampleExpect;
}

const sumTable = `* Sum the ten words TABLE through TABLE+9 into SUM.
* BUMP is an AUP whose data address starts at TABLE. After each
* addition the address is bumped by one: the instruction word is
* loaded into the lower accumulator, ALO adds 0000010000 (one in
* the data-address digits), and SDA writes those digits back.
ORG 0000
START RAU ZERO
      STU SUM
ADD   RAU SUM
BUMP  AUP TABLE
      STU SUM
      RAL BUMP
      ALO INC
      SDA BUMP
      RAL COUNT
      SLO ONE
      STL COUNT
      NZE ADD
      HLT
ZERO  DC +0000000000
ONE   DC +0000000001
INC   DC +0000010000
COUNT DC +0000000010
SUM   DC +0000000000
TABLE DC +0000000001
      DC +0000000002
      DC +0000000003
      DC +0000000004
      DC +0000000005
      DC +0000000006
      DC +0000000007
      DC +0000000008
      DC +0000000009
      DC +0000000010
END START
`;

const countdown = `* Count down from 20. RAL loads the count into the lower
* accumulator; each pass subtracts ONE. NZE repeats while the
* accumulator is not zero, then falls into HLT.
ORG 0000
START RAL TWENTY
LOOP  SLO ONE
      NZE LOOP
      HLT
TWENTY DC +0000000020
ONE    DC +0000000001
END START
`;

const factorial = `* 10! = 3628800, left in the lower accumulator.
* MPY multiplies the UPPER accumulator by the word at D and
* leaves a small product in the lower half, so each product is
* stored and reloaded into the upper half before the next multiply.
* ;SUM= is the digit sum of that upper-half multiplier.
ORG 0000
START RAU ONE
      MPY TWO      ;SUM=1
      STL TEMP
      RAU TEMP
      MPY THREE    ;SUM=2
      STL TEMP
      RAU TEMP
      MPY FOUR     ;SUM=6
      STL TEMP
      RAU TEMP
      MPY FIVE     ;SUM=6
      STL TEMP
      RAU TEMP
      MPY SIX      ;SUM=3
      STL TEMP
      RAU TEMP
      MPY SEVEN    ;SUM=9
      STL TEMP
      RAU TEMP
      MPY EIGHT    ;SUM=9
      STL TEMP
      RAU TEMP
      MPY NINE     ;SUM=9
      STL TEMP
      RAU TEMP
      MPY TEN      ;SUM=27
      HLT
ONE   DC +0000000001
TWO   DC +0000000002
THREE DC +0000000003
FOUR  DC +0000000004
FIVE  DC +0000000005
SIX   DC +0000000006
SEVEN DC +0000000007
EIGHT DC +0000000008
NINE  DC +0000000009
TEN   DC +0000000010
TEMP  DC +0000000000
END START
`;

const fibonacci = `* First fifteen Fibonacci numbers, F0 = 0, F1 = 1, then
* 1, 2, 3, 5, ... 377, stored at FIB through FIB+14.
* F0 and F1 are planted. STORE is an STL whose data address
* starts at FIB+2 and is incremented with SDA, the same way
* sum-table bumps an AUP. Thirteen passes write F2..F14.
ORG 0000
START RAL ZERO
      STL A
      RAL ONE
      STL B
      RAL THIRTEEN
      STL N
LOOP  RAL A
      ALO B
STORE STL FIB+2
      STL C
      RAL B
      STL A
      RAL C
      STL B
      RAL STORE
      ALO INC
      SDA STORE
      RAL N
      SLO ONE
      STL N
      NZE LOOP
      HLT
ZERO     DC +0000000000
ONE      DC +0000000001
INC      DC +0000010000
THIRTEEN DC +0000000013
A        DC +0000000000
B        DC +0000000000
C        DC +0000000000
N        DC +0000000000
FIB      DC +0000000000
         DC +0000000001
         DS 13
END START
`;

export const samples: Sample[] = [
  {
    id: 'sum-table',
    title: 'Sum of a ten-word table',
    description:
      'Adds TABLE through TABLE+9 by incrementing the data address of an AUP with SDA. The sum 55 is left in SUM.',
    source: sumTable,
    expected: {
      symbols: { SUM: 55 },
      table: {
        symbol: 'TABLE',
        values: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      },
    },
  },
  {
    id: 'countdown',
    title: 'Count down from 20',
    description: 'Subtracts one from 20 until the accumulator is zero, then halts.',
    source: countdown,
    expected: { lower: 0, upper: 0 },
  },
  {
    id: 'factorial',
    title: 'Factorial of 10',
    description:
      'Computes 10! = 3628800. The multiplier lives in the upper accumulator; the product is left in the lower.',
    source: factorial,
    expected: { lower: 3628800, upper: 0 },
  },
  {
    id: 'fibonacci',
    title: 'Fifteen Fibonacci numbers',
    description: 'Stores F0..F14 starting at 0, 1 in a table, ending at 377.',
    source: fibonacci,
    expected: {
      table: {
        symbol: 'FIB',
        values: [0, 1, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377],
      },
    },
  },
];
