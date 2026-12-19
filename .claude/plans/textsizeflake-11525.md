# textsizeflake-11525: TextSizeUITests first-try failures (kosmos#11525)

TextSizeUITests.testTheRowIsOneStepperAndAStepGrowsThePreview failed its first try and passed on the retry in 2 of 18 CI jobs:
once at "the row's value at the default" (main), once at "two taps on minus did not read 87.5%".

## Change (test only, ios/KosmosUITests/TextSizeUITests.swift)

1. resetIfNeeded tries up to three times. Each try reads the row; at the default it returns. Otherwise it taps Reset (waiting
   up to 10 s for it) and waits up to 5 s for the row to read the default (worst case 45 s). After three tries it fails,
   naming what the row reads, so the start-of-test inSettings caller (which does not assert the default itself) fails at
   the cause. The chat test's cleanup call passes failOnMiss: false, so a reset that did not take there cannot end the test
   before its own checks; tearDown resets again.
   Its callers: the two tests that start at the default, retireSentenceHeight, and the two inSettings calls.
2. The two minus taps are one step at a time (stepDown): tap, and if after 10 s the row still reads the size it had, tap once
   more; then the row must read the next size. A row reading any other size fails, named by what it reads. Half a second
   between the steps lets the row settle after Reset disappears at 100% (a reasoned cause, not observed).

## Not done, and why

- No app change: nothing seen points at the app (the retry passes on the same build).
- Not run locally: no simulator on the fleet Mac (Splinter 12-12). The PR's ios.yml UI jobs run this class; the proof is a
  run of jobs with no FLAKY line for this test, counted after merge with the card's method.

## Weakest premise

That the lost step is a tap that did not take, not the app dropping a step it received; the two read the same. So the retries
are logged: "TEXTSIZE retap" (a minus tap tried again), "TEXTSIZE reset try N" (a try that missed) and "TEXTSIZE reset
reached the default after N tries". The
after-merge count reads those lines as well as FLAKY lines; retaps that keep appearing would put the app's step handling in
question even with every run green. A failure reading another size ("a tap on minus from 112.5% did not read 100% (default)
(the row reads 87.5%)") points at the app or a late-applied first tap, not a lost tap.

## Counting after merge

ios/tools/ui-flaky-count.sh does not read the TEXTSIZE lines (and cannot read these job logs today, per the card), so the
count is by hand, the card's method: `gh run view --job <id> --log` for the UI jobs of the next 30 ios.yml runs, counting
`FLAKY, failed once: TextSizeUITests.testTheRowIsOneStepperAndAStepGrowsThePreview`, `TEXTSIZE retap` and `TEXTSIZE reset`
lines. The card stays open until that count is posted. Retap or reset-retry lines in more than 2 of the 30 runs are a
new card against the app's step handling (a dropped tap a person would also meet), even with every run green.

## Left as is

tearDown gives Reset's disappearance 3 s and terminates the app either way, so a Reset not yet stored at terminate can start
the next launch off the default. resetIfNeeded's retries now absorb that; tearDown is not changed.
