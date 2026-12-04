import { describe, expect, it } from 'vitest';
import { Machine } from '../src/core/machine';
import { makeInstr, word, type Word } from '../src/core/word';
import {
  applyAssembly,
  Playback,
  type AssemblyResult,
  type AssembleMode,
} from '../src/ui/playback';
import { compareModes, Race } from '../src/ui/race';
import { wtPerMs } from '../src/ui/speed';

function listingResult(
  entries: { addr: number; word: Word; kind: 'instr' | 'data' }[],
  start: number,
  errors: { line: number; message: string }[] = [],
): AssemblyResult {
  const words = new Map<number, Word>();
  const listing = entries.map((e, i) => {
    words.set(e.addr, e.word);
    return { address: e.addr, word: e.word, line: i + 1, text: '', kind: e.kind };
  });
  return {
    words,
    symbols: new Map(),
    listing,
    startAddress: start,
    errors,
    instructionAddresses: entries.filter((e) => e.kind === 'instr').map((e) => e.addr),
  };
}

/** Countdown from 4 at address 10, then halt. Ten instructions. */
function loopProgram(): AssemblyResult {
  return listingResult(
    [
      { addr: 0, word: makeInstr(65, 10, 1), kind: 'instr' }, // RAL 10 → 1
      { addr: 1, word: makeInstr(16, 11, 2), kind: 'instr' }, // SLO 11 → 2
      { addr: 2, word: makeInstr(45, 1, 3), kind: 'instr' }, // NZE 1 / 3
      { addr: 3, word: makeInstr(1, 0, 3), kind: 'instr' }, // HLT
      { addr: 10, word: word(4), kind: 'data' },
      { addr: 11, word: word(1), kind: 'data' },
    ],
    0,
  );
}

/** RAL a constant and halt. `fast` uses the manual's zero-wait placement. */
function loadAndHalt(fast: boolean): AssemblyResult {
  if (fast) {
    return listingResult(
      [
        { addr: 1, word: makeInstr(65, 4, 9), kind: 'instr' },
        { addr: 4, word: word(7), kind: 'data' },
        { addr: 9, word: makeInstr(1, 0, 0), kind: 'instr' },
      ],
      1,
    );
  }
  return listingResult(
    [
      { addr: 0, word: makeInstr(65, 50, 100), kind: 'instr' },
      { addr: 50, word: word(7), kind: 'data' },
      { addr: 100, word: makeInstr(1, 0, 0), kind: 'instr' },
    ],
    0,
  );
}

function loaderFor(program: AssemblyResult) {
  return () => program;
}

