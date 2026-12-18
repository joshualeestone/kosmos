# dmpinlogic-11146: run the current-decision strip's focus code in a UI test

Card: kosmos#11146 (iPhone current decision). Its race rules already became tested pure functions (PR #11164) and the
first-frame cap is fixed (PR #11167). Left on the card: round 8's warning that **no test runs the focus code**. The only
checks of `wantPinFocus`, `pinShown`, `pinGone` and `setPinFocusSoon` read their source text, so focus code that never
runs, or never lands on its button, would pass.

## Change

- `ChatView` (Debug only): with `KOSMOS_SAMPLE_DMPIN_FOCUS=1` it keeps a list of each focus `setPinFocusSoon` set
  (`set undo`, `set unpin`) and each value the `@AccessibilityFocusState` binding then held (`now undo`, `now none`), shown as
  the label of a hidden 1 x 1 element `sample-dm-pin-focus`. Same pattern as `sample-a11y-scroll` (kosmos#8221).
- `ChatView`: `KOSMOS_SAMPLE_NOPINFOCUS=1` (Debug) makes `wantPinFocus` return at once, so no focus is asked for at all (the control). Release reads `false`.
- `DmPinFocusUITests` (new, 2 checks), on CI's hosted simulator:
  1. Unpin, then the report shows `set undo`; Undo, then it shows `set unpin` after the `set undo`. Each is read as
     soon as it appears, so a later stray set is not seen (round 6 dropped the waits that tried, as they raced the 8 s Undo).
     The report reads `nothing` before any step (control).
  2. Control: with the request off, the same steps set no focus.
  Only the `set` steps are asserted. Which button each value is bound to stays with the LogicTests source checks.
- `ios/tools/ui-sample.sh`: the class on its own line in the plain arm's list (2).
- `ios/LogicTests/main.swift`: the source checks of `wantPinFocus` and `setPinFocusSoon` updated to their new bodies, and
  a check that the control flag is `false` outside Debug.

## Fail direction

The report and the control exist only in Debug builds and only with their sample variables set. A release build runs the
same focus code as before, with one `if false` added.

## Weakest point

VoiceOver does not run on a simulator, so this shows the app ASKED for focus on the right button and whether the binding
kept the value. It cannot show VoiceOver moving, or whether the announcement posted just before is cut short. That half of
the card stays for a phone with build 91 or later.
Also: each line added to the report is a state change, so the Debug app redraws the chat once per focus set, which a
release build does not. A rebuild-timing fault in the strip could be hidden or caused by those redraws. The `now ...` lines are printed as a UI-NOTE and not asserted: without
VoiceOver, SwiftUI may not keep an accessibility focus value, and that is a fact to record, not a failure.

## Rejected

- Asserting the `now` lines: would fail on a simulator for a reason that says nothing about a phone.
- Running it on the fleet Mac's simulator: not allowed while Josh uses Kosmos. CI only.

## Kill condition

If the UI run shows `set undo` never appears even with the request on, the focus code is not reached in the real app,
which is a product bug for this card, not a test bug: fix the code, do not loosen the check.
