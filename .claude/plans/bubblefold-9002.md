# bubblefold-9002: a chat's bubbles follow their pane on a fold (kosmos#9002 item 2: measured, then fixed)

Pete's DuoPanesUITests.testALongBubbleFollowsItsPaneThroughAFoldAndAnUnfold (#11771, ios-duo's phone job, run
51360994437) read the long bubble's words at 340 pt beside the list (chat pane 511) AND folded alone (window 874): a fold
does not widen the bubbles. His strict XCTExpectFailure marks it. Item 2 is mine (Pete m18226); own PR on main, no
stacking (Splinter 09:02). Splinter 10:53: have it ready on #11771's head, push only after #11771 merges.

## Finished looks like
- This PR (measuring): one hosted run of ios-duo's phone job prints, at unfolded, folded and unfolded again, the chat's own
  reading (two panes or not, its measured width, the screen's, the width it hands its bubbles), the width ChatList received
  in its environment, whether it redrew and how many cells, and what the test's bubble check matched (count, widest label,
  frame). From those lines the cause is one of: the chat never computed the folded width; the list received it and the
  cells did not re-lay out; or the check measures something else. "Computed but not received" is not told apart here:
  the chat sets the environment from the same bubbleWidth in the same pass, so the two values printed side by side can
  only agree when the note fires.
- Then, on this same branch before it leaves draft: the fix from the measured cause, with Pete's XCTExpectFailure removed so the check is
  strict, and a control that shows the check can still go red. That fix also takes KOSMOS_SAMPLE_WIDTHNOTE off the fold
  test, so the permanent check runs without the notes' extra update passes.
- Josh sees it on the Duo (the card is needs-device already).

## Steps
1. Debug-only width notes in ChatList (KOSMOS_SAMPLE_WIDTHNOTE, reported through sampleA11y): make, each environment width
   change, each redraw with the two tallest rows' heights, and a second later the same two rows' heights and the list's
   width. Done (95c26630d0). Height, not cell width, since a cell is always the list's width; the same rows, not a sum
   over whatever is on screen, since the fold changes which rows are visible.
2. The chat's own reading handed to ChatList as a Debug-only string (sampleWidthWhy; nil unless KOSMOS_SAMPLE_WIDTHNOTE is set), noted with
   the environment width it arrived with; the test prints what widestMessage matched. The redraw count is Debug only.
   Done (412ff10df2).
3. Draft PR, Baron's ui-ready (ios-duo runs only with it; ChatList.swift is not in its paths, ChatView.swift and
   DuoPanesUITests.swift are), read the UI-NOTE lines.

## Reading the run
- The notes change what they watch: each note sets the chat's sample state, which redraws the chat and runs ChatList's
  update again, so this run has update passes the failing run (#11771) never had. Pete's strict XCTExpectFailure is what
  shows it: if the fold check PASSES on this run (the wrapper goes red), the measurement changed the result. That is a
  finding about timing (a missed update), not a fix, and the notes printed beside it say which pass did it. This PR
  does not merge in its measuring state, red or green: it stays a draft, the result goes on #9002, and it merges only
  once the fix has taken the notes off the fold test.
- The label holds the last 12 notes. A fold can produce several widths in a row, so a step's early notes (make, the
  first chat reading) can be gone by the time it is read, even at the first step; the test prints the label at each of
  its three steps.

## What the run read (ios-duo 51421088194, 12-23, phone job, 27.2)
- Unfolded: `chat two1 cw449 screen874 bw449 env w449`. Folded: `chat two0 cw449 screen874 bw874 env w449`, then
  `chat two0 cw750 screen874 bw874 env w449`. Bubble text 340 of 511 unfolded, still 340 of 874 folded.
- Each of those notes is written inside one ChatList.updateUIView: `bw` is the chat's handed width carried in through an
  input (sampleWidthWhy), `env` is the same update's context.environment.paneWidth. **So, in the same update, the input
  carried 874 and the environment carried 449.** The cause is "computed but not received": the chat computes the folded
  width, and the \.paneWidth it sets does not reach the list. Why the environment lags is not established.
- That refutes the review argument that dropped the first fix (below): the handed width and the environment value are
  the same expression, but they did not arrive as the same value.

## The fix (this branch, after the run)
- ChatList takes `paneWidth: CGFloat?` as an input; ChatView passes `bubbleWidth`. The coordinator puts it into the
  environment it keeps (so the redraw check, the cells' \.paneWidth and the notes all read it). nil keeps the
  environment's (a room's list, which passes none).
- DuoPanesUITests: Pete's XCTExpectFailure is removed, so "folded, wider than unfolded by 20" is a plain assertion, and
  KOSMOS_SAMPLE_WIDTHNOTE, widthNote and matched come off the fold test. The width notes stay in the app (Debug only,
  off unless the switch is set) for the next measurement; the chat note now prints the environment's width and the width
  used side by side.
- Control: the before arm is run 51421088194 itself, without the fix: 340 folded, which this plain assertion fails
  (340 is not above 340 + 20). The after arm is the next ios-duo run on this head.

## Not in this
- (Superseded by the run above.) A first fix (hand ChatList the width directly) was dropped before any push on the
  review argument that the handed width and the environment value are the same expression in the same pass. Run
  51421088194 showed them arriving different, so the fix is back, measured this time.
- Release builds: every addition is Debug only or nil in Release.
- Booting a simulator on the fleet Mac (never): hosted Macs only.

## Weakest premise
- That the notes separate the three causes. If the chat computes the folded width, the list receives it and redraws, and
  the check still reads 340 on a bubble, the cause is the hosted cell's layout, which these notes name but do not explain.
