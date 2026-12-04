# Assembler

`assemble(source, mode)` in `src/core/assembler.ts` turns a SOAP-like source
program into drum words. `loadIntoMachine(machine, result)` copies those words
onto the drum and calls `setStart` with the program's start address.

`assemble` does not throw. Every problem is an `{ line, message }` entry in
`result.errors` (1-based line numbers).

## Source lines

- `*` in column 1 comments the line out. `;` starts a comment anywhere.
- Blank lines are ignored.
- Fields are separated by whitespace. The form is `[location] [label] OP D I`.
- If the first field is exactly four digits, it is an **absolute location**
  (SOAP's location column), for example `0139 RAL 0142 0148`.
- A token in column 1 that is not a mnemonic or pseudo-op is a **label**.
  Indented lines have no label. A location and a label may both be present:
  `0139 START RAL HALF NEXT`. A mnemonic written in column 1 is the operation,
  not a label, so `HLT` alone is a halt.
- Labels start with a letter and then use letters or digits.

## Operations

Mnemonics are the SOAP II set from `docs/MACHINE.md`:

`NOP HLT AUP SUP ALO SLO AML SML RAU RSU RAL RSL RAM RSM LDD STD STL STU SDA SIA MPY DIV DVR SRT SRD SLT SCT NZU NZE BMI BOV BD1..BD9 BD10 RD1 WR1`

`BDO` is accepted as an alias of `BD10` (opcode 90).

Pseudo-operations:

| Pseudo | Meaning |
|---|---|
| `ORG n` | Set the location counter to `n` (0–1999). |
| `DC v` | One data word. `v` may be `5`, `-12`, `+0000000005`, or ten digits with a trailing sign. Minus zero is allowed. |
| `DS n` | Reserve `n` words of plus zero. |
| `END [addr]` | Start address. A label, a number, or omitted (the first instruction). |

## Operands

`D` and `I` are:

- a decimal address of up to four digits, including `8000`–`8003`
- a symbol, or `symbol+n` / `symbol-n` (no spaces around the sign)
- `-`, which is a blank data address and assembles as `0000`

A missing `I` means the next instruction in source order (the SOAP blank-I
convention). On a branch, `D` is the target and `I` is the fall-through, so
`NZE LOOP` with nothing after it falls into whatever instruction comes next
in the source.

## `;SUM=`

On an `MPY`, `DIV` or `DVR` line a trailing comment `;SUM=n` is the digit sum
the placer should use (`Sm` for multiply, `Sq` for divide).

**Simplification:** if the comment is left off, the sum is **30**. The real
contents of the upper accumulator are not known while the program is being
placed.

## Modes

### `sequential`

Words that do not name an absolute location are packed in source order,
starting at the first `ORG` (default `0000`). A blank `I` is filled with the
address of the next instruction. Data written with `DC` / `DS` occupies the
locations where it appears.

### `optimum`

Absolute locations are always fixed. `DC` / `DS` that follow an `ORG` with no
instruction between the `ORG` and the data are fixed at the location counter
too. Everything else is placed as follows:

1. Walk instructions in source order.
2. The first instruction that has no location takes the lowest free address
   at or after the current `ORG`.
3. For each later free instruction, look at the previous instruction (address
   `n`, data address `d`). The earliest word time the next instruction can be
   read comes from `src/core/timing.ts`: the data word is read at the first
   word time `>= n + dMin` whose position is `d mod 50` (addresses `8000`–
   `8003` need no search), then `iMin` is added. Branches and shifts use the
   fall-through offset from `n` instead. The instruction is stored at the
   lowest free address of that drum position. When all 40 bands of a position
   are taken, the next position is used.
4. A `DC` / `DS` symbol with no absolute location, the first time it is used
   as the `D` operand of an instruction at `n`, is placed at the lowest free
   address whose position is `(n + dMin) mod 50`. A run of unlabeled `DC` /
   `DS` after a labeled one stays contiguous with it (a table). A new label
   starts a new block.

Blank `I` fields are filled with the next instruction's final address after
every instruction has a home.

### `worst`

The same walk as `optimum`, but the chosen position is **one word time
before** the earliest reachable position. Each such fetch waits 49 word times.
This is this program's small version of Knuth's SHOAP ("Symbolic Horribly
Optimizing Assembly Program"). The one-before rule is also applied when a
floating data block is placed, so the data read waits too.

## Other simplifications

- The placer follows source order and aims at the fall-through. It does not
  move a branch target onto the taken-branch position.
- Only the first word of a multi-word block is put on the optimal position.
  `symbol+n` selects a later word of that block; it does not move the block.
- Floating data that is never used as a `D` operand is packed into the lowest
  free addresses at the end.
- Programs whose every line already has an absolute location (the files in
  `samples/historical/`) assemble to the same drum image in all three modes.
  The optimizer only places lines that omit the location.

## Errors

Reported with a line number, and never thrown:

- undefined symbol
- duplicate label
- bad opcode or operand
- address out of range (drum locations are `0000`–`1999`; operands may also be `8000`–`8003`)
- location collision

## Result

```ts
interface AssemblyResult {
  words: Map<number, Word>;          // drum address → word
  symbols: Map<string, number>;
  listing: ListingLine[];            // address, word, source line, source text, 'instr' | 'data'
  startAddress: number;
  errors: { line: number; message: string }[];
  instructionAddresses: number[];    // source order
}
```
