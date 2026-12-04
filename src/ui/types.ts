import type { Machine, TraceRecord } from '../core/machine';
import type { PhaseInfo } from './phase';

/** Everything a view needs to draw one frame. Views must not mutate the machine. */
export interface FrameState {
  machine: Machine;
  /** Continuous simulated word time (float). Drum position = wtF mod 50. */
  wtF: number;
  /** The instruction in flight at wtF (or the last one executed), if any. */
  trace: TraceRecord | null;
  phaseInfo: PhaseInfo | null;
  /** Addresses holding instructions / data, from the assembly listing, for colouring the drum. */
  instrAddrs: ReadonlySet<number>;
  dataAddrs: ReadonlySet<number>;
  /** Recently completed instructions, oldest first. */
  history: readonly TraceRecord[];
  /** Short label such as SEQUENTIAL or OPTIMUM. */
  label: string;
}

/** Common view interface. */
export interface View {
  resize(): void;
  render(state: FrameState, nowMs: number): void;
}
