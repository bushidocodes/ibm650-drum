/**
 * Magnetic-drum view: a side-on cylinder of 2,000 words (40 bands × 50
 * positions) plus a 50-position timing dial.
 *
 * Projection: the drum axis is vertical. Position `p` sits at
 *   theta = (p / 50) * 2π − drumAngle(wtF)
 *   x     = cx + R · sin(theta)
 * and only the front half (cos(theta) > 0) is drawn. Cell width is
 * foreshortened by cos(theta). Angle increases with word time, so theta
 * falls and the surface scrolls left-to-right under a fixed read head at
 * theta = 0 (front center). Words still to arrive are at theta > 0.
 */

import type { FrameState, View } from './types';
import { drumAngle, type PhaseInfo } from './phase';

const BANDS = 40;
const POSITIONS = 50;
const TWO_PI = Math.PI * 2;
/** One word time is 96 µs (Manual of Operation, p.79). */
const WORD_MS = 0.096;

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface DialGeom {
  readonly cx: number;
  readonly cy: number;
  readonly r: number;
}

export interface DrumLayout {
  /** `side` on wide frames (cylinder ~70%, dial ~30%); `stack` when square or portrait. */
  readonly mode: 'side' | 'stack';
  readonly cylinder: Box;
  readonly dial: DialGeom;
}

/**
 * Split the canvas between the cylinder and the dial.
 * Wide frames (width ≥ 1.15 × height, including 16:9) put the dial on the right.
 * Square and portrait frames put it below the cylinder.
 */
export function layout(width: number, height: number): DrumLayout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  if (w >= h * 1.15) {
    const colW = w * 0.7;
    const dialW = w - colW;
    const r = Math.min(dialW * 0.4, h * 0.3);
    return {
      mode: 'side',
      cylinder: { x: 0, y: 0, w: colW, h },
      dial: { cx: colW + dialW * 0.5, cy: h * 0.58, r },
    };
  }
  const colH = h * 0.68;
  const avail = h - colH;
  const r = Math.min(w * 0.3, avail * 0.4);
  return {
    mode: 'stack',
    cylinder: { x: 0, y: 0, w, h: colH },
    dial: { cx: w * 0.5, cy: colH + avail * 0.52, r },
  };
}

interface Column {
  p: number;
  theta: number;
  cos: number;
  sin: number;
}

const COLS: Column[] = Array.from({ length: POSITIONS }, () => ({
  p: 0,
  theta: 0,
  cos: 0,
  sin: 0,
}));
const ORDER: number[] = new Array(POSITIONS);

type Kind = 'empty' | 'steel' | 'teal' | 'amber';

/** Quantized ramps so a frame does not build a colour string per cell. */
const RAMP: Record<Kind, string[]> = {
  empty: ramp([8, 10, 14], [28, 36, 46]),
  steel: ramp([16, 36, 48], [150, 186, 204]),
  teal: ramp([8, 48, 46], [190, 255, 244]),
  amber: ramp([48, 28, 8], [255, 214, 140]),
};

function ramp(a: number[], b: number[]): string[] {
  const steps = 10;
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    const c = a.map((v, k) => Math.round(v + (b[k]! - v) * t));
    out.push(`rgb(${c[0]},${c[1]},${c[2]})`);
  }
  return out;
}

function shadeIndex(lambert: number): number {
  const i = Math.round(Math.max(0, Math.min(1, lambert)) * (RAMP.empty.length - 1));
  return i;
}

interface CylGeom {
  cx: number;
  R: number;
  top: number;
  bot: number;
  ry: number;
  innerTop: number;
  innerH: number;
  bandH: number;
}

function cylinderGeom(box: Box): CylGeom {
  const padX = Math.max(28, box.w * 0.09);
  const top = box.y + Math.max(56, box.h * 0.13);
  const bot = box.y + box.h - Math.max(46, box.h * 0.1);
  const R = Math.max(8, (box.w - padX * 2) / 2);
  const cx = box.x + box.w / 2;
  const ry = Math.max(6, R * 0.16);
  const innerTop = top + 3;
  const innerH = Math.max(40, bot - top - 6);
  return { cx, R, top, bot, ry, innerTop, innerH, bandH: innerH / BANDS };
}

