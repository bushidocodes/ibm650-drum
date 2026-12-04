/**
 * Application shell. Interactive mode builds the tool drawer under the stage.
 * `?demo=1` leaves the stage bare so `src/demo/director.ts` can drive
 * `stage`, `playback`, `race`, `advance` and `renderOnce`.
 *
 * Transport while the race layout is up: `advance` ticks `race` when it is
 * set, otherwise the two file-race playbacks (`raceLeft` / `raceRight`).
 * The single layout ticks `playback`. Speed follows `playback.speedMultiplier`,
 * so a director can set the rate on `playback` and the columns stay with it.
 */
/// <reference types="vite/client" />

import { assemble } from '../core/assembler';
import { samples, type Sample } from '../core/samples';
import { formatWord } from '../core/word';
import { historicalRaceFor, historicalSamples } from './historical';
import { Playback, type AssembleMode } from './playback';
import { Race } from './race';
import { formatSpeed, sliderFromSpeed, speedFromSlider } from './speed';
import { Stage, fitScale, type StageAspect } from './stage';

const MODE_LABEL: Record<AssembleMode, string> = {
  sequential: 'SEQUENTIAL',
  optimum: 'OPTIMUM',
  worst: 'SHOAP',
};

const CATALOG: Sample[] = [...samples, ...historicalSamples];

export class App {
  readonly demo: boolean;
  readonly stage: Stage;
  readonly playback: Playback;
  /** Set when the race compares assembler modes of one source. */
  race: Race | null = null;
  /** Set when the race compares two source files (Figure 87). */
  raceLeft: Playback | null = null;
  raceRight: Playback | null = null;

  private readonly viewport: HTMLElement;
  private readonly params: URLSearchParams;
  private mode: AssembleMode = 'sequential';
  private sampleId = CATALOG[0]?.id ?? 'sum-table';
  private listingPc: number | null = null;

  private tools: HTMLElement | null = null;
  private sourceBox: HTMLTextAreaElement | null = null;
  private cardBox: HTMLTextAreaElement | null = null;
  private punchedPre: HTMLElement | null = null;
  private listingBody: HTMLElement | null = null;
  private errorList: HTMLElement | null = null;
  private speedReadout: HTMLElement | null = null;
  private playButton: HTMLButtonElement | null = null;
  private summaryEl: HTMLElement | null = null;
  private hudEl: HTMLElement | null = null;
  private descEl: HTMLElement | null = null;
  private raceToggle: HTMLInputElement | null = null;

  constructor(root: HTMLElement, params: URLSearchParams) {
    this.params = params;
    this.demo = params.get('demo') === '1';
    const aspect: StageAspect = params.get('aspect') === 'square' ? 'square' : 'wide';

    root.replaceChildren();
    root.classList.toggle('demo-root', this.demo);
    document.body.classList.add('crt');
    if (this.demo) document.body.classList.add('demo');

    this.viewport = document.createElement('div');
    this.viewport.className = this.demo ? 'viewport letterbox' : 'viewport';
    root.appendChild(this.viewport);

    this.stage = new Stage(this.viewport, aspect);
    this.playback = new Playback();
    this.playback.setSpeed(speedFromSlider(sliderFromSpeed(0.05)));

    if (!this.demo) this.buildTools(root);

    const initial = CATALOG.find((s) => s.id === this.sampleId) ?? CATALOG[0];
    if (initial && this.sourceBox) this.sourceBox.value = initial.source;
    if (initial) this.loadEditor(initial.source, false);

    this.layoutScale();
    this.stage.resize();
    this.renderOnce();
    window.addEventListener('resize', () => {
      this.layoutScale();
      this.stage.resize();
    });

    if (this.demo) void this.bootDemo();
    else window.addEventListener('keydown', (ev) => this.onKey(ev));
  }

  /**
   * Advance the active transport by `dtMs` of wall clock (already scaled by
   * the caller when a film clock is in charge) and draw one frame.
   * Pass `nowMs` to drive phosphor glow from a virtual clock.
   */
  advance(dtMs: number, nowMs?: number): void {
    const speed = this.playback.speedMultiplier;
    if (this.stage.layout === 'race') {
      if (this.race) {
        if (this.race.playbacks.some((p) => p.speedMultiplier !== speed)) this.race.setSpeed(speed);
        this.race.tick(dtMs);
      } else {
        for (const side of [this.raceLeft, this.raceRight]) {
          if (!side) continue;
          if (side.speedMultiplier !== speed) side.setSpeed(speed);
          side.tick(dtMs);
        }
      }
    } else {
      this.playback.tick(dtMs);
    }
    this.renderOnce(nowMs);
  }

