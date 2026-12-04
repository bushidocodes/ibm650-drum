/**
 * Record the cinematic demo.
 *
 * Frames mode (default) opens `/?demo=1&capture=1&aspect=...`, waits for
 * `window.__demo.ready`, then screenshots and calls `__demo.advance(1000/fps)`
 * until `__demo.done()`. Virtual time drives every view, so a slow headless
 * browser still produces an even 30 fps film.
 *
 * Screencast mode omits `capture=1` and records the real-time RAF playback
 * with Playwright's video, then remuxes to H.264.
 *
 * The director (src/demo/director.ts) owns `window.__demo`:
 *   { ready: boolean, durationMs: number,
 *     advance(dtMs: number): void, done(): boolean, timeMs(): number }
 *
 * Requires ffmpeg on PATH and `npx playwright install chromium`.
 * If `--url` is omitted, `dist/` must exist and this script starts
 * `npx vite preview --port 4173 --strictPort`, then kills it.
 */

import { spawn } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const VIEWPORTS = {
  wide: { width: 1920, height: 1080 },
  square: { width: 1080, height: 1080 },
};

const SHOT_TIMES_MS = [3_000, 12_000, 35_000];

function parseArgs(argv) {
  const args = {
    aspect: 'wide',
    mode: 'frames',
    fps: 30,
    out: './recordings',
    url: '',
    name: '',
    webm: false,
    screenshotOnly: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    const take = (key) => {
      const eq = token.indexOf('=');
      if (eq !== -1) return token.slice(eq + 1);
      i += 1;
      return argv[i];
    };
    if (token === '--webm') args.webm = true;
    else if (token === '--screenshot-only') args.screenshotOnly = true;
    else if (token.startsWith('--aspect')) args.aspect = take('aspect');
    else if (token.startsWith('--mode')) args.mode = take('mode');
    else if (token.startsWith('--fps')) args.fps = Number(take('fps'));
    else if (token.startsWith('--out')) args.out = take('out');
    else if (token.startsWith('--url')) args.url = take('url');
    else if (token.startsWith('--name')) args.name = take('name');
    else if (token === '--help' || token === '-h') {
      console.log(
        'node scripts/record-demo.mjs [--aspect=wide|square] [--mode=frames|screencast] [--fps=30] [--out=./recordings] [--url=] [--name=] [--webm] [--screenshot-only]',
      );
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  if (!VIEWPORTS[args.aspect]) throw new Error(`--aspect must be wide or square, got ${args.aspect}`);
  if (args.mode !== 'frames' && args.mode !== 'screencast') {
    throw new Error(`--mode must be frames or screencast, got ${args.mode}`);
  }
  if (!Number.isFinite(args.fps) || args.fps <= 0) throw new Error('--fps must be a positive number');
  return args;
}

function demoUrl(base, { aspect, capture }) {
  const url = new URL(base);
  url.searchParams.set('demo', '1');
  url.searchParams.set('aspect', aspect);
  if (capture) url.searchParams.set('capture', '1');
  else url.searchParams.delete('capture');
  return url.toString();
}

async function waitForPreview(url, child) {
  const deadline = Date.now() + 30_000;
  let last = 'no response';
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`vite preview exited early (code ${child.exitCode})`);
    }
    try {
      const res = await fetch(url, { redirect: 'manual' });
      if (res.status < 500) return;
      last = `HTTP ${res.status}`;
    } catch (err) {
      last = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url} (${last})`);
}

function startPreview() {
  const child = spawn('npx', ['vite', 'preview', '--port', '4173', '--strictPort'], {
    stdio: 'inherit',
  });
  return child;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn('ffmpeg', args, { stdio: 'inherit' });
    child.on('error', (err) => {
      if (err && err.code === 'ENOENT') {
        reject(new Error('ffmpeg was not found on PATH'));
      } else {
        reject(err);
      }
    });
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
  });
}

async function shotFrame(page, file) {
  await page.screenshot({ path: file, type: 'png' });
}

async function advance(page, dtMs) {
  await page.evaluate((dt) => {
    window.__demo.advance(dt);
  }, dtMs);
}

async function readDemo(page) {
  return page.evaluate(() => ({
    done: window.__demo.done(),
    timeMs: window.__demo.timeMs(),
    durationMs: window.__demo.durationMs,
  }));
}

/**
 * Screenshot, then step, and keep the frame on which `done()` becomes true.
 * Stepping uses a fixed dt so frame n is demo time n * 1000/fps.
 */
async function recordFrames(page, { frameDir, fps }) {
  const dt = 1000 / fps;
  let index = 0;
  for (;;) {
    const name = `${String(index).padStart(6, '0')}.png`;
    await shotFrame(page, path.join(frameDir, name));
    const state = await readDemo(page);
    if (state.done) {
      return { frames: index + 1, durationMs: state.durationMs, timeMs: state.timeMs };
    }
    await advance(page, dt);
    index += 1;
    if (index > fps * 180) throw new Error('Demo did not finish within 180 s of virtual time');
  }
}

async function recordScreenshots(page, { outDir, stem, fps }) {
  const dt = 1000 / fps;
  const targets = [...SHOT_TIMES_MS];
  let guard = 0;
  while (targets.length > 0) {
    const state = await readDemo(page);
    if (state.timeMs + 1e-3 >= targets[0]) {
      const sec = Math.round(targets[0] / 1000);
      const file = path.join(outDir, `${stem}-${sec}s.png`);
      await shotFrame(page, file);
      console.log(file);
      targets.shift();
      continue;
    }
    if (state.done) throw new Error(`Demo ended at ${state.timeMs} ms before screenshot ${targets[0]}`);
    await advance(page, dt);
    guard += 1;
    if (guard > fps * 180) throw new Error('Ran out of steps before the screenshot times');
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const viewport = VIEWPORTS[args.aspect];
  const stem = args.name || `ibm650-${args.aspect}`;
  const outDir = path.resolve(args.out);
  await mkdir(outDir, { recursive: true });

  let preview = null;
  let browser = null;
  let frameDir = null;
  try {
    let base = args.url;
    if (!base) {
      const distIndex = path.resolve('dist/index.html');
      try {
        await access(distIndex);
      } catch {
        throw new Error('dist/index.html is missing. Run `npm run build`, or pass --url to an existing server.');
      }
      preview = startPreview();
      base = 'http://127.0.0.1:4173/';
      await waitForPreview(base, preview);
    }

    const capture = args.mode === 'frames' || args.screenshotOnly;
    const target = demoUrl(base, { aspect: args.aspect, capture });
    browser = await chromium.launch({ headless: true });

    if (args.mode === 'screencast' && !args.screenshotOnly) {
      const videoDir = await mkdtemp(path.join(tmpdir(), 'ibm650-video-'));
      const context = await browser.newContext({
        viewport,
        deviceScaleFactor: 1,
        recordVideo: { dir: videoDir, size: viewport },
      });
      const page = await context.newPage();
      await page.goto(target, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__demo && window.__demo.ready === true, null, {
        timeout: 30_000,
      });
      await page.waitForFunction(() => window.__demo.done() === true, null, {
        timeout: 180_000,
      });
      const video = page.video();
      await context.close();
      const webmSrc = video ? await video.path() : '';
      if (!webmSrc) throw new Error('Playwright did not write a video');
      const mp4 = path.join(outDir, `${stem}.mp4`);
      await runFfmpeg([
        '-y',
        '-i',
        webmSrc,
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '18',
        '-movflags',
        '+faststart',
        mp4,
      ]);
      console.log(mp4);
      if (args.webm) {
        const webmOut = path.join(outDir, `${stem}.webm`);
        await copyFile(webmSrc, webmOut);
        console.log(webmOut);
      }
      await rm(videoDir, { recursive: true, force: true });
      return;
    }

    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await page.goto(target, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__demo && window.__demo.ready === true, null, {
      timeout: 30_000,
    });

    if (args.screenshotOnly) {
      await recordScreenshots(page, { outDir, stem, fps: args.fps });
      await context.close();
      return;
    }

    frameDir = await mkdtemp(path.join(tmpdir(), 'ibm650-frames-'));
    const { frames } = await recordFrames(page, { frameDir, fps: args.fps });
    await context.close();

    const mp4 = path.join(outDir, `${stem}.mp4`);
    const pattern = path.join(frameDir, '%06d.png');
    await runFfmpeg([
      '-y',
      '-framerate',
      String(args.fps),
      '-i',
      pattern,
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      '18',
      '-movflags',
      '+faststart',
      mp4,
    ]);
    console.log(mp4);
    console.log(`${frames} frames`);

    if (args.webm) {
      const webm = path.join(outDir, `${stem}.webm`);
      await runFfmpeg([
        '-y',
        '-framerate',
        String(args.fps),
        '-i',
        pattern,
        '-c:v',
        'libvpx-vp9',
        '-b:v',
        '0',
        '-crf',
        '32',
        webm,
      ]);
      console.log(webm);
    }
  } finally {
    if (frameDir) await rm(frameDir, { recursive: true, force: true }).catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (preview && preview.exitCode === null) {
      preview.kill('SIGTERM');
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (preview.exitCode === null) preview.kill('SIGKILL');
          resolve();
        }, 2_000);
        preview.on('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
