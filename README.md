# IBM 650 drum

A web emulator of the IBM 650 (announced 1953, first delivered December 1954) whose point is to *show* its memory: a magnetic drum of 2,000 ten-digit words spinning at 12,500 rpm. Every instruction names the address of the next one, so *where* you put code on the drum decides whether the machine computes or waits. This project animates that, with word-time-accurate timing, a SOAP-style optimizing assembler, and a short cinematic demo made for screen recording.

![Demo, mid-run: sequential placement waits 71% of the time](docs/img/demo-wide-12s.png)

![The race: the same square-root routine, sequential vs optimum placement](docs/img/demo-wide-35s.png)

## Run it

```
npm install
npm run dev          # http://localhost:5173/
npm run typecheck && npm test && npm run build
```

Plain TypeScript, Vite and Canvas2D. No UI framework. The emulator core (`src/core`) has no DOM dependency and is unit tested with Vitest.

Interactive mode: Step / Run / Reset (keys `s`, space, `r`), a speed slider (1x is the real machine; the default is 0.05x so you can see it), sample programs, the placement mode (Sequential, Optimum, Worst-case), an editable source box with the assembler's errors, a listing, a card input and punched output, and a **Race** toggle that runs two placements side by side and reports the time saved.

The drum view shows the rotating drum, the read head, instruction cells (teal) and data cells (amber), and the latency wedge (red) while the machine waits for a word to come around. The console view has bi-quinary lamps for the registers. The timeline view scrolls decode / wait / data / execute bars with the percentage of time wasted waiting.

## Demo mode and recording

`/?demo=1` autoplays a 47 second film (`&aspect=square` for 1080x1080): the problem (the manual's own square-root routine placed sequentially waits most of the time), the fix (the same routine with IBM's hand-optimized addresses), a race with figures computed from the actual runs, and an end card. `scripts/record-demo.mjs` steps the film deterministically with Playwright and encodes mp4 with ffmpeg:

```
npx playwright install chromium     # once; ffmpeg must be on PATH
npm run build
npm run record                      # 1920x1080 -> recordings/ibm650-wide.mp4
npm run record:square               # 1080x1080
node scripts/record-demo.mjs --screenshot-only
```

See [docs/DEMO.md](docs/DEMO.md) for flags and the storyboard.

## Fidelity

Opcodes, operand semantics and timings come from the IBM 650 Manual of Operation (Form 22-6060-2); [docs/MACHINE.md](docs/MACHINE.md) lists every rule and every simplification. The test suite checks the model against the manual's own worked example: the square-root routine of Figure 87 runs in 0.327 s sequentially and 0.137 s optimum here, against 0.321 s and 0.152 s measured by IBM (the manual's timings are rounded, and the optimum listing's timing depends on small details of the exact model). Simplifications are listed in MACHINE.md; for example, a card is one text line of up to 8 words, and card read/punch is charged like a no-op for timing.

The assembler ([docs/ASSEMBLER.md](docs/ASSEMBLER.md)) is SOAP-like: symbolic addresses, `ORG`, `DC`, `DS`, and three placement modes. Total simulated times for the bundled programs (sequential / optimum):

| Program | Sequential | Optimum | Speedup |
|---|---|---|---|
| Sum of a table | 539 ms | 325 ms | 1.7x |
| Countdown loop | 197 ms | 93 ms | 2.1x |
| Factorial | 152 ms | 84 ms | 1.8x |
| Fibonacci | 967 ms | 557 ms | 1.7x |

`samples/historical/` holds programs re-keyed from the manual (see its README for provenance and licensing).

## History and lore

- [docs/HISTORY.md](docs/HISTORY.md): the 650, the drum, and optimum programming in brief.
- [docs/LORE.md](docs/LORE.md): sourced anecdotes (Knuth, Poley and SOAP, blinkenlights), every claim linked.

This project was inspired by Bashe, Johnson, Palmer and Pugh, *IBM's Early Computers: A Technical History* (MIT Press).

## CI and Pages

[ci/ci.yml.example](ci/ci.yml.example) is the GitHub Actions workflow (install, typecheck, test, build). It is not under `.github/workflows/` because the token used to push this branch cannot write workflow files; copy it into place with a token that has the `workflow` scope. The Vite `base` is `./`, so `dist/` can be served from any subpath (for example a `gh-pages` branch).
