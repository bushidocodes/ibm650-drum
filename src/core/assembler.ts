/**
 * SOAP-style assembler for the 650 drum.
 *
 * Source syntax
 * -------------
 * `*` in column 1, or anything from `;` to the end of the line, is a comment.
 * Blank lines are ignored. A trailing `;SUM=n` on an MPY, DIV or DVR line is
 * the digit sum (Sm or Sq) the placer should assume. See SIMPLIFICATIONS.
 *
 * A statement is `[location] [label] OP D I`, fields separated by whitespace.
 * - Four digits in the first field are an absolute drum location (SOAP's
 *   location column): `0139 RAL 0142 0148`.
 * - A token that starts in column 1 and is not itself a mnemonic is a label.
 *   An indented line has no label. Both may appear: `0139 START RAL HALF NEXT`.
 * - OP is a SOAP II mnemonic (NOP HLT AUP SUP ALO SLO AML SML RAU RSU RAL RSL
 *   RAM RSM LDD STD STL STU SDA SIA MPY DIV DVR SRT SRD SLT SCT NZU NZE BMI
 *   BOV BD1..BD9 BD10/BDO RD1 WR1) or a pseudo-op:
 *     ORG n          set the location counter
 *     DC <value>     one data word: +0000000005, 5, -12, or a trailing sign
 *     DS n           reserve n zero words
 *     END [label]    program start; default is the first instruction
 * - D and I are a decimal address (up to 4 digits; 8000–8003 allowed), a
 *   symbol, `symbol+n` / `symbol-n`, or `-` for a blank data address (0000).
 *   A missing I means "the next instruction in source order". On a branch, D
 *   is the target and I is the fall-through.
 *
 * Modes
 * -----
 * - sequential: every word without an absolute location is packed in source
 *   order from the current ORG (default 0000).
 * - optimum: absolute locations, and DC/DS that follow an ORG with no
 *   instruction in between, stay put. Other instructions are placed by the
 *   optimizer. The first free instruction gets the lowest free address at or
 *   after the current ORG. Each later free instruction is placed at the
 *   lowest free address whose drum position equals the earliest word time at
 *   which it could be read after the previous instruction (timing.ts). A
 *   floating DC/DS block is placed the first time one of its symbols is used
 *   as a data address D of an instruction at n: lowest free run whose first
 *   word sits on position (n + dMin) mod 50.
 * - worst: the same walk, but one drum position earlier, so each of those
 *   fetches waits almost a full revolution (Knuth's SHOAP, in miniature).
 *
 * SIMPLIFICATIONS
 * - `;SUM=` defaults to 30 when the comment is omitted. The real multiplier
 *   or quotient digit sum is not known at assemble time.
 * - Blank I is the next instruction in source order, not a full control-flow
 *   successor. The optimizer aims at that fall-through and ignores the taken
 *   branch.
 * - A multi-word DC/DS block is contiguous. Only its first word is put on the
 *   optimal position; `symbol+n` does not shift the block.
 * - Floating data that is never used as a D operand is packed at the lowest
 *   free addresses after everything else has been placed.
 * - `assemble` never throws. Problems come back in `errors` with line numbers.
 */

import {
  WORDS_PER_BAND,
  dMin,
  describeTiming,
  iMinAfterData,
  isImmediateAddress,
  shiftLimits,
  waitUntilPosition,
} from './timing';
import { makeInstr, word, type Word } from './word';
import type { Machine } from './machine';

const DRUM_WORDS = 2000;
/** Assumed Sm/Sq when a multiply or divide line has no `;SUM=` hint. */
export const DEFAULT_DIGIT_SUM = 30;

const MNEMONICS: Record<string, number> = {
  NOP: 0,
  HLT: 1,
  AUP: 10,
  SUP: 11,
  DIV: 14,
  ALO: 15,
  SLO: 16,
  AML: 17,
  SML: 18,
  MPY: 19,
  STL: 20,
  STU: 21,
  SDA: 22,
  SIA: 23,
  STD: 24,
  SRT: 30,
  SRD: 31,
  SLT: 35,
  SCT: 36,
  NZU: 44,
  NZE: 45,
  BMI: 46,
  BOV: 47,
  RAU: 60,
  RSU: 61,
  DVR: 64,
  RAL: 65,
  RSL: 66,
  RAM: 67,
  RSM: 68,
  LDD: 69,
  RD1: 70,
  WR1: 71,
  BD10: 90,
  BDO: 90,
  BD1: 91,
  BD2: 92,
  BD3: 93,
  BD4: 94,
  BD5: 95,
  BD6: 96,
  BD7: 97,
  BD8: 98,
  BD9: 99,
};