  /** Draw the current layout once. `nowMs` defaults to the wall clock. */
  renderOnce(nowMs?: number): void {
    const now = nowMs ?? performance.now();
    if (this.stage.layout === 'race') {
      const leftPb = this.race?.playback('sequential') ?? this.raceLeft;
      const rightPb = this.race?.playback('optimum') ?? this.raceRight;
      if (leftPb && rightPb) {
        this.stage.renderRace(leftPb.frame(), rightPb.frame(), now);
        this.stage.setRaceReadout(leftPb.elapsedMs, rightPb.elapsedMs, leftPb.finished, rightPb.finished);
        this.stage.setReadout(leftPb.elapsedMs, 'RACE');
        this.paintHud(leftPb);
        this.paintSummary();
        this.paintPunched(leftPb.machine.punched);
        this.highlight(leftPb.current?.pc ?? null);
        return;
      }
    }
    const frame = this.playback.frame();
    this.stage.renderSingle(frame, now);
    this.stage.setReadout(this.playback.elapsedMs, MODE_LABEL[this.mode]);
    this.paintHud(this.playback);
    this.paintPunched(this.playback.machine.punched);
    this.highlight(this.playback.current?.pc ?? null);
  }

  /**
   * Race layout. With `optimumSource`, the columns run those two files
   * (absolute manual placements). Without it, `Race` runs sequential vs
   * optimum assembly of `source`.
   */
  loadRace(source: string, optimumSource?: string, cards?: string[]): void {
    const speed = this.playback.speedMultiplier;
    const deck = cards ?? this.cards();
    if (optimumSource) {
      this.race?.pause();
      this.race = null;
      const left = new Playback({ label: 'SEQUENTIAL PLACEMENT' });
      const right = new Playback({ label: 'OPTIMUM PLACEMENT (SOAP)' });
      left.loadSource(source, 'sequential', deck);
      right.loadSource(optimumSource, 'sequential', deck);
      left.setSpeed(speed);
      right.setSpeed(speed);
      left.play();
      right.play();
      this.raceLeft = left;
      this.raceRight = right;
    } else {
      this.raceLeft?.pause();
      this.raceRight?.pause();
      this.raceLeft = null;
      this.raceRight = null;
      this.race = new Race(source, { cards: deck, speed });
      this.race.play();
    }
    this.stage.setLayout('race');
    this.layoutScale();
    this.syncPlayButton(true);
  }

  private bootDemo(): void {
    const loaders = {
      ...import.meta.glob('./demo/*.ts'),
      ...import.meta.glob('../demo/*.ts'),
    };
    const load = loaders['../demo/director.ts'] ?? loaders['./demo/director.ts'];
    if (!load) return;
    void load()
      .then((mod) => {
        const start = (mod as { startDemo?: (app: App, params: URLSearchParams) => void }).startDemo;
        start?.(this, this.params);
      })
      .catch((err: unknown) => {
        console.warn('IBM 650 demo director did not start', err);
      });
  }

