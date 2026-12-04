* HISTORICAL: IBM 650 Manual of Operation (Form 22-6060-2), Figure 36, p.37.
* Problem: T = (A+B) x C / D, with A B C D read from one card and A B C D T punched.
* Card words 1-4 land in 0101-0104; output words come from 0127-0131.
* Provenance: re-keyed by hand from the printed figure; see samples/historical/README.md.
* Input card for this demo (see the 'cards' field in the UI): 3 4 5 7 -> T = 5.
* Note: with this emulator's integer arithmetic T is the quotient (A+B)*C/D truncated.
0000 RD1 0101 0001
0001 RAU 0101 0002
0002 STD 0127 0003
0003 AUP 0102 0004
0004 STD 0128 0005
0005 MPY 0103 0006
0006 STD 0129 0007
0007 DVR 0104 0008
0008 STD 0130 0009
0009 STL 0131 0010
0010 WR1 0127 0000
END 0000
