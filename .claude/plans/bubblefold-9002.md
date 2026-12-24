# bubblefold-9002: a chat's bubbles follow their pane on a fold (kosmos#9002 item 2: measured; the fix ran green with the notes on, not yet with them off)

Pete's DuoPanesUITests.testALongBubbleFollowsItsPaneThroughAFoldAndAnUnfold (#11771, ios-duo's phone job, run
51360994437) read the long bubble's words at 340 pt beside the list (chat pane 511) AND folded alone (window 874): a fold
does not widen the bubbles. His strict XCTExpectFailure marks it. Item 2 is mine (Pete m18226); own PR on main, no
stacking (Splinter 09:02). (Done: Splinter 10:53 asked for it ready on #11771's head and pushed only after #11771 merged, which it has.)
Commit shas cited below for runs are the heads those runs built, from before the 12-24 rebase onto main; the runs keep
them, this branch does not.

## Finished looks like
- Earlier (heads be529ab199 to 1f135741b1): a MEASURING run, the notes on, read as run 51504306170 below. It is read by its notes (used w874 after the fold, an
  "upd w449>874" line, then a redraw), not by the fold check: each note updates the chat's state and so adds an update a
  person never gets, so a green fold check with the notes on cannot tell the stored width from the extra update. The
  branch stays a draft and does not merge in this state.
- Done when TWO phone-job runs with the notes OFF (the test switch removed again, 12-24) read the long bubble wider folded than unfolded (by more than
  20 pt) and back within its pane's share on the unfold, with the fold test's plain assertion green. If it stays red, the width notes (removed 12-24) are restored for one run
  before anything else changes; see "The fix" for where they are.
- Then the result goes on #9002, and Josh sees it on the Duo (the card is needs-device already).
- (Earlier, measuring only: the notes and test printouts below, merged into nothing; the PR stayed a draft.)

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

## Reading the run (the measuring run, before the fix; historical)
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

## After run 51437286640 (head 57b97d2a01, 12-23)
- Phone job, 27.2: still red, 340 of 511 unfolded and 340 of 874 folded, so the handed width did not move the bubbles.
  The fix's premise (the environment's stale width was what the redraw read) is not shown wrong by this alone, but it
  did not change the outcome, so the redraw path is now the suspect, not the width's source.
- Duo 27.0 arm: testUnfoldedListTabsInTheTrailingStrip failed with "Application has not loaded" after 292 s, a launch
  timeout in a test this branch does not touch; Duo 27.2 passed.
- As "Finished looks like" says: the width notes are back on the fold test for one run (the same widthNote calls the
  measuring run used, from 95c26630d0), with the plain check kept. Nothing else changes until that run is read.

## After run 51467174727 (head 2101bcdbdc, 12-23, the measuring run)
- Phone job, 27.2: still 340 of 511 unfolded and 340 of 874 folded. The notes after the fold read
  "chat two0 cw449 screen874 bw874 env w449 used w449" and then "cw750 ... bw874 ... used w449", with no "upd" note.
  The chat's own reading said 874 (bw874; the raw input was not printed, so "handed 874" is inferred from that reading),
  yet in the same update the coordinator's copy of the environment read 449 after the write. "used" exists only in the fixed code, so the fix was in this build.
- So writing the width into the coordinator's EnvironmentValues copy does not stick. My best reading (NOT measured):
  since iOS 17 the copy from context.environment shares a tracker that caches each key's value as it is read, and the note
  reads context.environment.paneWidth first. The same would explain the original bug.