const DATA_OPS = new Set([
  10, 11, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 60, 61, 64, 65, 66, 67, 68, 69,
]);
const SHIFT_OPS = new Set([30, 31, 35, 36]);
const PSEUDO = new Set(['ORG', 'DC', 'DS', 'END']);

export interface ListingLine {
  address: number;
  word: Word;
  /** 1-based source line number. */
  line: number;
  source: string;
  kind: 'instr' | 'data';
}

export interface AssemblyError {
  line: number;
  message: string;
}

export interface AssemblyResult {
  words: Map<number, Word>;
  symbols: Map<string, number>;
  listing: ListingLine[];
  startAddress: number;
  errors: AssemblyError[];
  /** Instruction addresses in source order. */
  instructionAddresses: number[];
}

export type AssembleMode = 'sequential' | 'optimum' | 'worst';

type Operand =
  | { kind: 'blank' }
  | { kind: 'num'; value: number }
  | { kind: 'sym'; name: string; delta: number };

interface InstrStmt {
  type: 'instr';
  line: number;
  source: string;
  loc: number | null;
  label: string | null;
  op: number;
  d: Operand;
  i: Operand;
  /** null → use DEFAULT_DIGIT_SUM for MPY/DIV/DVR. */
  sum: number | null;
  addr: number | null;
}

interface DataStmt {
  type: 'data';
  line: number;
  source: string;
  loc: number | null;
  label: string | null;
  words: Word[];
  /** Set once the block has a drum address. */
  addr: number | null;
  block: FloatBlock | null;
  /** Index of this statement's first word inside `block`. */
  offset: number;
}

interface OrgStmt {
  type: 'org';
  line: number;
  source: string;
  label: string | null;
  n: number;
}

interface EndStmt {
  type: 'end';
  line: number;
  source: string;
  start: Operand | null;
}

type Stmt = InstrStmt | DataStmt | OrgStmt | EndStmt;

interface FloatBlock {
  parts: DataStmt[];
  base: number | null;
  line: number;
}

function mod(a: number, m: number): number {
  return ((a % m) + m) % m;
}

function isMnemonic(tok: string): boolean {
  return Object.prototype.hasOwnProperty.call(MNEMONICS, tok) || PSEUDO.has(tok);
}

/**
 * Split a physical line into a code portion and an optional `;SUM=` hint.
 * `*` in column 1 comments the whole line out.
 */
function splitLine(raw: string): { code: string; sum: number | null } {
  if (raw.startsWith('*')) return { code: '', sum: null };
  const semi = raw.indexOf(';');
  const code = (semi < 0 ? raw : raw.slice(0, semi)).trim();
  let sum: number | null = null;
  if (semi >= 0) {
    const m = /SUM\s*=\s*(\d+)/i.exec(raw.slice(semi + 1));
    if (m) sum = Number(m[1]);
  }
  return { code, sum };
}

function parseOperand(tok: string): Operand | 'bad' {
  if (tok === '-') return { kind: 'blank' };
  if (/^\d{1,4}$/.test(tok)) return { kind: 'num', value: Number(tok) };
  const sym = /^([A-Za-z][A-Za-z0-9]*)([+-]\d+)?$/.exec(tok);
  if (!sym) return 'bad';
  return { kind: 'sym', name: sym[1]!, delta: sym[2] ? Number(sym[2]) : 0 };
}

function parseValue(tok: string): Word | null {
  let neg = false;
  let digits = tok;
  if (/^[+-]/.test(digits)) {
    neg = digits[0] === '-';
    digits = digits.slice(1);
  } else if (/[+-]$/.test(digits)) {
    neg = digits.endsWith('-');
    digits = digits.slice(0, -1);
  }
  if (!/^\d{1,10}$/.test(digits)) return null;
  return word(Number(digits), neg);
}

function parseLocation(tok: string): number | null {
  if (!/^\d{4}$/.test(tok)) return null;
  return Number(tok);
}

