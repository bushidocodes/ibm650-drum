import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assemble, loadIntoMachine } from '../src/core/assembler';
import { Machine } from '../src/core/machine';
import { formatWord } from '../src/core/word';

const read = (f: string) => readFileSync(new URL(`../samples/historical/${f}`, import.meta.url), 'utf8');
const WT_MS = 0.096;

function run(src: string, cards: string[] = []) {
  const res = assemble(src, 'sequential');
  expect(res.errors).toEqual([]);
  const m = new Machine();
  loadIntoMachine(m, res);
  m.cardInput = [...cards];
  m.run(100000);
  return { m, res };
}

describe('IBM manual Figure 87, square root', () => {
  const seq = run(read('manual-sqrt-sequential.asm'));
  const opt = run(read('manual-sqrt-optimum.asm'));

  it('both versions compute sqrt(0.5) to 8+ digits', () => {
    const s = seq.m.peek(202);
    const o = opt.m.peek(144);
    expect(s.mag / 1e10).toBeCloseTo(Math.SQRT1_2, 8);
    expect(o.mag / 1e10).toBeCloseTo(Math.SQRT1_2, 8);
  });

  it('absolute locations are respected in every assembler mode', () => {
    for (const mode of ['sequential', 'optimum', 'worst'] as const) {
      const r = assemble(read('manual-sqrt-optimum.asm'), mode);
      expect(r.errors).toEqual([]);
      expect(r.startAddress).toBe(139);
      expect(r.words.has(148)).toBe(true);
    }
  });

  it('timing is close to the manual (.321 s sequential, .152 s optimum)', () => {
    const seqMs = seq.m.wordTime * WT_MS;
    const optMs = opt.m.wordTime * WT_MS;
    // eslint-disable-next-line no-console
    console.log(`sqrt: sequential ${(seqMs / 1000).toFixed(3)} s, optimum ${(optMs / 1000).toFixed(3)} s, ratio ${(seqMs / optMs).toFixed(2)} (manual: .321 / .152 = 2.1)`);
    expect(seqMs / 1000).toBeGreaterThan(0.28);
    expect(seqMs / 1000).toBeLessThan(0.36);
    expect(optMs / 1000).toBeGreaterThan(0.1);
    expect(optMs / 1000).toBeLessThan(0.18);
    expect(seqMs / optMs).toBeGreaterThan(1.9);
    expect(seqMs / optMs).toBeLessThan(2.8);
  });
});

describe('IBM manual Figure 36, (A+B) x C / D', () => {
  it('reads one card and punches A B C D T', () => {
    const { m } = run(read('manual-abc-over-d.asm'), ['0000000003 0000000004 0000000005 0000000007']);
    expect(m.punched[0].split(' ').slice(0, 5)).toEqual(
      ['3', '4', '5', '7', '5'].map((n) => formatWord({ neg: false, mag: Number(n) })),
    );
    expect(m.stopReason).toBe('no cards');
  });
});
