/**
 * Continuous-time playback over a {@link Machine}.
 *
 * The machine itself only moves in whole instructions: `step()` jumps
 * `wordTime` to the start of the next instruction (or to `execEndWt` on a
 * halt). Playback keeps a fractional cursor `wtF` between those boundaries
 * so the views can spin the drum at 60 fps.
 *
 * `step()` runs *ahead* of the cursor. `current` is the trace record whose
 * interval contains `wtF`:
 *   running instruction:  [startWt, nextStartWt)
 *   halted instruction:   [startWt, execEndWt]
 * When `wtF` reaches the end of that interval the record is archived and
 * the machine is stepped again. A halt freezes the cursor on `execEndWt`.
 *
 * The assembler is owned by another module and may still be landing, so
 * this file does not value-import it. `AssemblyResult` matches `assemble()`'s
 * return value. Pass `loader` (and optionally `install`) or call
 * `bindAssembler({ assemble, loadIntoMachine })` once the module exists.
 */

import { Machine, type TraceRecord } from '../core/machine';
import type { Word } from '../core/word';
import { phaseAt } from './phase';
import type { FrameState } from './types';
import { WORD_TIME_MS, wtPerMs } from './speed';

/**
 * Structural view of the assembler. Kept as a type-only import so a missing
 * `src/core/assembler.ts` does not pull a runtime dependency into tests that
 * pass their own loader. When the module exists, its `assemble` return value
 * satisfies {@link AssemblyResult}.
 */
export type AssembleMode = 'sequential' | 'optimum' | 'worst';

export interface AssemblyListingLine {
  address: number;
  word: Word;
  line: number;
  text: string;
  kind: 'instr' | 'data';
}

export interface AssemblyError {
  line: number;
  message: string;
}

export interface AssemblyResult {
  words: Map<number, Word>;
  symbols: Map<string, number>;
  listing: AssemblyListingLine[];
  startAddress: number;
  errors: AssemblyError[];
  instructionAddresses: number[];
}

/** `(source, mode) => assemble(...)`. */
export type AssemblerLoader = (source: string, mode: AssembleMode) => AssemblyResult;

/** `(machine, result) => loadIntoMachine(...)`. */
export type MachineInstaller = (machine: Machine, result: AssemblyResult) => void;

export interface RunSummary {
  totalWt: number;
  /** Wall-clock milliseconds at 1× (`totalWt * 0.096`). */
  ms: number;
  instructions: number;
  waitWt: number;
}

export interface PlaybackOptions {
  /** Panel label. Defaults to the placement mode, upper case. */
  label?: string;
  /** Stop a runaway program after this many `step` calls. Default 200_000. */
  maxInstructions?: number;
  /** Assembles source. Required for `loadSource` unless `bindAssembler` ran. */
  loader?: AssemblerLoader;
  /**
   * Writes the assembly into a fresh machine. Defaults to `loadWord` for
   * every entry in `words`, then `setStart`.
   */
  install?: MachineInstaller;
}

const HISTORY_CAP = 400;
const DEFAULT_MAX_INSTRUCTIONS = 200_000;

let boundLoader: AssemblerLoader | null = null;
let boundInstall: MachineInstaller | null = null;

/**
 * Install the real assembler for every Playback that does not pass its own
 * loader. The UI calls this once `src/core/assembler.ts` is on the graph.
 */
export function bindAssembler(mod: {
  assemble: AssemblerLoader;
  loadIntoMachine?: MachineInstaller;
}): void {
  boundLoader = mod.assemble;
  boundInstall = mod.loadIntoMachine ?? null;
}

/** Write `result.words` onto the drum and point the address register at the start. */
export function applyAssembly(machine: Machine, result: AssemblyResult): void {
  for (const [addr, w] of result.words) machine.loadWord(addr, w);
  machine.setStart(result.startAddress);
}

function resolvedLoader(override?: AssemblerLoader): AssemblerLoader {
  const loader = override ?? boundLoader;
  if (!loader) {
    throw new Error(
      'No assembler loader. Pass { loader } to Playback or call bindAssembler().',
    );
  }
  return loader;
}

/**
 * Word times of data-wait and next-instruction wait already consumed by `wt`.
 * A halted instruction never spends its `nextWait` (the cursor stops at
 * `execEndWt`). `complete` counts both waits in full.
 */
function accruedWait(rec: TraceRecord, wt: number, complete: boolean): number {
  let wait = 0;
  if (rec.dataWait > 0 && rec.dataWt !== null) {
    if (complete || wt >= rec.dataWt) wait += rec.dataWait;
    else {
      const waitStart = rec.dataWt - rec.dataWait;
      if (wt > waitStart) wait += wt - waitStart;
    }
  }
  // nextWait sits on [execEndWt, nextStartWt). Halts stop at execEndWt.
  if (rec.nextWait > 0 && !rec.stopped) {
    if (complete || wt >= rec.nextStartWt) wait += rec.nextWait;
    else {
      const waitStart = rec.nextStartWt - rec.nextWait;
      if (wt > waitStart) wait += wt - waitStart;
    }
  }
  return wait;
}