function parseStatements(source: string, errors: AssemblyError[]): Stmt[] {
  const stmts: Stmt[] = [];
  const lines = source.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i] ?? '';
    const { code, sum } = splitLine(raw);
    if (code.length === 0) continue;
    const startsAtCol1 = raw.length > 0 && !/^\s/.test(raw);
    const tokens = code.split(/\s+/).filter((t) => t.length > 0);
    let idx = 0;
    let loc: number | null = null;
    const firstLoc = parseLocation(tokens[0] ?? '');
    if (firstLoc !== null && /^\d{4}$/.test(tokens[0] ?? '')) {
      loc = firstLoc;
      idx = 1;
    }
    let label: string | null = null;
    const peek = tokens[idx];
    // A label is a non-mnemonic in column 1, or the field after an absolute location.
    // An indented mnemonic (the usual case) is the operation, not a label.
    const peekIsLabel = peek !== undefined && !isMnemonic(peek) && (loc !== null || startsAtCol1);
    if (peekIsLabel) {
      if (!/^[A-Za-z][A-Za-z0-9]*$/.test(peek!)) {
        errors.push({ line: lineNo, message: `bad label '${peek}'` });
        continue;
      }
      label = peek!;
      idx += 1;
    }
    const opTok = tokens[idx];
    if (opTok === undefined) {
      errors.push({ line: lineNo, message: 'missing operation' });
      continue;
    }
    if (!isMnemonic(opTok)) {
      errors.push({ line: lineNo, message: `bad opcode '${opTok}'` });
      continue;
    }
    const rest = tokens.slice(idx + 1);
    const sourceText = raw.replace(/\s+$/, '');

    if (opTok === 'ORG') {
      if (rest.length !== 1 || !/^\d+$/.test(rest[0] ?? '')) {
        errors.push({ line: lineNo, message: 'ORG needs a numeric address' });
        continue;
      }
      stmts.push({ type: 'org', line: lineNo, source: sourceText, label, n: Number(rest[0]) });
      continue;
    }
    if (opTok === 'END') {
      if (rest.length > 1) {
        errors.push({ line: lineNo, message: 'END takes at most one operand' });
        continue;
      }
      let start: Operand | null = null;
      if (rest.length === 1) {
        const opnd = parseOperand(rest[0]!);
        if (opnd === 'bad' || opnd.kind === 'blank') {
          errors.push({ line: lineNo, message: `bad END operand '${rest[0]}'` });
          continue;
        }
        start = opnd;
      }
      stmts.push({ type: 'end', line: lineNo, source: sourceText, start });
      continue;
    }
    if (opTok === 'DC') {
      if (rest.length !== 1) {
        errors.push({ line: lineNo, message: 'DC needs one value' });
        continue;
      }
      const w = parseValue(rest[0]!);
      if (!w) {
        errors.push({ line: lineNo, message: `bad DC value '${rest[0]}'` });
        continue;
      }
      stmts.push({
        type: 'data',
        line: lineNo,
        source: sourceText,
        loc,
        label,
        words: [w],
        addr: null,
        block: null,
        offset: 0,
      });
      continue;
    }
    if (opTok === 'DS') {
      if (rest.length !== 1 || !/^\d+$/.test(rest[0] ?? '')) {
        errors.push({ line: lineNo, message: 'DS needs a numeric count' });
        continue;
      }
      const n = Number(rest[0]);
      if (n < 0 || n > DRUM_WORDS) {
        errors.push({ line: lineNo, message: `DS count out of range: ${n}` });
        continue;
      }
      stmts.push({
        type: 'data',
        line: lineNo,
        source: sourceText,
        loc,
        label,
        words: Array.from({ length: n }, () => word(0)),
        addr: null,
        block: null,
        offset: 0,
      });
      continue;
    }
    if (rest.length > 2) {
      errors.push({ line: lineNo, message: 'too many operands' });
      continue;
    }
    const dTok = rest[0];
    const iTok = rest[1];
    const d = dTok === undefined ? ({ kind: 'blank' } as Operand) : parseOperand(dTok);
    const iOpnd = iTok === undefined ? ({ kind: 'blank' } as Operand) : parseOperand(iTok);
    if (d === 'bad') {
      errors.push({ line: lineNo, message: `bad data address '${dTok}'` });
      continue;
    }
    if (iOpnd === 'bad') {
      errors.push({ line: lineNo, message: `bad instruction address '${iTok}'` });
      continue;
    }
    const op = MNEMONICS[opTok];
    if (op === undefined) {
      errors.push({ line: lineNo, message: `bad opcode '${opTok}'` });
      continue;
    }
    stmts.push({
      type: 'instr',
      line: lineNo,
      source: sourceText,
      loc,
      label,
      op,
      d,
      i: iOpnd,
      sum,
      addr: null,
    });
  }
  return stmts;
}

