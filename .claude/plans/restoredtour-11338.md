# restoredtour-11338: no beginners' tour over a restored Kosmos (kosmos#11338)

## Done when
- A Kosmos made by a restore opens with nothing over it, and starting its first agent brings no tips by itself.
- An empty new Kosmos still gets the tour.

## What was wrong
The tour is for somebody new, and the page takes "no agents at the board's first answer" for new. Restored agents are
stopped and kept in their own list, so the count is 0. What was seen (`tips.json`) is per Kosmos and is not in a backup.

## Decisions
- `GET /api/tips` gains `restored` (engine/restoredagents.isHere), and the page then treats the board as one that already
  had agents when it opened. That path exists and is tested (T23, T26): no tour, no tips that start by themselves.
- Not written into the restored Kosmos as "tour seen": the smaller tips would then start instead.
- Not by turning tips off: that is the person's setting. The Settings switch is unchanged.

## Weakest premise
That somebody who restores knows Kosmos already. A backup can be restored only with a recovery code made on a Kosmos they used.

## Checks
- docs/browser-checks/render-help-tips-3574.js T36, with a control: the same empty board, not restored, shows the tour.
- server.test.js, the tips route: false on an ordinary board, true on a restored one.
- Both were seen to fail with the page's line removed, with the server answering false, and with it answering true.
- A real restore from 0.8.63, opened with the released code (tour over it) and with this branch (nothing over it).

## Review round 1 (sonnet, blind): no blocker, no bug
- Fixed: after a failed read, a save could be the page's first answer, and it did not say the Kosmos is restored. It does now
  (T36, seen to fail without it).
- Fixed: the control left a new board open while an agent was added, which could have saved the tour as met into T27's store.
- Kept: a restored Kosmos never starts a screen tip by itself, as on any board that already had agents.

## Review round 2 (opus, blind, whole branch): no blocker, no bug
- Fixed: T36's first arm now needs the board's own answer, not an empty list that was never filled. Two comments corrected.
- Kept: if the restore mark cannot be read at all, the board counts as restored and only the tour is lost.