export class DrumView implements View {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private cssW = 0;
  private cssH = 0;
  private geom: DrumLayout = layout(1, 1);
  private bodyGrad: CanvasGradient | null = null;
  private specGrad: CanvasGradient | null = null;
  private edgeGrad: CanvasGradient | null = null;
  private bgGrad: CanvasGradient | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2d context unavailable');
    this.ctx = ctx;
  }

  resize(): void {
    const dpr = Math.min(globalThis.devicePixelRatio || 1, 2.5);
    const cssW = Math.max(1, this.canvas.clientWidth || this.canvas.width);
    const cssH = Math.max(1, this.canvas.clientHeight || this.canvas.height);
    const bw = Math.round(cssW * dpr);
    const bh = Math.round(cssH * dpr);
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    this.dpr = dpr;
    this.cssW = cssW;
    this.cssH = cssH;
    this.geom = layout(cssW, cssH);
    this.rebuildGradients();
  }

  render(state: FrameState, nowMs: number): void {
    if (this.canvas.clientWidth !== this.cssW || this.canvas.clientHeight !== this.cssH) {
      this.resize();
    }
    const ctx = this.ctx;
    const w = this.cssW;
    const h = this.cssH;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    paintBackground(ctx, w, h, this.bgGrad);

    const angle = drumAngle(state.wtF);
    const headPos = ((state.wtF % POSITIONS) + POSITIONS) % POSITIONS;
    const phase = state.phaseInfo;
    const cyl = cylinderGeom(this.geom.cylinder);
    const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.007);

    const focus = focusAddress(phase, state);
    const waiting = phase?.phase === 'dataWait' || phase?.phase === 'nextWait';
    const target = phase?.targetAddress ?? null;

    drawShadow(ctx, cyl);
    drawBody(ctx, cyl, this.bodyGrad, this.specGrad);
    drawCapFaces(ctx, cyl);
    const front = projectFront(angle);
    drawCells(ctx, state, cyl, front, pulse);
    drawEdgeShade(ctx, cyl, this.edgeGrad);
    drawRimStrokes(ctx, cyl);
    if (waiting && target !== null && phase?.waitToWt != null) {
      drawLatencyWedge(ctx, cyl, front, headPos, target % POSITIONS, phase);
    }
    if (target !== null) {
      outlineAddress(ctx, cyl, front, target, pulse, '#ff4d2e', 'rgba(255,77,46,0.95)');
    }
    if (state.trace) {
      glowAddress(ctx, cyl, front, state.trace.pc, pulse);
    }
    drawReadHead(ctx, cyl, focus);
    drawReadout(ctx, this.geom.cylinder, cyl, phase, state, waiting);
    drawEngraving(ctx, this.geom.cylinder, cyl);
    drawDial(ctx, this.geom.dial, state, headPos, angle, pulse, waiting);
  }

  private rebuildGradients(): void {
    const cyl = cylinderGeom(this.geom.cylinder);
    const ctx = this.ctx;
    const g = ctx.createLinearGradient(cyl.cx - cyl.R, 0, cyl.cx + cyl.R, 0);
    g.addColorStop(0, '#14181c');
    g.addColorStop(0.12, '#3a414a');
    g.addColorStop(0.32, '#8d97a3');
    g.addColorStop(0.42, '#d5dde6');
    g.addColorStop(0.5, '#6e7884');
    g.addColorStop(0.62, '#c5ced6');
    g.addColorStop(0.82, '#3c444d');
    g.addColorStop(1, '#101316');
    this.bodyGrad = g;

    const s = ctx.createLinearGradient(cyl.cx - cyl.R * 0.15, 0, cyl.cx + cyl.R * 0.55, 0);
    s.addColorStop(0, 'rgba(255,255,255,0)');
    s.addColorStop(0.45, 'rgba(255,255,255,0.22)');
    s.addColorStop(0.55, 'rgba(255,255,255,0.05)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    this.specGrad = s;

    const e = ctx.createLinearGradient(cyl.cx - cyl.R, 0, cyl.cx + cyl.R, 0);
    e.addColorStop(0, 'rgba(0,0,0,0.72)');
    e.addColorStop(0.18, 'rgba(0,0,0,0.12)');
    e.addColorStop(0.4, 'rgba(255,255,255,0.05)');
    e.addColorStop(0.55, 'rgba(0,0,0,0)');
    e.addColorStop(0.82, 'rgba(0,0,0,0.18)');
    e.addColorStop(1, 'rgba(0,0,0,0.78)');
    this.edgeGrad = e;

    const bg = ctx.createLinearGradient(0, 0, 0, this.cssH);
    bg.addColorStop(0, '#14181d');
    bg.addColorStop(0.45, '#0d1014');
    bg.addColorStop(1, '#0b0d10');
    this.bgGrad = bg;
  }
}