function addressAllowed(n: number): boolean {
  return (n >= 0 && n < DRUM_WORDS) || isImmediateAddress(n);
}

interface Env {
  mode: AssembleMode;
  errors: AssemblyError[];
  used: Set<number>;
  /** label → address, once known. */
  symbols: Map<string, number>;
  definedAt: Map<string, number>;
  words: Map<number, Word>;
  blocks: FloatBlock[];
}

function defineLabel(env: Env, name: string | null, addr: number, line: number): void {
  if (name === null) return;
  if (env.definedAt.has(name)) {
    env.errors.push({ line, message: `duplicate label '${name}'` });
    return;
  }
  env.definedAt.set(name, line);
  env.symbols.set(name, addr);
}

function occupy(env: Env, addr: number, line: number): boolean {
  if (addr < 0 || addr >= DRUM_WORDS) {
    env.errors.push({ line, message: `address out of range: ${addr}` });
    return false;
  }
  if (env.used.has(addr)) {
    env.errors.push({ line, message: `location collision at ${String(addr).padStart(4, '0')}` });
    return false;
  }
  env.used.add(addr);
  return true;
}

function lowestFree(env: Env, min: number): number | null {
  for (let a = Math.max(0, min); a < DRUM_WORDS; a++) {
    if (!env.used.has(a)) return a;
  }
  return null;
}

/** Lowest free address whose position is `pos`, then the next positions. */
function lowestAtPosition(env: Env, pos: number, count: number): number | null {
  for (let k = 0; k < WORDS_PER_BAND; k++) {
    const p = mod(pos + k, WORDS_PER_BAND);
    for (let a = p; a < DRUM_WORDS; a += WORDS_PER_BAND) {
      if (a + count > DRUM_WORDS) break;
      let free = true;
      for (let i = 0; i < count; i++) {
        if (env.used.has(a + i)) {
          free = false;
          break;
        }
      }
      if (free) return a;
    }
  }
  return null;
}

function lowestRun(env: Env, count: number): number | null {
  for (let a = 0; a <= DRUM_WORDS - count; a++) {
    let free = true;
    for (let i = 0; i < count; i++) {
      if (env.used.has(a + i)) {
        free = false;
        break;
      }
    }
    if (free) return a;
  }
  return null;
}

function blockLength(block: FloatBlock): number {
  let n = 0;
  for (const p of block.parts) n += p.words.length;
  return n;
}

function placeBlock(env: Env, block: FloatBlock, base: number): void {
  let cursor = base;
  for (const part of block.parts) {
    part.addr = cursor;
    if (part.label) defineLabel(env, part.label, cursor, part.line);
    for (let i = 0; i < part.words.length; i++) {
      if (occupy(env, cursor + i, part.line)) {
        env.words.set(cursor + i, part.words[i]!);
      }
    }
    cursor += part.words.length;
  }
  block.base = base;
}

function placeBlockAtPosition(env: Env, block: FloatBlock, pos: number): void {
  if (block.base !== null) return;
  const len = blockLength(block);
  if (len === 0) {
    block.base = 0;
    return;
  }
  const addr = lowestAtPosition(env, pos, len);
  if (addr === null) {
    env.errors.push({ line: block.line, message: 'no free drum location for data' });
    return;
  }
  placeBlock(env, block, addr);
}

function lookupSymbol(env: Env, name: string): number | null {
  const hit = env.symbols.get(name);
  return hit === undefined ? null : hit;
}

/**
 * Drum position the next instruction should occupy after `prev`.
 * Data read time is the first word time >= n+dMin on position d%50
 * (no search for 800X); branches and shifts use their fall-through offset.
 */
