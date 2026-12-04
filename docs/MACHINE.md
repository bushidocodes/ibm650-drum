# IBM 650 machine reference used by this emulator

This is the working spec the emulator is built and tested against. Primary source:
IBM, *650 Magnetic Drum Data-Processing Machine, Manual of Operation* (Form 22-6060-2),
<https://www.bitsavers.org/pdf/ibm/650/22-6060-2_650_OperMan.pdf>. Page numbers below are the
printed page numbers of that manual.

## Words and instructions
- A word is 10 decimal digits plus a sign (+ or -). Minus zero exists.
- Instruction word = OP (2 digits) + D, the data address (4 digits) + I, the next-instruction address (4 digits). Sign is ignored. (manual p.10)
- Drum: 2000 words, 40 bands of 50 words; band = address div 50, angular position = address mod 50. 12,500 rpm, so one word time = 0.096 ms and one revolution = 4.8 ms (p.79).
- 40 addresses (one per band) share each angular position; "any of the addresses 0003, 0053, 0103, ... could be used without any loss of time" (p.79).
- Special addresses: 8000 = console storage-entry switches, 8001 = distributor, 8002 = lower accumulator, 8003 = upper accumulator.
- Accumulator = upper (10 digits) + lower (10 digits), 20 digits total. Upper half and lower half each carry a sign; ordinarily they agree.
- Registers shown on the console: program register (instruction), address register, operation register, distributor, upper, lower, overflow indicator.
- Bi-quinary display: each digit is 7 lights: bi pair (0, 5) and quinary row (0,1,2,3,4); digit d lights bi = (d>=5 ? 5 : 0) and quinary = d mod 5.

## Operation codes in scope (basic 44-op machine, minus table lookup)
| Code | SOAP II | Meaning |
|---|---|---|
| 00 | NOP | no operation |
| 01 | HLT | stop if the programmed switch is STOP, else no-op |
| 10 / 11 | AUP / SUP | add / subtract D into upper |
| 15 / 16 | ALO / SLO | add / subtract D into lower (carries into upper) |
| 17 / 18 | AML / SML | add / subtract |D| into lower |
| 60 / 61 | RAU / RSU | reset accumulator, then add / subtract D into upper |
| 65 / 66 | RAL / RSL | reset accumulator, then add / subtract D into lower |
| 67 / 68 | RAM / RSM | reset accumulator, then add / subtract |D| into lower |
| 69 | LDD | load distributor from D |
| 24 | STD | store distributor to D |
| 20 / 21 | STL / STU | store lower / upper accumulator into D (D must be 0000-1999) |
| 22 / 23 | SDA / SIA | replace digits 8-5 (data address) / 4-1 (instruction address) of the word at D with the same digits of the lower accumulator |
| 19 | MPY | multiply: multiplier in the UPPER accumulator, multiplicand = word at D (p.35) |
| 14 / 64 | DIV / DVR | divide 20-digit accumulator by word at D; quotient in lower, remainder in upper (DVR resets the remainder to zero) |
| 30 / 31 | SRT / SRD | shift accumulator right by units digit of D (SRD rounds; digit 0 means 10 for SRD) |
| 35 / 36 | SLT / SCT | shift left by units digit of D / shift left and count (count goes into the two lowest digits of lower) |
| 44 | NZU | branch to D if upper accumulator is non-zero, else to I |
| 45 | NZE | branch to D if the whole accumulator is non-zero, else I |
| 46 | BMI | branch to D if accumulator sign is minus, else I |
| 47 | BOV | branch to D if overflow indicator set (and reset it), else I |
| 90-99 | BD10, BD1..BD9 | branch to D if distributor digit position (90 = position 10, 91..99 = positions 1..9) holds an 8; I if it holds a 9; any other digit stops the machine |
| 70 | RD1 | read a card (text I/O in this emulator) |
| 71 | WR1 | punch a card (text I/O in this emulator) |

Not implemented in v1: table lookup (84), the optional features (index registers, core, floating point, tape, RAMAC).

