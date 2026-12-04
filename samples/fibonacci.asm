* First fifteen Fibonacci numbers, F0 = 0, F1 = 1, then
* 1, 2, 3, 5, ... 377, stored at FIB through FIB+14.
* F0 and F1 are planted. STORE is an STL whose data address
* starts at FIB+2 and is incremented with SDA, the same way
* sum-table bumps an AUP. Thirteen passes write F2..F14.
ORG 0000
START RAL ZERO
      STL A
      RAL ONE
      STL B
      RAL THIRTEEN
      STL N
LOOP  RAL A
      ALO B
STORE STL FIB+2
      STL C
      RAL B
      STL A
      RAL C
      STL B
      RAL STORE
      ALO INC
      SDA STORE
      RAL N
      SLO ONE
      STL N
      NZE LOOP
      HLT
ZERO     DC +0000000000
ONE      DC +0000000001
INC      DC +0000010000
THIRTEEN DC +0000000013
A        DC +0000000000
B        DC +0000000000
C        DC +0000000000
N        DC +0000000000
FIB      DC +0000000000
         DC +0000000001
         DS 13
END START
