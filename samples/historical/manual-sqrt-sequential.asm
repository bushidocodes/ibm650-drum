* HISTORICAL: IBM 650 Manual of Operation (Form 22-6060-2), Figure 87, p.88.
* Problem: square root, a0 = (A+1)/2, a(n+1) = (a(n) + A/a(n))/2, 0 < A < 1.
* This is the manual's SEQUENTIAL version ("requires .321 sec", ~5 iterations).
* Provenance: re-keyed by hand from the printed figure; see samples/historical/README.md.
* Fractions are 10-digit integers scaled by 10^10 (so +5000000000 is 0.5).
* Run from the instruction at 0102. The manual leaves the exit (0101) to the
* main routine; here it is a HLT. Answer: a(n) at 0202.
0102 RAL 0200 0103
0103 AUP 8001 0104
0104 MPY 0201 0105
0105 STU 0202 0106
0106 RAU 0200 0107
0107 MPY 0201 0108
0108 DVR 0202 0109
0109 AUP 0200 0110
0110 MPY 0202 0111
0111 STU 0203 0112
0112 SUP 0202 0113
0113 NZU 0114 0101
0114 BMI 0115 0101
0115 LDD 0203 0116
0116 STD 0202 0106
0101 HLT 0000 0101
0200 DC +5000000000
0201 DC +5000000000
0202 DC +0000000000
0203 DC +0000000000
END 0102
