import { describe, expect, it } from 'vitest';
import { captionOpacity, CAPTION_FADE_MS } from '../src/demo/captions';
import {
  calloutsAt,
  captionAt,
  DEMO_DURATION_MS,
  KNUTH_SOAP_QUOTE,
  sceneAt,
  SCENES,
  speedAt,
} from '../src/demo/schedule';

describe('demo schedule', () => {
  it('runs 40–60 s, with scenes back to back and in order', () => {
    expect(DEMO_DURATION_MS).toBeGreaterThanOrEqual(40_000);
    expect(DEMO_DURATION_MS).toBeLessThanOrEqual(60_000);
    expect(SCENES.length).toBeGreaterThan(0);
    expect(SCENES[0]!.startMs).toBe(0);
    expect(SCENES[SCENES.length - 1]!.endMs).toBe(DEMO_DURATION_MS);

    for (let i = 0; i < SCENES.length; i += 1) {
      const scene = SCENES[i]!;
      expect(scene.endMs).toBeGreaterThan(scene.startMs);
      expect(scene.id.length).toBeGreaterThan(0);
      if (i > 0) {
        expect(scene.startMs).toBe(SCENES[i - 1]!.endMs);
        expect(scene.startMs).toBeGreaterThan(SCENES[i - 1]!.startMs);
      }
    }
  });

  it('covers every millisecond with exactly one scene', () => {
    for (let t = 0; t < DEMO_DURATION_MS; t += 250) {
      const scene = sceneAt(t);
      expect(scene).not.toBeNull();
      const owners = SCENES.filter((s) => t >= s.startMs && t < s.endMs);
      expect(owners).toHaveLength(1);
      expect(owners[0]!.id).toBe(scene!.id);
    }
    expect(sceneAt(DEMO_DURATION_MS)?.id).toBe('end');
    expect(sceneAt(-1)).toBeNull();
    expect(sceneAt(DEMO_DURATION_MS + 1)).toBeNull();
  });

  it('gives every caption text, and captions do not overlap', () => {
    const windows: { startMs: number; endMs: number; text: string }[] = [];
    for (const scene of SCENES) {
      for (const caption of scene.captions) {
        expect(caption.text.trim().length).toBeGreaterThan(0);
        expect(caption.endMs).toBeGreaterThan(caption.startMs);
        expect(caption.startMs).toBeGreaterThanOrEqual(scene.startMs);
        expect(caption.endMs).toBeLessThanOrEqual(scene.endMs);
        windows.push(caption);
      }
    }
    expect(windows.length).toBeGreaterThan(0);
    windows.sort((a, b) => a.startMs - b.startMs);
    for (let i = 1; i < windows.length; i += 1) {
      expect(windows[i]!.startMs).toBeGreaterThanOrEqual(windows[i - 1]!.endMs);
    }
    // A 1 ms grid would be slow; probe each boundary and the midpoint.
    for (const caption of windows) {
      expect(captionAt(caption.startMs)?.text).toBe(caption.text);
      expect(captionAt(caption.endMs - 1)?.text).toBe(caption.text);
      expect(captionAt((caption.startMs + caption.endMs) / 2)?.text).toBe(caption.text);
    }
    expect(captionAt(0)).toBeNull();
    expect(captionAt(DEMO_DURATION_MS)).toBeNull();
  });

  it('orders speed keyframes and interpolates in log space', () => {
    const keys = SCENES.flatMap((s) => [...s.speedKeyframes]);
    expect(keys.length).toBeGreaterThan(1);
    for (let i = 1; i < keys.length; i += 1) {
      expect(keys[i]!.tMs).toBeGreaterThanOrEqual(keys[i - 1]!.tMs);
      expect(keys[i]!.speed).toBeGreaterThan(0);
    }
    expect(speedAt(0)).toBeCloseTo(keys[0]!.speed, 12);
    expect(speedAt(DEMO_DURATION_MS)).toBeCloseTo(keys[keys.length - 1]!.speed, 12);

    // Geometric mean of 0.004 and 0.028 sits halfway across the title→problem ramp.
    const rampStart = 5_000;
    const rampEnd = 5_400;
    const mid = speedAt((rampStart + rampEnd) / 2);
    const geometric = Math.sqrt(0.004 * 0.028);
    expect(mid).toBeCloseTo(geometric, 10);
    expect(speedAt(rampStart)).toBeCloseTo(0.004, 12);
    expect(speedAt(rampEnd)).toBeCloseTo(0.028, 12);

    // Held flat across the fix scene.
    expect(speedAt(20_000)).toBeCloseTo(0.028, 12);
    expect(speedAt(28_000)).toBeCloseTo(0.028, 12);
  });

  it('keeps the title at 250× slow and the race near a 38 s finish target', () => {
    expect(speedAt(3_000)).toBeCloseTo(0.004, 12);
    expect(speedAt(35_000)).toBeCloseTo(0.036, 12);
    expect(sceneAt(2_000)?.layout).toBe('single');
    expect(sceneAt(2_000)?.setup.playing).toBe(false);
    expect(sceneAt(10_000)?.id).toBe('problem');
    expect(sceneAt(22_000)?.id).toBe('fix');
    expect(sceneAt(22_000)?.setup.sources.optimum).toMatch(/manual-sqrt-optimum/);
    expect(sceneAt(35_000)?.layout).toBe('race');
    expect(sceneAt(44_000)?.setup.stageFade).toBe('dim');
  });

  it('quotes Knuth exactly and asks the race result to come from the machine', () => {
    expect(KNUTH_SOAP_QUOTE).toBe(
      "Reading Poley's code was like listening to a symphony; I wanted to be able to compose programs like that.",
    );
    const end = calloutsAt(44_000).find((c) => c.role === 'endCard');
    expect(end?.lines?.join('\n')).toContain(KNUTH_SOAP_QUOTE);
    expect(end?.lines?.join('\n')).toContain('bushidocodes/ibm650-drum');

    const result = SCENES.flatMap((s) => [...s.callouts]).find((c) => c.role === 'raceResult');
    expect(result?.fromMachine).toBe('raceTimes');
    expect(result?.lines).toBeUndefined();
  });
});

describe('caption opacity', () => {
  const window = { startMs: 1_000, endMs: 3_000 };

  it('fades in and out over 250 ms and is silent outside the window', () => {
    expect(captionOpacity(999, window)).toBe(0);
    expect(captionOpacity(1_000, window)).toBe(0);
    expect(captionOpacity(1_000 + CAPTION_FADE_MS / 2, window)).toBeCloseTo(0.5, 8);
    expect(captionOpacity(1_000 + CAPTION_FADE_MS, window)).toBeCloseTo(1, 8);
    expect(captionOpacity(2_000, window)).toBe(1);
    expect(captionOpacity(3_000 - CAPTION_FADE_MS / 2, window)).toBeCloseTo(0.5, 8);
    expect(captionOpacity(3_000, window)).toBe(0);
    expect(captionOpacity(3_001, window)).toBe(0);
  });
});
