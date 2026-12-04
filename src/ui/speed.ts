/**
 * Wall-clock speed for the drum animation.
 *
 * The slider is 0..100. The multiplier is logarithmic, with a kink at real
 * time so both ends land on round values:
 *   0   → 0.001×  (a thousand times slower than the machine)
 *   50  → 1×      (one word time = 0.096 ms of wall clock)
 *   100 → 100×
 *
 * Below 1× the slider covers three decades; above 1× it covers two.
 */

/** Milliseconds of wall clock in one real word time (12,500 rpm, 50 words). */
export const WORD_TIME_MS = 0.096;

export const SPEED_MIN = 0.001;
export const SPEED_REAL = 1;
export const SPEED_MAX = 100;

const SLIDER_MID = 50;
const DECADES_BELOW = 3; // 0.001 → 1
const DECADES_ABOVE = 2; // 1 → 100

function clampSlider(slider: number): number {
  if (!Number.isFinite(slider)) return 0;
  if (slider <= 0) return 0;
  if (slider >= 100) return 100;
  return slider;
}

/** Speed multiplier for a slider position in 0..100. */
export function speedFromSlider(slider: number): number {
  const s = clampSlider(slider);
  if (s === 0) return SPEED_MIN;
  if (s === SLIDER_MID) return SPEED_REAL;
  if (s === 100) return SPEED_MAX;
  if (s < SLIDER_MID) {
    return 10 ** (-DECADES_BELOW + (DECADES_BELOW * s) / SLIDER_MID);
  }
  return 10 ** ((DECADES_ABOVE * (s - SLIDER_MID)) / SLIDER_MID);
}

/** Inverse of {@link speedFromSlider}. Out-of-range speeds clamp to the ends. */
export function sliderFromSpeed(speed: number): number {
  if (!Number.isFinite(speed) || speed <= SPEED_MIN) return 0;
  if (speed >= SPEED_MAX) return 100;
  if (Math.abs(speed - SPEED_REAL) < 1e-12) return SLIDER_MID;
  const log = Math.log10(speed);
  if (log <= 0) return ((log + DECADES_BELOW) / DECADES_BELOW) * SLIDER_MID;
  return SLIDER_MID + (log / DECADES_ABOVE) * SLIDER_MID;
}

/**
 * Word times advanced per millisecond of wall clock.
 * At 1×, one word time is {@link WORD_TIME_MS} ms, so this is `speed / 0.096`.
 */
export function wtPerMs(speed: number): number {
  if (!Number.isFinite(speed) || speed <= 0) return 0;
  return speed / WORD_TIME_MS;
}

/**
 * Short label for a multiplier: "1x real time", "0.01x", "100x".
 * Trailing zeros are dropped so 2.50 displays as 2.5x.
 */
export function formatSpeed(speed: number): string {
  if (!Number.isFinite(speed)) return '0x';
  if (Math.abs(speed - SPEED_REAL) < 1e-6) return '1x real time';
  const abs = Math.abs(speed);
  const digits = abs >= 10 ? 0 : abs >= 1 ? 2 : 3;
  let text = abs.toFixed(digits);
  if (text.includes('.')) text = text.replace(/0+$/, '').replace(/\.$/, '');
  return `${text}x`;
}
