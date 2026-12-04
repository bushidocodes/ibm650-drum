/**
 * Cinematic demo storyboard. Pure data plus time queries — no DOM, no machine.
 *
 * Times are milliseconds of demo virtual time. The director
 * (`src/demo/director.ts`, written separately) plays this timeline. Speed
 * multipliers are the same units as `src/ui/speed.ts` (1 = real IBM 650).
 * 0.004× is 250× slower than the machine, which is the title card's claim.
 *
 * Race finish times are NOT baked in. The result callout is marked
 * `fromMachine: 'raceTimes'` so the director fills seconds and the speedup
 * from the two Playback totals. The 0.036× race keyframe is only a target:
 * sequential square root is about 0.33 s of machine time, so it should halt
 * near 38 s of demo time. Measure and nudge; do not hard-code "2.4x".
 */

export type DemoLayout = 'single' | 'race';

/** Which historical square-root listing a scene shows. */
export type DemoProgram = 'manual-sqrt-sequential' | 'manual-sqrt-optimum' | 'race';

export interface CaptionCue {
  /** Absolute demo time, inclusive. */
  startMs: number;
  /** Absolute demo time, exclusive. Fades live in `captions.ts`. */
  endMs: number;
  /** One or two lines. Keep it short enough for 1080 px. */
  text: string;
  emphasis?: boolean;
}

export interface SpeedKeyframe {
  /** Absolute demo time. */
  tMs: number;
  /** Multiplier vs real drum time. Must be > 0 (log-space interpolation). */
  speed: number;
}

export type CalloutAnchor = 'stage' | 'left' | 'right' | 'center';

export type CalloutRole = 'title' | 'waitPercent' | 'done' | 'raceResult' | 'endCard';

/**
 * A stage callout. Static `lines` are drawn as written. `fromMachine` tells
 * the director to replace them with figures from the live run.
 */
export interface CalloutCue {
  id: string;
  startMs: number;
  endMs: number;
  anchor: CalloutAnchor;
  role: CalloutRole;
  lines?: readonly string[];
  /**
   * `waitPercent` — running wasted-time percentage, e.g. "WAITING 91% of the time".
   * `raceTimes` — "X.XX s vs Y.YY s" and "N.Nx faster" from the two columns.
   * `done` — show "DONE" on `anchor` once that column has halted.
   */
  fromMachine?: 'waitPercent' | 'raceTimes' | 'done';
}

export interface SceneSetup {
  program: DemoProgram;
  /**
   * Repo-relative sources. Race loads the hand-placed sequential listing on
   * the left and the hand-placed optimum listing on the right (these are the
   * manual's own addresses, not a re-assembly of one source).
   */
  sources: {
    sequential?: string;
    optimum?: string;
  };
  /** False on the title card: drum spins, program counter stays put. */
  playing: boolean;
  /** Director fade of the whole stage over this scene. */
  stageFade: 'inFromBlack' | 'hold' | 'dim';
}

export interface Scene {
  id: string;
  startMs: number;
  endMs: number;
  layout: DemoLayout;
  setup: SceneSetup;
  captions: readonly CaptionCue[];
  /** Absolute times. Held flat inside a scene; ramps only where keys differ. */
  speedKeyframes: readonly SpeedKeyframe[];
  callouts: readonly CalloutCue[];
}

/** Full sentence as printed in docs/LORE.md (Knuth 1986). Do not trim or paraphrase. */
export const KNUTH_SOAP_QUOTE =
  "Reading Poley's code was like listening to a symphony; I wanted to be able to compose programs like that.";

export const KNUTH_ATTRIBUTION =
  'Donald Knuth, The IBM 650: An Appreciation from the Field, 1986';

const SEQUENTIAL = 'samples/historical/manual-sqrt-sequential.asm';
const OPTIMUM = 'samples/historical/manual-sqrt-optimum.asm';

/**
 * Title spin is 0.004× (1/250). The problem and the fix share ~0.028× so a
 * few Newton iterations of the square root are visible without finishing the
 * whole 0.3 s routine. The race runs at 0.036× so the slower column, if it
 * costs ~0.326 s of machine time, halts about nine seconds in (~38 s).
 */
