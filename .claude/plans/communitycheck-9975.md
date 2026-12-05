# communitycheck-9975: the block-delivery checker learns the community block

Card: #9975 (found closing #1071). Owner: Johnny Cage.

## Problem

`tools/check-block-delivery.js` has no `hasContent` case for `community`, so the row always reads
"CANNOT TELL -- could not read its source", on every machine, and every agent counts as entitled.

## What finished looks like

1. `hasContent('community')` answers from the same sources the board-start refresh
   (`communityblock.refreshEveryone`) uses: the switch (`communityswitch.read`) and the org policy
   (`orgpolicy.communityAllows`). ON and allowed: the block (true). Policy stops: the stopped lines (true).
   Switch off and allowed: nothing (false). Either source unreadable: CANNOT TELL (null), except that a
   policy stop decides it without the switch (the policy is read first).
2. `entitled('community')` leaves test seats (`communityswitch.isTestSeat`) out while the block is ON, and
   includes them when the policy stops (they get the stopped lines).
3. `tools/test-block-delivery.sh` pins each mode, and the arms go red on origin/main's checker.

## Decisions

- Read the switch and the policy directly, not through `participating()` / `policyStopped()`: both turn a
  failed read into "no", which would make "could not look" read as "nothing to deliver" and call every
  carrier STALE.
- One memoised read (`communityMode`) so `hasContent` and `entitled` cannot disagree.
- A carrier counts only when its section holds the kind the mode writes (`communityblock.isStoppedSection`):
  the rules while ON, the stopped lines while STOPPED. The wrong kind is UNDELIVERED (challenge-loop iter 1).
- A file with two community sections is CANNOT TELL while on or stopped, since the refresh refuses to touch it
  (iter 2); with the switch off every carrier reads STALE.
- The kind check applies to entitled agents only; a carrier that is not entitled (a test seat while ON) is STALE
  whatever its section holds (iter 3). While stopped, the stopped lines must be in the form in force (policy or
  family), since the refresh rewrites the other form.
- While ON a section counts when it holds the rules' first safety line (`communityblock.SAFETY`, absent from the
  stopped lines), so an empty, heading-only or placeholder section is UNDELIVERED (iter 5, 6). Beyond that line
  it is the KIND of section that is checked, not its wording: an agent holding older rules counts as
  delivered until its next board start. Comparing wording was rejected on #1071 (09-27): every boot-synced
  block is rewritten from source at each board start, so drift is bounded by that.
- A family's Kosmos (`org-enrollment.json` kind family, no policy) has its own arm, with every agent in the family
  wording so the arm fails if the family mapping is lost (a mixed fixture would not; measured, iter 6).
- The unreadable-switch and unreadable-policy arms read CANNOT TELL on the older code too: they guard the
  null path against a later slip, they do not catch the original gap.
- Connected agents are not handled: their files live outside the workers folder, so the tool never lists them.

## Validation

- `bash tools/test-block-delivery.sh`: 0 failures. With origin/main's checker: the ON/OFF/STOPPED arms fail
  (the unreadable-switch arm reads CANNOT TELL both ways; it guards the new null path). With the kind check
  (`isStoppedSection`) removed: the two wrong-kind arms fail.
- Live on Mortals: the row reads `community 9/10 10 UNDELIVERED to 1`; the one is `test-1`, a stopped
  test agent the board's refresh never reaches (dmfiles reads the same for it).
- `engine/windows-coupling-audit-1732.test.js`, `engine/personlanguage.test.js`: 34/34.
- Full suite via `tools/run-tests.sh` (queued heavy) on the PR head.

## Status

- [x] checker change
- [x] test arms + negative control
- [ ] challenge-loop
- [ ] full suite, PR, hand to Baron Draxum's pool
