/**
 * Programs re-keyed from the 1955 IBM 650 Manual of Operation.
 * The strings are the files in `samples/historical/`. They use the same
 * `{ id, title, description, source }` shape as `src/core/samples.ts`.
 *
 * `manual-sqrt` is the Figure 87 pair: one catalog entry whose race compares
 * the two listings (absolute addresses), not the assembler's placement modes.
 */
/// <reference types="vite/client" />

import type { Sample } from '../core/samples';
import sequential from '../../samples/historical/manual-sqrt-sequential.asm?raw';
import optimum from '../../samples/historical/manual-sqrt-optimum.asm?raw';
import abcOverD from '../../samples/historical/manual-abc-over-d.asm?raw';

export const historicalSamples: Sample[] = [
  {
    id: 'manual-sqrt-sequential',
    title: 'Manual square root (sequential)',
    description:
      'IBM 650 Manual of Operation, 1955, Figure 87. Absolute addresses in the sequential placement (about 0.32 s).',
    source: sequential,
  },
  {
    id: 'manual-sqrt-optimum',
    title: 'Manual square root (optimum)',
    description:
      'Figure 87 with the hand-optimized drum addresses (about 0.15 s).',
    source: optimum,
  },
  {
    id: 'manual-abc-over-d',
    title: '(A+B)×C/D from a card',
    description:
      'IBM 650 Manual of Operation, Figure 36. Reads one card and punches A, B, C, D and the quotient.',
    source: abcOverD,
  },
  {
    id: 'manual-sqrt',
    title: 'Manual square root, sequential vs optimum',
    description:
      'IBM Manual of Operation 1955, Figure 87: the same routine placed sequentially vs hand-optimized',
    source: sequential,
  },
];

/** Sources a race should run as two files instead of two assembler modes. */
export const historicalRaces: Record<string, { sequential: string; optimum: string }> = {
  'manual-sqrt': { sequential, optimum },
};

export function historicalRaceFor(id: string): { sequential: string; optimum: string } | null {
  return historicalRaces[id] ?? null;
}
