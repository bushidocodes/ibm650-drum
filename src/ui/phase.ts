import type { TraceRecord } from '../core/machine';

/**
 * Where is an instruction in flight at simulated word time `wt`?
 * Boundaries come from the TraceRecord (see docs/MACHINE.md):
 *   [startWt, decodeEndWt)       the instruction word is read, op and address registers set up
 *   [decodeEndWt, dataWt)        waiting for the data word to come round to the head
 *   [dataWt, dataWt + 1)         the data word passes the head
 *   [dataWt + 1, execEndWt)      execution (arithmetic overlaps the search for the next instruction)
 *   [execEndWt, nextStartWt)     waiting for the next instruction to come round
 */
export type Phase = 'fetch' | 'dataWait' | 'dataRead' | 'execute' | 'nextWait' | 'done';

export interface PhaseInfo {
  phase: Phase;
  /** Address the head is waiting for (data or next instruction), else null. */
  targetAddress: number | null;
  /** Word-time span of the current wait, for drawing the latency wedge. */
  waitFromWt: number | null;
  waitToWt: number | null;
  /** 0..1 progress through the current phase. */
  progress: number;
}

export function phaseAt(t: TraceRecord, wt: number): PhaseInfo {
  const span = (a: number, b: number) => (b > a ? Math.min(1, Math.max(0, (wt - a) / (b - a))) : 1);
  if (wt < t.decodeEndWt) {
    return { phase: 'fetch', targetAddress: t.pc, waitFromWt: null, waitToWt: null, progress: span(t.startWt, t.decodeEndWt) };
  }
  if (t.dataWt !== null) {
    if (wt < t.dataWt) {
      return { phase: 'dataWait', targetAddress: t.d, waitFromWt: t.decodeEndWt, waitToWt: t.dataWt, progress: span(t.decodeEndWt, t.dataWt) };
    }
    if (wt < t.dataWt + 1) {
      return { phase: 'dataRead', targetAddress: t.d, waitFromWt: null, waitToWt: null, progress: span(t.dataWt, t.dataWt + 1) };
    }
  }
  const execFrom = t.dataWt === null ? t.decodeEndWt : t.dataWt + 1;
  if (wt < t.execEndWt) {
    return { phase: 'execute', targetAddress: null, waitFromWt: null, waitToWt: null, progress: span(execFrom, t.execEndWt) };
  }
  if (wt < t.nextStartWt) {
    return { phase: 'nextWait', targetAddress: t.nextAddress, waitFromWt: t.execEndWt, waitToWt: t.nextStartWt, progress: span(t.execEndWt, t.nextStartWt) };
  }
  return { phase: 'done', targetAddress: null, waitFromWt: null, waitToWt: null, progress: 1 };
}

/** Drum angle in radians for a continuous word time. Position 0 is at angle 0. */
export function drumAngle(wtF: number): number {
  return ((((wtF % 50) + 50) % 50) / 50) * Math.PI * 2;
}
