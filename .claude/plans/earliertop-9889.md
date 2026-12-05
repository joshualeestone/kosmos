# kosmos#9889 lever 4, B: the earlier-pages checks start near the top

Picked by Baron on the card (comment 7420515863): "One test keeps the real long drag ... built on top of train 1 (#9845)
once that has merged, not beside it."

> Corrected after train 3's reviews 2 and 4 (see train3-ml.md, review 2's warning 2). The time saving is unmeasured.
> The run on train 1's build was not a before-control: part B changes no app code, so that run had the same start
> place, the same assertions and the same app code, and could not have failed. What is shown is ten checks passing
> from the new start place, of which four are in-class controls that pass only when the defect shows. The lines below
> that speak of a time "before and after" are the plan as first written, not something that was done.

## Finished looks like
The ten earlier-pages checks on the UIKit list (EarlierPages 2, EarlierDropped 4, EarlierDeleteShift 2, EarlierDoubleAsk 2)
pass, nine of them without the long climb. (As first written this also asked for their time on one simulator before
and after. That timing was not taken: the time saving is unmeasured.)

## Why
Measured from three green hosted runs (card comment 7420500465): those ten checks take 156 to 200 s each, 28.7 Mac
minutes a run, and most of each is swiping up through about 200 rows of the long sample chat to reach the sixties.

## How
- `EarlierStart` (in `ios/KosmosUITests/UIKitListArm.swift`, so no new file in the project): sets the app's own start
  place, `KOSMOS_SAMPLE_SCROLLUP=200` (the 200th row from the end at the top, 3 s after the list is made: in the
  sixties, where the swipes used to stop). No app code changes.
- Each check waits for the chat to open (its newest message, or the sixties if the start place was already taken),
  then asserts the app's own marker that the start place was taken and has come to rest (`sample-scroll-rested`), and
  that the sixties show. A start place never taken is a red that says so (review 1). The swipe loop stays and has
  nothing to do.
- A red earlier-pages check's printed trace now includes the start place's lines (`debug scroll-up`).
- Everything each check is about is unchanged and still done by hand: the slow drags into the top, the page asked
  for, the place kept, the delete, the drop.
- `EarlierPagesUITests.testReachingTheTopLoadsEarlierMessagesAndKeepsThePlace` keeps the whole climb by hand.

## Rejected
- A new Debug switch that starts AT the top: the checks are about arriving at the top with a finger, so the last
  twenty rows stay a real drag.
- Dropping checks or merging classes: coverage is the same ten checks.

## What is given up
Nine checks no longer scroll through 200 rows first. What that scroll exercised incidentally (a long fling through
estimated rows before the top) is still exercised by the one check that keeps it. That check is also now the only one of the ten that asserts the long
chat opened at its newest message on this list; the other nine accept the sixties, since on a slow machine the start
place can be taken before the first look.

## Weakest premise
That the start place leaves the list in the state a person's scroll would. The switch sets `atEnd` itself; its scroll is not
a person's, so the person's branch (atEnd and the top decided from the scroll) and every scroll end are skipped. The checks then drag by hand for about twenty rows, which is a person's
scroll, before anything is asserted. What would change my mind: any of the nine reading differently from its by-hand
run on the same simulator.

## Not shown until the first simulator run (review 2)
Where a jump of 200 rows really lands. Every other check that uses this switch passes 40, into rows the list has
already measured; 200 goes into rows it has only estimated. If it lands outside the sixties, all nine checks fail at
once on "the start place is not in the sixties", which is one cause and says so. The first run reads the
`debug scroll-up` trace lines and which message is at the top before anything else is concluded.

## Tests
As first written: one simulator, both builds, the ten checks on train 1's final build (before) and on this branch
(after), times side by side. Not done as a comparison: the run on train 1's build is not a before-control (same app
code, part B changes none), and no times were set side by side. What ran is in train3-ml.md's Measured sections: the
ten checks pass (10 of 10) on this branch, four of them in-class controls. A real before needs main's test sources
(the climb by hand) run beside this branch's on the same simulator.
