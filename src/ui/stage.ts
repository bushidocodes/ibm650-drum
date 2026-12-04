/**
 * Fixed logical stage. Every recording is the same 1920×1080 (or 1080×1080)
 * frame, scaled with a CSS transform to the window. Views draw in logical
 * CSS pixels; devicePixelRatio is handled inside each view's resize().
 */

import type { FrameState } from './types';
import { DrumView } from './drumView';
import { ConsoleView } from './consoleView';
import { TimelineView } from './timelineView';

export type StageAspect = 'wide' | 'square';
export type StageLayout = 'single' | 'race';

export interface StageBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const WIDE = { width: 1920, height: 1080 };
const SQUARE = { width: 1080, height: 1080 };

/** Logical pixel size of the stage for an aspect query (`?aspect=square`). */
export function stageSize(aspect: StageAspect): { width: number; height: number } {
  return aspect === 'square' ? SQUARE : WIDE;
}

/**
 * Uniform scale that fits the stage inside the window. The leftover margin
 * is letterboxed by the caller. Non-positive inputs yield 0.
 */
export function fitScale(winW: number, winH: number, stageW: number, stageH: number): number {
  if (!(winW > 0) || !(winH > 0) || !(stageW > 0) || !(stageH > 0)) return 0;
  return Math.min(winW / stageW, winH / stageH);
}

/** Simulated-time readout, e.g. `T+ 12.384 ms`. */
export function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) ms = 0;
  if (ms >= 10_000) return `T+ ${(ms / 1000).toFixed(3)} s`;
  return `T+ ${ms.toFixed(3)} ms`;
}

interface CaptionOpts {
  /** Explicit opacity 0..1. Skips the CSS cross-fade so a film clock can drive it. */
  opacity?: number;
  holdMs?: number;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  parent.appendChild(node);
  return node;
}

function place(node: HTMLElement, box: StageBox): void {
  node.style.left = `${box.x}px`;
  node.style.top = `${box.y}px`;
  node.style.width = `${box.w}px`;
  node.style.height = `${box.h}px`;
}

function screws(panel: HTMLElement): void {
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const screw = document.createElement('i');
    screw.className = `screw screw-${corner}`;
    screw.setAttribute('aria-hidden', 'true');
    panel.appendChild(screw);
  }
}

function canvasPanel(parent: HTMLElement, className: string): HTMLCanvasElement {
  const panel = el('div', `panel ${className}`, parent);
  screws(panel);
  const canvas = el('canvas', 'view', panel);
  return canvas;
}

export class Stage {
  readonly el: HTMLDivElement;
  readonly aspect: StageAspect;
  readonly size: { width: number; height: number };

  readonly drumView: DrumView;
  readonly consoleView: ConsoleView;
  readonly timelineView: TimelineView;
  readonly raceDrumViews: [DrumView, DrumView];
  readonly raceTimelineViews: [TimelineView, TimelineView];

  private layoutMode: StageLayout = 'single';
  private readonly header: HTMLElement;
  private readonly clockEl: HTMLElement;
  private readonly modeEl: HTMLElement;
  private readonly singleNodes: HTMLElement[];
  private readonly raceNodes: HTMLElement[];
  private readonly columns: [HTMLElement, HTMLElement];
  private readonly columnClocks: [HTMLElement, HTMLElement];
  private readonly columnFlags: [HTMLElement, HTMLElement];
  private readonly captionEl: HTMLElement;
  private readonly calloutEl: HTMLElement;
  private readonly calloutMain: HTMLElement;
  private readonly calloutSub: HTMLElement;
  private readonly scrimEl: HTMLElement;
  private captionTimer = 0;
  private calloutTimer = 0;

