---
pre_challenge: true
method: challenge-loop
branch: iconbadge-9745
diff_hash: 4a79a20a08ad6efb8b9e3f67bee63325c595b1337bb1b4e5f7de242a9e31a98e
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T18:28:25Z
iterations: 9
converged: true
---

## [CHALLENGE-LOOP] Summary


**Rebased onto main 686202c348 (2026-12-03 12:26 CST, build 82, on main alone):** no conflict; the only change since the last proof is the commit moving the #9745 LogicTests block above main's #9698 block (no code change). iPhone logic tests VERDICT PASS 2974/2974 on this exact tree (028ebca4ad), and validation passed at hash 4a79a20a08ad.
**Rebased onto main 9ad1b47630 (2026-12-03, for build 82):** one conflict, in ios/LogicTests/main.swift, where main's #9698 test block and this branch's #9745 block were added at the same place; both kept, unchanged. There: iPhone logic tests VERDICT PASS 2974/2974, and validation passed at hash b25cd63ef9bc.
**Iterations:** 9
**Converged:** Yes
**Total findings:** 30 (2 BLOCKERs, 12 WARNINGs, 1 CONVENTION, 15 NITs)
**Fixed:** 18 | **Deferred:** 12 | **Asked (awaiting user):** 0

Final validation on 3efcc32323: ios/LogicTests all 17 suites PASS (run.sh 2968/2968, run-room 1224/1224, run-taskpage
1231/1231 and 14 more, no simulator), validation helper PASSED (stack typescript, hash ffb4b6b7a3fb), subdir CLAUDE.md
audit clean. server.phonenotice-badge-9745.test.js 5/5. Mutation controls, each run and each seen to FAIL: the
pre-event count (route test control), every notice joins the running count, the count gate removed (garbage arm),
a late waiter re-asking past its deadline (test hangs and is cancelled).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.js: the remembered count was taken before the event, so the icon showed one too few --> FIXED (e511852459: count fresh when the phone asks)
- [WARNING] BoardClient.swift: the icon cleared on an unreadable Keychain --> FIXED (e511852459, clearIcon false)
- [WARNING] NotificationService.swift: badge lost on the time-limit path --> FIXED (e511852459, applied in finish)
- [WARNING] NoticeLogic.swift: booleans read as counts --> FIXED (e511852459)
- [NIT] three wording nits --> FIXED (e511852459)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above
- [WARNING] server.js: a garbage id cost a full status build --> FIXED (453917c95c, parse gate)
- [WARNING] BoardClient.swift: the 403 path cleared the icon (SELF) --> FIXED (453917c95c)
- [NIT] two comment nits --> DEFERRED: wording only

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js: a sibling read could trigger a count --> FIXED (12f5b756e4)
- [WARNING] test: no control that the count moved --> FIXED (12f5b756e4, status read after the event)
- [NIT] doc comment moved off words() --> FIXED (12f5b756e4)
- [NIT] cap value --> DEFERRED: 99,999 is display-safe

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.js: a stuck count could pin the notice route --> FIXED (0295c41b0e, makeCounter, stuck replaced)
- [WARNING] counts stacked under a burst of notices --> FIXED (0295c41b0e, one at a time)
- [NIT] two nits --> DEFERRED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
**Self-generated:** 0 of the above
- [WARNING] server.js: a joined count could reuse a pane capture taken before the event --> FIXED (8fde42bb6a, after: true)
- [NIT] makeCounter clock --> FIXED (8fde42bb6a, monotonic)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] server.js: the notice words now wait up to 3 s for the count --> DEFERRED: measured 0.36 to 0.52 s on the fleet board; the cap only bites in a slow spell and the notice still shows, recorded in the plan
- [WARNING] test: nothing pins that the notice route passes after: true --> FIXED (ddbf97abc5, source pin; the fake tmux cannot show it)
- [NIT] a status with no counts.waiting cleared the icon --> FIXED (ddbf97abc5, iconBadge(fromStatus:))
- [NIT] "changes two lines" comment (SELF) --> FIXED (ddbf97abc5)
- [NIT] one fake clock for both clocks --> DEFERRED: the test drives both together on purpose

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/phonenotice.js: a waiter past the route's cap started a count nobody read --> FIXED (3efcc32323, deadline; mutation control fails without it)
- [WARNING] STUCK_MS 10 s below a healthy slow count (two 15 s gathers) --> FIXED (3efcc32323, 35 s)
- [CONVENTION] isSiblingRead redundant with crossSiteRead; referer arm untested --> FIXED (3efcc32323)
- [NIT] full stringify for one number --> DEFERRED: shared function, measured cost small
- [NIT] app and extension differ on a count of a billion or more --> DEFERRED: harmless, noted in the plan

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 0 NITs (new, actionable)
**Self-generated:** 0
**Duplicates of prior findings (confirmed resolved):** 5 (source-pin brittleness: iteration 6; per-poll setBadgeCount: iteration 1 design; full build per notice: iteration 7; another-computer clear: plan; join slack: iteration 5)
- [NIT] join window before the flip is a fraction of a second --> DEFERRED: phone ask lags the push by about a second
- [NIT] forged well-formed ids keep one build running --> DEFERRED: bounded to one at a time and the 3 s deadline; route is sibling and cross-site gated
- [NIT] icon flashes 0 on another-computer change --> DEFERRED: plan's stated trade-off
**Converged** - no new actionable findings.

