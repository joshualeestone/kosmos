# iPhone Today: say when an agent's messages are stuck (kosmos#11212)

## Problem
For an agent whose messages are not getting through, the Mac sends `needsReason: "other"` beside a `deliveryStall`. Today
read only `needsReason`, so it said "Kosmos needs you to look at it." The web board's Issue filter (`boardWhyOf`, #10747),
and the phone's own room notice and Tasks (#10057), say "Messages sent to it are not getting through. Open it to see what
it shows."

## Decision (Liu Kang, 2026-12-15)
The phone does what the web board does, with no engine change: reason `other` (or one the phone does not know) plus a
stalled delivery reads as the stall. An exact reason is kept. `other` with no stall keeps the general line.

Rejected: the engine sending `delivery_stall` as Today's reason. It also works, but changes what every reader of
`needsReason` gets for a wording only the phone lacks.

## Change
- `TodayLogic.swift`: the `delivery_stall` row in `todayWhy`, and the rule in `todayReason`, which reads the
  `Agent.deliveryStall` the phone already has (#7421).
- `LogicTests/main.swift`: stuck, stuck with an unknown reason, stuck with no reason, stuck with an exact reason, and the control with no stall.
- `web.boardissuewhy-10747.test.js`: Today has every reason in the page's `PJ_NEEDS_WHY`, with its words and button.

`BoardRoom.swift` is not touched (Sonya Blade's #11153 and #10673 are in the rooms).

## Finished when
- Today words `other` plus a stall as the board does.
- `other` with no stall keeps "Kosmos needs you to look at it."
- The logic tests cover both and fail when the rule is removed or widened.

## Not covered here
The screen itself: this Mac has no iPhone simulator. The UI run waits for the `ui-ready` label, in the order Liu Kang sets.

## Weakest premise
That a person who opens Today is better served by the stall's words than the general line. #10747 already chose that for
the web board.
