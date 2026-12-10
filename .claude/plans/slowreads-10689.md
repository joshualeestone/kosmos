# slowreads-10689: the short-room send test waits for its readings on a slow simulator (kosmos#10689)

## Finished looks like
`RoomListUITests.testRoomShortRoomQuickPostsHoldStill` keeps reading past 6 s, up to 30 s, only while either post has
under the 3 readings it asserts. It still fails with "jumped" on a move back, and with "too few readings" if they never
come. It passes in CI's `uikit list (sample board)`.

## Why
PR #10156's job failed it on all four tries with "too few readings of the post before it (1)". In attempt 2's result
bundle a reading took 2.4 to 3.8 s at the failures (0.1 to 0.5 s at the first sends), so one pair fitted in 6 s. The kept
tree and screenshot show the rows in place.

## Change
One loop condition, and the comments beside it. Test only; the app is untouched.
- Under 6 s the condition is as before. Past 6 s it goes on only while short of 3 readings, to 30 s from the tap.
- Longest added time: 24 s a send, 2 minutes over five sends, inside the 7-minute allowance on --uikit.

## Rejected
- Asserting fewer readings: two cannot show a move and a move back, which is the fault the test is for.
- Retrying: CI already retries once, and both tries failed.

## Weakest premise
Three readings seconds apart can miss a short jump that six quick ones would catch. That was already so for a run that got
3 to 5 readings in 6 s; this lets a slower run pass on the same 3. Why the simulator was slow is not known.

## Checked
- `swiftc -frontend -parse`: rc 0. No simulator run here (none on the fleet Mac while Josh is active); CI's job is the run.
