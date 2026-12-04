import { describe, expect, it } from 'vitest';
import { instructionCost } from '../src/core/timing';
import { phaseAt } from '../src/ui/phase';
import type { TraceRecord } from '../src/core/machine';
import { word } from '../src/core/word';

function rec(over: Partial<TraceRecord>): TraceRecord {
  return {
    pc: 1, word: word(0), op: 15, opName: 'ALO', d: 4, i: 9, startWt: 1, decodeEndWt: 4, dataWt: 4,
    execEndWt: 9, nextAddress: 9, nextStartWt: 9, dataWait: 0, nextWait: 0, totalWt: 8,
    branchTaken: null, stopped: false, stopReason: null, ...over,
  };
}

describe('phaseAt', () => {
  it('walks the manual example (n=1, d=4, i=9)', () => {
    const t = rec({});
    expect(phaseAt(t, 1).phase).toBe('fetch');
    expect(phaseAt(t, 3.9).phase).toBe('fetch');
    expect(phaseAt(t, 4).phase).toBe('dataRead');
    expect(phaseAt(t, 5).phase).toBe('execute');
    expect(phaseAt(t, 9).phase).toBe('done');
    expect(instructionCost(15, 1, 4, 9, {}).totalWt).toBe(8);
  });
  it('reports waits with a target address', () => {
    const t = rec({ dataWt: 40, execEndWt: 45, nextStartWt: 59, nextAddress: 9, totalWt: 58 });
    const w = phaseAt(t, 20);
    expect(w.phase).toBe('dataWait');
    expect(w.targetAddress).toBe(4);
    expect(w.waitFromWt).toBe(4);
    expect(w.waitToWt).toBe(40);
    expect(phaseAt(t, 50).phase).toBe('nextWait');
  });
});
