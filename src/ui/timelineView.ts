import type { TraceRecord } from '../core/machine';
import { segmentsOf, type SegmentKind } from './segments';
import type { FrameState, View } from './types';

/**
 * Strip-chart of the last twelve drum revolutions (50 word times each).
 * The right edge is the continuous word time `state.wtF`. Each instruction
 * is one horizontal bar split by `segmentsOf`. Wait segments are hot
 * red-orange; their share of the visible span is the wasted-time meter.
 *
 * One word time is 0.096 ms (12,500 rpm, 50 words per revolution).
 */

const REVS = 12;
const WORDS_PER_REV = 50;
const SPAN = REVS * WORDS_PER_REV;
const WT_MS = 0.096;
const FONT = 'ui-monospace, "Courier New", monospace';

const COLOUR: Record<SegmentKind, string> = {
  decode: '#9aa6b2',
  dataWait: '#ff4d2e',
  dataRead: '#ffb347',
  execute: '#5ee2d0',
  nextWait: '#ff4d2e',
};

const WAIT: Record<SegmentKind, boolean> = {
  decode: false,
  dataWait: true,
  dataRead: false,
  execute: false,
  nextWait: true,
};

export class TimelineView implements View {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('TimelineView: 2D context unavailable');
    this.ctx = ctx;
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const cssW = this.canvas.clientWidth || this.canvas.width / dpr || 1000;
    const cssH = this.canvas.clientHeight || this.canvas.height / dpr || 220;
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(state: FrameState, _nowMs: number): void {
    this.resize();
    const dpr = window.devicePixelRatio || 1;
    const w = (this.canvas.clientWidth || this.canvas.width / dpr);
    const h = (this.canvas.clientHeight || this.canvas.height / dpr);
    const ctx = this.ctx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, w, h);

    const padL = 16;
    const padR = 16;
    const plotL = padL;
    const plotR = w - padR;
    const plotW = Math.max(1, plotR - plotL);
    const right = state.wtF;
    const left = right - SPAN;
    const xOf = (wt: number) => plotL + ((wt - left) / SPAN) * plotW;

    // Recessed recorder well.
    const wellT = 46;
    const wellB = h - 28;
    roundRect(ctx, 8, 8, w - 16, h - 16, 12);
    const plate = ctx.createLinearGradient(0, 8, 0, h);
    plate.addColorStop(0, '#2a313a');
    plate.addColorStop(0.12, '#1a1f26');
    plate.addColorStop(1, '#12161b');
    ctx.fillStyle = plate;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.stroke();

    ctx.save();
    ctx.beginPath();
    ctx.rect(plotL, wellT, plotW, Math.max(1, wellB - wellT));
    ctx.clip();

    ctx.fillStyle = '#07090c';
    ctx.fillRect(plotL, wellT, plotW, wellB - wellT);

