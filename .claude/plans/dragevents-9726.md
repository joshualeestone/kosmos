# kosmos#9726 step 2: the person's-scroll event log in the a11y scroll sample

## Why
Measured 12-09 (on the card): 8 A11yScrollUITests tests fail 2 to 7% each, every one on the shared CONTROL
"the person's-scroll window never opened ... dragged false", and each passed on retry. The report says the window
never opened but not why. The causes it cannot tell apart:
1. the ask never reached the coordinator (personScrolls not wired, or the sample raced the list's creation);
2. the ask was let go (personScrollAsk timed out) before the scroll's first move, e.g. a stalled main thread;
3. the first move was read as the list's own write (pinning, applying or laying) or as a finger's;
4. something ended the ask first: a scroll end (scrolled), a jump to the newest, a go-to, rows landing above;
5. the window opened and something then reset it (only the "window" field would read true then; listed for completeness).

## What
DEBUG-only, in ios/Kosmos/ChatList.swift Coordinator: a bounded log (24 entries) written only while the sample is
watched: from the ask (debugDragT0 set) until the report is written (debugDragT0 back to 0), so the goto and focus
samples write nothing. Entries "<what>@<ms since the ask>":
- ask (personScrollStarted), askgone (its timer let it go), open (personScrollOpened), lapse (window let go);
- mv:o:<p|a|l> for the list's own first 4 moves (pinning, applying, laying out), and mv:<f|w|a|n> for the first 6
  other moves (finger, window open, ask waiting, no ask), capped apart so own moves cannot use up the slots of the move
  that decides; the letter and the open check share one clock read;
- grace (stall grace), lapse and lapse:finger (the window closed, a finger holding the list);
- finger (scrollViewWillBeginDragging), end:<how>[:kept][:person] (scrolled; person = the end counted as the person's),
  newest (toNewest stop), goto, rowsabove and dropped (logged where the ask and window are cleared, before the layout's
  own moves), rowsreset (the drag let go after rows landed above).

Reported as one word "events a/b/c" (or "events none") placed before "newest shown", since the test reads the last
word as "from the end" and finds keys by their first occurrence. No spaces or commas inside it ("to top" -> "to-top").

ios/KosmosUITests/A11yScrollUITests.swift: the format comment names the field. Every failure message already prints
the whole label, so no assertion changes.

## Not done
- No change to any behaviour. The log is all inside #if DEBUG; Release only reads the ask's age into a constant first,
  with the same open decision.
- No cause fix: that waits for a failing CI run with this log.

## Verification
- Simulator SDK build, Debug and Release (the CI step), on this Mac.
- The iPhone UI line (Pete's), ui-ready by Baron: the A11yScroll tests stay green and their UI-NOTE lines show the
  events field filled (a passing run must read e.g. "ask@0/mv:a@..@/open@.."), which is the control that the log
  writes at all.

## Review round 1 (blind, Opus), all taken
- [WARNING] own moves used up the 6-move cap: now capped apart.
- [WARNING] "o" merged pinning/applying/laying: now o:p/o:a/o:l.
- [NIT] rowsabove/dropped logged after the moves they cause: moved to where the window is cleared.
- [NIT] lapse with a finger and stall grace unlogged: logged.
- [NIT] :dragged after the reset said nothing beyond :kept: replaced by :person (the value before).
- [NIT] letter and check read the clock apart: one read.

## 2026-12-20: rebased onto main, three commits squashed to one
- Still needed: of the 50 newest passing iOS runs since 12-13, 45 ran this class and 8 of those hid "window never
  opened" behind a retry (counts on the card).
- Conflicts were all with kosmos#11220 (releasedToEnd, landedInBounce): its resets and this log's lines sat on the same
  lines. Both are kept at each of the five places; the count of reset pairs is 9 on main and 9 here.
- No new event for releasedToEnd or landedInBounce: neither decides whether the window opens.
- Not built on this Mac (no simulator or xcodebuild here, a fleet rule since 12-12): type-checked against the simulator
  SDK in both modes, and CI builds it.

## Review of the rebased branch, round 1 (blind, Opus): no BLOCKER, no WARNING
- Taken: askgone and mv:n said more than they knew; a full log now ends in "more"; a test now fails if a window opened
  and the log does not show it; the Release sentence above; the commit subject.
- Not taken: a timestamp in this file's name (most plans here have none); the window letter and the open check each read
  the clock in the by-the-clock arm (Debug only, needs a move in the same microseconds as the window's end).
- The first validation was red on ios.privacy-manifest-7352 only: an ignored ios/build folder left in this worktree by the
  12-09 simulator build. Removed.

## Round 2 (blind, Sonnet): one WARNING, taken
- The new check could fail on correct code: the log closed at the end of the watch, the window flag is read 0.1 s later, so
  a window opened in between had no "open" entry. The log now stays open until the report, and closes with it.
