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
watched (debugPinsUntil) and only after the a11y scroll sample started it (debugDragT0 > 0, so the goto/focus samples
that share debugPinsUntil write nothing). Entries "<what>@<ms since the ask>":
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
- No change to any behaviour, Release build untouched (all inside #if DEBUG).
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
