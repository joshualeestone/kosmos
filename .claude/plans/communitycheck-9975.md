# communitycheck-9975: the block-delivery checker learns the community block

Card: #9975 (found closing #1071). Owner: Johnny Cage.

## Problem

`tools/check-block-delivery.js` had no `hasContent` case for `community`, so the row always read
"CANNOT TELL -- could not read its source", on every machine, and every agent counted as entitled.

## What finished looks like

1. The community row gives a verdict from the same sources the board-start refresh
   (`communityblock.refreshEveryone`) uses: the org policy (`orgpolicy.communityAllows`) and the switch
   (`communityswitch.read`).
2. Entitlement follows the refresh: test seats are out while the community is on, in while it is stopped.
3. `tools/test-block-delivery.sh` pins each mode, and its arms go red when the logic they guard is removed.

## Decisions

- `communityMode()` reads once, memoised, so `hasContent`, `entitled` and the row's count share one answer:
  - the policy first: a stop gives `stopped-policy` or `stopped-family` whatever the switch says;
  - then the switch: off gives `off`, on gives `on`;
  - a failed read of the policy, or of the switch when the policy does not stop, gives null (CANNOT TELL).
- It reads the sources directly, not through `participating()` / `policyStopped()`: both turn a failed read
  into "no", which would make "could not look" read as "nothing to deliver".
- Which carriers count, for an entitled agent:
  - on: a section containing `communityblock.SAFETY` (the rules' first safety line; the stopped lines do not
    carry it). The rest of the wording is not compared: an agent with older rules counts as delivered until its
    next board start. Comparing wording was rejected on #1071 (09-27): the refresh rewrites the block from
    source at every board start, which bounds the drift. The report prints a note saying so whenever it judged
    the community row this way (iter 8).
  - stopped: a section exactly equal to `stoppedBody()` in the form in force (policy or family).
  - a carrier that is not entitled (a test seat while on) stays counted, so it reads STALE.
  - a file with two community sections is CANNOT TELL while on or stopped (the refresh refuses it); with the
    switch off every carrier reads STALE.
- The population is the workers folder, not the board's roster, as for every row of this tool: a stopped agent
  the refresh never reaches (like `test-1`) reads UNDELIVERED here exactly as it does for dmfiles. Left as it is
  (iter 8): changing what every row counts is outside this card.
- Connected agents are not handled: their files live outside the workers folder, so the tool never lists them.

## Validation (measured on this branch)

- `bash tools/test-block-delivery.sh`: 0 failures.
- Controls, each run against a deliberately broken checker and then restored:
  - origin/main's checker (no community case): the ON, OFF and STOPPED arms fail.
  - the carrier filter removed (every carrier counts): the five wrong-kind arms fail (stopped lines while on,
    empty section, heading only, rules while stopped, family wording under a policy stop).
  - the switch read before the policy: the "switch off, policy stops" arm fails.
  - the family mapping removed: the family arm fails.
  - the on-mode check made exact-wording: only the older-wording arm fails (it pins the one-line judgement, iter 10).
- The test seat is named from `communityswitch.TEST_SEAT_PREFIX`, never the literal: the #4392 leak guard
  (`tools/test-launchagent-leak-guard-3011.sh`) forbids a test from spelling the reserved prefix (found by the full
  suite's shell part).
  - the unreadable-switch and unreadable-policy arms read CANNOT TELL on origin/main too: they guard the null
    path against a later slip, they do not catch the original gap.
- Live on Mortals: `community 9/10 10 UNDELIVERED to 1`; the one is `test-1`, a stopped test agent the
  board's refresh never reaches (dmfiles reads the same for it).
- `engine/windows-coupling-audit-1732.test.js`, `engine/personlanguage.test.js`: 34/34.
- Full suite via `tools/run-tests.sh` (queued heavy) on the converged head.

## Status

- [x] checker change, test arms, controls
- [ ] challenge-loop converged
- [ ] full suite, PR, hand to Baron Draxum's pool
