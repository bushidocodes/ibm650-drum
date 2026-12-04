* 10! = 3628800, left in the lower accumulator.
* MPY multiplies the UPPER accumulator by the word at D and
* leaves a small product in the lower half, so each product is
* stored and reloaded into the upper half before the next multiply.
* ;SUM= is the digit sum of that upper-half multiplier.
ORG 0000
START RAU ONE
      MPY TWO      ;SUM=1
      STL TEMP
      RAU TEMP
      MPY THREE    ;SUM=2
      STL TEMP
      RAU TEMP
      MPY FOUR     ;SUM=6
      STL TEMP
      RAU TEMP
      MPY FIVE     ;SUM=6
      STL TEMP
      RAU TEMP
      MPY SIX      ;SUM=3
      STL TEMP
      RAU TEMP
      MPY SEVEN    ;SUM=9
      STL TEMP
      RAU TEMP
      MPY EIGHT    ;SUM=9
      STL TEMP
      RAU TEMP
      MPY NINE     ;SUM=9
      STL TEMP
      RAU TEMP
      MPY TEN      ;SUM=27
      HLT
ONE   DC +0000000001
TWO   DC +0000000002
THREE DC +0000000003
FOUR  DC +0000000004
FIVE  DC +0000000005
SIX   DC +0000000006
SEVEN DC +0000000007
EIGHT DC +0000000008
NINE  DC +0000000009
TEN   DC +0000000010
TEMP  DC +0000000000
END START
