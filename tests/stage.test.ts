import { describe, expect, it } from 'vitest';
import { fitScale, formatClock, stageSize } from '../src/ui/stage';

describe('stageSize', () => {
  it('defaults the wide frame to 1920×1080', () => {
    expect(stageSize('wide')).toEqual({ width: 1920, height: 1080 });
  });

  it('uses a square frame when asked', () => {
    expect(stageSize('square')).toEqual({ width: 1080, height: 1080 });
  });
});

describe('fitScale', () => {
  it('is 1 when the window matches the stage', () => {
    expect(fitScale(1920, 1080, 1920, 1080)).toBe(1);
  });

  it('letterboxes to the tighter axis', () => {
    expect(fitScale(960, 1080, 1920, 1080)).toBe(0.5);
    expect(fitScale(1920, 540, 1920, 1080)).toBe(0.5);
    expect(fitScale(1000, 1000, 1920, 1080)).toBeCloseTo(1000 / 1920);
  });

  it('scales a square stage into a wide window by height', () => {
    expect(fitScale(1920, 1080, 1080, 1080)).toBe(1);
  });

  it('returns 0 when a side is not positive', () => {
    expect(fitScale(0, 1080, 1920, 1080)).toBe(0);
    expect(fitScale(1920, -1, 1920, 1080)).toBe(0);
    expect(fitScale(1920, 1080, 0, 1080)).toBe(0);
  });
});

describe('formatClock', () => {
  it('prints milliseconds with three decimals', () => {
    expect(formatClock(12.384)).toBe('T+ 12.384 ms');
  });

  it('switches to seconds past ten thousand milliseconds', () => {
    expect(formatClock(12500)).toBe('T+ 12.500 s');
  });
});
