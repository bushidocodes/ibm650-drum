import { describe, expect, it } from 'vitest';
import { layout } from '../src/ui/drumView';

describe('drum layout', () => {
  it('puts the cylinder on the left and the dial on the right at 16:9', () => {
    const L = layout(1600, 900);
    expect(L.mode).toBe('side');
    expect(L.cylinder.x).toBe(0);
    expect(L.cylinder.w / 1600).toBeCloseTo(0.7, 5);
    expect(L.cylinder.h).toBe(900);
    expect(L.dial.cx).toBeGreaterThan(1600 * 0.7);
    expect(L.dial.cx).toBeLessThan(1600);
    expect(L.dial.r).toBeGreaterThan(0);
    expect(L.dial.cx + L.dial.r).toBeLessThanOrEqual(1600 + 0.01);
  });

  it('stacks the dial below the cylinder on a square canvas', () => {
    const L = layout(800, 800);
    expect(L.mode).toBe('stack');
    expect(L.cylinder.w).toBe(800);
    expect(L.cylinder.h).toBeLessThan(800);
    expect(L.dial.cy - L.dial.r).toBeGreaterThanOrEqual(L.cylinder.y + L.cylinder.h - 0.01);
  });

  it('stacks the dial below the cylinder in portrait', () => {
    const L = layout(400, 800);
    expect(L.mode).toBe('stack');
    expect(L.cylinder.w).toBe(400);
    expect(L.dial.cy).toBeGreaterThan(L.cylinder.h);
    expect(L.dial.cx).toBeCloseTo(200, 5);
  });
});
