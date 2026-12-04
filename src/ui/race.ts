/**
 * Two or three placements of the same source, sharing one wall clock.
 *
 * Sequential, optimum, and (optionally) worst each own a {@link Playback}.
 * `tick` advances every one by the same `dtMs`. A placement that halts
 * keeps its final frame while the others keep spinning. `summary` compares
 * the optimum run with the sequential run: time saved and speedup.
 */

import {
  bindAssembler,
  Playback,
  type AssemblerLoader,
  type AssembleMode,
  type MachineInstaller,
  type PlaybackOptions,
} from './playback';

export interface RaceRun {
  mode: AssembleMode;
  totalWt: number;
  ms: number;
  instructions: number;
  waitFraction: number;
  finished: boolean;
}

export interface RaceSummary {
  runs: RaceRun[];
  /** `sequential.ms - optimum.ms` at the current cursor (negative if optimum is behind). */
  savedMs: number;
  /** `sequential.ms / optimum.ms`. 1 when optimum has not moved yet. */
  speedup: number;
}

export interface RaceOptions {
  cards?: string[];
  /** Add the worst-case placement. Default false (a two-way race). */
  includeWorst?: boolean;
  speed?: number;
  maxInstructions?: number;
  loader?: AssemblerLoader;
  install?: MachineInstaller;
}

const PAIR: AssembleMode[] = ['sequential', 'optimum'];
const TRIO: AssembleMode[] = ['sequential', 'optimum', 'worst'];

export class Race {
  readonly playbacks: Playback[];

  constructor(source: string, opts?: RaceOptions) {
    const modes = opts?.includeWorst ? TRIO : PAIR;
    const shared: PlaybackOptions = {
      maxInstructions: opts?.maxInstructions,
      loader: opts?.loader,
      install: opts?.install,
    };
    this.playbacks = modes.map((mode) => {
      const playback = new Playback({ ...shared, label: mode.toUpperCase() });
      playback.loadSource(source, mode, opts?.cards);
      if (opts?.speed !== undefined) playback.setSpeed(opts.speed);
      return playback;
    });
  }

  playback(mode: AssembleMode): Playback | undefined {
    return this.playbacks.find((p) => p.mode === mode);
  }

  play(): void {
    for (const p of this.playbacks) p.play();
  }

  pause(): void {
    for (const p of this.playbacks) p.pause();
  }

  reset(): void {
    for (const p of this.playbacks) p.reset();
  }

  setSpeed(speed: number): void {
    for (const p of this.playbacks) p.setSpeed(speed);
  }

  /** Advance every placement by the same wall-clock delta. Finished ones hold. */
  tick(dtMs: number): void {
    for (const p of this.playbacks) p.tick(dtMs);
  }

  summary(): RaceSummary {
    return summarize(this.playbacks);
  }
}

function summarize(playbacks: readonly Playback[]): RaceSummary {
  const runs: RaceRun[] = playbacks.map((p) => ({
    mode: p.mode ?? 'sequential',
    totalWt: p.totalWt,
    ms: p.elapsedMs,
    instructions: p.instructionsExecuted,
    waitFraction: p.waitFraction,
    finished: p.finished,
  }));
  const sequential = runs.find((r) => r.mode === 'sequential');
  const optimum = runs.find((r) => r.mode === 'optimum');
  const seqMs = sequential?.ms ?? 0;
  const optMs = optimum?.ms ?? 0;
  return {
    runs,
    savedMs: seqMs - optMs,
    speedup: optMs > 0 ? seqMs / optMs : 1,
  };
}

export interface CompareOptions {
  maxInstructions?: number;
  loader?: AssemblerLoader;
  install?: MachineInstaller;
  /** Default true: sequential, optimum and worst. */
  includeWorst?: boolean;
}

/**
 * Run every placement to completion on the calling thread and return the
 * same summary shape the live race reports. Used by tests and by the UI
 * to show final numbers without waiting out the animation.
 */
export function compareModes(source: string, cards?: string[], opts?: CompareOptions): RaceSummary {
  const race = new Race(source, {
    cards,
    includeWorst: opts?.includeWorst ?? true,
    maxInstructions: opts?.maxInstructions,
    loader: opts?.loader,
    install: opts?.install,
  });
  for (const playback of race.playbacks) playback.runToCompletion(opts?.maxInstructions);
  return race.summary();
}

/** Re-export so the UI can wire the assembler without importing playback internals. */
export { bindAssembler };
