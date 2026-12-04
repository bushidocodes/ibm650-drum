import * as fs from 'fs';
import { describe, expect, it } from 'vitest';
import { assemble, loadIntoMachine, type AssembleMode } from '../src/core/assembler';
import { Machine } from '../src/core/machine';
import { samples } from '../src/core/samples';

const MODES: AssembleMode[] = ['sequential', 'optimum', 'worst'];

function snapshot(sampleId: string, mode: AssembleMode) {
  const sample = samples.find((s) => s.id === sampleId)!;
  const result = assemble(sample.source, mode);
  const machine = new Machine();
  loadIntoMachine(machine, result);
  machine.run(100_000);
  const table = sample.expected?.table;
  let tableMags: number[] | null = null;
  if (table) {
    const base = result.symbols.get(table.symbol);
    tableMags =
      base === undefined
        ? []
        : table.values.map((_, i) => machine.peek(base + i).mag);
  }
  const symbols: Record<string, number> = {};
  for (const name of Object.keys(sample.expected?.symbols ?? {})) {
    const addr = result.symbols.get(name);
    symbols[name] = addr === undefined ? -1 : machine.peek(addr).mag;
  }
  return {
    result,
    halted: machine.halted,
    stopReason: machine.stopReason,
    wordTime: machine.wordTime,
    lower: machine.lower,
    upper: machine.upper,
    tableMags,
    symbols,
  };
}

describe('samples', () => {
  it('keeps each sample source identical to samples/<id>.asm', () => {
    for (const sample of samples) {
      const onDisk = fs.readFileSync(`samples/${sample.id}.asm`, 'utf8') as string;
      expect(onDisk, sample.id).toBe(sample.source);
    }
  });

  it('assembles every sample in all three modes with no errors', () => {
    for (const sample of samples) {
      for (const mode of MODES) {
        const result = assemble(sample.source, mode);
        expect(result.errors, `${sample.id} ${mode}`).toEqual([]);
        expect(result.instructionAddresses.length, sample.id).toBeGreaterThan(0);
      }
    }
  });

  it('runs every sample to the same result, with optimum strictly fastest', () => {
    for (const sample of samples) {
      const runs = Object.fromEntries(MODES.map((mode) => [mode, snapshot(sample.id, mode)])) as Record<
        AssembleMode,
        ReturnType<typeof snapshot>
      >;
      for (const mode of MODES) {
        const run = runs[mode];
        expect(run.halted, `${sample.id} ${mode} ${run.stopReason}`).toBe(true);
        expect(run.stopReason, sample.id).toBe('halt');
        if (sample.expected?.lower !== undefined) expect(run.lower, mode).toBe(sample.expected.lower);
        if (sample.expected?.upper !== undefined) expect(run.upper, mode).toBe(sample.expected.upper);
        if (sample.expected?.symbols) expect(run.symbols, mode).toEqual(sample.expected.symbols);
        if (sample.expected?.table) expect(run.tableMags, mode).toEqual(sample.expected.table.values);
      }
      expect(runs.optimum.wordTime, sample.id).toBeLessThan(runs.sequential.wordTime);
      expect(runs.optimum.wordTime, sample.id).toBeLessThan(runs.worst.wordTime);
      expect(runs.optimum.lower, sample.id).toBe(runs.sequential.lower);
      expect(runs.optimum.upper, sample.id).toBe(runs.worst.upper);
      expect(runs.optimum.tableMags, sample.id).toEqual(runs.worst.tableMags);
    }
  });
});
