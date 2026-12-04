* Count down from 20. RAL loads the count into the lower
* accumulator; each pass subtracts ONE. NZE repeats while the
* accumulator is not zero, then falls into HLT.
ORG 0000
START RAL TWENTY
LOOP  SLO ONE
      NZE LOOP
      HLT
TWENTY DC +0000000020
ONE    DC +0000000001
END START