### Arithmetic semantics
- Add/subtract: algebraic on the signed 20-digit accumulator. AUP/SUP align D with the upper half (D times 10^10), ALO/SLO and the absolute variants align D with the lower half. Carry out of the top digit sets the overflow indicator and the accumulator keeps its low 20 digits. If a result is exactly zero it keeps the accumulator's previous sign (documented simplification).
- Overflow switch: STOP (default) halts the machine when overflow occurs; SENSE lets the program test it with BOV.
- MPY (p.35): the multiplier is the UPPER accumulator (it is lost); the multiplicand is the word at D (it stays in the distributor). The 20-digit product is developed starting at the low-order end of the lower half. If the lower half held a number at the start, its absolute value is added to the upper half of the product (so product = |upper| x |D| + |lower| x 10^10, the sign is the XOR of the signs of the multiplier and multiplicand). Carry out of the top sets overflow. The manual's own square-root example (Figure 87) relies on this: with lower = 0.5 and multiplier = 0.5 it forms (A+1)/2. Special case: minus zero in a drum word multiplied by +1 yields minus zero in the accumulator (p.95).
- DIV/DVR: dividend is the 20-digit accumulator, divisor the word at D. |divisor| must exceed |upper| else quotient overflow: the machine stops (p.36-37). Division by zero also stops. Quotient to lower with sign = XOR of the divisor and dividend signs; remainder to upper with the sign of the dividend. DVR then zeroes the upper half. The accumulator's sign tested by BMI after a divide is the lower (quotient) sign.
- SLT (35): shift left by the units digit of D (0 = no shift); digits shifted off the left end are lost; the overflow indicator is NOT set (p.40). SRT (30): shift right by the units digit (0 = none); digits shifted off the right are lost. SRD (31): as SRT but a 5 (-5 if negative) is added in a blind position to round; units digit 0 means a shift of 10 with rounding (p.40). Shifts do not change the sign.
- SCT (36) (p.41): shift the accumulator left until a non-zero digit is in the top position of the upper half or the counter would exceed ten. The shift counter starts at the tens complement of the units digit of D (zero if the digit is zero) and gains 1 per shift; when the shifting stops the counter value replaces the two low-order digits of the lower half. If no shift is needed the two low digits become 00; if the counter would exceed ten the overflow indicator is set and 10 is inserted. Manual examples with D=0000 (p.41): upper 0000012345 / lower 2222255555+ gives upper 1234522222 / lower 5555500005+ (five shifts); upper 0000000000 / lower 1234522222 gives lower 0000000010 (ten shifts) after shifting the whole value; upper 1234567890 (no shift needed) clears the two low lower digits; upper 0123456789 shifts once and the count 01 replaces the low two digits.


## Timing (word times, wt)
Everything is derived from the manual's Figure 78 (sequence chart), Figures 81-83 (optimum programming rules, pp. 84-85) and the worked example on pp. 82-83.

Let `n` be the address of the instruction. Reading the instruction takes one word time, then two more word times set up the op code and address registers. Then:

1. Data search: the first word time at which the data word may be read is `n + dmin`. The word is read at the first word time `t >= n + dmin` with `t mod 50 == D mod 50`. (Addresses 8000-8003 are "always accessible"; model them as available at `n + dmin` without search.)
2. Execution then runs; the earliest word time at which the next instruction word may be read is `t_data + imin` (for non-branch ops) and the next instruction is read at the first `t >= that` with `t mod 50 == I mod 50` (or `== D mod 50` for the taken branch).
3. Instruction cost = (word time the next instruction starts) - (word time this instruction started).

Because the drum has 50 positions and parity of an address equals parity of its drum position (50 is even), "even/odd" in the manual's tables is the parity of the address.

Offsets `dmin` (data address earliest = n + dmin) from Figures 81-83:

