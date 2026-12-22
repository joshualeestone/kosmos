---
pre_challenge: true
method: challenge-loop
branch: howgoingios-11730
diff_hash: def5d18ac7b82135c9f5e66fba63223f28a045ae10c97c2d3d4a6c052955bae7
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T21:59:47Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap: past round 8 only an open BLOCKER continues, and none is open)
**Converged:** No. Round 8 found 2 MINOR. One is fixed (e92f345cac). The other is deferred and written on the card. No round 9 ran.
**Total findings:** 0 BLOCKER, 5 MAJOR, 17 MINOR (rounds 1 to 8)
**Fixed:** all but one MINOR | **Deferred:** 1 MINOR | **Asked (awaiting user):** 0

**Deferred MINOR (round 8):** a send that fails while a reply is being read, before any ask, becomes the baseline; an ask then Cancel leaves those words in the box. The fix is a saved pre-send box in go(). Recorded on kosmos#11730.

**Validation (focused; CI runs the iOS jobs), on the rebased head 588d32750e:**
- The rebase onto origin/main (after #11701 merged) left all 9 code commits patch-identical (`git range-diff`: 9 `=`); the plan file was added after it.
- `bash ios/LogicTests/run-talk.sh`: VERDICT PASS 102/102. CI then found that 18 runners compile BoardClient.swift without TalkLogic.swift; readProgress now takes the request builder, and all 18 runners pass.
- CI also found the request undeclared in server.ios-routes-6838; declared in SITES. 117 node test files that read the iOS source: 1364 pass, 0 fail, 20 skipped.
- Simulator SDK build of the Kosmos target (as CI's step, CODE_SIGNING_ALLOWED=NO): BUILD SUCCEEDED after every round.
- No UI test: Talk cannot start in the simulator (microphone and speech permission), as for #11644. Recorded on the card.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 6 MINOR. An unheard answer was lost; a send failing during the ask showed Sent; the ask was not announced; the bar could squeeze End; the route was not yet on main (ordering); the tests did not cover the state machine. Fixed in d9bbce7cc3, apart from the ordering, which is the merge order.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 MAJOR, 3 MINOR. The held failure line hid the countdown and Not sent; a failed send was lost after a card; VoiceOver into an open mic; the icon's 44 pt target. Fixed (0761897d8e).

#### Iteration 3
**Reviewer model:** opus
**New findings:** 2 MINOR. Accessibility-size layout; a false "Sent" in the VoiceOver wait. Fixed (e164292f06).

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 MAJOR, 2 MINOR. Typed words during the ask counted down; the chosen wait could say Sent; the mic could open over VoiceOver. Fixed (22cc7f1fe9).

#### Iteration 5
**Reviewer model:** opus
**New findings:** 1 MAJOR, 2 MINOR. Cancel after a Not sent no longer cleared the failed words (a regression of round 4); choseWait outlived the mic; dead code. Fixed (e3c9010200).

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 2 MINOR. An edit could hide a failed send; a waiting return rebased and Cancel erased a typed draft. Fixed (c36f37d67a).

#### Iteration 7
**Reviewer model:** opus
**New findings:** 2 MAJOR, 1 MINOR. A failed send hidden from listening; the VoiceOver wait overwrote a latched Not sent; a failure during a card. Fixed (e520c2fcc4).

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 2 MINOR. A false Not sent for a draft matching an earlier send (fixed, e92f345cac); Cancel after a failure during a reply reading (deferred, above).
