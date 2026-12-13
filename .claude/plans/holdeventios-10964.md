# holdeventios-10964: the iPhone task page can clear a hold's outside event

## Finished looks like
On the iPhone task page, a hold that waits for an outside event (#10951) shows "An outside event" in Wait for; choosing
"Nothing in particular" and Save clears the event and keeps the hold (the body sends no `until`), as the board does. A
reason-only edit keeps the event; another task or time replaces it. "An outside event" is never offered when none is
stored. ios/LogicTests/taskpage covers each arm, and the iPhone CI jobs build and pass.

## Decisions (mine, reversible)
- `Board.HoldFor` gains `.event`, words "An outside event" (the board's option text, pinned against web/index.html).
- The menu lists `holdForChoices(stored:)`: the three choosable kinds, plus `.event` last only while the stored hold has
  one (the board appends its option the same way). Rejected: filtering `allCases` in the view (the logic would not say it,
  so no logic test could pin it).
- SwiftUI's menu Picker has no per-item disabled state I can rely on, so `.event` is listed while stored rather than
  disabled. Choosing it again only returns to what is stored (same wait, Save off), so it is never a new choice; and
  `holdReady` refuses `.event` over any other stored wait. Weakest premise: that a person never reads the listed item as
  something to pick. It reads as the current value, which it is.
- `taskHold` reads the stored kind in the board's order: task, then event, then time.
- `holdSameWait(.event, .event)` is true: the event's words are not the form's to change.
- The save body needed no change: an unchanged wait sends `untilRaw` back whole (keeps the event); `.nothing` sends no
  `until` (clears it).

## Verify
- run-taskpage.sh on a frozen copy of the commit, through queued-heavy (swiftc for macOS; no simulator): PASS 1288/1288.
- Control: the same tests with only the event reading removed: 4 targeted FAILs.
- The iPhone UI jobs on the PR (Baron's ui-ready) build the view.

## Review round 1 (opus, blind): 0 BLOCKERs, 0 WARNINGs, 1 NIT
- [NIT] "An outside event" can be picked in the phone's menu, where the board's option is disabled. LEFT: the app targets
  iOS 16 and `.selectionDisabled` is iOS 17, and the reviewer could not say a menu-style Picker honours it; I cannot see
  it on this Mac (no simulator). Picking it only returns to what is stored (`holdSameWait` true against the base), so
  Save stays off and no wrong body can be sent; the reviewer confirmed that path. What would change my mind: a person
  reading it as a new choice, seen on a real phone or in Baron's UI run.
- Server side, checked from source after the round: a screen hold (`viaScreen`) with no `until` reaches
  engine/tasks.js setOnHold's `want = ... : null`, so the condition is cleared and the hold kept, as the board relies on.