| Ops | n even | n odd |
|---|---|---|
| 10 11 15 16 17 18 60 61 65 66 67 68 (add-type), 19, 14, 64, 69, 24 | 3 | 3 |
| 20 STL | 5 | 4 |
| 21 STU | 4 | 5 |
| 22, 23 | 3 | 4 |

`imin` (next instruction earliest = d + imin, where d is the actual word time the data word was read, i.e. the data address position after search):

| Ops | d even | d odd |
|---|---|---|
| add-type (10 11 15 16 17 18 60 61 65 66 67 68) | 5 | 4 |
| 19 MPY | 21 + 2*Sm | 20 + 2*Sm |
| 14, 64 DIV | 61 + 2*Sq | 60 + 2*Sq |
| 20, 21, 22, 23, 24, 69 | 3 | 3 |

Sm = sum of the digits of the multiplier (the upper accumulator at the start of the multiply), Sq = sum of the digits of the quotient produced.

Branches and no-ops (here the "d" column is the earliest word time at which the branch target may be read, the "i" column the earliest for the fall-through; both are offsets from n):

| Ops | n even: target / fall-through | n odd: target / fall-through |
|---|---|---|
| 44 NZU | 3 / 4 | 4 / 5 |
| 45 NZE | 4 / 5 | 3 / 4 |
| 46 BMI | 3 / 4 | 3 / 4 |
| 47 BOV, 91-98 BDn | 3 / 5 | 3 / 5 |
| 90, 99 | 4 / 5 | 4 / 5 |
| 00 NOP, 01 HLT | - / 4 | - / 4 |

Note: for branches, the earliest next-instruction word time is `n + offset`, the next instruction is whichever of D (taken) or I (not taken) was chosen, and it starts at the first word time `>= n + offset` whose position equals that address's position.

Shifts (30, 31, 35, 36): the data address is not a drum location, so only the next instruction is placed. With k = units digit of D (for SRD, k = 10 if the digit is 0), `i_lower` and `i_upper` are offsets from n; any location between them is zero-wait; before i_lower you wait for the drum to come around, after i_upper you miss and wait.
- 30 SRT, 35 SLT, 36 SCT: n even: i_lower = 6 if k = 0, else 7; i_upper = max(i_lower, 2k + 3). n odd: i_lower = 5 if k = 0, else 6; i_upper = max(i_lower, 2k + 2).
- 31 SRD: n even: i_lower = 7, i_upper = 2k + 5. n odd: i_lower = 6, i_upper = 2k + 4. (k from 1 to 10.)
For simulation, the next instruction starts at the first word time `>= n + i_lower` with the matching position; the optimizer should aim for any address between the limits and prefers `n + i_upper`-ish so the same code works across the range. (Simplification: v1 treats i_lower as the earliest start.)

Card read/punch (70, 71): the actuate time (7-43 ms read, 7-55.8 ms punch) overlaps with computing; interlocks R and P only delay a following read/punch. v1 charges these ops like a no-op for timing (`imin = 4`) and does not model the card feed interlock. Documented simplification.

### Worked checks from the manual (use these as unit tests)
- Add lower (15) at n=0001, data at 0004, next at 0009: 8 word times = 0.768 ms (pp. 82-83).
- Shift right 3 at 0009: next instruction zero-wait at 0015, 0016 or 0017 (pp. 83, 85).
- Sequential placement needs at least 51 word times per operation/instruction pair (p. 83); worst case for an add is 106 word times = 10.176 ms (p. 83).
- Optimum example from p. 84: op 15 at n=0001 gives d = n + 3 = 0004 and i = d + 5 = 0009.

- Cross-checks against other sources: Wikipedia (citing the manual) gives 7 to 106 word times for add/subtract, 23 to 253 for multiply and 63 to 293 for divide; the model above reproduces 7, 106, 23 and 63 as minima/maxima. <https://en.wikipedia.org/wiki/IBM_650>
- Square-root example, Figure 87 (p.88): the manual says the sequential program takes .321 s and the optimum one .152 s for about five iterations. `samples/historical/manual-sqrt-*.asm` reproduces both and the tests report what this emulator measures.