function earliestPosition(prev: { n: number; op: number; d: number; sum: number | null }): number {
  const { n, op, d } = prev;
  if (DATA_OPS.has(op)) {
    const dm = dMin(op, mod(n, 2));
    const dataWt = isImmediateAddress(d) ? n + dm : waitUntilPosition(n + dm, d);
    const sum = prev.sum ?? DEFAULT_DIGIT_SUM;
    const ctx =
      op === 19
        ? { multiplierDigitSum: sum }
        : op === 14 || op === 64
          ? { quotientDigitSum: sum }
          : {};
    const earliest = dataWt + iMinAfterData(op, mod(dataWt, 2), ctx);
    return mod(earliest, WORDS_PER_BAND);
  }
  if (SHIFT_OPS.has(op)) {
    const digit = mod(d, 10);
    const k = op === 31 && digit === 0 ? 10 : digit;
    const { iLower } = shiftLimits(op, k, mod(n, 2));
    return mod(n + iLower, WORDS_PER_BAND);
  }
  const fall = describeTiming(op, n).branch?.fallthrough ?? 4;
  return mod(n + fall, WORDS_PER_BAND);
}

function desiredPosition(prev: { n: number; op: number; d: number; sum: number | null }, mode: AssembleMode): number {
  const pos = earliestPosition(prev);
  // SHOAP: one word time before the zero-wait position, so the wait is 49.
  if (mode === 'worst') return mod(pos - 1, WORDS_PER_BAND);
  return pos;
}

/**
 * If `opnd` names a still-floating data block, place that block for the
 * instruction at `n` and return the effective address. Already-placed symbols
 * and plain numbers are returned as-is. Unknown names stay unresolved (the
 * final pass reports them).
 */
function materializeData(env: Env, opnd: Operand, n: number, op: number): number | null {
  if (opnd.kind === 'blank') return 0;
  if (opnd.kind === 'num') return opnd.value;
  const known = lookupSymbol(env, opnd.name);
  if (known !== null) return known + opnd.delta;
  const block = env.blocks.find((b) => b.base === null && b.parts.some((p) => p.label === opnd.name));
  if (!block) return null;
  let pos = 0;
  if (DATA_OPS.has(op)) {
    pos = mod(n + dMin(op, mod(n, 2)), WORDS_PER_BAND);
    if (env.mode === 'worst') pos = mod(pos - 1, WORDS_PER_BAND);
  }
  placeBlockAtPosition(env, block, pos);
  const base = lookupSymbol(env, opnd.name);
  if (base === null) return null;
  return base + opnd.delta;
}

function resolveFinal(env: Env, opnd: Operand, line: number): number {
  if (opnd.kind === 'blank') return 0;
  if (opnd.kind === 'num') {
    if (!addressAllowed(opnd.value)) {
      env.errors.push({ line, message: `address out of range: ${opnd.value}` });
      return 0;
    }
    return opnd.value;
  }
  const base = lookupSymbol(env, opnd.name);
  if (base === null) {
    env.errors.push({ line, message: `undefined symbol '${opnd.name}'` });
    return 0;
  }
  const value = base + opnd.delta;
  if (!addressAllowed(value) && !(value >= 0 && value <= 9999 && isImmediateAddress(value))) {
    if (value < 0 || value > 9999 || !addressAllowed(value)) {
      env.errors.push({ line, message: `address out of range: ${opnd.name}${opnd.delta >= 0 ? '+' : ''}${opnd.delta} → ${value}` });
      return 0;
    }
  }
  if (!addressAllowed(value)) {
    env.errors.push({ line, message: `address out of range: ${value}` });
    return 0;
  }
  return value;
}