  constructor(host: HTMLElement, aspect: StageAspect) {
    this.aspect = aspect;
    this.size = stageSize(aspect);

    this.el = document.createElement('div');
    this.el.id = 'stage';
    this.el.className = `stage aspect-${aspect}`;
    this.el.style.width = `${this.size.width}px`;
    this.el.style.height = `${this.size.height}px`;
    host.appendChild(this.el);

    this.header = el('header', 'header plate', this.el);
    const title = el('div', 'plate-title', this.header);
    title.textContent = 'IBM 650 · MAGNETIC DRUM DATA-PROCESSING MACHINE';
    const headRight = el('div', 'header-readout', this.header);
    this.modeEl = el('div', 'mode-label', headRight);
    this.modeEl.textContent = 'SEQUENTIAL';
    this.clockEl = el('div', 'clock', headRight);
    this.clockEl.textContent = formatClock(0);

    const drumCanvas = canvasPanel(this.el, 'panel-drum');
    const consoleCanvas = canvasPanel(this.el, 'panel-console');
    const timelineCanvas = canvasPanel(this.el, 'panel-timeline');
    this.singleNodes = [
      drumCanvas.parentElement as HTMLElement,
      consoleCanvas.parentElement as HTMLElement,
      timelineCanvas.parentElement as HTMLElement,
    ];

    this.drumView = new DrumView(drumCanvas);
    this.consoleView = new ConsoleView(consoleCanvas);
    this.timelineView = new TimelineView(timelineCanvas);

    const titles = ['SEQUENTIAL PLACEMENT', 'OPTIMUM PLACEMENT (SOAP)'];
    const raceDrums: DrumView[] = [];
    const raceTimes: TimelineView[] = [];
    const columns: HTMLElement[] = [];
    const clocks: HTMLElement[] = [];
    const flags: HTMLElement[] = [];
    const raceNodes: HTMLElement[] = [];

    for (let i = 0; i < 2; i++) {
      const col = el('section', `race-col race-col-${i === 0 ? 'left' : 'right'}`, this.el);
      const banner = el('div', 'race-banner plate', col);
      banner.textContent = titles[i];
      const drum = canvasPanel(col, 'panel-race-drum');
      const timeline = canvasPanel(col, 'panel-race-timeline');
      const clock = el('div', 'race-clock', col);
      clock.textContent = formatClock(0);
      const flag = el('div', 'race-flag', col);
      flag.textContent = 'DONE';
      columns.push(col);
      clocks.push(clock);
      flags.push(flag);
      raceDrums.push(new DrumView(drum));
      raceTimes.push(new TimelineView(timeline));
      raceNodes.push(col);
    }

    this.columns = columns as [HTMLElement, HTMLElement];
    this.columnClocks = clocks as [HTMLElement, HTMLElement];
    this.columnFlags = flags as [HTMLElement, HTMLElement];
    this.raceNodes = raceNodes;
    this.raceDrumViews = raceDrums as [DrumView, DrumView];
    this.raceTimelineViews = raceTimes as [TimelineView, TimelineView];

    this.captionEl = el('div', 'caption', this.el);
    this.calloutEl = el('div', 'callout', this.el);
    this.calloutMain = el('div', 'callout-main', this.calloutEl);
    this.calloutSub = el('div', 'callout-sub', this.calloutEl);
    this.scrimEl = el('div', 'scrim', this.el);

    this.applyGeometry();
    this.setLayout('single');
  }

  get layout(): StageLayout {
    return this.layoutMode;
  }

  setLayout(next: StageLayout): void {
    this.layoutMode = next;
    this.el.dataset.layout = next;
    const single = next === 'single';
    for (const node of this.singleNodes) node.hidden = !single;
    this.header.hidden = !single && this.aspect === 'square';
    // Wide race keeps the engraved header; square race spends the pixels on the columns.
    if (this.aspect === 'wide') this.header.hidden = false;
    for (const node of this.raceNodes) node.hidden = single;
    this.applyGeometry();
    this.resize();
  }

