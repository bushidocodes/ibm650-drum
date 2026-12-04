# Historical 650 programs

What is here, where it came from, and what we could and could not include.

## Included (hand re-keyed)

| File | Source | What it is |
|---|---|---|
| `manual-sqrt-sequential.asm` | IBM *650 Magnetic Drum Data-Processing Machine, Manual of Operation*, Form 22-6060-2, Figure 87, p.88 ([PDF](https://www.bitsavers.org/pdf/ibm/650/22-6060-2_650_OperMan.pdf)) | Square root by Newton's method, instructions in sequential locations 0102-0116. The manual says it "requires .321 sec." |
| `manual-sqrt-optimum.asm` | same figure, lower half | The same routine with the manual's hand-optimized locations (0139, 0148, 0105, 0189, ...). The manual says it "requires .152 sec.", a speed-up of 2.1 to 1. |
| `manual-abc-over-d.asm` | same manual, Figure 36, p.37 | The manual's multiply and divide example: read a card with A, B, C, D, compute T = (A+B) x C / D, punch A, B, C, D, T. |

The listings were typed in by hand from the printed pages (the PDF is a scan; there is no text layer). Only the instruction and data words are reproduced, not the manual's prose. Constants such as the value of A, which the manual leaves blank, are our choice (A = 0.5). The manual's own exits ("contains next instruction in main routine", locations 0101 and 0128) are a HLT here.

**Licence status: not verified.** The manual carries "Copyright 1953, 1955 by International Business Machines Corporation". We have not established whether the copyright was renewed, and Bitsavers hosts the scan. These three short routines are functional instruction listings and are included as small examples with attribution; if IBM or anyone else objects, delete this folder. Everything else IBM is only linked.

### How the emulator compares with the manual

`tests/historical.test.ts` runs both square-root programs and reports the simulated time. On this emulator (A = 0.5): sequential about 0.326 s, optimum about 0.137 s (the manual says .321 s and .152 s for "about five iterations"; its exact test value of A is not stated). The sequential figure agrees within 2%. Our optimum run is faster than the manual's figure by about 10%; the manual's number is a hand estimate, and our timing model follows the manual's own optimum-programming tables (Figures 81-83).

## Linked, not included

- **SOAP II** (Poley, 1957): manual with the full listing, [Form 32-7646-1](https://www.bitsavers.org/pdf/ibm/650/32-7646-1_SOAPII.pdf), [earlier edition 24-4000-0](https://www.bitsavers.org/pdf/ibm/650/24-4000-0_SOAPII.pdf), [listing](https://www.bitsavers.org/pdf/ibm/650/SOAP2_listing.pdf). IBM copyright.
- **Case SOAP III** (Knuth, 1958): [Computer History Museum PDF](https://archive.computerhistory.org/resources/access/text/2018/07/102784981-05-01-acc.pdf); **SuperSoap** (Knuth, 1959): [CHM PDF](https://archive.computerhistory.org/resources/access/text/2018/07/102784983-05-01-acc.pdf).
- **Wolontis-Bell floating-decimal interpretive system**: [manual](https://www.bitsavers.org/pdf/ibm/650/28-4024_FltDecIntrpSys.pdf).
- **IT (Internal Translator)**: [Carnegie IT](https://www.bitsavers.org/pdf/ibm/650/CarnegieInternalTranslator.pdf); **FORTRANSIT**: [28-4028](https://www.bitsavers.org/pdf/ibm/650/28-4028_FOR_TRANSIT.pdf).
- **650 Program Library abstracts**: [Introducing the IBM 650 Program Library](https://www.bitsavers.org/pdf/ibm/650/programLibrary/320-0907_Introducing_the_IBM_650_Program_Library.pdf), [Additional abstracts, Mar 1957](https://www.bitsavers.org/pdf/ibm/650/programLibrary/Additional_Abstracts_of_IBM_650_Programs_Mar57.pdf).
- **Roberto Sancho Villa's SIMH IBM 650 simulator** ([open-simh/I650](https://github.com/open-simh/simh/tree/master/I650), MIT-style licence) ships restored SOAP II, SuperSoap, the Bell interpreter, IT and FORTRANSIT as card decks under `sw/`. These can be run in SIMH today; they use features this emulator does not model (table lookup, tape, core, indexing, the 8-word card images), so they are not loadable here.
- **Knuth's "Number Perverter" one-card program** (1959), printed in the appendix of [The IBM 650: An Appreciation from the Field](https://www.ed-thelen.org/comp-hist/KnuthIBM650Appreciation.pdf). It uses core storage (9000-series addresses) and index-register opcodes from the augmented 650, which v1 does not model.

## Not feasible in v1

Loading SOAP II itself into the drum visualization would be impressive, but SOAP II needs table lookup (84) and relies on the 1-word-per-card load format; the SIMH deck is also an IBM-copyright restoration. A future version could add table lookup and a loader for `.dck` files.
