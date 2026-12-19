# textsizeflake-11525: TextSizeUITests first-try failures (kosmos#11525)

TextSizeUITests.testTheRowIsOneStepperAndAStepGrowsThePreview failed its first try and passed on the retry in 2 of 18 CI jobs:
once at "the row's value at the default" (main), once at "two taps on minus did not read 87.5%".

## Change (test only, ios/KosmosUITests/TextSizeUITests.swift)

1. resetIfNeeded tries up to three times. Each try reads the row; at the default it returns. Otherwise it taps Reset (waiting
   up to 10 s for it) and waits up to 5 s for the row to read the default. A tap that did not take is tried again. Both tests
   that start at the default use it, and so do the two inSettings callers.
2. The two minus taps are one at a time: tap, wait for 100% (default), tap, wait for 87.5%. Each failure message says what the
   row reads, so a next failure names which tap did not take.

## Not done, and why

- No app change: nothing seen points at the app (the retry passes on the same build).
- Not run locally: no simulator on the fleet Mac (Splinter 12-12). The PR's ios.yml UI jobs run this class; the proof is a
  run of jobs with no FLAKY line for this test, counted after merge with the card's method.

## Weakest premise

That the lost step is a tap that did not take, not the app dropping a step it received. If a next failure names "one tap on
minus did not read 100%" with the row at 112.5%, the tap did not take; if the row reads something else, the app is in question.