#### Iteration 9 (after CI)
**Reviewer model:** sonnet
**Trigger:** CI showed engine/status.snapshotunheld-7693.test.js pinning `snapshotUnheld()` in the status route's source,
which this branch moved into buildStatusBody. d8c26eed27 points the pin at the route's buildStatusBody() call and at
buildStatusBody's snapshotUnheld({ after }) (same intent). Revalidated: validation helper PASSED (hash bd54f93361a1); the 89
tests in the seven files that read the status route's source pass.
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
**Duplicates of prior findings (confirmed resolved):** 1 (3 s wait on the notice words: iteration 6)
- [NIT] the route's own 3 s timer starts a few ms after the counter's deadline --> DEFERRED: harmless
- [NIT] the 9745 pin repeats one line the 7693 pin asserts --> DEFERRED: harmless
**Converged** - no new actionable findings. The reviewer checked every other test that reads server.js around the
status body (strict-json-7108, statusword-7004, dock-badge-3996, holdforperson-7788, usagepoll-7152, slowrequest-6721):
each still guards its intent.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | server.js notice route | BRANCH | count taken before the event | FIXED | e511852459 |
| 2 | 1 | WARNING | BoardClient.swift | BRANCH | icon cleared on Keychain unreadable | FIXED | e511852459 |
| 3 | 1 | WARNING | NotificationService.swift | BRANCH | badge lost on time limit | FIXED | e511852459 |
| 4 | 1 | WARNING | NoticeLogic.swift | BRANCH | booleans read as counts | FIXED | e511852459 |
| 5 | 2 | WARNING | server.js | BRANCH | garbage id costs a build | FIXED | 453917c95c |
| 6 | 2 | WARNING | BoardClient.swift | SELF | 403 cleared the icon | FIXED | 453917c95c |
| 7 | 3 | WARNING | server.js | BRANCH | sibling read counts | FIXED | 12f5b756e4 |
| 8 | 3 | WARNING | test | BRANCH | no moved-count control | FIXED | 12f5b756e4 |
| 9 | 4 | BLOCKER | server.js | BRANCH | stuck count pins route | FIXED | 0295c41b0e |
| 10 | 4 | WARNING | server.js | BRANCH | stacked counts | FIXED | 0295c41b0e |
| 11 | 5 | WARNING | server.js | BRANCH | pre-event capture reused | FIXED | 8fde42bb6a |
| 12 | 6 | WARNING | server.js | BRANCH | 3 s wait on notice words | DEFERRED | measured, plan |
| 13 | 6 | WARNING | test | BRANCH | after: true untested | FIXED | ddbf97abc5 |
| 14 | 7 | WARNING | phonenotice.js | BRANCH | unread count after deadline | FIXED | 3efcc32323 |
| 15 | 7 | WARNING | phonenotice.js | BRANCH | STUCK_MS too low | FIXED | 3efcc32323 |
| 16 | 7 | CONVENTION | server.js | BRANCH | redundant sibling check | FIXED | 3efcc32323 |

### NITs (non-blocking, across all iterations)
- [NIT] comment wording (iterations 1, 2, 4)
- [NIT] fake clock shared (iteration 6)
- [NIT] full stringify for one number (iterations 7, 8)
- [NIT] billion-count disagreement (iteration 7)
- [NIT] join window, forged ids, another-computer flash (iteration 8)

### Strengths (across all iterations)
- /api/status and /api/agents/list unchanged in behaviour: the wrap reads nothing from the request (iterations 5-8)
- The count is bounded three ways: one at a time, a 3 s deadline, a stuck count replaced (iterations 4, 7, 8)
- Every rejection handled; timers unref'd and cleared (iterations 7, 8)
- The route test has a real control: the post-event read moved by exactly one (iterations 3-8)
- The icon is kept on a Keychain not yet readable and on a 403, cleared only on a real sign-out (iterations 1-8)