    // Revolution grid. Label is absolute drum time in milliseconds.
    ctx.font = `10px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const firstRev = Math.ceil(left / WORDS_PER_REV) * WORDS_PER_REV;
    for (let wt = firstRev; wt <= right + 0.01; wt += WORDS_PER_REV) {
      const x = xOf(wt);
      ctx.strokeStyle = 'rgba(94, 226, 208, 0.18)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, wellT);
      ctx.lineTo(x, wellB);
      ctx.stroke();
      ctx.fillStyle = 'rgba(186, 214, 210, 0.55)';
      ctx.fillText(`${(wt * WT_MS).toFixed(1)}`, x, wellT + 3);
    }

    const barH = Math.max(22, Math.min(46, (wellB - wellT) * 0.34));
    const barY = wellT + (wellB - wellT) * 0.58 - barH / 2;

    const traces = visibleTraces(state.history, state.trace, left, right);
    let waitWt = 0;
    for (const t of traces) {
      const segs = segmentsOf(t);
      const barFrom = xOf(Math.max(t.startWt, left));
      const barTo = xOf(Math.min(t.nextStartWt, right));
      for (const s of segs) {
        const a = Math.max(s.fromWt, left);
        const b = Math.min(s.toWt, right);
        if (b <= a) continue;
        if (WAIT[s.kind]) waitWt += b - a;
        const x0 = xOf(a);
        const x1 = xOf(b);
        const hot = WAIT[s.kind];
        ctx.fillStyle = COLOUR[s.kind];
        ctx.globalAlpha = hot ? 0.95 : 0.9;
        ctx.fillRect(x0, barY, Math.max(1, x1 - x0), barH);
        if (hot) {
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = '#ff8a1f';
          ctx.fillRect(x0, barY, Math.max(1, x1 - x0), barH);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
      const labelW = barTo - barFrom;
      if (labelW > 52) {
        ctx.font = `11px ${FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#0b0d10';
        const pc = String(t.pc).padStart(4, '0');
        ctx.fillText(`${pc} ${t.opName}`, (barFrom + barTo) / 2, barY + barH / 2);
      }
    }
    ctx.globalAlpha = 1;

    // Playhead: the drum's present, pinned to the right edge.
    const px = xOf(right);
    ctx.shadowColor = 'rgba(255, 179, 71, 0.9)';
    ctx.shadowBlur = 12;
    ctx.strokeStyle = '#ffb347';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, wellT);
    ctx.lineTo(px, wellB);
    ctx.stroke();
    ctx.shadowBlur = 0;

    ctx.restore();

    // Title and legend sit above the well, outside the clip.
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillText('DRUM TIME', 18, 26);
    ctx.fillStyle = 'rgba(8,10,12,0.9)';
    ctx.fillText('DRUM TIME', 18, 27.2);
    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = 'rgba(190, 204, 210, 0.7)';
    ctx.fillText(state.label, 118, 27);
    legend(ctx, Math.max(230, 118 + ctx.measureText(state.label).width + 22), 27);

    const pct = Math.round((waitWt / SPAN) * 100);
    drawMeter(ctx, w - 18, 8, pct);

    ctx.font = `10px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(170, 184, 190, 0.55)';
    ctx.fillText('12 REVOLUTIONS   ·   GRID EVERY 4.8 ms   ·   RIGHT EDGE IS NOW', 18, h - 16);
  }
}

function visibleTraces(history: readonly TraceRecord[], trace: TraceRecord | null, left: number, right: number): TraceRecord[] {
  const out: TraceRecord[] = [];
  for (let i = history.length - 1; i >= 0; i--) {
    const t = history[i]!;
    if (t.nextStartWt <= left) break;
    if (t.startWt < right) out.push(t);
  }
  out.reverse();
  if (trace && trace.nextStartWt > left && trace.startWt < right) {
    const last = out[out.length - 1];
    if (!last || last.startWt !== trace.startWt || last.pc !== trace.pc) out.push(trace);
  }
  return out;
}

function legend(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const items: Array<[string, string]> = [
    ['#9aa6b2', 'DECODE'],
    ['#ff4d2e', 'WAIT'],
    ['#ffb347', 'DATA'],
    ['#5ee2d0', 'EXECUTE'],
  ];
  ctx.font = `10px ${FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  let cursor = x;
  for (const [colour, name] of items) {
    ctx.fillStyle = colour;
    ctx.fillRect(cursor, y - 4, 12, 8);
    ctx.fillStyle = 'rgba(200,210,216,0.7)';
    ctx.fillText(name, cursor + 16, y);
    cursor += 16 + ctx.measureText(name).width + 14;
  }
}

function drawMeter(ctx: CanvasRenderingContext2D, right: number, top: number, pct: number): void {
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.font = `10px ${FONT}`;
  ctx.fillStyle = 'rgba(255, 179, 71, 0.7)';
  ctx.fillText('WASTED WAIT', right, top);
  ctx.font = `600 32px ${FONT}`;
  ctx.shadowColor = 'rgba(255, 138, 31, 0.85)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ffb347';
  ctx.fillText(`${pct}%`, right, top + 12);
  ctx.shadowBlur = 0;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
