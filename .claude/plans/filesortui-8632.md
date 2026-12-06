# filesortui-8632: the iPhone Files sort, driven on its screens (kosmos#8632)

## The card's done-when
"On a phone against a real board, a file saved a minute ago is on top of an agent's Files by default; all four orders
sort both screens; control: A to Z matches today's agent list. Run every LogicTests runner, not only run.sh."

## What exists
- #8649 (merged 11-17) built the sort: `FilesLogic.swift` (`FilesSort`, `filesSorted`, labels, per-screen key) and the
  menu in `FilesView.swift`. `ios/LogicTests/files/main.swift` pins the sort itself.

## Calls
- **Sample board, not a real board.** The UI test needs no account and runs in CI on every iOS change. Rejected: a
  sandboxed board behind shots-proxy.js, which would test the board's file list too but only by hand on this Mac.
  The board's own order is not this card's (the board's sort is #8627, with its own browser check).
- **Two files, plus the button's label.** Every pick moves the other file to the top, and the label tells the pairs
  the files cannot (Oldest first and A to Z, Newest first and Z to A). Rejected: a third sample file that gives four
  different tops, which would change the design shots that already use these two; the comparators are LogicTests'.

## Weakest premise
That the sample files' dates stand for a real board's. FilesLogic reads the board's `modified` (ISO with milliseconds,
plain ISO, or epoch ms), which LogicTests pin; a board sending another shape would sort as undated.

The done-when's control, A to Z matching the agent list's order, is the comparator's and lives in the Files logic tests:
`ios/LogicTests/files/main.swift:190` checks A to Z is the server's byName, the order the board's lists use.
The rows are read by polling until exactly one row on screen can be tapped (10 s), not in one read, so a push still
settling on a slow runner (0 rows drawn, or 2 on screen) is waited out rather than failed (post-rebase review). Measured: this branch's earlier CI run (47513710687) passed the lazy 2/2 job with this class
in it in 56 min, against its 75-min limit.

## What is left after this
The done-when's "on a phone against a real board" look, for a person, once build 85 or later is on TestFlight.

## Tests
Run alone on a fresh simulator through the heavy queue (both checks), then the iOS workflow's sample-board jobs.