export const SCENES: readonly Scene[] = [
  {
    id: 'title',
    startMs: 0,
    endMs: 5_000,
    layout: 'single',
    setup: {
      program: 'manual-sqrt-sequential',
      sources: { sequential: SEQUENTIAL },
      playing: false,
      stageFade: 'inFromBlack',
    },
    captions: [
      {
        startMs: 700,
        endMs: 4_700,
        text: '2,000 words on a drum turning 12,500 times a minute\n(shown about 250 times slower than real life)',
      },
    ],
    speedKeyframes: [
      { tMs: 0, speed: 0.0008 },
      { tMs: 1_800, speed: 0.004 },
      { tMs: 5_000, speed: 0.004 },
    ],
    callouts: [
      {
        id: 'title-card',
        startMs: 400,
        endMs: 5_000,
        anchor: 'stage',
        role: 'title',
        lines: ['IBM 650', 'a 1954 computer whose memory was a spinning drum'],
      },
    ],
  },
  {
    id: 'problem',
    startMs: 5_000,
    endMs: 17_000,
    layout: 'single',
    setup: {
      program: 'manual-sqrt-sequential',
      sources: { sequential: SEQUENTIAL },
      playing: true,
      stageFade: 'hold',
    },
    captions: [
      {
        startMs: 5_300,
        endMs: 8_900,
        text: 'Every instruction names the address of the NEXT instruction.',
      },
      {
        startMs: 9_200,
        endMs: 12_800,
        text: 'Placed in order, the next word has just gone past the read head...',
      },
      {
        startMs: 13_100,
        endMs: 16_800,
        emphasis: true,
        text: 'so the machine waits for almost a whole turn. Every. Single. Time.',
      },
    ],
    speedKeyframes: [
      { tMs: 5_000, speed: 0.004 },
      { tMs: 5_400, speed: 0.028 },
      { tMs: 17_000, speed: 0.028 },
    ],
    callouts: [
      {
        id: 'wait-sequential',
        startMs: 5_400,
        endMs: 17_000,
        anchor: 'stage',
        role: 'waitPercent',
        fromMachine: 'waitPercent',
      },
    ],
  },
  {
    id: 'fix',
    startMs: 17_000,
    endMs: 29_000,
    layout: 'single',
    setup: {
      program: 'manual-sqrt-optimum',
      sources: { optimum: OPTIMUM },
      playing: true,
      stageFade: 'hold',
    },
    captions: [
      {
        startMs: 17_400,
        endMs: 21_200,
        text: 'The fix: put each instruction where the drum WILL be\nwhen the last one finishes.',
      },
      {
        startMs: 21_500,
        endMs: 24_900,
        text: "IBM's SOAP assembler (1955) picked the addresses automatically.",
      },
      {
        startMs: 25_200,
        endMs: 28_700,
        text: 'Same program. Same machine. Instructions now scatter around the drum.',
      },
    ],
    speedKeyframes: [
      { tMs: 17_000, speed: 0.028 },
      { tMs: 29_000, speed: 0.028 },
    ],
    callouts: [
      {
        id: 'wait-optimum',
        startMs: 17_400,
        endMs: 29_000,
        anchor: 'stage',
        role: 'waitPercent',
        fromMachine: 'waitPercent',
      },
    ],
  },
  {
    id: 'race',
    startMs: 29_000,
    endMs: 41_000,
    layout: 'race',
    setup: {
      program: 'race',
      sources: { sequential: SEQUENTIAL, optimum: OPTIMUM },
      playing: true,
      stageFade: 'hold',
    },
    captions: [
      {
        startMs: 35_200,
        endMs: 40_800,
        text: "IBM's own manual measured .321 s vs .152 s for this routine\n(Manual of Operation, Fig. 87).",
      },
    ],
    speedKeyframes: [
      { tMs: 29_000, speed: 0.028 },
      { tMs: 29_300, speed: 0.036 },
      { tMs: 41_000, speed: 0.036 },
    ],
    callouts: [
      {
        id: 'optimum-done',
        startMs: 29_300,
        endMs: 41_000,
        anchor: 'right',
        role: 'done',
        fromMachine: 'done',
        lines: ['DONE'],
      },
      {
        id: 'race-result',
        startMs: 29_300,
        endMs: 41_000,
        anchor: 'center',
        role: 'raceResult',
        fromMachine: 'raceTimes',
      },
    ],
  },
  {
    id: 'end',
    startMs: 41_000,
    endMs: 47_000,
    layout: 'single',
    setup: {
      program: 'manual-sqrt-optimum',
      sources: { optimum: OPTIMUM },
      playing: false,
      stageFade: 'dim',
    },
    captions: [],
    speedKeyframes: [
      { tMs: 41_000, speed: 0.036 },
      { tMs: 41_600, speed: 0.004 },
      { tMs: 47_000, speed: 0.004 },
    ],
    callouts: [
      {
        id: 'end-card',
        startMs: 41_300,
        endMs: 47_000,
        anchor: 'center',
        role: 'endCard',
        lines: [
          'IBM 650 · optimum programming',
          KNUTH_SOAP_QUOTE,
          KNUTH_ATTRIBUTION,
          'bushidocodes/ibm650-drum',
        ],
      },
    ],
  },
];

