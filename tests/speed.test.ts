import { describe, expect, it } from 'vitest';
import {
  formatSpeed,
  sliderFromSpeed,
  speedFromSlider,
  SPEED_MAX,
  SPEED_MIN,
  SPEED_REAL,
  WORD_TIME_MS,
  wtPerMs,
} from '../src/ui/speed';

describe('speed mapping', () => {
  it('hits the three anchors on a log slider', () => {
    expect(speedFromSlider(0)).toBe(SPEED_MIN);
    expect(speedFromSlider(50)).toBe(SPEED_REAL);
    expect(speedFromSlider(100)).toBe(SPEED_MAX);
    expect(speedFromSlider(0)).toBeCloseTo(0.001, 12);
    expect(speedFromSlider(100)).toBeCloseTo(100, 8);
  });

  it('is monotonic and stays inside the decade bands', () => {
    let prev = 0;
    for (let s = 0; s <= 100; s += 1) {
      const speed = speedFromSlider(s);
      expect(speed).toBeGreaterThan(prev);
      prev = speed;
      if (s < 50) expect(speed).toBeLessThanOrEqual(1);
      if (s > 50) expect(speed).toBeGreaterThanOrEqual(1);
    }
  });

  it('round-trips slider → speed → slider', () => {
    const samples = [0, 1, 10, 25, 50 / 3, 40, 50, 60, 75, 90, 99, 100];
    for (const slider of samples) {
      const speed = speedFromSlider(slider);
      expect(sliderFromSpeed(speed)).toBeCloseTo(slider, 6);
    }
  });

  it('round-trips speed → slider → speed', () => {
    const speeds = [0.001, 0.01, 0.1, 0.5, 1, 2, 10, 50, 100];
    for (const speed of speeds) {
      expect(speedFromSlider(sliderFromSpeed(speed))).toBeCloseTo(speed, 8);
    }
  });

  it('clamps the slider and the inverse', () => {
    expect(speedFromSlider(-10)).toBe(SPEED_MIN);
    expect(speedFromSlider(140)).toBe(SPEED_MAX);
    expect(speedFromSlider(Number.NaN)).toBe(SPEED_MIN);
    expect(sliderFromSpeed(0)).toBe(0);
    expect(sliderFromSpeed(1e9)).toBe(100);
    expect(sliderFromSpeed(Number.NaN)).toBe(0);
  });

  it('converts a multiplier into word times per wall-clock millisecond', () => {
    expect(wtPerMs(1)).toBeCloseTo(1 / WORD_TIME_MS, 12);
    expect(wtPerMs(1)).toBeCloseTo(1 / 0.096, 12);
    expect(wtPerMs(100)).toBeCloseTo(100 / 0.096, 8);
    expect(wtPerMs(0.001)).toBeCloseTo(0.001 / 0.096, 12);
    expect(wtPerMs(0)).toBe(0);
    expect(wtPerMs(-1)).toBe(0);
  });

  it('formats real time and the decade labels', () => {
    expect(formatSpeed(1)).toBe('1x real time');
    expect(formatSpeed(speedFromSlider(50))).toBe('1x real time');
    expect(formatSpeed(0.01)).toBe('0.01x');
    expect(formatSpeed(0.001)).toBe('0.001x');
    expect(formatSpeed(100)).toBe('100x');
    expect(formatSpeed(0.1)).toBe('0.1x');
    expect(formatSpeed(2.5)).toBe('2.5x');
    expect(formatSpeed(10)).toBe('10x');
  });
});
