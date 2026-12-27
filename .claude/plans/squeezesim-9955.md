# squeezesim-9955: walk kosmos#9955 on the hosted simulator

Card: kosmos#9955. On Josh's phone (12-04), in landscape with the keyboard up, the chat list had no height, the "no
message on screen" check reported a blank, and its banner read as a failed send. The fix shipped (the check skips a
list the keyboard left under 1 pt: Board.squeezedByKeyboard / squeezeHeld, ChatView's squeezed). The card is
needs-device. Splinter's ask (12-26): a UI test on the hosted simulator, its result on the card, saying a simulator is
not a phone.

## Finished looks like

- A UI test turns Dana's chat to landscape, brings the keyboard up, types eight lines so the box grows to its most,
  reads the list's height as under 1 pt, waits 4 s (well past the half-second confirmation and the one-second look
  again), and sees no banner, with the list still squeezed, and the Debug mark the check leaves when it skips a
  squeezed list.
- The mark: a Debug-only 1 pt element (`sample-squeeze-skip`, with the other sample marks in ChatView), set each time
  the check takes its squeeze skip (the branch that traces "diag: keyboard leaves the list no height, not acting"),
  sample agents only. Nothing in a Release build.
- A control: the same banner query finds the sample banner (KOSMOS_SAMPLE_DIAG=1), upright and again after the same
  turn, keyboard and eight lines (its list height is printed: the banner takes room above the list there).
- The result goes on the card; needs-device stays.

## Rejected

- A design shot: the picture is a keyboard over a box with no messages. No DesignShotsUITests change, so the run
  keeps no picture of it (this class runs on the plain arm, which exports none); the card gets the result only.
- Failing when the case is not reached: the test skips instead, and says why: the simulator left the
  list some height, or stopped listing the list (both with the box shown to be at its most and the keyboard up), or
  the mark was not seen (the check never looked, backed off later, or the mark is not listed).
  A banner before either of the first two skips still fails: it is the same false report.
  On a green run ui-sample.sh prints the skip's words in its SKIPPED line (cut at 300 characters); once the list
  is read (or found unlisted), the UI-NOTE line carries the list height, window size, keyboard and box heights and whether a banner shows.
- A timestamp in this plan's file name (the repo CLAUDE.md asks for one): about 90 per cent of the repo's plans have
  none, and the review proof finds the plan by branch name.
- A run with the fix switched off: the mark already tells a skip by the fix from a check that never looked, which is
  what that run would have shown, without a second switch inside the check.

## Weakest premise

Three, each read from the first hosted run. First, that XCUITest still lists the chat list once it has no height; if
it drops it, the test skips saying so, with the box shown to be at its most. Second, that the check
looks at all on a hosted simulator: its rows can stay counted as on screen, and then the test skips saying the mark
was not seen. Third, that the
simulator reaches the squeeze: Josh's phone had a 309 pt keyboard, and a simulator in landscape may leave the list
some height even with the box at its most. If it skips, the card says so and needs-device stays the only way to see it.

## Order

ui-sample.sh is shared with tonight's iPhone PRs (Baron's line). No PR until Baron gives this one a turn.
