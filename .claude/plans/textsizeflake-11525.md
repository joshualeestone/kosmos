# textsizeflake-11525: TextSizeUITests first-try failures (kosmos#11525)

TextSizeUITests.testTheRowIsOneStepperAndAStepGrowsThePreview failed its first try and passed on the retry in 2 of 18 CI jobs:
once at "the row's value at the default" (main), once at "two taps on minus did not read 87.5%".

## Change (test only, ios/KosmosUITests/TextSizeUITests.swift)

1. resetIfNeeded tries up to three times. Each try reads the row; at the default it returns. Otherwise it taps Reset (waiting
   up to 10 s for it) and waits up to 5 s for the row to read the default (worst case 45 s, then the callers' own wait).
   Its callers: the two tests that start at the default, retireSentenceHeight, and the two inSettings calls.
2. The two minus taps are one step at a time (stepDown): tap, and if after 5 s the row still reads the size it had, tap once
   more; then the row must read the next size. A row reading any other size fails, named by what it reads. Spacing the taps
   also keeps the second off the moment Reset disappears at 100% (a reasoned cause, not observed).

## Not done, and why

- No app change: nothing seen points at the app (the retry passes on the same build).
- Not run locally: no simulator on the fleet Mac (Splinter 12-12). The PR's ios.yml UI jobs run this class; the proof is a
  run of jobs with no FLAKY line for this test, counted after merge with the card's method.

## Weakest premise

That the lost step is a tap that did not take, not the app dropping a step it received; the two read the same. So the retries
are logged: "TEXTSIZE retap" (a minus tap tried again) and "TEXTSIZE reset try N" / "TEXTSIZE reset took N tries". The
after-merge count reads those lines as well as FLAKY lines; retaps that keep appearing would put the app's step handling in
question even with every run green. A failure reading another size ("a tap on minus from 112.5% did not read 100% (default)
(the row reads 87.5%)") points at the app or a late-applied first tap, not a lost tap.
