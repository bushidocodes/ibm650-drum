import './styles.css';
import { assemble, loadIntoMachine } from './core/assembler';
import type { Machine } from './core/machine';
import { App } from './ui/app';
import { bindAssembler, type AssemblyResult as PlaybackAssembly } from './ui/playback';

/**
 * Playback's listing lines call the source column `text`. The assembler
 * calls it `source`. Adapt once so every Playback shares the real assembler.
 */
bindAssembler({
  assemble(source, mode) {
    const result = assemble(source, mode);
    return {
      words: result.words,
      symbols: result.symbols,
      startAddress: result.startAddress,
      errors: result.errors,
      instructionAddresses: result.instructionAddresses,
      listing: result.listing.map((line) => ({
        address: line.address,
        word: line.word,
        line: line.line,
        text: line.source,
        kind: line.kind,
      })),
    };
  },
  loadIntoMachine(machine: Machine, result: PlaybackAssembly) {
    loadIntoMachine(machine, {
      words: result.words,
      symbols: result.symbols,
      startAddress: result.startAddress,
      errors: result.errors,
      instructionAddresses: result.instructionAddresses,
      listing: result.listing.map((line) => ({
        address: line.address,
        word: line.word,
        line: line.line,
        source: line.text,
        kind: line.kind,
      })),
    });
  },
});

const root = document.querySelector('#app');
if (!(root instanceof HTMLElement)) {
  throw new Error('Missing #app');
}

const app = new App(root, new URLSearchParams(window.location.search));

if (!app.demo) {
  let last = performance.now();
  const loop = (now: number) => {
    app.advance(now - last, now);
    last = now;
    requestAnimationFrame(loop);
  };
  requestAnimationFrame((now) => {
    last = now;
    requestAnimationFrame(loop);
  });
}
