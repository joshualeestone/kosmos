# allowwait-11526: the Allow list UI test waits longer after Skip, and says what it saw (kosmos#11526)

`AllowListUITests.testEveryComputerIsListedAndAskedOneByOne` missed its 5 s wait once, on 2026-12-19, and passed on the
retry. I read the UI job logs of the last 56 finished ios.yml runs (2026-12-17 to 12-19): 42 tries, 1 failed.

What is not known: whether the screen was slow or the tap was lost. The job ended green, so no result bundle was kept.
Slowness alone does not settle it: one try took 74 s in all and passed, against 54 s for the one that failed.

The change, in the test only:
- Wait up to 20 s instead of 5. A passing run is no slower, because the wait ends when the label changes.
- One tap only. Rejected: tapping again, which would hide a Skip button that really needs two taps.
- On a failure, the message gives the words of both rows. The sample list changes both in one step, so "10102026" still
  asked after 20 s means Skip did not act (broken, or the tap was lost) or the app stalled. The test cannot tell which.

Weakest premise: that a longer wait helps at all. It does not if the tap was lost, and then the test fails again after
20 s with both rows unchanged.
