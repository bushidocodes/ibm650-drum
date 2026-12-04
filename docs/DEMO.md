# Demo mode and recording

A ~47 second film of the IBM 650 drum: the manual's sequential square root, the same routine in optimum locations, then both of them on one clock. It is built to be screen-recorded. Nobody has to click.

## Preview

```bash
npm run dev
```

Open one of:

- `http://127.0.0.1:5173/?demo=1` — 1920×1080 stage, real-time playback.
- `http://127.0.0.1:5173/?demo=1&aspect=square` — 1080×1080 stage.
- `http://127.0.0.1:5173/?demo=1&capture=1` — stepped by the recorder (see below). Do not use this in a normal browser unless you are driving `window.__demo.advance`.

`npm run dev` is Vite's default port. The recorder, when it starts its own server, uses `vite preview` on port 4173 after `npm run build`.

## What plays

The storyboard lives in `src/demo/schedule.ts` as data. `src/demo/captions.ts` maps a caption window to opacity with a 250 ms fade in and a 250 ms fade out. Virtual time is the only clock the views see (`render(state, nowMs)`).

| Time | Scene | What you should see |
|---|---|---|
| 0–5 s | Title | Stage fades up from black. Sequential square root (`samples/historical/manual-sqrt-sequential.asm`) is loaded and paused. The drum spins up to 0.004× (250× slower than the real 12,500 rpm). Callout: **IBM 650** / "a 1954 computer whose memory was a spinning drum". Caption about 2,000 words. |
| 5–17 s | The problem | Sequential program runs at 0.028×. Three captions: the next-instruction address, the word that has just gone past the head, then the full-turn wait. Latency wedge and timeline wait bars glow red-orange. Callout is the live wasted-time percentage. |
| 17–29 s | The fix | Reset onto `samples/historical/manual-sqrt-optimum.asm` at about the same speed. Captions: place the instruction where the drum will be, SOAP (Stan Poley, Watson Lab, 1955) picked the addresses, instructions scatter. Timeline is mostly teal. Wasted-time callout drops. |
| 29–41 s | The race | Race layout, sequential on the left, optimum on the right, one simulated clock at 0.036× so the slower run halts near 38 s if it costs about 0.33 s of machine time. **DONE** on the optimum column when that column halts. When the sequential column halts, a result callout shows `X.XX s vs Y.YY s` and the ratio, both computed from the run. Caption cites the manual's own .321 s vs .152 s (Manual of Operation, Fig. 87). |
| 41–47 s | End card | Stage dims. "IBM 650 · optimum programming", the Knuth sentence below, its attribution, and `bushidocodes/ibm650-drum`. |

The Knuth line is the full sentence from `docs/LORE.md` and must stay exact:

> Reading Poley's code was like listening to a symphony; I wanted to be able to compose programs like that.

Attribution on the card: "Donald Knuth, The IBM 650: An Appreciation from the Field, 1986".

The ratio on the race card is never a constant in the schedule. The result callout is `fromMachine: 'raceTimes'`.

## Director contract

`src/demo/director.ts` (not part of the schedule module; the app lead wires it) exports:

```ts
export function startDemo(app, params: URLSearchParams): void
```

`app` is the shell from `src/ui/app.ts`: `app.stage`, `app.playback`, `app.race`, `app.advance(dtMs)`, `app.renderOnce()`. The stage exposes `showCaption` / `hideCaption` / `showCallout` and layouts `single` and `race`.

`startDemo` builds the timeline from `sceneAt`, `captionAt`, `speedAt`, and `calloutsAt` in `src/demo/schedule.ts`.

Real-time (`?demo=1` without `capture`):

- Drive the film with `requestAnimationFrame`.
- Each frame, `app.advance(dt)` using wall-clock dt scaled by `speedAt(timeMs)`, switch `stage` layout when the scene changes, load the scene's program on entry, and pass the same virtual `nowMs` into every `render`.
- Set `window.__demo` to the object below. `advance` may be a no-op. `done()` becomes true at `DEMO_DURATION_MS`.

Capture (`?demo=1&capture=1`):

- Do **not** start a RAF loop. The page paints only when the recorder asks it to.
- Expose the same `window.__demo`. `advance(dtMs)` moves virtual time by exactly `dtMs` and calls `app.advance` plus `render(..., timeMs)` so glow and fades follow the film clock, not the wall clock.
- `ready` flips true after the first scene is loaded and the first frame has been drawn.

