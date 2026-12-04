import { digitAt, type Word } from '../core/word';
import { biQuinary } from './biquinary';
import type { FrameState, View } from './types';

/**
 * IBM 650 operator console drawn in Canvas2D.
 * Geometry is authored on a 1000×640 design grid and uniformly scaled
 * to the canvas CSS size (see `consoleLayout`). Lamp brightness is kept
 * per socket and falls linearly to dark in ~120 ms so a changing digit
 * leaves a short phosphor tail.
 */

export const CONSOLE_DESIGN_W = 1000;
export const CONSOLE_DESIGN_H = 640;

const DECAY_MS = 120;
const FONT = 'ui-monospace, "Courier New", monospace';

export interface ConsoleLayout {
  /** Scale from the 1000×640 design grid into the CSS pixel size `w`×`h`. */
  scale: number;
  /** Letterbox origin in CSS pixels. */
  ox: number;
  oy: number;
  designW: number;
  designH: number;
}

/** Fit the design grid inside a CSS viewport, centered. */
export function consoleLayout(w: number, h: number): ConsoleLayout {
  const scale = Math.min(w / CONSOLE_DESIGN_W, h / CONSOLE_DESIGN_H);
  return {
    scale: scale > 0 && Number.isFinite(scale) ? scale : 1,
    ox: (w - CONSOLE_DESIGN_W * (scale > 0 ? scale : 1)) / 2,
    oy: (h - CONSOLE_DESIGN_H * (scale > 0 ? scale : 1)) / 2,
    designW: CONSOLE_DESIGN_W,
    designH: CONSOLE_DESIGN_H,
  };
}

type Tint = 'amber' | 'hot' | 'teal';

interface Socket {
  x: number;
  y: number;
  r: number;
  tint: Tint;
}

/** Seven sockets: bi 0, bi 5, then quinary 0..4. */
interface DigitWell {
  sockets: [number, number, number, number, number, number, number];
}

interface SignWell {
  plus: number;
  minus: number;
}

interface SwitchGeom {
  x: number;
  y: number;
  left: string;
  right: string;
  caption: string;
}

const CELL_W = 56;
const CELL_H = 46;

export class ConsoleView implements View {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bright: Float32Array;
  private lastMs = 0;
  private plate: HTMLCanvasElement | null = null;
  private sprites: Record<Tint, HTMLCanvasElement>;

