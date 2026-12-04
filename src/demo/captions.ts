/**
 * Caption presentation helpers. The schedule owns the words and the windows;
 * this file only answers "how opaque is this caption at virtual time t?"
 *
 * Fades are 250 ms, linear, and they do not allocate. The director (or the
 * stage caption lane) should call {@link captionOpacity} once per frame with
 * the same `nowMs` it passes to `view.render`.
 */

/** Fade in and fade out, each. Short enough to feel cut, long enough to read. */
export const CAPTION_FADE_MS = 250;

export interface CaptionWindow {
  startMs: number;
  endMs: number;
}

/**
 * Opacity in 0..1. Zero outside [startMs, endMs). Rises across the first
 * `fadeMs` and falls across the last `fadeMs`. A window shorter than two
 * fades peaks where the ramps meet.
 */
export function captionOpacity(
  nowMs: number,
  caption: CaptionWindow,
  fadeMs: number = CAPTION_FADE_MS,
): number {
  if (!Number.isFinite(nowMs) || !(fadeMs > 0)) return 0;
  const { startMs, endMs } = caption;
  if (nowMs < startMs || nowMs >= endMs) return 0;
  const fade = Math.min(fadeMs, (endMs - startMs) / 2);
  const into = nowMs - startMs;
  const left = endMs - nowMs;
  let opacity = 1;
  if (into < fade) opacity = into / fade;
  if (left < fade) opacity = Math.min(opacity, left / fade);
  if (opacity < 0) return 0;
  if (opacity > 1) return 1;
  return opacity;
}

/**
 * CSS font stack for the caption lane. System faces only: a grotesque for
 * the line, with Courier as the last resort if the OS has nothing else.
 * The stage paints this; it is named here so the director and the lane agree.
 */
export const CAPTION_FONT_STACK =
  '"Helvetica Neue", Helvetica, Arial, system-ui, sans-serif';
