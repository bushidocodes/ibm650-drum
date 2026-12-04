/**
 * IBM 650 bi-quinary lamp mapping (Manual of Operation, p.10).
 * Each decimal digit lights one of the bi pair (0 or 5) and one quinary lamp.
 * Digit d lights bi = (d >= 5 ? '5' : '0') and quinary position d % 5.
 */

export interface BiQuinary {
  /** Lit lamp of the pair labelled 0 and 5. */
  bi: '0' | '5';
  /** Lit lamp of the row labelled 0 1 2 3 4. */
  quinary: 0 | 1 | 2 | 3 | 4;
}

export function biQuinary(d: number): BiQuinary {
  if (!Number.isInteger(d) || d < 0 || d > 9) {
    throw new Error(`bi-quinary digit out of range: ${d}`);
  }
  return {
    bi: d >= 5 ? '5' : '0',
    quinary: (d % 5) as 0 | 1 | 2 | 3 | 4,
  };
}
