/**
 * Demo director: plays the storyboard in `schedule.ts` on the live App.
 *
 * One virtual film clock (`timeMs`) drives everything: speed ramps, scene
 * switches, caption and callout fades, scrims, and the `nowMs` passed to the
 * views (so glow and pulses follow the film, not the wall clock).
 *
 * `?capture=1` disables requestAnimationFrame. The recorder calls
 * `window.__demo.advance(dtMs)` in fixed steps and screenshots each frame.
 */
import type { App } from '../ui/app';
import { historicalSamples } from '../ui/historical';
import { captionOpacity } from './captions';
import {
  DEMO_DURATION_MS,
  SCENES,
  calloutsAt,
  captionAt,
  sceneAt,
  speedAt,
  type CalloutCue,
  type Scene,
} from './schedule';

declare global {
  interface Window {
    __demo?: {
      ready: boolean;
      durationMs: number;
      advance(dtMs: number): void;
      done(): boolean;
      timeMs(): number;
    };
  }
}

const CALLOUT_FADE_MS = 400;
/** Largest single simulation step. Larger frame gaps are split. */
const MAX_STEP_MS = 1000 / 30;

function sourceFor(id: string): string {
  const s = historicalSamples.find((x) => x.id === id);
  if (!s) throw new Error(`demo: missing historical sample ${id}`);
  return s.source;
}

const SEQUENTIAL_SRC = (): string => sourceFor('manual-sqrt-sequential');
const OPTIMUM_SRC = (): string => sourceFor('manual-sqrt-optimum');

function fmtSeconds(ms: number): string {
  return (ms / 1000).toFixed(2);
}

interface CalloutText {
  main: string;
  sub?: string;
  show: boolean;
  badge: boolean;
}

export function startDemo(app: App, params: URLSearchParams): void {
  const capture = params.get('capture') === '1';
  const { stage, playback } = app;
  let timeMs = 0;
  let scene: Scene | null = null;

  const enter = (next: Scene): void => {
    scene = next;
    switch (next.id) {
      case 'title':
      case 'problem':
        stage.setLayout('single');
        playback.loadSource(SEQUENTIAL_SRC(), 'sequential', []);
        playback.setSpeed(speedAt(next.startMs));
        playback.play();
        break;
      case 'fix':
      case 'end':
        stage.setLayout('single');
        playback.loadSource(OPTIMUM_SRC(), 'sequential', []);
        playback.setSpeed(speedAt(next.startMs));
        playback.play();
        break;
      case 'race':
        playback.setSpeed(speedAt(next.startMs));
        app.loadRace(SEQUENTIAL_SRC(), OPTIMUM_SRC(), []);
        break;
    }
  };

  /** Callout text, filled from the live run where the storyboard says so. */
  const calloutText = (c: CalloutCue): CalloutText => {
    if (c.role === 'title') {
      return { main: c.lines?.[0] ?? '', sub: c.lines?.[1], show: true, badge: false };
    }
    if (c.role === 'endCard') {
      const [head, quote, who, repo] = c.lines ?? [];
      return { main: head ?? '', sub: `\u201C${quote}\u201D\n${who}\n${repo}`, show: true, badge: false };
    }
    if (c.role === 'waitPercent') {
      const pct = Math.round(playback.waitFraction * 100);
      return { main: `WAITING ${pct}% of the time`, show: playback.elapsedMs > 0, badge: true };
    }
    if (c.role === 'raceResult') {
      const left = app.raceLeft;
      const right = app.raceRight;
      if (left?.finished && right?.finished) {
        const a = left.elapsedMs;
        const b = right.elapsedMs;
        return {
          main: `${fmtSeconds(a)} s vs ${fmtSeconds(b)} s`,
          sub: `${(a / b).toFixed(1)}x faster, same program`,
          show: true,
          badge: false,
        };
      }
    }
    // 'done' callouts are the race columns' own DONE plates.
    return { main: '', show: false, badge: false };
  };

  const paintOverlays = (): void => {
    let scrim = 0;
    if (timeMs < 1400) scrim = 1 - timeMs / 1400;
    const end = SCENES.find((s) => s.id === 'end');
    if (end && timeMs >= end.startMs + 200) {
      scrim = Math.min(0.88, ((timeMs - end.startMs - 200) / 1000) * 0.88);
    }
    // Soften the busy drum behind the title card, then release it.
    if (timeMs < 5000) scrim = Math.max(scrim, 0.5 * Math.min(1, (5000 - timeMs) / 800));
    const result = calloutsAt(timeMs).find((c) => c.role === 'raceResult');
    if (result && calloutText(result).show) scrim = Math.max(scrim, 0.55);
    stage.setScrim(scrim);

    const cap = captionAt(timeMs);
    if (cap) stage.showCaption(cap.text, { opacity: captionOpacity(timeMs, cap) });
    else stage.hideCaption();

    for (const c of calloutsAt(timeMs)) {
      const t = calloutText(c);
      if (!t.show) continue;
      stage.setCalloutBadge(t.badge);
      stage.showCallout(t.main, t.sub, { opacity: captionOpacity(timeMs, c, CALLOUT_FADE_MS) });
      return;
    }
    stage.hideCallout();
  };

  const step = (dt: number): void => {
    timeMs = Math.min(timeMs + dt, DEMO_DURATION_MS);
    const next = sceneAt(timeMs);
    if (next && next !== scene) enter(next);
    playback.setSpeed(speedAt(timeMs));
    app.advance(dt, timeMs);
    if (scene && scene.layout === 'single') {
      const optimum = scene.id === 'fix' || scene.id === 'end';
      stage.setReadout(
        playback.elapsedMs,
        optimum ? 'MANUAL \u00b7 OPTIMUM ADDRESSES' : 'MANUAL \u00b7 SEQUENTIAL ADDRESSES',
      );
    }
    paintOverlays();
  };

  const advance = (dtMs: number): void => {
    let left = dtMs;
    while (left > 1e-9 && timeMs < DEMO_DURATION_MS) {
      const dt = Math.min(left, MAX_STEP_MS);
      step(dt);
      left -= dt;
    }
  };

  const first = sceneAt(0);
  if (first) enter(first);
  app.renderOnce(0);
  paintOverlays();

  window.__demo = {
    ready: true,
    durationMs: DEMO_DURATION_MS,
    advance: (dtMs: number) => {
      if (capture) advance(dtMs);
    },
    done: () => timeMs >= DEMO_DURATION_MS,
    timeMs: () => timeMs,
  };

  if (!capture) {
    let last = performance.now();
    const loop = (now: number): void => {
      const dt = Math.min(100, now - last);
      last = now;
      advance(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
}