function paintBackground(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  grad: CanvasGradient | null,
): void {
  ctx.fillStyle = grad ?? '#0b0d10';
  ctx.fillRect(0, 0, w, h);
}

function drawShadow(ctx: CanvasRenderingContext2D, cyl: CylGeom): void {
  ctx.save();
  ctx.filter = 'blur(16px)';
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.ellipse(cyl.cx, cyl.bot + cyl.ry * 0.65, cyl.R * 0.82, cyl.ry * 0.85, 0, 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

function drawBody(
  ctx: CanvasRenderingContext2D,
  cyl: CylGeom,
  body: CanvasGradient | null,
  spec: CanvasGradient | null,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, cyl.bot - cyl.top);
  ctx.clip();
  ctx.fillStyle = body ?? '#2a3038';
  ctx.fillRect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, cyl.bot - cyl.top);

  // Fine horizontal brushing.
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 1;
  const span = cyl.bot - cyl.top;
  for (let i = 0; i < 48; i++) {
    const y = cyl.top + ((i * 47) % 48) * (span / 48);
    ctx.globalAlpha = i % 3 === 0 ? 0.07 : 0.03;
    ctx.beginPath();
    ctx.moveTo(cyl.cx - cyl.R, y);
    ctx.lineTo(cyl.cx + cyl.R, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  if (spec) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = spec;
    ctx.fillRect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, span);
  }
  ctx.restore();
}

/** Front-half columns, painter's order (edges first). Returns the count. */
function projectFront(angle: number): number {
  let n = 0;
  for (let p = 0; p < POSITIONS; p++) {
    let theta = (p / POSITIONS) * TWO_PI - angle;
    // Wrap to (−π, π] so the front test matches the visible face.
    theta = Math.atan2(Math.sin(theta), Math.cos(theta));
    const c = Math.cos(theta);
    if (c <= 0.04) continue;
    const col = COLS[n]!;
    col.p = p;
    col.theta = theta;
    col.cos = c;
    col.sin = Math.sin(theta);
    ORDER[n] = n;
    n++;
  }
  // Insertion sort, edges first. ~25 entries, no per-frame allocation.
  for (let i = 1; i < n; i++) {
    const key = ORDER[i]!;
    const keyCos = COLS[key]!.cos;
    let j = i - 1;
    while (j >= 0 && COLS[ORDER[j]!]!.cos > keyCos) {
      ORDER[j + 1] = ORDER[j]!;
      j--;
    }
    ORDER[j + 1] = key;
  }
  return n;
}