- The change does not depend on that reading: the coordinator keeps the handed width as a plain stored number
  (handedWidth); the cells, the redraw check and the notes read `bubbleWidth` (handedWidth, else the environment's). Nothing
  writes into `environment` now. A room still passes nil and reads the environment as before.
- The notes now also print the raw input ("in w"), so the next run separates the cases: in 874 and used 874 means the
  stored width reaches the list; if the bubbles still read 340 after that, the cause is downstream (the hosting
  configuration or the redraw), not the width's source.
- One run cannot show an intermittent bug fixed (#10079's tree read 652 folded once). The proof is the notes: used w874
  after the fold, and an "upd w449>874" line followed by a redraw.

## After run 51504306170 (head 1f135741b1, 12-24, measuring, notes on)
- Green on all three arms. Phone notes after the fold: "in w874 env w874 used w874", "upd w449>874", "redraw 3 of 3 at
  w874", and the bubbles read 652 of 874 folded, back to 340 of 511 on the unfold.
- This run did NOT draw the bug: the environment also carried 874 ("env w874"). So it shows the path works once the width
  arrives; it does not show the stored width beating a stale environment. That rests on the code: the list now uses the
  input (in = used by construction), and in the bad run 51467174727 the chat's own reading in the same update was 874.
- Decided: the notes come off the fold test now, and the bar is TWO green phone runs with them off (the bug showed on
  roughly half the earlier runs, so one green is weak). Rejected: more measuring runs, since the only open question is
  how often the old failure shows, which notes-on runs cannot answer.

## The fix (this branch, after the run)
- ChatList takes `paneWidth: CGFloat?` as an input; ChatView passes `bubbleWidth`. It also takes `twoPanes`, which turns
  on the redraw on a width change, so that gate does not hang on the environment's size classes either (a chat opened
  folded, then unfolded). The coordinator keeps it as
  handedWidth, apart from its environment (see the section above; the first version wrote it into the environment and it
  did not stick), and the redraw check, the cells' \.paneWidth and the notes read it. nil keeps the
  environment's (a room's list, which passes none).
- DuoPanesUITests: Pete's XCTExpectFailure is removed, so "folded, wider than unfolded by 20" is a plain assertion, and
  the measuring switch and widthNote are off the fold test (12-24). The width notes themselves are removed from the app
  too (12-24), so the runs that count test exactly what merges; they can be restored from this branch's history: the
  commit "add challenge-loop proof file" just before "notes off the fold test" (50608f772b as of 12-24; it was
  1f135741b1 before the rebase) has them in the app and the test.
- Control: the before arm is run 51421088194 itself, without the fix: 340 folded, which this plain assertion fails
  (340 is not above 340 + 20). The after arm is a phone run with the notes off (a run with them on adds updates, see
  "Finished looks like").

## Not in this
- ios-duo on a ChatList-only change. The fix's logic is in ChatList.swift, which ios-duo's paths leave out on purpose
  (it changes most weeks, and every path starts all three hosted jobs). ChatView.swift, which hands the two inputs in,
  is in the paths. Kept: a later ChatList-only change that undoes the fix is seen on the next ready pull request that
  touches a listed path, the same trade the workflow already states for ChatList.
- A room's list through a fold. Its ChatList passes no paneWidth, so it still reads the width \.measuresPaneWidth()
  sets in the environment (RoomView.swift), the same road that lagged for a chat. Nothing has measured a room through
  a fold. Item 2 is chat bubbles; rooms are #11791 (filed and claimed 12-23).
- Why the environment lags: not established. The chat's readers of \.paneWidth found by a search on 12-23 (ChatBubble,
  BubbleText, the files and question bubble backgrounds, MessageTableView) are drawn from itemView, in the list's rows,
  so they now get the input's width. A reader outside the rows would still see the lagging value; none was found.
- The width notes: removed from the app and the test on 12-24, before the runs that count (see "The fix").
- (Superseded by the run above.) A first fix (hand ChatList the width directly) was dropped before any push on the
  review argument that the handed width and the environment value are the same expression in the same pass. Run
  51421088194 showed them arriving different, so the fix is back, measured this time.
- The measuring notes in Release: they are Debug only or nil there. The fix itself (the two inputs) is in Release and
  changes shipped behaviour: that is its point.
- Booting a simulator on the fleet Mac (never): hosted Macs only.

## Weakest premise
- That the stored width fixes the fold. Two earlier forms of the input fix ran red (51437286640, 51467174727); the second
  showed the width written into the coordinator's environment reading back as 449. The current form (handedWidth, never
  written into the environment) ran green once with the notes on (51504306170), on a run where the environment also carried
  874, so it has not yet met the stale case. If a notes-off run still reads 340 folded, the notes come back from history
  for one run before anything else changes.
- That a phone is unchanged. On a phone both inputs equal what the environment already gave (the screen's width, no two
  panes), so its redraw gate and its cells' width do not move; no phone run has checked it yet.