  /** Header clock and the mode engraving on the right of the plate. */
  setReadout(ms: number, modeLabel: string): void {
    this.clockEl.textContent = formatClock(ms);
    this.modeEl.textContent = modeLabel;
  }

  /**
   * Race-column clocks. `done` lights the DONE plate once that side has halted.
   */
  setRaceReadout(leftMs: number, rightMs: number, leftDone: boolean, rightDone: boolean): void {
    this.columnClocks[0].textContent = formatClock(leftMs);
    this.columnClocks[1].textContent = formatClock(rightMs);
    this.columnFlags[0].classList.toggle('on', leftDone);
    this.columnFlags[1].classList.toggle('on', rightDone);
  }

  showCaption(text: string, opts?: CaptionOpts): void {
    window.clearTimeout(this.captionTimer);
    this.captionEl.textContent = text;
    if (opts && typeof opts.opacity === 'number') {
      this.captionEl.style.transition = 'none';
      this.captionEl.style.opacity = String(Math.min(1, Math.max(0, opts.opacity)));
      return;
    }
    this.captionEl.style.transition = '';
    this.captionEl.style.opacity = '';
    this.captionEl.classList.add('on');
    if (opts?.holdMs && opts.holdMs > 0) {
      this.captionTimer = window.setTimeout(() => this.hideCaption(), opts.holdMs);
    }
  }

  hideCaption(): void {
    window.clearTimeout(this.captionTimer);
    this.captionEl.style.transition = '';
    this.captionEl.style.opacity = '';
    this.captionEl.classList.remove('on');
  }

  showCallout(text: string, subtext?: string, opts?: CaptionOpts): void {
    window.clearTimeout(this.calloutTimer);
    this.calloutMain.textContent = text;
    this.calloutSub.textContent = subtext ?? '';
    this.calloutSub.hidden = !subtext;
    if (opts && typeof opts.opacity === 'number') {
      this.calloutEl.style.transition = 'none';
      this.calloutEl.style.opacity = String(Math.min(1, Math.max(0, opts.opacity)));
      this.calloutEl.classList.add('on');
    } else {
      this.calloutEl.style.transition = '';
      this.calloutEl.style.opacity = '';
      this.calloutEl.classList.add('on');
    }
    if (opts?.holdMs && opts.holdMs > 0) {
      this.calloutTimer = window.setTimeout(() => this.hideCallout(), opts.holdMs);
    }
  }

  /** Compact running-stat style instead of the full-stage hero card. */
  setCalloutBadge(on: boolean): void {
    this.calloutEl.classList.toggle('badge', on);
  }

  hideCallout(): void {
    window.clearTimeout(this.calloutTimer);
    this.calloutEl.style.transition = '';
    this.calloutEl.style.opacity = '';
    this.calloutEl.classList.remove('on');
  }

  /** Black veil over the stage. 0 is clear, 1 is solid. Used for title and end cards. */
  setScrim(alpha: number): void {
    const a = Math.min(1, Math.max(0, alpha));
    this.scrimEl.style.opacity = String(a);
    this.scrimEl.style.pointerEvents = a > 0.01 ? 'auto' : 'none';
  }

  resize(): void {
    if (this.layoutMode === 'single') {
      this.drumView.resize();
      this.consoleView.resize();
      this.timelineView.resize();
      return;
    }
    for (const view of this.raceDrumViews) view.resize();
    for (const view of this.raceTimelineViews) view.resize();
  }

  renderSingle(state: FrameState, nowMs: number): void {
    this.drumView.render(state, nowMs);
    this.consoleView.render(state, nowMs);
    this.timelineView.render(state, nowMs);
  }

  renderRace(left: FrameState, right: FrameState, nowMs: number): void {
    this.raceDrumViews[0].render(left, nowMs);
    this.raceDrumViews[1].render(right, nowMs);
    this.raceTimelineViews[0].render(left, nowMs);
    this.raceTimelineViews[1].render(right, nowMs);
  }

