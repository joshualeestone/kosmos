# allowwait-11526: the Allow list UI test waits longer after Skip, and says what it saw (kosmos#11526)

`AllowListUITests.testEveryComputerIsListedAndAskedOneByOne` missed its 5 s wait once, on 2026-12-19, and passed on the
retry. I read the UI job logs of the last 56 finished ios.yml runs (2026-12-17 to 12-19): 42 tries, 1 failed.

What is not known: whether the screen was slow or the tap was lost. The job ended green, so no result bundle was kept.
Slowness alone does not settle it: one try took 74 s in all and passed, against 54 s for the one that failed.

The change, in the test only:
- Wait up to 20 s instead of 5. A passing run is no slower, because the wait ends when the label changes.
- One tap only. Rejected: tapping again, which would hide a Skip button that really needs two taps.
- On a failure, the message gives the words of both rows: "10102026" still asked means the tap was lost; "Skipped"
  means the screen was slow to draw the next row.

Weakest premise: that a longer wait helps at all. If the tap was lost it does not, and the next failure will say so.
