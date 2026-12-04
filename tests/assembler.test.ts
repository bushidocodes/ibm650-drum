import * as fs from 'fs';
import { describe, expect, it } from 'vitest';
import { assemble, loadIntoMachine } from '../src/core/assembler';
import { Machine } from '../src/core/machine';
import { dOf, iOf, opOf } from '../src/core/word';

function mag(result: ReturnType<typeof assemble>, addr: number): number {
  return result.words.get(addr)?.mag ?? -1;
}

describe('assembler', () => {
  it('packs sequential code from ORG and fills a blank I with the next instruction', () => {
    const src = `
ORG 0010
START RAL TEN
      AUP ONE
      STL SUM
      HLT
TEN   DC +0000000010
ONE   DC +0000000001
SUM   DC +0000000000
END START
`;
    const r = assemble(src, 'sequential');
    expect(r.errors).toEqual([]);
    expect(r.symbols.get('START')).toBe(10);
    expect(r.symbols.get('TEN')).toBe(14);
    expect(r.symbols.get('SUM')).toBe(16);
    expect(r.startAddress).toBe(10);
    expect(r.instructionAddresses).toEqual([10, 11, 12, 13]);
    const ral = r.words.get(10)!;
    expect(opOf(ral)).toBe(65);
    expect(dOf(ral)).toBe(14);
    expect(iOf(ral)).toBe(11);
    expect(iOf(r.words.get(13)!)).toBe(0);
    expect(mag(r, 14)).toBe(10);
    const hlt = r.listing.find((l) => l.address === 13);
    expect(hlt?.kind).toBe('instr');
    expect(r.listing.filter((l) => l.kind === 'data')).toHaveLength(3);
  });

  it('honours absolute locations, DC, DS and symbol+n', () => {
    const src = `
0100 RAU CONST
     STL 0102
     HLT
CONST DC +0000000007
BUF   DS 3
      DC +4
END 0100
`;
    const r = assemble(src, 'sequential');
    expect(r.errors).toEqual([]);
    expect(r.symbols.get('CONST')).toBe(103);
    expect(r.symbols.get('BUF')).toBe(104);
    expect(mag(r, 104)).toBe(0);
    expect(mag(r, 105)).toBe(0);
    expect(mag(r, 106)).toBe(0);
    expect(mag(r, 107)).toBe(4);
    expect(dOf(r.words.get(100)!)).toBe(103);
    expect(iOf(r.words.get(100)!)).toBe(101);
    expect(r.startAddress).toBe(100);

    expect(assemble(src, 'optimum').errors).toEqual([]);
    expect(assemble(src, 'worst').errors).toEqual([]);
  });

  it('places a symbol+n operand in sequential order', () => {
    const src = `
ORG 0020
TAB DC +1
    DC +9
    RAL TAB+1
    HLT
`;
    const r = assemble(src, 'sequential');
    expect(r.errors).toEqual([]);
    expect(r.symbols.get('TAB')).toBe(20);
    expect(dOf(r.words.get(22)!)).toBe(21);
    expect(mag(r, 21)).toBe(9);
  });

  it('accepts a blank data address and special addresses 8001-8003', () => {
    const src = `
  RAL -
  AUP 8003
  HLT 0000 0000
`;
    const r = assemble(src, 'sequential');
    expect(r.errors).toEqual([]);
    expect(dOf(r.words.get(0)!)).toBe(0);
    expect(dOf(r.words.get(1)!)).toBe(8003);
    expect(iOf(r.words.get(2)!)).toBe(0);
  });

  it('reports undefined symbols, duplicate labels, bad opcodes, range and collisions', () => {
    const bad = assemble('  RAL NOWHERE\n  HLT\n', 'sequential');
    expect(bad.errors.some((e) => e.line === 1 && /undefined symbol/.test(e.message))).toBe(true);

    const dup = assemble('LAB HLT\nLAB NOP\n', 'sequential');
    expect(dup.errors.some((e) => /duplicate label 'LAB'/.test(e.message))).toBe(true);

    const op = assemble('  FOO 0001\n', 'sequential');
    expect(op.errors.some((e) => /bad opcode 'FOO'/.test(e.message))).toBe(true);

    const range = assemble('2000 HLT\n0001 RAL 2500\nEND 9000\n', 'sequential');
    expect(range.errors.some((e) => /out of range/.test(e.message))).toBe(true);
    expect(range.errors.some((e) => e.message.includes('2500'))).toBe(true);
    expect(range.errors.some((e) => e.message.includes('9000'))).toBe(true);

    const clash = assemble('0005 HLT 0000 0005\n0005 NOP\n', 'optimum');
    expect(clash.errors.some((e) => /location collision/.test(e.message))).toBe(true);

    expect(() => assemble('  NOTANOP\n', 'worst')).not.toThrow();
  });

  it('keeps absolute historical decks identical in every mode', () => {
    const files = (fs.readdirSync('samples/historical') as string[]).filter((f) => f.endsWith('.asm'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const src = fs.readFileSync(`samples/historical/${file}`, 'utf8') as string;
      const seq = assemble(src, 'sequential');
      const opt = assemble(src, 'optimum');
      const worst = assemble(src, 'worst');
      expect(seq.errors, file).toEqual([]);
      expect(opt.errors, file).toEqual([]);
      expect(worst.errors, file).toEqual([]);
      const dump = (r: typeof seq) =>
        [...r.words.entries()].sort((a, b) => a[0] - b[0]).map(([a, w]) => [a, w.neg, w.mag]);
      expect(dump(opt), file).toEqual(dump(seq));
      expect(dump(worst), file).toEqual(dump(seq));
      expect(opt.startAddress).toBe(seq.startAddress);
      expect(opt.instructionAddresses).toEqual(seq.instructionAddresses);
    }
  });

  it('gives a RAL/AUP/STU chain zero fetch wait after the first instruction', () => {
    const src = `
  RAL A
  AUP B
  STU C
  HLT
A DC +0000000001
B DC +0000000002
C DC +0000000000
`;
    const r = assemble(src, 'optimum');
    expect(r.errors).toEqual([]);
    const m = new Machine();
    loadIntoMachine(m, r);
    m.run(20);
    expect(m.halted).toBe(true);
    expect(m.stopReason).toBe('halt');
    // RAL leaves A in the lower half; AUP adds B into the upper half.
    expect(m.lower).toBe(1);
    expect(m.upper).toBe(2);
    const trace = m.trace;
    expect(trace.length).toBe(4);
    for (let i = 0; i < trace.length - 1; i++) {
      expect(trace[i]!.nextWait, `fetch wait after ${trace[i]!.opName}`).toBe(0);
      expect(trace[i]!.dataWait, `data wait on ${trace[i]!.opName}`).toBe(0);
    }
    expect(r.instructionAddresses[0]).toBe(0);
    expect(r.symbols.get('A')).toBe(3);
  });

  it('puts worst-case instructions one position before the zero-wait slot', () => {
    const src = `
  RAL A
  HLT
A DC +0000000001
`;
    const opt = assemble(src, 'optimum');
    const worst = assemble(src, 'worst');
    expect(opt.errors).toEqual([]);
    expect(worst.errors).toEqual([]);
    expect(opt.instructionAddresses[0]).toBe(worst.instructionAddresses[0]);
    expect(opt.instructionAddresses[1]).not.toBe(worst.instructionAddresses[1]);
    const mo = new Machine();
    loadIntoMachine(mo, opt);
    mo.run(10);
    const mw = new Machine();
    loadIntoMachine(mw, worst);
    mw.run(10);
    expect(mo.wordTime).toBeLessThan(mw.wordTime);
    expect(mo.lower).toBe(mw.lower);
  });
});