function assembleSequential(stmts: Stmt[], env: Env): { start: Operand | null; firstInstr: number | null } {
  let lc = 0;
  let start: Operand | null = null;
  let firstInstr: number | null = null;
  for (const stmt of stmts) {
    if (stmt.type === 'org') {
      if (stmt.n < 0 || stmt.n >= DRUM_WORDS) {
        env.errors.push({ line: stmt.line, message: `address out of range: ${stmt.n}` });
        continue;
      }
      lc = stmt.n;
      defineLabel(env, stmt.label, lc, stmt.line);
      continue;
    }
    if (stmt.type === 'end') {
      start = stmt.start;
      continue;
    }
    const size = stmt.type === 'data' ? stmt.words.length : 1;
    let addr = stmt.loc;
    if (addr === null) addr = lc;
    if (stmt.type === 'data') {
      stmt.addr = addr;
      defineLabel(env, stmt.label, addr, stmt.line);
      for (let i = 0; i < stmt.words.length; i++) {
        if (occupy(env, addr + i, stmt.line)) env.words.set(addr + i, stmt.words[i]!);
      }
    } else {
      if (occupy(env, addr, stmt.line)) {
        stmt.addr = addr;
        defineLabel(env, stmt.label, addr, stmt.line);
        if (firstInstr === null) firstInstr = addr;
      }
    }
    lc = addr + Math.max(size, 1);
    if (stmt.loc !== null && (stmt.loc < 0 || stmt.loc >= DRUM_WORDS)) {
      /* occupy already reported it */
    }
  }
  return { start, firstInstr };
}

function assembleOptimized(stmts: Stmt[], env: Env): { start: Operand | null; firstInstr: number | null } {
  let lc = 0;
  let orgFloor = 0;
  let anchorData = false;
  let start: Operand | null = null;
  let open: FloatBlock | null = null;
  /** ORG in force when each instruction was seen. Parallel to source order. */
  const floors = new Map<InstrStmt, number>();

  const closeBlock = () => {
    open = null;
  };

  // Pass 1: fix absolute and ORG-anchored data, and record floating blocks,
  // including blocks that an instruction further down will reference.
  for (const stmt of stmts) {
    if (stmt.type === 'org') {
      closeBlock();
      if (stmt.n < 0 || stmt.n >= DRUM_WORDS) {
        env.errors.push({ line: stmt.line, message: `address out of range: ${stmt.n}` });
        continue;
      }
      lc = stmt.n;
      orgFloor = stmt.n;
      anchorData = true;
      defineLabel(env, stmt.label, lc, stmt.line);
      continue;
    }
    if (stmt.type === 'end') {
      closeBlock();
      start = stmt.start;
      continue;
    }
    if (stmt.type === 'instr') {
      closeBlock();
      anchorData = false;
      floors.set(stmt, orgFloor);
      continue;
    }
    const fixed = stmt.loc !== null || anchorData;
    if (fixed) {
      closeBlock();
      const addr = stmt.loc ?? lc;
      stmt.addr = addr;
      defineLabel(env, stmt.label, addr, stmt.line);
      for (let i = 0; i < stmt.words.length; i++) {
        if (occupy(env, addr + i, stmt.line)) env.words.set(addr + i, stmt.words[i]!);
      }
      lc = addr + Math.max(stmt.words.length, 1);
    } else {
      if (open !== null && stmt.label !== null) closeBlock();
      if (open === null) {
        open = { parts: [], base: null, line: stmt.line };
        env.blocks.push(open);
      }
      stmt.block = open;
      stmt.offset = blockLength(open);
      open.parts.push(stmt);
    }
  }
  closeBlock();

  // Pass 2: place instructions. The first free one sits at the lowest free
  // address >= its ORG; each later one chains from the instruction before it.
  let firstInstr: number | null = null;
  let placedFree = false;
  let prev: { n: number; op: number; d: number; sum: number | null } | null = null;

  for (const stmt of stmts) {
    if (stmt.type !== 'instr') continue;
    const floor = floors.get(stmt) ?? 0;
    let addr: number | null = stmt.loc;
    if (addr !== null) {
      if (!occupy(env, addr, stmt.line)) addr = null;
    } else if (!placedFree) {
      addr = lowestFree(env, floor);
      if (addr === null) env.errors.push({ line: stmt.line, message: 'no free drum location for instruction' });
      else occupy(env, addr, stmt.line);
      placedFree = true;
    } else if (prev) {
      const pos = desiredPosition(prev, env.mode);
      addr = lowestAtPosition(env, pos, 1);
      if (addr === null) env.errors.push({ line: stmt.line, message: 'no free drum location for instruction' });
      else occupy(env, addr, stmt.line);
    } else {
      addr = lowestFree(env, floor);
      if (addr === null) env.errors.push({ line: stmt.line, message: 'no free drum location for instruction' });
      else occupy(env, addr, stmt.line);
      placedFree = true;
    }
    if (addr === null) continue;
    stmt.addr = addr;
    defineLabel(env, stmt.label, addr, stmt.line);
    if (firstInstr === null) firstInstr = addr;
    let dValue = 0;
    if (DATA_OPS.has(stmt.op)) {
      dValue = materializeData(env, stmt.d, addr, stmt.op) ?? 0;
    } else if (stmt.d.kind === 'num') {
      dValue = stmt.d.value;
    } else if (stmt.d.kind === 'sym') {
      const known = lookupSymbol(env, stmt.d.name);
      dValue = known === null ? 0 : known + stmt.d.delta;
    }
    prev = { n: addr, op: stmt.op, d: dValue, sum: stmt.sum };
  }

  for (const block of env.blocks) {
    if (block.base !== null) continue;
    const len = blockLength(block);
    const addr = len === 0 ? 0 : lowestRun(env, len);
    if (addr === null) {
      env.errors.push({ line: block.line, message: 'no free drum location for data' });
      continue;
    }
    placeBlock(env, block, addr);
  }
  return { start, firstInstr };
}