  private buildTools(root: HTMLElement): void {
    const tools = document.createElement('section');
    tools.className = 'tools';
    this.tools = tools;

    const strip = document.createElement('div');
    strip.className = 'strip';

    const step = button('Step', () => this.step());
    const play = button('Run', () => this.togglePlay());
    this.playButton = play;
    const reset = button('Reset', () => this.reset());
    strip.append(step, play, reset);

    const speedLabel = document.createElement('label');
    speedLabel.className = 'speed';
    speedLabel.textContent = 'Speed';
    const slider = document.createElement('input');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '0.1';
    slider.value = String(sliderFromSpeed(this.playback.speedMultiplier));
    const readout = document.createElement('span');
    readout.className = 'speed-readout';
    readout.textContent = formatSpeed(this.playback.speedMultiplier);
    this.speedReadout = readout;
    slider.addEventListener('input', () => {
      const speed = speedFromSlider(Number(slider.value));
      this.playback.setSpeed(speed);
      this.race?.setSpeed(speed);
      this.raceLeft?.setSpeed(speed);
      this.raceRight?.setSpeed(speed);
      readout.textContent = formatSpeed(speed);
    });
    speedLabel.append(slider, readout);
    strip.append(speedLabel);

    const sampleLabel = document.createElement('label');
    sampleLabel.className = 'sample';
    sampleLabel.textContent = 'Program';
    const select = document.createElement('select');
    const builtin = document.createElement('optgroup');
    builtin.label = 'Samples';
    const history = document.createElement('optgroup');
    history.label = 'Manual of Operation, 1955';
    for (const sample of CATALOG) {
      const opt = document.createElement('option');
      opt.value = sample.id;
      opt.textContent = sample.title;
      (historicalSamples.some((h) => h.id === sample.id) ? history : builtin).append(opt);
    }
    select.append(builtin, history);
    select.value = this.sampleId;
    select.addEventListener('change', () => {
      this.sampleId = select.value;
      const sample = CATALOG.find((s) => s.id === this.sampleId);
      if (!sample || !this.sourceBox) return;
      this.sourceBox.value = sample.source;
      if (this.descEl) this.descEl.textContent = sample.description;
      this.loadEditor(sample.source, this.raceToggle?.checked ?? false);
    });
    sampleLabel.append(select);
    strip.append(sampleLabel);

    const modes = document.createElement('fieldset');
    modes.className = 'modes';
    const legend = document.createElement('legend');
    legend.textContent = 'Placement';
    modes.append(legend);
    const choices: { mode: AssembleMode; label: string }[] = [
      { mode: 'sequential', label: 'Sequential' },
      { mode: 'optimum', label: 'Optimum' },
      { mode: 'worst', label: "Worst-case ('SHOAP')" },
    ];
    for (const choice of choices) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'placement';
      radio.value = choice.mode;
      radio.checked = choice.mode === 'sequential';
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        this.mode = choice.mode;
        this.loadEditor(this.sourceBox?.value ?? '', this.raceToggle?.checked ?? false);
      });
      label.append(radio, document.createTextNode(choice.label));
      modes.append(label);
    }
    strip.append(modes);

    const raceLabel = document.createElement('label');
    raceLabel.className = 'race-toggle';
    const raceBox = document.createElement('input');
    raceBox.type = 'checkbox';
    this.raceToggle = raceBox;
    raceBox.addEventListener('change', () => {
      if (raceBox.checked) this.startRaceFromEditor();
      else this.stopRace();
    });
    raceLabel.append(raceBox, document.createTextNode('Race'));
    strip.append(raceLabel);

    const summary = document.createElement('p');
    summary.className = 'race-summary';
    summary.hidden = true;
    this.summaryEl = summary;

    const desc = document.createElement('p');
    desc.className = 'sample-desc';
    const first = CATALOG.find((s) => s.id === this.sampleId);
    desc.textContent = first?.description ?? '';
    this.descEl = desc;

    const editors = document.createElement('div');
    editors.className = 'editors';

    const sourcePane = document.createElement('div');
    sourcePane.className = 'pane';
    const sourceHead = document.createElement('div');
    sourceHead.className = 'pane-head';
    sourceHead.textContent = 'Source';
    const assembleBtn = button('Assemble', () => {
      this.loadEditor(this.sourceBox?.value ?? '', this.raceToggle?.checked ?? false);
    });
    sourceHead.append(assembleBtn);
    const source = document.createElement('textarea');
    source.spellcheck = false;
    source.className = 'source';
    this.sourceBox = source;
    const errors = document.createElement('ul');
    errors.className = 'errors';
    this.errorList = errors;
    sourcePane.append(sourceHead, source, errors);

    const listPane = document.createElement('div');
    listPane.className = 'pane';
    const listHead = document.createElement('div');
    listHead.className = 'pane-head';
    listHead.textContent = 'Listing';
    const table = document.createElement('table');
    table.className = 'listing';
    const thead = document.createElement('thead');
    const hr = document.createElement('tr');
    for (const name of ['Addr', 'Word', 'Source']) {
      const th = document.createElement('th');
      th.textContent = name;
      hr.append(th);
    }
    thead.append(hr);
    const tbody = document.createElement('tbody');
    this.listingBody = tbody;
    table.append(thead, tbody);
    const wrap = document.createElement('div');
    wrap.className = 'listing-scroll';
    wrap.append(table);
    listPane.append(listHead, wrap);

    const ioPane = document.createElement('div');
    ioPane.className = 'pane';
    const cardHead = document.createElement('div');
    cardHead.className = 'pane-head';
    cardHead.textContent = 'Card input';
    const cards = document.createElement('textarea');
    cards.spellcheck = false;
    cards.className = 'cards';
    cards.placeholder = 'One card per line, ten-digit words separated by spaces';
    this.cardBox = cards;
    const punchHead = document.createElement('div');
    punchHead.className = 'pane-head';
    punchHead.textContent = 'Punched output';
    const punched = document.createElement('pre');
    punched.className = 'punched';
    this.punchedPre = punched;
    ioPane.append(cardHead, cards, punchHead, punched);

    editors.append(sourcePane, listPane, ioPane);

    const hud = document.createElement('div');
    hud.className = 'hud';
    this.hudEl = hud;

    tools.append(strip, summary, desc, editors, hud);
    root.append(tools);
  }

  private startRaceFromEditor(): void {
    const source = this.sourceBox?.value ?? '';
    const pair = historicalRaceFor(this.sampleId);
    if (pair) this.loadRace(pair.sequential, pair.optimum, this.cards());
    else this.loadRace(source, undefined, this.cards());
  }

  private stopRace(): void {
    this.race?.pause();
    this.raceLeft?.pause();
    this.raceRight?.pause();
    this.stage.setLayout('single');
    this.layoutScale();
    if (this.summaryEl) this.summaryEl.hidden = true;
    this.syncPlayButton(this.playback.isPlaying);
    this.renderOnce();
  }

  private loadEditor(source: string, keepRace: boolean): void {
    const deck = this.cards();
    const result = assemble(source, this.mode);
    this.playback.loadSource(source, this.mode, deck);
    this.playback.setSpeed(speedFromSlider(this.speedValue()));
    this.renderErrors(result.errors);
    this.renderListing(result);
    if (keepRace) this.startRaceFromEditor();
    else this.renderOnce();
  }

  private speedValue(): number {
    return this.playback.speedMultiplier;
  }

  private cards(): string[] {
    if (!this.cardBox) return [];
    return this.cardBox.value
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }

  private renderErrors(errors: { line: number; message: string }[]): void {
    const list = this.errorList;
    if (!list) return;
    list.replaceChildren();
    for (const error of errors) {
      const li = document.createElement('li');
      li.textContent = `Line ${error.line}: ${error.message}`;
      list.append(li);
    }
  }

  private renderListing(result: ReturnType<typeof assemble>): void {
    const body = this.listingBody;
    if (!body) return;
    body.replaceChildren();
    this.listingPc = null;
    for (const line of result.listing) {
      const tr = document.createElement('tr');
      tr.dataset.addr = String(line.address);
      const addr = document.createElement('td');
      addr.textContent = String(line.address).padStart(4, '0');
      const word = document.createElement('td');
      word.textContent = formatWord(line.word);
      const text = document.createElement('td');
      text.textContent = line.source.trim();
      tr.append(addr, word, text);
      body.append(tr);
    }
  }

  private highlight(pc: number | null): void {
    if (!this.listingBody || pc === this.listingPc) return;
    this.listingPc = pc;
    const rows = this.listingBody.querySelectorAll('tr');
    rows.forEach((row) => {
      const on = pc !== null && row.dataset.addr === String(pc);
      row.classList.toggle('current', on);
      if (on) row.scrollIntoView({ block: 'nearest' });
    });
  }

  private paintHud(pb: Playback): void {
    const hud = this.hudEl;
    if (!hud) return;
    const wait = (pb.waitFraction * 100).toFixed(1);
    let state = 'paused';
    if (pb.isPlaying) state = 'running';
    else if (pb.finished) state = pb.stopReason ?? 'halted';
    else if (!pb.current) state = 'idle';
    hud.textContent = `${pb.instructionsExecuted} instructions · ${pb.elapsedMs.toFixed(3)} ms · wait ${wait}% · ${state}`;
  }

  private paintSummary(): void {
    const el = this.summaryEl;
    if (!el) return;
    let saved = 0;
    let speedup = 1;
    if (this.race) {
      const summary = this.race.summary();
      saved = summary.savedMs;
      speedup = summary.speedup;
    } else if (this.raceLeft && this.raceRight) {
      const seq = this.raceLeft.elapsedMs;
      const opt = this.raceRight.elapsedMs;
      saved = seq - opt;
      speedup = opt > 0 ? seq / opt : 1;
    }
    el.hidden = false;
    el.textContent = `Optimum saved ${saved.toFixed(3)} ms (${speedup.toFixed(2)} x faster)`;
  }

  private paintPunched(lines: string[]): void {
    const pre = this.punchedPre;
    if (!pre) return;
    const text = lines.join('\n');
    if (pre.textContent !== text) pre.textContent = text;
  }

  private step(): void {
    if (this.stage.layout === 'race') {
      const left = this.race?.playback('sequential') ?? this.raceLeft;
      const right = this.race?.playback('optimum') ?? this.raceRight;
      left?.stepInstruction();
      right?.stepInstruction();
    } else {
      this.playback.stepInstruction();
    }
    this.syncPlayButton(false);
    this.renderOnce();
  }

  private togglePlay(): void {
    if (this.stage.layout === 'race') {
      const left = this.race?.playback('sequential') ?? this.raceLeft;
      const playing = left?.isPlaying ?? false;
      if (playing) {
        this.race?.pause();
        this.raceLeft?.pause();
        this.raceRight?.pause();
        this.syncPlayButton(false);
      } else {
        this.race?.play();
        this.raceLeft?.play();
        this.raceRight?.play();
        this.syncPlayButton(true);
      }
      return;
    }
    if (this.playback.isPlaying) {
      this.playback.pause();
      this.syncPlayButton(false);
    } else {
      this.playback.play();
      this.syncPlayButton(true);
    }
  }

  private reset(): void {
    if (this.stage.layout === 'race') {
      this.race?.reset();
      this.raceLeft?.reset();
      this.raceRight?.reset();
      const speed = this.playback.speedMultiplier;
      this.race?.setSpeed(speed);
      this.raceLeft?.setSpeed(speed);
      this.raceRight?.setSpeed(speed);
      this.race?.play();
      this.raceLeft?.play();
      this.raceRight?.play();
      this.syncPlayButton(true);
    } else {
      const was = this.playback.isPlaying;
      this.playback.reset();
      this.playback.setSpeed(this.playback.speedMultiplier);
      if (was) this.playback.play();
      this.syncPlayButton(this.playback.isPlaying);
    }
    this.renderOnce();
  }

  private syncPlayButton(playing: boolean): void {
    if (this.playButton) this.playButton.textContent = playing ? 'Pause' : 'Run';
  }

  private onKey(ev: KeyboardEvent): void {
    const target = ev.target;
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT') return;
    }
    if (ev.code === 'Space') {
      ev.preventDefault();
      this.togglePlay();
    } else if (ev.key === 's' || ev.key === 'S') {
      this.step();
    } else if (ev.key === 'r' || ev.key === 'R') {
      this.reset();
    }
  }

  private layoutScale(): void {
    const { width, height } = this.stage.size;
    let scale: number;
    if (this.demo) {
      scale = fitScale(window.innerWidth, window.innerHeight, width, height);
      const left = (window.innerWidth - width * scale) / 2;
      const top = (window.innerHeight - height * scale) / 2;
      this.stage.el.style.left = `${left}px`;
      this.stage.el.style.top = `${top}px`;
      this.viewport.style.height = '100%';
    } else {
      const avail = this.viewport.clientWidth || window.innerWidth || width;
      scale = avail > 0 ? avail / width : 1;
      this.stage.el.style.left = '0px';
      this.stage.el.style.top = '0px';
      this.viewport.style.height = `${height * scale}px`;
    }
    this.stage.el.style.transform = `scale(${scale})`;
  }
}

function button(label: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.textContent = label;
  node.addEventListener('click', onClick);
  return node;
}
