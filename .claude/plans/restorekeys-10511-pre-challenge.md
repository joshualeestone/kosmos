---
pre_challenge: true
method: challenge-loop
branch: restorekeys-10511
diff_hash: 3400118898538a8fd1b5883b773e964867954cebc02e7d5575323e69caa67805
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T18:50:46Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes (iteration 8: every new finding deferred on reading the code, none needing a change)
**Total findings:** about 44 actionable across eight rounds (0 BLOCKERs after round 1's design change; WARNINGs and CONVENTIONs as below), plus NITs
**Fixed:** all but those deferred below | **Deferred:** 7 | **Asked (awaiting user):** 0

Each round's full report is kept beside the run: /Users/agent1/.cache/review-10511-r1.md to r8.md.
Validation (browser-check render-community-switch-4288 plus the full pre-PR sequence and audit) passed on
5f9ebc4438 and on the final head 4a05549fc6.

**Self-generated lines:** not measured by the blame lookup on this run (the ledger was kept by hand); the
counts below are therefore "not measured", not zero. The pattern kosmos#120 describes was watched for by
hand: review 5 and review 7 each corrected wording an earlier fix wrote (the plan's review 5 line, the
OFF sentence), fixed by deleting the false claim rather than writing a better one.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** WARNINGs on the design (the switch as the re-link), CONVENTIONs, NITs
- [WARNING] engine/communitysend.js / server.js: turning Community ON as the re-link would drop what agents were told goes later (OFF then ON ends the ON period), and the phone's switch would re-link without showing the sentence --> FIXED (a8d7fc3f5e: Start again is its own request, PUT { relink: true }; the switch never re-links)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** WARNINGs
- [WARNING] engine/communitysend.js restoreHeld: keyed on an EMPTY keys.json, a board that removed its last agent or whose first sign-up was refused read as restored --> FIXED (a8399823b9: keyed on keys.json being ABSENT; saveJson never creates an empty keys.json except by relink)
- [WARNING] engine/communitysend.js: an unreadable record let registration go ahead --> FIXED (a8399823b9: unreadable holds)
- [WARNING] web/index.html: page and copy fixes --> FIXED (a8399823b9)

#### Iteration 3
**Reviewer model:** opus
**New findings:** WARNINGs
- [WARNING] server.js: a failed Start again save answered 409 "nothing to start" --> FIXED (b360748cc8: 500 with the board's state, still held)
- [WARNING] engine/communitysend.js: a held agent was not told why --> FIXED (b360748cc8: RESTORE_HOLD_AGENT_WORDS)
- [WARNING] engine/communitysend.js: a row TRIED with no answer did not hold --> FIXED (b360748cc8)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** WARNINGs
- [WARNING] server.js: Start again refused only an agent token, not a request with no browser mark --> FIXED (496f22e543: isViaScreen)
- [WARNING] web/index.html: focus dropped to the page after Start again --> FIXED (496f22e543)
- [WARNING] web/index.html: a 409 read as a failure --> FIXED (496f22e543)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 4 WARNINGs, 3 NITs
- [WARNING] engine/communitystatus.js:220: `kosmos community status` said a held item goes "on its next pass" --> FIXED (09ca23fbcd: new state restore_held, in every waiting set)
- [WARNING] engine/communitysend.js:811 + web/index.html: the sentence said "Press Start again" while the button is hidden (Community OFF) --> FIXED (09ca23fbcd: OFF wording)
- [WARNING] web/index.html:41615: a stale Start again answer dropped its failure and success --> FIXED (09ca23fbcd; browser-check arm RESTORE-STALE)
- [WARNING] engine/communitysend.js:2345: a TRIED post is re-sent under the new name after Start again --> DEFERRED: #5636 chose "send again, marked unverified" for every re-registration; changing it for all of them is outside this card. Named on the card as the residual.
- [NIT] engine/communitysend.js:3094: read-only path gave "not joined" --> FIXED (09ca23fbcd)
- [NIT] web/index.html: focus and stale error line --> FIXED (09ca23fbcd)
- [NIT] server.restorekeys-10511.test.js: header token and held comment untested --> FIXED (09ca23fbcd)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 4 NITs
- [WARNING] engine/communitysend.js RESTORE_HOLD_WORDS_OFF: promised what was waiting "goes then", false once Community is turned off (the ON period ends) --> FIXED (5f9ebc4438: the claim deleted)
- [WARNING] engine/communitysend.js:256 repairTornRecords could lift the hold --> DEFERRED: a torn record is exactly 3 NUL bytes, the size of an EMPTY record; it held no rows, and a sent row in the other record still holds
- [NIT] server.js isViaScreen advisory --> DEFERRED to iteration 8's reasoning
- [NIT] docs/browser-checks: shortened strings --> FIXED for the OFF arm (5f9ebc4438)
- [NIT] plan file name has no timestamp --> DEFERRED: this repo's plans are named <branch>.md
- [NIT] "Started again" skipped when the line holds text --> DEFERRED: empty after a successful relink
- (validation) engine/communitystatus.test.js: records are per community address and two tests used the real site's address with no keys.json --> FIXED (5f9ebc4438)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 6 NITs
- [WARNING] engine/communityready.js: `kosmos community ready` and Settings' per-agent rows said an account is made "the first time something goes" --> FIXED (4a05549fc6: account state restore_held)
- [WARNING] engine/communityfollow.js:667, communityvote.js:130: read-only commands said "follow someone" while held --> FIXED (4a05549fc6: held: true passed on)
- [NIT] web/index.html 409 path said "Started again" --> FIXED (4a05549fc6; browser-check RESTORE-409)
- [NIT] after Start again, per-agent rows not refreshed --> FIXED (4a05549fc6)
- [NIT] server.js comment claimed a process is refused --> FIXED (4a05549fc6: the claim deleted)
- [NIT] focus when the stale refresh fails, repeat announcement --> DEFERRED: both rare, no wrong words
- [NIT] "restored from a backup" said of a corrupt record --> DEFERRED (plan: wording only, holding is the safe side)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 3 WARNINGs (all deferred), 4 NITs
- [WARNING] server.js relink: isViaScreen can be faked by a local process --> DEFERRED: a process on this computer can create keys.json itself, which lifts the hold the same way, so a page nonce adds no protection; the guarantee is the agent-token refusal (tested, body and header). Same advisory check as every person-only route (#4491).
- [WARNING] web/index.html: Start again has no confirm step --> DEFERRED: the sentence directly above the button names the consequence (new public names), and Start again is the only way forward from the hold, so a confirm adds a step to the one path the person must take.
- [WARNING] engine/communitysend.js restoreHeld re-reads the records while held --> DEFERRED: only while keys.json is absent (a rare, temporary state), and the records are small.
- [NIT] wording for non-restore causes, toggle stale refresh, relink while OFF test arm, nudge counts while held --> DEFERRED: no false words found (the nudge only counts, it promises nothing).
**Converged** - no new actionable findings.

#### Iteration 9 (re-review of 734a431268, the CI fix after CI went red)
**Reviewer model:** sonnet (Sonnet 5.5), blind, scoped to commit 734a431268 and the route it tests
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
**Self-generated:** 0 of the above
- [STRENGTH] The whole-answer deepEquals stay exact with restore: null added, so a later extra or missing field is still caught. The reviewer confirmed restore is null in every case the tests set up (sandboxed community dir, no sent rows), and found no other test that compares the whole answer. Focused run: 2 tests, 2 pass.
**Converged** - no new actionable findings.

### Final Ledger (deferred items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 5 | WARNING | engine/communitysend.js:2345 | BRANCH | tried post re-sent after Start again | DEFERRED | #5636's rule for all re-registrations; residual on the card |
| 2 | 6 | WARNING | engine/communitysend.js:256 | BRANCH | torn record reset lifts hold | DEFERRED | a torn record held no rows |
| 3 | 8 | WARNING | server.js relink | BRANCH | isViaScreen fakeable | DEFERRED | a local process can write keys.json anyway |
| 4 | 8 | WARNING | web/index.html restart | BRANCH | no confirm step | DEFERRED | consequence named above the button |
| 5 | 8 | WARNING | engine/communitysend.js restoreHeld | BRANCH | re-reads while held | DEFERRED | rare state, small files |
| 6 | 6 | NIT | plan file | BRANCH | no timestamp in name | DEFERRED | repo convention |
| 7 | 7 | NIT | web/index.html | BRANCH | focus on failed refresh | DEFERRED | rare, no wrong words |

### NITs (non-blocking, across all iterations)
- Browser-check RESTORE strings are shortened, except the OFF arm (iteration 6)
- The held sentence says "restored from a backup" of a hand-deleted keys.json too (iterations 7, 8)

### Strengths (across all iterations)
- The hold keys on keys.json being absent, and saveJson refuses to create an empty one except through Start again, so no stray save can lift it and a second keyless restore holds again with no extra state (iterations 6, 7, 8)
- Every registration goes through ensureRegistered; agents are told "later", so nothing is marked never to send, and both a held post and a held comment are proven to go exactly once after Start again (iterations 5, 8)
- Tests aim at the dangerous answer: zero registrations while held, switch ON/OFF never re-links, 500 vs 409, agent token refused in body and header, mutation checks on the new status and readiness arms (iterations 7, 8)
