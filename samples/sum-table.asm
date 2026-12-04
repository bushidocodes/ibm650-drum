* Sum the ten words TABLE through TABLE+9 into SUM.
* BUMP is an AUP whose data address starts at TABLE. After each
* addition the address is bumped by one: the instruction word is
* loaded into the lower accumulator, ALO adds 0000010000 (one in
* the data-address digits), and SDA writes those digits back.
ORG 0000
START RAU ZERO
      STU SUM
ADD   RAU SUM
BUMP  AUP TABLE
      STU SUM
      RAL BUMP
      ALO INC
      SDA BUMP
      RAL COUNT
      SLO ONE
      STL COUNT
      NZE ADD
      HLT
ZERO  DC +0000000000
ONE   DC +0000000001
INC   DC +0000010000
COUNT DC +0000000010
SUM   DC +0000000000
TABLE DC +0000000001
      DC +0000000002
      DC +0000000003
      DC +0000000004
      DC +0000000005
      DC +0000000006
      DC +0000000007
      DC +0000000008
      DC +0000000009
      DC +0000000010
END START
