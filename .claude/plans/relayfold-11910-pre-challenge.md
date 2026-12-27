---
pre_challenge: true
method: challenge-loop
branch: relayfold-11910
diff_hash: a6ae3c4f77595fe6904aa153fdb669fbc9fc68d1300ef00daafd11368ad1ae03
validation: passed
subdir_audit: passed
timestamp: 2026-12-27T23:59:20Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, the cap (review loops stop at 8 rounds).
**Converged:** No. Round 8 still found one WARNING. It is fixed in be131f7a7c with a test that goes red when the fix is removed, but no clean round came after that fix. The two NITs left from round 8 are on follow-up card #11914.
**Total findings:** 2 BLOCKERs and 15 WARNINGs over 8 rounds, plus NITs. Every BLOCKER and WARNING is fixed.
**Fixed:** all BLOCKERs and WARNINGs | **Deferred:** 2 NITs to #11914 | **Asked (awaiting user):** 0

Base: origin/main 91b8de3893. Head: be131f7a7c. After it, one commit adds only the plan file .claude/plans/relayfold-11910.md (no code), so the hash is restamped over it. Final validation (tools/pre-pr.sh) on be131f7a7c: 2663 tests, 2661 passed, 0 failed, 2 skipped, 153 test files and the gates, PREPR_EXIT=0.

Each fix was perturbed before it was committed: the fix removed in a scratch copy, the matching test seen red, the file restored byte for byte (cmp). Neighbouring suites on be131f7a7c, all 0 failed:
- engine/relayfold-11910: 23
- server.relayfold-11910: 1
- claimguide: 4
- defaults: 33
- messages: 212
- roomclaim-6946: 50
- instructionreread-changes-7149: 64
- doctrine-4890: 32
- create.brief-size-8735: 2
- cli.limitmsg-5805: 7
- server.msg-status-8961: 9

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
- [WARNING] Names in a different case missed the recipient's claim and earlier relays --> FIXED (3c42fca246, names resolved through limitQueueName)
- [WARNING] A message answering the post's author was refused --> FIXED (3c42fca246)
- [WARNING] Two relays in flight at once were both typed --> FIXED (3c42fca246, an in-flight mark)
- [WARNING] Held rows were not read correctly --> FIXED (3c42fca246)

#### Iteration 2
**Reviewer model:** opus
- [WARNING] Refused when the recipient had already spoken to the sender --> FIXED (cf728bc35c)
- [WARNING] A kept relay whose queue entry was lost still counted --> FIXED (cf728bc35c)
- [NIT] Refused rows were logged twice; the guide was missing a blank line --> FIXED (cf728bc35c)
- [NIT] doctrine-past.js has three extra version-69 rows --> NOT A DEFECT (they are main's own interim commits cd49eebf37 and d0b3a2e020, checked by hash; explained in version log 70 since be131f7a7c)

#### Iteration 3
**Reviewer model:** sonnet
- [BLOCKER] Real contributions about the post were refused with no way through --> FIXED (c570007400, RELAY_WAY_THROUGH in every refusal; a room post naming the sender counts as speaking to them)
- [WARNING] A claim that was given back still held relays back --> FIXED (c570007400)
- [NIT] Speed; the guide's command showed no message text; the in-flight marks became a Set; tests for held-delivered rows --> FIXED (c570007400)

#### Iteration 4
**Reviewer model:** opus
- [WARNING] A failed first relay could leave the owner with none --> FIXED (223253c363, wait for the first relay, then check again)
- [WARNING] The rules said "held back", which means kept for later here --> FIXED (223253c363, now "not sent")
- [NIT] Scan only from the post onward; a room answer under the sender's post; only a real claim reopens the post; prune marks --> FIXED (223253c363)

#### Iteration 5
**Reviewer model:** sonnet
- [BLOCKER] The post author's own follow-ups were refused --> FIXED (f8b47bc979)
- [WARNING] A relay left unsent in the input box counted as told --> FIXED (f8b47bc979, rowTyped)
- [WARNING] The outbox would retry a refused relay for a week --> FIXED (f8b47bc979, relayHeld, dropped by outboxOutcomeOf)
- [NIT] Look each name up once --> FIXED (f8b47bc979). One arm passed on an id that collided with a minted one; the relay helper now fails any arm refused by the citation check.

#### Iteration 6
**Reviewer model:** opus
- [WARNING] A member the post names was treated as a relayer --> FIXED (139cd0d0f6)
- [NIT] The guide overstated the already-told case; a room answer was missing from the guide; the in-flight refusal asked for a manual resend that the outbox already does --> FIXED (139cd0d0f6)

#### Iteration 7
**Reviewer model:** sonnet
- [WARNING] A relay citing a room post still being delivered was refused by the citation check --> FIXED (f2ec59e665, pendingPostRow)
- [WARNING] A kept relay dropped by the outbox told its sender nothing --> FIXED (f2ec59e665, a line in the sender's pane; server.relayfold-11910.test.js drains one for real)
- [NIT] One arm could not fail; one drain check only read source text --> FIXED (f2ec59e665)

#### Iteration 8
**Reviewer model:** opus
- [WARNING] Rows written while the post was being delivered sit before its row, so they were missed once the row landed --> FIXED (be131f7a7c, rows strictly later than the post's start are read too; test with a control past the window)
- [NIT] Claims never expire for this check --> DEFERRED (#11914)
- [NIT] Waiting on a relay in flight has no time limit (the existing inFlightTwin path waits the same way) --> DEFERRED (#11914)
- [NIT] Version log 70 did not explain the doctrine-past.js version-69 rows --> FIXED (be131f7a7c)