describe('Playback', () => {
  it('ticks a hand-built loop to a halt and records history and stats', () => {
    const pb = new Playback({ loader: loaderFor(loopProgram()) });
    pb.loadSource('loop', 'sequential');
    expect(pb.errors).toEqual([]);
    expect(pb.frame().instrAddrs.has(0)).toBe(true);
    expect(pb.frame().dataAddrs.has(10)).toBe(true);
    expect(pb.frame().label).toBe('SEQUENTIAL');
    expect(pb.current).not.toBeNull();
    expect(pb.wtF).toBe(0);

    pb.setSpeed(100);
    pb.play();
    const stepWt = 0.02 * wtPerMs(100);
    expect(stepWt).toBeGreaterThan(1);

    let sawHistory = false;
    let guard = 0;
    while (!pb.finished && guard++ < 20_000) {
      pb.tick(0.02);
      if (pb.history.length > 0) sawHistory = true;
      expect(pb.history.length).toBeLessThanOrEqual(400);
      if (pb.current) {
        const end = pb.current.stopped ? pb.current.execEndWt : pb.current.nextStartWt;
        expect(pb.wtF).toBeLessThanOrEqual(end + 1e-6);
        expect(pb.wtF).toBeGreaterThanOrEqual(0);
      }
    }
    expect(pb.finished).toBe(true);
    expect(sawHistory).toBe(true);
    expect(pb.stopReason).toBe('halt');
    expect(pb.machine.lower).toBe(0);
    expect(pb.instructionsExecuted).toBeGreaterThan(1);
    expect(pb.history.length).toBe(pb.instructionsExecuted - 1);
    expect(pb.elapsedMs).toBeCloseTo(pb.wtF * 0.096, 9);
    expect(pb.totalWt).toBe(pb.wtF);
    expect(pb.waitWt).toBeGreaterThan(0);
    expect(pb.waitFraction).toBeGreaterThan(0);
    expect(pb.waitFraction).toBeLessThan(1);
    // Halt parks on execEndWt. If the fall-through search is later, that
    // instant is the first sample of nextWait; otherwise the record is done.
    expect(['done', 'nextWait']).toContain(pb.frame().phaseInfo?.phase);
    expect(pb.isPlaying).toBe(false);

    const frozen = pb.wtF;
    pb.tick(10);
    expect(pb.wtF).toBe(frozen);
  });

  it('reset reloads the same program and can run again', () => {
    const pb = new Playback({ loader: loaderFor(loopProgram()), label: 'LOOP' });
    pb.loadSource('loop', 'optimum');
    pb.setSpeed(100);
    pb.play();
    while (!pb.finished) pb.tick(0.05);
    const firstWt = pb.totalWt;
    const firstInstr = pb.instructionsExecuted;

    pb.reset();
    expect(pb.label).toBe('LOOP');
    expect(pb.finished).toBe(false);
    expect(pb.history).toEqual([]);
    expect(pb.wtF).toBe(0);
    // The first instruction is stepped ahead of the cursor, so the count is
    // already in the lower accumulator even though wtF is still 0.
    expect(pb.machine.lower).toBe(4);
    expect(pb.machine.halted).toBe(false);
    expect(pb.stopReason).toBeNull();
    expect(pb.isPlaying).toBe(false);

    pb.play();
    while (!pb.finished) pb.tick(0.05);
    expect(pb.totalWt).toBeCloseTo(firstWt, 6);
    expect(pb.instructionsExecuted).toBe(firstInstr);
  });

  it('stepInstruction walks instruction boundaries', () => {
    const pb = new Playback({ loader: loaderFor(loopProgram()) });
    pb.loadSource('loop', 'sequential');
    const firstEnd = pb.current!.nextStartWt;
    pb.stepInstruction();
    expect(pb.wtF).toBe(firstEnd);
    expect(pb.history).toHaveLength(1);
    expect(pb.current!.pc).not.toBe(pb.history[0].pc);
    expect(pb.finished).toBe(false);

    let guard = 0;
    while (!pb.finished && guard++ < 100) pb.stepInstruction();
    expect(pb.finished).toBe(true);
    expect(pb.stopReason).toBe('halt');
    expect(pb.machine.lower).toBe(0);
  });

  it('records assembly errors and does not start', () => {
    const bad = listingResult([], 0, [{ line: 2, message: 'no' }]);
    const pb = new Playback({ loader: () => bad });
    pb.loadSource('bad', 'worst');
    expect(pb.errors).toEqual([{ line: 2, message: 'no' }]);
    expect(pb.frame().trace).toBeNull();
    expect(pb.frame().phaseInfo).toBeNull();
    pb.play();
    pb.tick(5);
    expect(pb.wtF).toBe(0);
    expect(pb.runToCompletion().instructions).toBe(0);
  });

  it('caps a runaway program', () => {
    const spin = listingResult([{ addr: 0, word: makeInstr(0, 0, 0), kind: 'instr' }], 0);
    const pb = new Playback({ loader: () => spin, maxInstructions: 30 });
    pb.loadSource('spin', 'sequential');
    const summary = pb.runToCompletion();
    expect(summary.instructions).toBe(30);
    expect(pb.finished).toBe(true);
    expect(pb.stopReason).toBe('instruction limit');
    expect(pb.history.length).toBeLessThanOrEqual(400);
  });

  it('keeps at most 400 archived instructions', () => {
    const spin = listingResult([{ addr: 10, word: makeInstr(0, 0, 10), kind: 'instr' }], 10);
    const pb = new Playback({ loader: () => spin, maxInstructions: 450 });
    pb.loadSource('spin', 'sequential');
    pb.setSpeed(100);
    pb.play();
    let guard = 0;
    while (!pb.finished && guard++ < 5000) pb.tick(1);
    expect(pb.finished).toBe(true);
    expect(pb.history.length).toBe(400);
    expect(pb.instructionsExecuted).toBe(450);
  });

  it('applyAssembly loads words and the start address', () => {
    const machine = new Machine();
    const result = loadAndHalt(true);
    applyAssembly(machine, result);
    expect(machine.peek(1).mag).toBe(makeInstr(65, 4, 9).mag);
    expect(machine.peek(4).mag).toBe(7);
    expect(machine.addressRegister).toBe(1);
  });
});

describe('Race', () => {
  const loader = (_source: string, mode: AssembleMode): AssemblyResult => {
    if (mode === 'optimum') return loadAndHalt(true);
    return loadAndHalt(false);
  };

  it('finishes the fast placement first on a shared clock', () => {
    const race = new Race('same', { loader, speed: 100 });
    const fast = race.playback('optimum')!;
    const slow = race.playback('sequential')!;
    race.play();

    // One short tick covers the optimum program and not the sequential one.
    race.tick(0.05);
    expect(fast.finished).toBe(true);
    expect(slow.finished).toBe(false);
    expect(fast.machine.lower).toBe(7);
    expect(fast.totalWt).toBeLessThan(slow.totalWt);

    const held = fast.frame();
    const heldWt = fast.wtF;
    race.tick(0.05);
    expect(fast.wtF).toBe(heldWt);
    expect(fast.frame().trace).toBe(held.trace);
    expect(slow.wtF).toBeGreaterThan(heldWt);

    let guard = 0;
    while (!slow.finished && guard++ < 100) race.tick(0.05);
    expect(slow.finished).toBe(true);
    expect(slow.machine.lower).toBe(7);
    expect(fast.wtF).toBe(heldWt);

    const live = race.summary();
    expect(live.speedup).toBeGreaterThan(1);
    expect(live.savedMs).toBeGreaterThan(0);
    expect(live.runs.map((r) => r.mode)).toEqual(['sequential', 'optimum']);
  });

  it('compareModes reports optimum faster than sequential', () => {
    const summary = compareModes('same', undefined, { loader, includeWorst: true });
    const byMode = Object.fromEntries(summary.runs.map((r) => [r.mode, r]));
    expect(summary.runs).toHaveLength(3);
    expect(byMode.optimum.finished).toBe(true);
    expect(byMode.sequential.finished).toBe(true);
    expect(byMode.optimum.ms).toBeLessThan(byMode.sequential.ms);
    expect(byMode.optimum.totalWt).toBeLessThan(byMode.sequential.totalWt);
    expect(summary.speedup).toBeGreaterThan(1);
    expect(summary.speedup).toBeCloseTo(byMode.sequential.ms / byMode.optimum.ms, 8);
    expect(summary.savedMs).toBeCloseTo(byMode.sequential.ms - byMode.optimum.ms, 8);
    expect(byMode.optimum.waitFraction).toBeLessThan(byMode.sequential.waitFraction);
  });
});