function drawCells(
  ctx: CanvasRenderingContext2D,
  state: FrameState,
  cyl: CylGeom,
  front: number,
  pulse: number,
): void {
  const { cx, R, innerTop, bandH } = cyl;
  const dTheta = TWO_PI / POSITIONS;
  const pc = state.trace?.pc ?? -1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cx - R, cyl.top, R * 2, cyl.bot - cyl.top);
  ctx.clip();

  for (let i = 0; i < front; i++) {
    const col = COLS[ORDER[i]!]!;
    const width = Math.max(0.6, R * dTheta * col.cos * 0.9);
    const x = cx + R * col.sin - width / 2;
    // Lambert darkening toward the limbs, plus a lift as a column passes the head.
    const headBoost = Math.exp(-((col.theta * 2.2) ** 2));
    const lambert = Math.min(1, Math.pow(col.cos, 0.75) * (0.55 + 0.45 * col.cos) + headBoost * 0.35);
    const si = shadeIndex(lambert);
    const ch = bandH * 0.78;
    const inset = (bandH - ch) / 2;
    for (let b = 0; b < BANDS; b++) {
      const addr = b * POSITIONS + col.p;
      const yy = innerTop + b * bandH + inset;
      const kind = cellKind(state, addr);
      if (addr === pc) {
        const a = 0.55 + 0.45 * pulse;
        ctx.fillStyle = `rgba(220,255,250,${a.toFixed(3)})`;
      } else {
        ctx.fillStyle = RAMP[kind][si]!;
      }
      if (width < 1.4 || kind === 'empty') {
        ctx.fillRect(x, yy, width, ch);
      } else {
        round(ctx, x, yy, width, ch, Math.min(2.5, width * 0.35, ch * 0.35));
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function cellKind(state: FrameState, addr: number): Kind {
  if (state.instrAddrs.has(addr)) return 'teal';
  if (state.dataAddrs.has(addr)) return 'amber';
  const w = state.machine.drum[addr];
  if (w && (w.mag !== 0 || w.neg)) return 'steel';
  return 'empty';
}

function drawEdgeShade(ctx: CanvasRenderingContext2D, cyl: CylGeom, grad: CanvasGradient | null): void {
  if (!grad) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, cyl.bot - cyl.top);
  ctx.clip();
  ctx.fillStyle = grad;
  ctx.fillRect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, cyl.bot - cyl.top);
  ctx.restore();
}

/** End caps sit behind the cells so band 0 and band 39 stay visible. */
function drawCapFaces(ctx: CanvasRenderingContext2D, cyl: CylGeom): void {
  const face = (y: number, fill: string) => {
    ctx.beginPath();
    ctx.ellipse(cyl.cx, y, cyl.R, cyl.ry, 0, 0, TWO_PI);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  face(cyl.top, '#1a1e24');
  face(cyl.bot, '#0c0e11');
}

function drawRimStrokes(ctx: CanvasRenderingContext2D, cyl: CylGeom): void {
  const ring = (y: number) => {
    ctx.beginPath();
    ctx.ellipse(cyl.cx, y, cyl.R, cyl.ry, 0, 0, TWO_PI);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(210,218,226,0.4)';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cyl.cx, y, cyl.R * 0.86, cyl.ry * 0.62, 0, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();
  };
  ring(cyl.top);
  ring(cyl.bot);
  ctx.beginPath();
  ctx.ellipse(cyl.cx, cyl.top, cyl.R, cyl.ry, 0, Math.PI * 1.05, Math.PI * 1.85);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

/**
 * Columns that must still rotate under the head: positions strictly ahead of
 * `headPos` up to and including the target position, drawn on the visible face.
 */
function drawLatencyWedge(
  ctx: CanvasRenderingContext2D,
  cyl: CylGeom,
  front: number,
  headPos: number,
  targetPos: number,
  phase: PhaseInfo,
): void {
  const gap = (targetPos - headPos + POSITIONS) % POSITIONS;
  if (gap < 0.35) return;
  // Fade the wedge as the remaining wait shrinks.
  const remain = 1 - phase.progress;
  const alpha = (0.16 + 0.42 * Math.min(1, gap / 16)) * (0.45 + 0.55 * remain);
  const dTheta = TWO_PI / POSITIONS;
  ctx.save();
  ctx.beginPath();
  ctx.rect(cyl.cx - cyl.R, cyl.top, cyl.R * 2, cyl.bot - cyl.top);
  ctx.clip();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < front; i++) {
    const col = COLS[ORDER[i]!]!;
    // Distance this column still has to travel before it meets the head.
    const ahead = (col.p - headPos + POSITIONS) % POSITIONS;
    if (ahead <= 0.02 || ahead > gap) continue;
    const width = Math.max(0.8, cyl.R * dTheta * col.cos);
    const x = cyl.cx + cyl.R * col.sin - width / 2;
    const fade = 0.4 + 0.6 * (1 - ahead / gap);
    ctx.fillStyle = `rgba(255,77,46,${(alpha * fade).toFixed(3)})`;
    ctx.fillRect(x, cyl.innerTop, width, cyl.innerH);
  }
  ctx.restore();
}

function columnOf(front: number, p: number): Column | null {
  for (let i = 0; i < front; i++) {
    const col = COLS[ORDER[i]!]!;
    if (col.p === p) return col;
  }
  return null;
}

function cellRect(cyl: CylGeom, col: Column): { x: number; y: number; w: number; h: number } | null {
  const dTheta = TWO_PI / POSITIONS;
  const width = Math.max(0.8, cyl.R * dTheta * col.cos * 0.92);
  return { x: cyl.cx + cyl.R * col.sin - width / 2, y: 0, w: width, h: cyl.bandH * 0.78 };
}

function outlineAddress(
  ctx: CanvasRenderingContext2D,
  cyl: CylGeom,
  front: number,
  addr: number,
  pulse: number,
  shadow: string,
  stroke: string,
): void {
  if (addr < 0 || addr >= BANDS * POSITIONS) return;
  const col = columnOf(front, addr % POSITIONS);
  if (!col) return;
  const rect = cellRect(cyl, col);
  if (!rect) return;
  const band = Math.floor(addr / POSITIONS);
  const y = cyl.innerTop + band * cyl.bandH + (cyl.bandH - rect.h) / 2;
  ctx.save();
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 14;
  ctx.strokeStyle = stroke;
  ctx.globalAlpha = 0.55 + 0.45 * pulse;
  ctx.lineWidth = 1.6;
  round(ctx, rect.x - 1, y - 1, rect.w + 2, rect.h + 2, 2);
  ctx.stroke();
  ctx.restore();
}

function glowAddress(
  ctx: CanvasRenderingContext2D,
  cyl: CylGeom,
  front: number,
  addr: number,
  pulse: number,
): void {
  if (addr < 0 || addr >= BANDS * POSITIONS) return;
  const col = columnOf(front, addr % POSITIONS);
  if (!col) return;
  const rect = cellRect(cyl, col);
  if (!rect) return;
  const band = Math.floor(addr / POSITIONS);
  const y = cyl.innerTop + band * cyl.bandH + (cyl.bandH - rect.h) / 2;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.shadowColor = '#5ee2d0';
  ctx.shadowBlur = 16 + 8 * pulse;
  ctx.fillStyle = `rgba(180,255,246,${(0.35 + 0.4 * pulse).toFixed(3)})`;
  round(ctx, rect.x - 1, y - 1, rect.w + 2, rect.h + 2, 2);
  ctx.fill();
  ctx.restore();
}

function drawReadHead(ctx: CanvasRenderingContext2D, cyl: CylGeom, focus: number | null): void {
  const x = cyl.cx;
  const y0 = cyl.innerTop - 2;
  const y1 = cyl.innerTop + cyl.innerH + 2;
  ctx.save();
  ctx.shadowColor = '#ffb347';
  ctx.shadowBlur = 12;
  ctx.strokeStyle = 'rgba(255,214,160,0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x - 11, y0 + 6);
  ctx.lineTo(x - 11, y1 - 6);
  ctx.moveTo(x + 11, y0 + 6);
  ctx.lineTo(x + 11, y1 - 6);
  ctx.moveTo(x - 16, y0);
  ctx.lineTo(x + 16, y0);
  ctx.moveTo(x - 16, y1);
  ctx.lineTo(x + 16, y1);
  ctx.stroke();
  if (focus !== null && focus >= 0 && focus < BANDS * POSITIONS) {
    const band = Math.floor(focus / POSITIONS);
    const y = cyl.innerTop + (band + 0.5) * cyl.bandH;
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#fff4dc';
    ctx.fillRect(x - 18, y - 2.5, 36, 5);
    ctx.beginPath();
    ctx.moveTo(x - 20, y);
    ctx.lineTo(x - 14, y - 5);
    ctx.lineTo(x - 14, y + 5);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function focusAddress(phase: PhaseInfo | null, state: FrameState): number | null {
  if (phase?.targetAddress != null) return phase.targetAddress;
  return state.trace?.pc ?? null;
}

function drawReadout(
  ctx: CanvasRenderingContext2D,
  box: Box,
  cyl: CylGeom,
  phase: PhaseInfo | null,
  state: FrameState,
  waiting: boolean,
): void {
  const cx = box.x + box.w / 2;
  const y = box.y + Math.max(28, (cyl.top - box.y) * 0.55);
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (waiting && phase?.waitToWt != null) {
    const left = Math.max(0, phase.waitToWt - state.wtF);
    const words = left < 0.05 ? '0' : String(Math.ceil(left - 1e-9));
    const ms = (left * WORD_MS).toFixed(2);
    const label = `WAITING ${words} WORD TIMES  ·  ${ms} ms`;
    ctx.font = `600 ${Math.max(13, Math.min(28, box.w * 0.038))}px ui-monospace, "Courier New", monospace`;
    ctx.shadowColor = '#ff4d2e';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffb347';
    ctx.fillText(label, cx, y);
    ctx.shadowBlur = 0;
    ctx.font = `500 ${Math.max(10, Math.min(13, box.w * 0.02))}px ui-monospace, "Courier New", monospace`;
    ctx.fillStyle = 'rgba(255,138,31,0.85)';
    ctx.fillText(phase.phase === 'nextWait' ? 'NEXT INSTRUCTION' : 'DATA WORD', cx, y + 22);
  } else {
    const name = phaseTitle(phase?.phase ?? null);
    ctx.font = `600 ${Math.max(16, Math.min(32, box.w * 0.05))}px ui-monospace, "Courier New", monospace`;
    ctx.shadowColor = '#5ee2d0';
    ctx.shadowBlur = 14;
    ctx.fillStyle = '#e8fff9';
    ctx.fillText(name, cx, y);
  }
  ctx.restore();
}

function phaseTitle(phase: PhaseInfo['phase'] | null): string {
  switch (phase) {
    case 'fetch':
      return 'FETCH';
    case 'dataRead':
      return 'DATA READ';
    case 'execute':
    case 'done':
      return 'EXECUTE';
    case 'dataWait':
      return 'DATA WAIT';
    case 'nextWait':
      return 'NEXT WAIT';
    default:
      return 'READY';
  }
}

function drawEngraving(ctx: CanvasRenderingContext2D, box: Box, cyl: CylGeom): void {
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const title = 'MAGNETIC DRUM  ·  2,000 WORDS  ·  12,500 RPM';
  const y = box.y + box.h - Math.max(18, (box.y + box.h - cyl.bot) * 0.45);
  const size = Math.max(9, Math.min(13, box.w * 0.02));
  ctx.font = `500 ${size}px ui-monospace, "Courier New", monospace`;
  engrave(ctx, title, box.x + box.w / 2, y);

  ctx.textAlign = 'left';
  ctx.font = `500 ${Math.max(8, size - 1)}px ui-monospace, "Courier New", monospace`;
  engrave(ctx, 'BAND 0', cyl.cx - cyl.R + 4, cyl.innerTop + 8);
  ctx.textAlign = 'left';
  engrave(ctx, 'BAND 39', cyl.cx - cyl.R + 4, cyl.innerTop + cyl.innerH - 8);
  ctx.textAlign = 'center';
  engrave(ctx, 'POS 0–49  ·  HEAD', cyl.cx, cyl.bot + Math.min(cyl.ry + 14, (y - cyl.bot) * 0.55));
  ctx.restore();
}

function engrave(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fillText(text, x + 1, y + 1);
  ctx.fillStyle = 'rgba(176,186,196,0.42)';
  ctx.fillText(text, x, y);
}

function drawDial(
  ctx: CanvasRenderingContext2D,
  dial: DialGeom,
  state: FrameState,
  headPos: number,
  angle: number,
  pulse: number,
  waiting: boolean,
): void {
  const { cx, cy, r } = dial;
  if (r < 8) return;
  ctx.save();

  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 18;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 1.08, 0, TWO_PI);
  const disc = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 1.08);
  disc.addColorStop(0, '#3a424c');
  disc.addColorStop(0.55, '#1a1f25');
  disc.addColorStop(1, '#0c0e12');
  ctx.fillStyle = disc;
  ctx.fill();
  ctx.shadowBlur = 0;

  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TWO_PI);
  ctx.strokeStyle = 'rgba(190,200,210,0.35)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Ticks rotate with the drum. Position p is at the top when it is under the head.
  for (let p = 0; p < POSITIONS; p++) {
    const a = -Math.PI / 2 + (p / POSITIONS) * TWO_PI - angle;
    const major = p % 5 === 0;
    const inner = r * (major ? 0.78 : 0.86);
    const outer = r * 0.98;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
    ctx.strokeStyle = major ? 'rgba(220,226,232,0.8)' : 'rgba(160,170,180,0.4)';
    ctx.lineWidth = major ? 2 : 1;
    ctx.stroke();
    if (major) {
      ctx.save();
      ctx.font = `500 ${Math.max(8, r * 0.09)}px ui-monospace, "Courier New", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lr = r * 0.66;
      engrave(ctx, String(p), cx + Math.cos(a) * lr, cy + Math.sin(a) * lr);
      ctx.restore();
    }
  }

  const target = state.phaseInfo?.targetAddress;
  if (waiting && target != null && state.phaseInfo?.waitToWt != null) {
    const gap = (target % POSITIONS - headPos + POSITIONS) % POSITIONS;
    if (gap > 0.2) {
      const a0 = -Math.PI / 2;
      const a1 = a0 + (gap / POSITIONS) * TWO_PI;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.shadowColor = '#ff4d2e';
      ctx.shadowBlur = 16;
      ctx.strokeStyle = `rgba(255,90,40,${(0.55 + 0.35 * pulse).toFixed(3)})`;
      ctx.lineWidth = Math.max(4, r * 0.09);
      ctx.beginPath();
      // Canvas angles grow clockwise on screen. Positive theta is to the right
      // of the head — the side words approach from — so the arc is clockwise.
      ctx.arc(cx, cy, r * 0.86, a0, a1, false);
      ctx.stroke();
      ctx.restore();
    }
  }

  markDial(ctx, cx, cy, r, angle, state.trace?.pc ?? null, '#5ee2d0', 1);
  if (target != null) {
    markDial(ctx, cx, cy, r, angle, target, '#ff4d2e', 0.7 + 0.3 * pulse);
  }

  // Fixed head at the top.
  ctx.save();
  ctx.shadowColor = '#ffb347';
  ctx.shadowBlur = 12;
  ctx.fillStyle = '#ffe0a8';
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.16);
  ctx.lineTo(cx - 7, cy - r * 1.28);
  ctx.lineTo(cx + 7, cy - r * 1.28);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const op = state.trace?.opName ?? '—';
  ctx.font = `600 ${Math.max(11, r * 0.16)}px ui-monospace, "Courier New", monospace`;
  ctx.fillStyle = '#e7edf2';
  ctx.fillText(op, cx, cy - r * 0.08);
  ctx.font = `500 ${Math.max(9, r * 0.1)}px ui-monospace, "Courier New", monospace`;
  ctx.fillStyle = 'rgba(180,190,200,0.7)';
  const pcText = state.trace ? String(state.trace.pc).padStart(4, '0') : '----';
  ctx.fillText(pcText, cx, cy + r * 0.14);
  ctx.font = `500 ${Math.max(8, r * 0.075)}px ui-monospace, "Courier New", monospace`;
  engrave(ctx, state.label, cx, cy + r * 1.22);
  ctx.restore();
}

function markDial(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  angle: number,
  addr: number | null,
  color: string,
  alpha: number,
): void {
  if (addr == null || addr < 0) return;
  const p = addr % POSITIONS;
  const a = -Math.PI / 2 + (p / POSITIONS) * TWO_PI - angle;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86, Math.max(3, r * 0.045), 0, TWO_PI);
  ctx.fill();
  ctx.restore();
}

function round(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}