  private applyGeometry(): void {
    const square = this.aspect === 'square';
    if (this.layoutMode === 'single') {
      this.layoutSingle(square);
    } else {
      this.layoutRace(square);
    }
  }

  private layoutSingle(square: boolean): void {
    if (square) {
      place(this.header, { x: 0, y: 0, w: 1080, h: 56 });
      place(this.singleNodes[0], { x: 12, y: 64, w: 1056, h: 470 });
      place(this.singleNodes[1], { x: 12, y: 546, w: 1056, h: 300 });
      place(this.singleNodes[2], { x: 12, y: 858, w: 1056, h: 100 });
      place(this.captionEl, { x: 24, y: 968, w: 1032, h: 100 });
    } else {
      place(this.header, { x: 0, y: 0, w: 1920, h: 70 });
      place(this.singleNodes[0], { x: 20, y: 80, w: 1160, h: 620 });
      place(this.singleNodes[1], { x: 1200, y: 80, w: 700, h: 620 });
      place(this.singleNodes[2], { x: 20, y: 720, w: 1880, h: 180 });
      place(this.captionEl, { x: 40, y: 920, w: 1840, h: 140 });
    }
    place(this.calloutEl, { x: 0, y: 0, w: this.size.width, h: this.size.height });
    place(this.scrimEl, { x: 0, y: 0, w: this.size.width, h: this.size.height });
  }

  private layoutRace(square: boolean): void {
    if (square) {
      place(this.header, { x: 0, y: 0, w: 1080, h: 0 });
      this.placeColumn(this.columns[0], { x: 12, y: 8, w: 1056, h: 474 }, true);
      this.placeColumn(this.columns[1], { x: 12, y: 490, w: 1056, h: 474 }, true);
      place(this.captionEl, { x: 24, y: 972, w: 1032, h: 96 });
    } else {
      place(this.header, { x: 0, y: 0, w: 1920, h: 64 });
      this.placeColumn(this.columns[0], { x: 20, y: 72, w: 930, h: 836 }, false);
      this.placeColumn(this.columns[1], { x: 970, y: 72, w: 930, h: 836 }, false);
      place(this.captionEl, { x: 40, y: 916, w: 1840, h: 150 });
    }
    place(this.calloutEl, { x: 0, y: 0, w: this.size.width, h: this.size.height });
    place(this.scrimEl, { x: 0, y: 0, w: this.size.width, h: this.size.height });
  }

  /** Stack banner, drum, timeline and clock inside a race column. */
  private placeColumn(col: HTMLElement, box: StageBox, compact: boolean): void {
    place(col, box);
    const banner = col.querySelector('.race-banner') as HTMLElement;
    const drum = col.querySelector('.panel-race-drum') as HTMLElement;
    const timeline = col.querySelector('.panel-race-timeline') as HTMLElement;
    const clock = col.querySelector('.race-clock') as HTMLElement;
    const flag = col.querySelector('.race-flag') as HTMLElement;
    const pad = 8;
    const innerW = box.w - pad * 2;
    if (compact) {
      place(banner, { x: pad, y: 4, w: innerW, h: 36 });
      place(drum, { x: pad, y: 44, w: innerW, h: 250 });
      place(timeline, { x: pad, y: 300, w: innerW, h: 96 });
      place(clock, { x: pad, y: 400, w: innerW - 120, h: 64 });
      place(flag, { x: box.w - 132, y: 406, w: 116, h: 52 });
    } else {
      place(banner, { x: pad, y: 4, w: innerW, h: 48 });
      place(drum, { x: pad, y: 60, w: innerW, h: 470 });
      place(timeline, { x: pad, y: 540, w: innerW, h: 160 });
      place(clock, { x: pad, y: 712, w: innerW - 180, h: 108 });
      place(flag, { x: box.w - 200, y: 728, w: 168, h: 76 });
    }
  }
}