export class Playback {
  readonly maxInstructions: number;

  machine: Machine = new Machine();
  mode: AssembleMode | null = null;
  wtF = 0;
  current: TraceRecord | null = null;
  history: TraceRecord[] = [];
  finished = false;
  errors: AssemblyError[] = [];

  private playing = false;
  private speed = 1;
  private labelText: string;
  private readonly labelOverride: string | undefined;
  private readonly loader?: AssemblerLoader;
  private readonly install?: MachineInstaller;
  private source = '';
  private cards: string[] = [];
  private loaded = false;
  private limitHit = false;
  private instrAddrs: Set<number> = new Set();
  private dataAddrs: Set<number> = new Set();

  constructor(opts?: PlaybackOptions) {
    this.labelOverride = opts?.label;
    this.labelText = opts?.label ?? '';
    this.maxInstructions = opts?.maxInstructions ?? DEFAULT_MAX_INSTRUCTIONS;
    this.loader = opts?.loader;
    this.install = opts?.install;
  }

  get label(): string {
    return this.labelText;
  }

  get speedMultiplier(): number {
    return this.speed;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Simulated time so far, in real-machine milliseconds (`wtF * 0.096`). */
  get elapsedMs(): number {
    return this.wtF * WORD_TIME_MS;
  }

  /** Absolute word time of the cursor. Equal to `wtF`. */
  get totalWt(): number {
    return this.wtF;
  }

  /**
   * Instructions that have reached their end boundary. The one currently
   * in flight counts only once the cursor has finished it (including a halt).
   * `machine.trace` is the source of truth: `history` is only the last 400.
   */
  get instructionsExecuted(): number {
    const stepped = this.machine.trace.length;
    if (this.finished) return stepped;
    return this.current ? Math.max(0, stepped - 1) : stepped;
  }

  /**
   * dataWait + nextWait for every completed instruction, plus the portion
   * of the in-flight instruction already crossed by `wtF`.
   */
  get waitWt(): number {
    const trace = this.machine.trace;
    let sum = 0;
    for (let i = 0; i < trace.length; i++) {
      const rec = trace[i];
      const inFlight = i === trace.length - 1 && this.current !== null;
      if (inFlight) {
        const complete = this.finished && !rec.stopped;
        sum += accruedWait(rec, this.wtF, complete);
      } else {
        sum += accruedWait(rec, rec.nextStartWt, true);
      }
    }
    return sum;
  }

  /** `waitWt / totalWt`, or 0 before the clock has moved. */
  get waitFraction(): number {
    if (!(this.wtF > 0)) return 0;
    return this.waitWt / this.wtF;
  }

  get stopReason(): string | null {
    if (this.limitHit) return 'instruction limit';
    if (this.finished) return this.machine.stopReason;
    return null;
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed) || speed < 0) {
      this.speed = 0;
      return;
    }
    this.speed = speed;
  }

  /**
   * Assemble `source`, build a fresh machine, load the words, the start
   * address and the card deck. Instruction and data address sets come from
   * the listing `kind`. Assembly errors are recorded and the program is not
   * started.
   */
  loadSource(source: string, mode: AssembleMode, cards?: string[]): void {
    this.source = source;
    this.mode = mode;
    this.cards = cards ? [...cards] : [];
    this.labelText = this.labelOverride ?? mode.toUpperCase();
    const result = resolvedLoader(this.loader)(source, mode);
    this.errors = result.errors.map((e) => ({ line: e.line, message: e.message }));
    this.instrAddrs = new Set();
    this.dataAddrs = new Set();
    for (const line of result.listing) {
      if (line.kind === 'instr') this.instrAddrs.add(line.address);
      else this.dataAddrs.add(line.address);
    }
    this.loaded = true;
    this.rebuild(this.errors.length === 0, result);
  }

  /** Reload the last source onto a fresh machine and rewind the cursor. */
  reset(): void {
    if (!this.loaded || this.mode === null) {
      this.wtF = 0;
      this.current = null;
      this.history = [];
      this.finished = false;
      this.limitHit = false;
      this.playing = false;
      return;
    }
    const wasPlaying = this.playing;
    this.loadSource(this.source, this.mode, this.cards);
    this.playing = wasPlaying && this.errors.length === 0;
  }

  play(): void {
    if (this.finished || !this.current) return;
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  /**
   * Jump the cursor to the next instruction boundary.
   * Before `startWt`, that is the fetch of the current instruction.
   * Otherwise the instruction is completed and the next one is stepped.
   */
  stepInstruction(): void {
    if (!this.current || this.finished) return;
    if (this.wtF < this.current.startWt) {
      this.wtF = this.current.startWt;
      return;
    }
    const end = this.current.stopped ? this.current.execEndWt : this.current.nextStartWt;
    this.wtF = Math.max(this.wtF, end);
    this.catchUp();
  }

  /**
   * Advance simulated time by `dtMs` of wall clock while playing.
   * Word times gained are `dtMs * wtPerMs(speed)`.
   */
  tick(dtMs: number): void {
    if (!this.playing || this.finished || !this.current) return;
    if (!(dtMs > 0)) return;
    this.wtF += dtMs * wtPerMs(this.speed);
    this.catchUp();
  }

  frame(): FrameState {
    return {
      machine: this.machine,
      wtF: this.wtF,
      trace: this.current,
      phaseInfo: this.current ? phaseAt(this.current, this.wtF) : null,
      instrAddrs: this.instrAddrs,
      dataAddrs: this.dataAddrs,
      history: this.history,
      label: this.labelText,
    };
  }

  /**
   * Run the loaded program to a halt (or to `maxInstr` steps) with no
   * animation. The playback is left parked on the final trace record.
   */
  runToCompletion(maxInstr?: number): RunSummary {
    const limit = maxInstr ?? this.maxInstructions;
    if (!this.loaded || this.mode === null || this.errors.length > 0) {
      return { totalWt: 0, ms: 0, instructions: 0, waitWt: 0 };
    }
    // Rebuild without the look-ahead step; `run` steps from the start address.
    const result = resolvedLoader(this.loader)(this.source, this.mode);
    this.errors = result.errors.map((e) => ({ line: e.line, message: e.message }));
    if (this.errors.length > 0) {
      this.rebuild(false, result);
      return { totalWt: 0, ms: 0, instructions: 0, waitWt: 0 };
    }
    this.rebuild(false, result);
    const instructions = this.machine.run(limit);
    this.adoptTrace(instructions >= limit);
    return {
      totalWt: this.totalWt,
      ms: this.elapsedMs,
      instructions,
      waitWt: this.waitWt,
    };
  }

  private rebuild(arm: boolean, result: AssemblyResult): void {
    this.machine = new Machine();
    this.machine.cardInput = [...this.cards];
    const install = this.install ?? boundInstall ?? applyAssembly;
    install(this.machine, result);
    // Cards are applied after install so a loader cannot drop the deck.
    this.machine.cardInput = [...this.cards];
    this.history = [];
    this.current = null;
    this.wtF = 0;
    this.finished = false;
    this.limitHit = false;
    this.playing = false;
    if (arm && this.errors.length === 0) this.armCurrent();
  }

  /** Step the first instruction so `current` is ready before the cursor moves. */
  private armCurrent(): void {
    if (this.machine.halted) return;
    this.current = this.machine.step();
  }

  /**
   * Archive every instruction the cursor has moved past and step the next
   * one, until `wtF` lies inside `current` or the machine stops.
   */
  private catchUp(): void {
    let guard = 0;
    while (this.current && guard++ <= this.maxInstructions) {
      if (this.current.stopped) {
        if (this.wtF >= this.current.execEndWt) {
          this.wtF = this.current.execEndWt;
          this.finished = true;
          this.playing = false;
        }
        return;
      }
      if (this.wtF < this.current.nextStartWt) return;
      if (this.machine.trace.length >= this.maxInstructions) {
        this.wtF = this.current.nextStartWt;
        this.finished = true;
        this.playing = false;
        this.limitHit = true;
        return;
      }
      this.pushHistory(this.current);
      if (this.machine.halted) {
        this.finished = true;
        this.playing = false;
        return;
      }
      this.current = this.machine.step();
    }
  }

  private pushHistory(rec: TraceRecord): void {
    this.history.push(rec);
    if (this.history.length > HISTORY_CAP) {
      this.history.splice(0, this.history.length - HISTORY_CAP);
    }
  }

  /** Park on the trace left by `machine.run`. */
  private adoptTrace(hitLimit: boolean): void {
    const trace = this.machine.trace;
    const last = trace.length > 0 ? trace[trace.length - 1] : null;
    this.history = trace.slice(0, Math.max(0, trace.length - 1)).slice(-HISTORY_CAP);
    this.current = last;
    this.playing = false;
    this.limitHit = false;
    if (!last) {
      this.wtF = 0;
      this.finished = false;
      return;
    }
    if (last.stopped) {
      this.wtF = last.execEndWt;
      this.finished = true;
      return;
    }
    this.wtF = last.nextStartWt;
    this.finished = true;
    this.limitHit = hitLimit;
  }
}