  private program!: DigitWell[];
  private address!: DigitWell[];
  private operation!: DigitWell[];
  private distributor!: DigitWell[];
  private upper!: DigitWell[];
  private lower!: DigitWell[];
  private distSign!: SignWell;
  private upperSign!: SignWell;
  private lowerSign!: SignWell;
  private entry: number[] = [];
  private entrySign!: SignWell;
  private overflowLamp = 0;
  private runningLamp = 0;
  private stoppedLamp = 0;
  private programmedSwitch!: SwitchGeom;
  private overflowSwitch!: SwitchGeom;
  private socketCount = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('ConsoleView: 2D context unavailable');
    this.ctx = ctx;
    this.sprites = {
      amber: lampSprite('#ffb347', '#ff8a1f'),
      hot: lampSprite('#ffb090', '#ff4d2e'),
      teal: lampSprite('#d8fff8', '#5ee2d0'),
    };
    this.bright = new Float32Array(520);
    this.buildPlate();
  }

  resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const cssW = this.canvas.clientWidth || this.canvas.width / dpr || CONSOLE_DESIGN_W;
    const cssH = this.canvas.clientHeight || this.canvas.height / dpr || CONSOLE_DESIGN_H;
    const w = Math.max(1, Math.round(cssW * dpr));
    const h = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  render(state: FrameState, nowMs: number): void {
    this.resize();
    const cssW = this.canvas.clientWidth || this.canvas.width;
    const cssH = this.canvas.clientHeight || this.canvas.height;
    const dpr = window.devicePixelRatio || 1;
    const layout = consoleLayout(cssW, cssH);
    const ctx = this.ctx;

    const dt = this.lastMs === 0 ? 0 : Math.min(48, Math.max(0, nowMs - this.lastMs));
    this.lastMs = nowMs;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0d10';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

    ctx.setTransform(layout.scale * dpr, 0, 0, layout.scale * dpr, layout.ox * dpr, layout.oy * dpr);
    if (this.plate) ctx.drawImage(this.plate, 0, 0);

    const m = state.machine;
    this.paintWord(this.program, digitsFrom(m.programRegister.mag, 10), dt);
    this.paintWord(this.address, digitsFrom(m.addressRegister, 4), dt);
    this.paintWord(this.operation, digitsFrom(m.operationRegister, 2), dt);
    this.paintWord(this.distributor, digitsFrom(m.distributor.mag, 10), dt);
    this.paintSign(this.distSign, m.distributor.neg, dt);
    this.paintWord(this.upper, digitsFrom(m.upper, 10), dt);
    this.paintSign(this.upperSign, m.upperNeg, dt);
    this.paintWord(this.lower, digitsFrom(m.lower, 10), dt);
    this.paintSign(this.lowerSign, m.lowerNeg, dt);

    for (let i = 0; i < 10; i++) {
      const d = digitAt(m.storageEntry, 10 - i);
      const on = d > 0;
      const idx = this.entry[i]!;
      // Non-zero storage-entry switches glow in proportion to the digit.
      const b = this.approach(idx, on, dt, on ? 0.35 + 0.65 * (d / 9) : 0);
      this.drawGlow(this.socket(idx), b);
    }
    this.paintSign(this.entrySign, m.storageEntry.neg, dt);

    this.drawGlow(this.socket(this.overflowLamp), this.approach(this.overflowLamp, m.overflow, dt));
    this.drawGlow(this.socket(this.runningLamp), this.approach(this.runningLamp, !m.halted, dt));
    this.drawGlow(this.socket(this.stoppedLamp), this.approach(this.stoppedLamp, m.halted, dt));

    this.drawSwitch(this.programmedSwitch, m.programmedSwitch === 'RUN');
    this.drawSwitch(this.overflowSwitch, m.overflowSwitch === 'SENSE');

    this.drawReadout(708, 78, m.programRegister);
    this.drawReadout(708, 196, null, m.distributor);
    this.drawReadout(708, 292, null, wordSign(m.upper, m.upperNeg));
    this.drawReadout(708, 388, null, wordSign(m.lower, m.lowerNeg));

    ctx.font = `12px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = m.halted ? '#ffb347' : 'rgba(180, 196, 204, 0.55)';
    const reason = m.halted ? (m.stopReason ?? 'STOPPED') : 'PROGRAM RUNNING';
    ctx.fillText(reason.slice(0, 42), 620, 28);

    ctx.font = `11px ${FONT}`;
    ctx.fillStyle = 'rgba(200, 214, 220, 0.45)';
    ctx.textAlign = 'right';
    ctx.fillText(state.label, 968, 608);
  }

  /** Snap on (or toward a partial target); otherwise decay over DECAY_MS. */
  private approach(i: number, on: boolean, dt: number, level = 1): number {
    let b = this.bright[i] ?? 0;
    if (on) b = Math.max(b, level);
    else b = Math.max(0, b - dt / DECAY_MS);
    // Partial targets (storage-entry intensity) ease down as well as off.
    if (on && b > level) b = Math.max(level, b - dt / DECAY_MS);
    this.bright[i] = b;
    return b;
  }

  private paintWord(cells: DigitWell[], digits: number[], dt: number): void {
    for (let i = 0; i < cells.length; i++) {
      const lit = biQuinary(digits[i] ?? 0);
      const cell = cells[i]!;
      const on = [
        lit.bi === '0',
        lit.bi === '5',
        lit.quinary === 0,
        lit.quinary === 1,
        lit.quinary === 2,
        lit.quinary === 3,
        lit.quinary === 4,
      ];
      for (let k = 0; k < 7; k++) {
        const idx = cell.sockets[k]!;
        this.drawGlow(this.socket(idx), this.approach(idx, on[k]!, dt));
      }
    }
  }

  private paintSign(sign: SignWell, neg: boolean, dt: number): void {
    this.drawGlow(this.socket(sign.plus), this.approach(sign.plus, !neg, dt));
    this.drawGlow(this.socket(sign.minus), this.approach(sign.minus, neg, dt));
  }

  private sockets: Socket[] = [];

  private socket(i: number): Socket {
    return this.sockets[i]!;
  }

  private drawGlow(s: Socket, brightness: number): void {
    if (brightness < 0.015) return;
    const ctx = this.ctx;
    const sprite = this.sprites[s.tint];
    const halo = s.r * 6.4;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(1, brightness);
    ctx.drawImage(sprite, s.x - halo / 2, s.y - halo / 2, halo, halo);
    ctx.globalAlpha = 0.9 * brightness;
    ctx.fillStyle = s.tint === 'hot' ? '#ffd0c4' : s.tint === 'teal' ? '#f3fffc' : '#fff1d6';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawReadout(x: number, y: number, program: Word | null, shown?: Word): void {
    const w = program ?? shown;
    if (!w) return;
    const ctx = this.ctx;
    const text = (w.neg ? '−' : '+') + String(w.mag).padStart(10, '0');
    ctx.font = `13px ${FONT}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255, 179, 71, 0.82)';
    ctx.fillText(text, x, y + 22);
  }

  private drawSwitch(g: SwitchGeom, toRight: boolean): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(g.x, g.y);
    // Lever pivots in a brushed slot. `toRight` is RUN or SENSE.
    ctx.strokeStyle = '#1a1e24';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 6);
    ctx.lineTo(toRight ? 16 : -16, -10);
    ctx.stroke();
    ctx.fillStyle = '#c5ccd3';
    ctx.beginPath();
    ctx.arc(toRight ? 16 : -16, -10, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.beginPath();
    ctx.arc((toRight ? 16 : -16) - 1.5, -12, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private buildPlate(): void {
    const c = document.createElement('canvas');
    c.width = CONSOLE_DESIGN_W;
    c.height = CONSOLE_DESIGN_H;
    const g = c.getContext('2d');
    if (!g) return;
    this.sockets = [];
    this.socketCount = 0;

    paintSteel(g);

    engrave(g, 'IBM  650', 36, 28, 22, 'left');
    engrave(g, 'MAGNETIC DRUM CALCULATOR', 168, 30, 11, 'left');

    this.runningLamp = this.addSocket(560, 28, 6, 'teal');
    this.stoppedLamp = this.addSocket(498, 28, 6, 'hot');
    tiny(g, 'RUN', 560, 44);
    tiny(g, 'STOP', 498, 44);
    paintSocket(g, this.socket(this.runningLamp));
    paintSocket(g, this.socket(this.stoppedLamp));

    this.program = this.digitRow(g, 'PROGRAM REGISTER', 36, 58, [2, 4, 4], ['OP', 'DATA ADDRESS', 'INSTRUCTION']);
    this.address = this.digitRow(g, 'ADDRESS REGISTER', 36, 156, [4], ['ADDRESS']);
    this.operation = this.digitRow(g, 'OPERATION REGISTER', 360, 156, [2], ['OP']);

    const dist = this.digitRow(g, 'DISTRIBUTOR', 36, 252, [10], []);
    this.distributor = dist;
    this.distSign = this.signPair(g, 36 + 10 * CELL_W + 28, 274);

    const up = this.digitRow(g, 'UPPER ACCUMULATOR', 36, 348, [10], []);
    this.upper = up;
    this.upperSign = this.signPair(g, 36 + 10 * CELL_W + 28, 370);

    const lo = this.digitRow(g, 'LOWER ACCUMULATOR', 36, 444, [10], []);
    this.lower = lo;
    this.lowerSign = this.signPair(g, 36 + 10 * CELL_W + 28, 466);

    engrave(g, 'STORAGE ENTRY', 36, 536, 11, 'left');
    this.entry = [];
    for (let i = 0; i < 10; i++) {
      const x = 48 + i * 36;
      const y = 568;
      const idx = this.addSocket(x, y, 8, 'amber');
      this.entry.push(idx);
      paintSocket(g, this.socket(idx));
      tiny(g, String(10 - i), x, y + 18);
    }
    this.entrySign = this.signPair(g, 430, 560);

    this.overflowLamp = this.addSocket(560, 568, 9, 'hot');
    paintSocket(g, this.socket(this.overflowLamp));
    engrave(g, 'OVERFLOW', 584, 562, 11, 'left');

    this.programmedSwitch = { x: 760, y: 575, left: 'STOP', right: 'RUN', caption: 'PROGRAMMED' };
    this.overflowSwitch = { x: 910, y: 575, left: 'STOP', right: 'SENSE', caption: 'OVERFLOW' };
    this.bakeSwitch(g, this.programmedSwitch);
    this.bakeSwitch(g, this.overflowSwitch);

    // Corner fasteners.
    for (const [x, y] of [[22, 22], [978, 22], [22, 618], [978, 618], [500, 20], [500, 620]] as const) {
      rivet(g, x, y);
    }

    this.plate = c;
  }

  /**
   * A row of bi-quinary digits. `groups` inserts a wider gap and a caption
   * between fields (program register is 2 | 4 | 4).
   */
  private digitRow(g: CanvasRenderingContext2D, title: string, x: number, y: number, groups: number[], captions: string[]): DigitWell[] {
    engrave(g, title, x, y, 11, 'left');
    const cells: DigitWell[] = [];
    let cursor = x;
    let gi = 0;
    let placed = 0;
    const total = groups.reduce((a, b) => a + b, 0);
    for (let n = 0; n < total; n++) {
      if (n === placed + (groups[gi] ?? 0) && gi < groups.length - 1) {
        placed += groups[gi]!;
        gi++;
        cursor += 18;
      }
      cells.push(this.digitWell(g, cursor, y + 14));
      cursor += CELL_W;
    }
    // Field captions sit under the first row only (the caller passes them).
    cursor = x;
    placed = 0;
    for (let i = 0; i < groups.length; i++) {
      if (captions[i]) tiny(g, captions[i]!, cursor + (groups[i]! * CELL_W) / 2, y + 14 + CELL_H + 10);
      cursor += groups[i]! * CELL_W + 18;
      placed += groups[i]!;
    }
    return cells;
  }

  private digitWell(g: CanvasRenderingContext2D, x: number, y: number): DigitWell {
    const idxs: number[] = [];
    const add = (lx: number, ly: number, r: number) => {
      const i = this.addSocket(lx, ly, r, 'amber');
      paintSocket(g, this.socket(i));
      idxs.push(i);
    };
    // Bi pair on the top, quinary row beneath. Labels live on the glass.
    add(x + 16, y + 12, 4.4);
    add(x + 36, y + 12, 4.4);
    tiny(g, '0', x + 16, y + 2);
    tiny(g, '5', x + 36, y + 2);
    for (let q = 0; q < 5; q++) {
      const qx = x + 8 + q * 10;
      add(qx, y + 30, 3.6);
      tiny(g, String(q), qx, y + 42);
    }
    return { sockets: idxs as DigitWell['sockets'] };
  }

  private signPair(g: CanvasRenderingContext2D, x: number, y: number): SignWell {
    const plus = this.addSocket(x, y, 5, 'amber');
    const minus = this.addSocket(x + 22, y, 5, 'hot');
    paintSocket(g, this.socket(plus));
    paintSocket(g, this.socket(minus));
    tiny(g, '+', x, y + 16);
    tiny(g, '−', x + 22, y + 16);
    return { plus, minus };
  }

  private addSocket(x: number, y: number, r: number, tint: Tint): number {
    const i = this.socketCount++;
    this.sockets[i] = { x, y, r, tint };
    return i;
  }

  private bakeSwitch(g: CanvasRenderingContext2D, s: SwitchGeom): void {
    engrave(g, s.caption, s.x, s.y - 28, 11, 'center');
    g.save();
    g.translate(s.x, s.y);
    roundRect(g, -28, -6, 56, 16, 8);
    g.fillStyle = '#0e1115';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.stroke();
    g.restore();
    tiny(g, s.left, s.x - 22, s.y + 22);
    tiny(g, s.right, s.x + 22, s.y + 22);
  }
}

function digitsFrom(mag: number, n: number): number[] {
  const out = new Array<number>(n);
  let m = Math.floor(Math.abs(mag));
  for (let i = n - 1; i >= 0; i--) {
    out[i] = m % 10;
    m = Math.floor(m / 10);
  }
  return out;
}

function wordSign(mag: number, neg: boolean): Word {
  return { mag: Math.floor(Math.abs(mag)) % 10_000_000_000, neg };
}

function lampSprite(core: string, bloom: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d')!;
  const rad = g.createRadialGradient(32, 32, 1, 32, 32, 31);
  rad.addColorStop(0, core);
  rad.addColorStop(0.22, bloom);
  rad.addColorStop(0.45, hexAlpha(bloom, 0.45));
  rad.addColorStop(1, hexAlpha(bloom, 0));
  g.fillStyle = rad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

function hexAlpha(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const gc = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${gc},${b},${a})`;
}

function paintSteel(ctx: CanvasRenderingContext2D): void {
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(0, 0, CONSOLE_DESIGN_W, CONSOLE_DESIGN_H);

  roundRect(ctx, 8, 8, 984, 624, 16);
  const steel = ctx.createLinearGradient(0, 8, 0, 632);
  steel.addColorStop(0, '#4a535e');
  steel.addColorStop(0.07, '#2c333c');
  steel.addColorStop(0.45, '#1e242c');
  steel.addColorStop(0.5, '#232a33');
  steel.addColorStop(1, '#14181d');
  ctx.fillStyle = steel;
  ctx.fill();

  ctx.save();
  roundRect(ctx, 8, 8, 984, 624, 16);
  ctx.clip();
  ctx.globalAlpha = 0.55;
  for (let y = 12; y < 630; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.18)';
    ctx.fillRect(8, y, 984, 1);
  }
  const sheen = ctx.createLinearGradient(0, 8, 0, 90);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha = 1;
  ctx.fillStyle = sheen;
  ctx.fillRect(8, 8, 984, 82);
  ctx.restore();

  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, 8, 8, 984, 624, 16);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 1;
  roundRect(ctx, 10, 10, 980, 620, 15);
  ctx.stroke();
}

function paintSocket(ctx: CanvasRenderingContext2D, s: Socket): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.r + 1.4, 0, Math.PI * 2);
  ctx.fillStyle = '#07080a';
  ctx.fill();
  const glass = ctx.createRadialGradient(s.x - s.r * 0.3, s.y - s.r * 0.4, s.r * 0.1, s.x, s.y, s.r);
  glass.addColorStop(0, '#2a313a');
  glass.addColorStop(0.55, '#12161b');
  glass.addColorStop(1, '#080a0d');
  ctx.beginPath();
  ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
  ctx.fillStyle = glass;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(s.x - s.r * 0.28, s.y - s.r * 0.32, s.r * 0.28, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fill();
  ctx.restore();
}

function rivet(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const g = ctx.createRadialGradient(x - 1.5, y - 1.5, 1, x, y, 7);
  g.addColorStop(0, '#d5dde4');
  g.addColorStop(0.45, '#8b959e');
  g.addColorStop(1, '#2a3036');
  ctx.beginPath();
  ctx.arc(x, y, 6.5, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x, y, 2.1, 0, Math.PI * 2);
  ctx.fillStyle = '#1b2026';
  ctx.fill();
}

function engrave(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, align: CanvasTextAlign): void {
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillText(text, x, y - 0.7);
  ctx.fillStyle = 'rgba(6,8,10,0.88)';
  ctx.fillText(text, x, y + 0.7);
}

function tiny(ctx: CanvasRenderingContext2D, text: string, x: number, y: number): void {
  ctx.font = `8px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(214, 222, 228, 0.42)';
  ctx.fillText(text, x, y);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}
