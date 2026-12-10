# slowreads-10689: the short-room send test waits for its readings on a slow simulator (kosmos#10689)

## Finished looks like
`RoomListUITests.testRoomShortRoomQuickPostsHoldStill` keeps reading past 6 s only while under 4 passes (one
reading of each post) were made, and starts none after 30 s. It still fails with "jumped" on a move back, and with "too few readings" if they never
come. It passes in CI's `uikit list (sample board)`.

## Why
PR #10156's job failed it on all four tries with "too few readings of the post before it (1)". In attempt 2's result
bundle a reading took 2.4 to 3.8 s at the failures (0.1 to 0.5 s at the first sends), so one pair fitted in 6 s. The kept
tree and screenshot show the rows in place.

## Change
One loop condition, and the comments beside it. Test only; the app is untouched.
- Under 6 s the condition is as before. Past 6 s it goes on only while under 4 passes were made.
- By passes, not by readings (review 1): counting readings would also wait for a row that is missing, so a room blank for
  20 s would pass. With passes, a missing row at the usual reading speed is red at 6 s, as before.
- A send with 4 passes or fewer prints a UI-NOTE, so a weak pass shows in the log.
- Time: at 8 s a pass the four passes are about 32 s, so up to about 26 s more a send. Five sends that slow, with the rest
  of the test as slow, could reach the 7-minute allowance on --uikit and end as timed out: red, as today.

## Rejected
- Asserting fewer readings: two cannot show a move and a move back, which is the fault the test is for.
- Retrying: CI already retries once, and both tries failed.

## Weakest premise
Three readings seconds apart can miss a short jump that six quick ones would catch. That was already so for a run that got
3 to 5 readings in 6 s; this lets a slower run pass on the same 3. Why the simulator was slow is not known.

## Checked
- `swiftc -frontend -parse`: rc 0. No simulator run here (none on the fleet Mac while Josh is active); CI's job is the run.
