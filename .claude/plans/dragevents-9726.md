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
- mv:<o|f|w|a|n> for the first 6 moves seen by scrollViewDidScroll: own, finger, window open, ask waiting, no ask;
- finger (scrollViewWillBeginDragging), end:<how>[:kept][:dragged] (scrolled), newest (toNewest stop),
  goto, rowsabove, dropped (the other places that reset dragged).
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
