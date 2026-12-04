import { describe, expect, it } from 'vitest';
import type { TraceRecord } from '../src/core/machine';
import { word } from '../src/core/word';
import { segmentsOf } from '../src/ui/segments';

function rec(over: Partial<TraceRecord>): TraceRecord {
  return {
    pc: 1,
    word: word(0),
    op: 15,
    opName: 'ALO',
    d: 4,
    i: 9,
    startWt: 1,
    decodeEndWt: 4,
    dataWt: 4,
    execEndWt: 9,
    nextAddress: 9,
    nextStartWt: 9,
    dataWait: 0,
    nextWait: 0,
    totalWt: 8,
    branchTaken: null,
    stopped: false,
    stopReason: null,
    ...over,
  };
}

describe('segmentsOf', () => {
  it('splits the manual add (n=1, data at 4, next at 9) into decode, read, execute', () => {
    expect(segmentsOf(rec({}))).toEqual([
      { kind: 'decode', fromWt: 1, toWt: 4 },
      { kind: 'dataRead', fromWt: 4, toWt: 5 },
      { kind: 'execute', fromWt: 5, toWt: 9 },
    ]);
  });

  it('inserts hot waits on either side of the data word', () => {
    const segs = segmentsOf(rec({
      dataWt: 40,
      execEndWt: 45,
      nextStartWt: 59,
      nextAddress: 9,
      totalWt: 58,
    }));
    expect(segs).toEqual([
      { kind: 'decode', fromWt: 1, toWt: 4 },
      { kind: 'dataWait', fromWt: 4, toWt: 40 },
      { kind: 'dataRead', fromWt: 40, toWt: 41 },
      { kind: 'execute', fromWt: 41, toWt: 45 },
      { kind: 'nextWait', fromWt: 45, toWt: 59 },
    ]);
  });

  it('starts execution at decode end when the op has no data word', () => {
    expect(segmentsOf(rec({
      op: 44,
      opName: 'NZU',
      dataWt: null,
      execEndWt: 8,
      nextStartWt: 12,
    }))).toEqual([
      { kind: 'decode', fromWt: 1, toWt: 4 },
      { kind: 'execute', fromWt: 4, toWt: 8 },
      { kind: 'nextWait', fromWt: 8, toWt: 12 },
    ]);
  });
});
