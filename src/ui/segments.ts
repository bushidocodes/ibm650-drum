import type { TraceRecord } from '../core/machine';

/**
 * Coloured spans of one instruction, in word times.
 * Boundaries match the half-open intervals documented in src/ui/phase.ts:
 *   [startWt, decodeEndWt)           decode   (phase 'fetch')
 *   [decodeEndWt, dataWt)            data wait, only when the op reads a word
 *   [dataWt, dataWt + 1)             data read
 *   [execFrom, execEndWt)            execute; execFrom is decodeEndWt when
 *                                    dataWt is null, otherwise dataWt + 1
 *   [execEndWt, nextStartWt)         wait for the next instruction
 * Zero-length spans are omitted.
 */
export type SegmentKind = 'decode' | 'dataWait' | 'dataRead' | 'execute' | 'nextWait';

export interface Segment {
  kind: SegmentKind;
  fromWt: number;
  toWt: number;
}

export function segmentsOf(trace: TraceRecord): Segment[] {
  const out: Segment[] = [];
  const push = (kind: SegmentKind, fromWt: number, toWt: number) => {
    if (toWt > fromWt) out.push({ kind, fromWt, toWt });
  };

  push('decode', trace.startWt, trace.decodeEndWt);
  const execFrom = trace.dataWt === null ? trace.decodeEndWt : trace.dataWt + 1;
  if (trace.dataWt !== null) {
    push('dataWait', trace.decodeEndWt, trace.dataWt);
    push('dataRead', trace.dataWt, trace.dataWt + 1);
  }
  push('execute', execFrom, trace.execEndWt);
  push('nextWait', trace.execEndWt, trace.nextStartWt);
  return out;
}