function finish(
  stmts: Stmt[],
  env: Env,
  start: Operand | null,
  firstInstr: number | null,
): AssemblyResult {
  const instrs = stmts.filter((s): s is InstrStmt => s.type === 'instr' && s.addr !== null);
  for (let k = 0; k < instrs.length; k++) {
    const stmt = instrs[k]!;
    const d = resolveFinal(env, stmt.d, stmt.line);
    let i: number;
    if (stmt.i.kind === 'blank') {
      i = instrs[k + 1]?.addr ?? 0;
    } else {
      i = resolveFinal(env, stmt.i, stmt.line);
    }
    env.words.set(stmt.addr!, makeInstr(stmt.op, d, i));
  }

  let startAddress = firstInstr ?? 0;
  const endStmt = [...stmts].reverse().find((s): s is EndStmt => s.type === 'end');
  if (start && endStmt) {
    if (start.kind === 'num') {
      if (start.value < 0 || start.value >= DRUM_WORDS) {
        env.errors.push({ line: endStmt.line, message: `address out of range: ${start.value}` });
      } else {
        startAddress = start.value;
      }
    } else if (start.kind === 'sym') {
      const base = lookupSymbol(env, start.name);
      if (base === null) {
        env.errors.push({ line: endStmt.line, message: `undefined symbol '${start.name}'` });
      } else {
        const value = base + start.delta;
        if (value < 0 || value >= DRUM_WORDS) {
          env.errors.push({ line: endStmt.line, message: `address out of range: ${value}` });
        } else {
          startAddress = value;
        }
      }
    }
  }

  const listing: ListingLine[] = [];
  for (const stmt of stmts) {
    if (stmt.type === 'instr' && stmt.addr !== null) {
      const w = env.words.get(stmt.addr);
      if (w) listing.push({ address: stmt.addr, word: w, line: stmt.line, source: stmt.source, kind: 'instr' });
    } else if (stmt.type === 'data' && stmt.addr !== null) {
      for (let i = 0; i < stmt.words.length; i++) {
        const address = stmt.addr + i;
        const w = env.words.get(address) ?? stmt.words[i]!;
        listing.push({ address, word: w, line: stmt.line, source: stmt.source, kind: 'data' });
      }
    }
  }

  return {
    words: env.words,
    symbols: env.symbols,
    listing,
    startAddress,
    errors: env.errors,
    instructionAddresses: instrs.map((s) => s.addr!),
  };
}

export function assemble(source: string, mode: AssembleMode): AssemblyResult {
  const errors: AssemblyError[] = [];
  const stmts = parseStatements(source, errors);
  const env: Env = {
    mode,
    errors,
    used: new Set(),
    symbols: new Map(),
    definedAt: new Map(),
    words: new Map(),
    blocks: [],
  };
  const placed =
    mode === 'sequential' ? assembleSequential(stmts, env) : assembleOptimized(stmts, env);
  return finish(stmts, env, placed.start, placed.firstInstr);
}

/** Load assembled drum words and set the program start address. */
export function loadIntoMachine(machine: Machine, result: AssemblyResult): void {
  for (const [addr, w] of result.words) {
    if (addr >= 0 && addr < DRUM_WORDS) machine.loadWord(addr, w);
  }
  machine.setStart(result.startAddress);
}