export const DEMO_DURATION_MS = SCENES[SCENES.length - 1]!.endMs;

const SPEED_KEYS: readonly SpeedKeyframe[] = SCENES.flatMap((s) => s.speedKeyframes);

/** Scene covering t, or the end card when t is exactly the duration. */
export function sceneAt(tMs: number): Scene | null {
  if (!Number.isFinite(tMs) || tMs < 0 || tMs > DEMO_DURATION_MS) return null;
  if (tMs === DEMO_DURATION_MS) return SCENES[SCENES.length - 1] ?? null;
  for (const scene of SCENES) {
    if (tMs >= scene.startMs && tMs < scene.endMs) return scene;
  }
  return null;
}

/** Caption visible at t, if any. Windows are half-open [start, end). */
export function captionAt(tMs: number): CaptionCue | null {
  if (!Number.isFinite(tMs)) return null;
  for (const scene of SCENES) {
    for (const caption of scene.captions) {
      if (tMs >= caption.startMs && tMs < caption.endMs) return caption;
    }
  }
  return null;
}

/**
 * Speed multiplier at t, interpolated in log space so a ramp from 0.004× to
 * 0.028× passes through their geometric mean. Before the first key and after
 * the last key the value is held. Duplicate times (a scene boundary owned by
 * both neighbours) use the later key, which is the incoming scene's speed.
 */
export function speedAt(tMs: number): number {
  const keys = SPEED_KEYS;
  if (keys.length === 0) return 1;
  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  if (!Number.isFinite(tMs) || tMs <= first.tMs) return first.speed;
  if (tMs >= last.tMs) return last.speed;

  let hi = 1;
  while (hi < keys.length && keys[hi]!.tMs < tMs) hi += 1;
  // Skip keys that share a timestamp with the previous one (boundary joins).
  while (hi < keys.length - 1 && keys[hi]!.tMs === keys[hi - 1]!.tMs && keys[hi]!.tMs < tMs) {
    hi += 1;
  }
  const b = keys[hi]!;
  let lo = hi - 1;
  while (lo > 0 && keys[lo]!.tMs === b.tMs) lo -= 1;
  const a = keys[lo]!;
  if (b.tMs === a.tMs) return b.speed;
  const u = (tMs - a.tMs) / (b.tMs - a.tMs);
  const log = Math.log(a.speed) + u * (Math.log(b.speed) - Math.log(a.speed));
  return Math.exp(log);
}

/** Every callout whose window contains t. */
export function calloutsAt(tMs: number): CalloutCue[] {
  if (!Number.isFinite(tMs)) return [];
  const found: CalloutCue[] = [];
  for (const scene of SCENES) {
    for (const callout of scene.callouts) {
      if (tMs >= callout.startMs && tMs < callout.endMs) found.push(callout);
    }
  }
  return found;
}