```ts
window.__demo = {
  ready: true,
  durationMs: number,          // DEMO_DURATION_MS from the schedule
  advance(dtMs: number): void, // capture mode steps; real-time may ignore
  done(): boolean,
  timeMs(): number,
};
```

Caption type is system sans, semibold, soft shadow, in the stage caption lane (`CAPTION_FONT_STACK` in `src/demo/captions.ts`). Two lines maximum at 1080 px wide. Amber and teal lamp language stays in the views; the schedule only names the scenes.

Speed keyframes interpolate in log space (`speedAt`). A ramp from 0.004× to 0.028× passes through √(0.004×0.028), not the arithmetic mean.

Scene entry:

- `title` — single layout, sequential source, paused, fade up from black, title callout.
- `problem` — same load, playing. Wait-percent callout from the playback's wait total.
- `fix` — reset, load the optimum source, playing.
- `race` — race layout. Left column sequential file, right column optimum file. Show `DONE` on the right only after that column has halted. Show the result callout only after **both** have halted, using each column's simulated seconds (`totalWt * 0.096 / 1000`) and `sequential / optimum` for the ratio. Format seconds with two digits after the decimal and the ratio with one (the manual's pair is often near 2.4× on this emulator; print whatever the run measured).
- `end` — dim, paused, centered end-card lines from the callout. Do not reword the quote.

## Record

Requirements:

- `ffmpeg` on `PATH` (libx264; libvpx-vp9 only if you pass `--webm`).
- Chromium for Playwright: `npx playwright install chromium`.
- A built site, unless you pass `--url`. `playwright` is a devDependency; install it with the rest of the repo's packages (`npm install`) before recording. This doc does not run that install.

```bash
npm run build
npm run record
```

`npm run record` is `node scripts/record-demo.mjs` (wide, frames, 30 fps, `./recordings/ibm650-wide.mp4`).

`npm run record:square` is the same script with `--aspect=square` (`1080×1080`, `ibm650-square.mp4`).

### Flags

| Flag | Default | Meaning |
|---|---|---|
| `--aspect=wide\|square` | `wide` | Viewport 1920×1080 or 1080×1080. `deviceScaleFactor` is 1. |
| `--mode=frames\|screencast` | `frames` | `frames` steps `__demo.advance`. `screencast` records real-time video. |
| `--fps=30` | `30` | Frame step `1000/fps` ms, and the ffmpeg input frame rate. |
| `--out=<dir>` | `./recordings` | Where the mp4 (and pngs, webm) are written. |
| `--url=<origin>` | none | Existing server, e.g. `http://127.0.0.1:5173/`. If omitted, the script checks that `dist/index.html` exists, spawns `npx vite preview --port 4173 --strictPort`, and kills that process when it finishes. |
| `--name=<stem>` | `ibm650-<aspect>` | File stem. |
| `--webm` | off | Also write a VP9 webm next to the mp4. |
| `--screenshot-only` | off | Step in capture mode and save three PNGs, at 3 s, 12 s, and 35 s of demo time: `<stem>-3s.png`, `<stem>-12s.png`, `<stem>-35s.png`. No encode. |

Frames mode opens `?demo=1&capture=1&aspect=...`, waits until `window.__demo.ready`, then loops: PNG into a temp directory, `advance(1000/fps)`, stop once `done()` is true **including** that last frame. ffmpeg encodes H.264, `yuv420p`, CRF 18, `+faststart`. The temp frames are deleted. Paths are printed on stdout.

Screencast mode opens `?demo=1&aspect=...` (no `capture`), records with Playwright `recordVideo` at the viewport size, waits until `window.__demo.done()`, and converts that webm to the same H.264 mp4. `--webm` copies the Playwright webm out.

```bash
node scripts/record-demo.mjs --aspect=square --screenshot-only --out=./recordings
node scripts/record-demo.mjs --mode=screencast --url=http://127.0.0.1:5173/ --name=rehearsal
node scripts/record-demo.mjs --webm --fps=30
```

## Tests

```bash
npx vitest run tests/schedule.test.ts
npm run typecheck
```

The schedule tests check that scenes meet, that they do not overlap or leave a gap, that the film is between 40 and 60 seconds, that every caption has text, that captions do not overlap, and that `speedAt` uses the geometric midpoint of a ramp. `scripts/record-demo.mjs` is plain JavaScript and is not part of `tsc`.
