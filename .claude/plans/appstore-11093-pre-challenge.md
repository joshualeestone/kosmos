---
pre_challenge: true
method: challenge-loop
branch: appstore-11093
diff_hash: ba585a9dd8acde145c9d0d0ab45ae10d2e092aad7019b8b7828cda92639b23d5
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T18:21:20Z
iterations: 10
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 blind reviews, plus one red final validation (after round 8) fixed in place.
**Converged:** No. The loop stopped at Splinter's round cap. His usage rule allows 8 rounds, more while a BLOCKER is open. A red final validation after round 8 opened round 9. His ruling of 12:13 added round 10 as the last, with "anything it finds short of a BLOCKER goes to #11102". Round 10 found no BLOCKER; its WARNING and NITs are on #11102.
**Total findings:** 21 WARNINGs, 2 BLOCKERs (round 3's false "0 waits" claim and the final validation's three reds), 1 CONVENTION, about 45 NITs.
**Fixed:** every BLOCKER, every WARNING from rounds 1 to 9, and most NITs. **Deferred to #11102:** round 10's WARNING (an unescaped caption, safe today because the server admits only nine verbs) and the NITs listed there. **Asked:** none.

### Per-Iteration Breakdown

Self-generated counts are not recorded: the 6c-bis blame lookup was not run in this loop, so the Origin column is BRANCH by default.

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] web/index.html: the "never" filter dropped lines saying "not": FIXED (fb8ddb9e2b)
- [WARNING] web/index.html: an approver set at setup drew a gold box for the reader: FIXED (fb8ddb9e2b)
- [WARNING] web/index.html: three more on lane placement, the stat and back focus: FIXED (fb8ddb9e2b)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html: two on the lane's unordered path and the observer: FIXED (741dc822dd)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [BLOCKER] web/index.html: "Waits for you: 0" and "names no step for you" on 14+ teams whose sign-off was only in the blurb: FIXED (6eea225f26)
- [WARNING] web/index.html: Works with listed schedules; "approved" as an adjective drew a box; the unordered path dropped later sign-offs: FIXED (6eea225f26)
- [NIT] web/index.html: hero dots drift: DEFERRED (scroll-snap corrects the landing; now on #11102)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html: MARKET_ART bg colours were dead data: FIXED (647e78f2b3)
- [WARNING] server.js: art cached for a day under unversioned names: FIXED, ETag plus no-cache (647e78f2b3)
- Also in 647e78f2b3: personSteps (field agreed with Mona Lisa) read by teamseed and the page.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html: the store's Back left the store from inside a heading's list: FIXED (3154f8541a)
- [WARNING] web/index.html: an ordered-lane person step hung off the previous agent's step: FIXED (3154f8541a)
- Also in 3154f8541a: "or whoever you name" set per box (Mona Lisa's catch).

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html: the workflow filter moved below every shelf: FIXED (158160d27a)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 8 NITs
- [WARNING] web/index.html: "until you approves it" on three drawn steps: FIXED with a verb list and a check (2590a9ac43)
- [CONVENTION] web/index.html: a comment claimed an empty You lane: FIXED (2590a9ac43)
- NITs fixed: reading-order numbers, Waits cell beside Workflow None, trimmed 60-char limit, shot scroll, stale check text, shelf note claims (Mona Lisa's copy)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] web/index.html: "the person" had no word boundary ("the personal" would read "youal"): FIXED (6297957077)
- [BLOCKER] final-validation: pre-pr red on three guards (made-up names read as real people, CSS variables set only inline, two new inline capitalizers): FIXED (6297957077)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
- [WARNING] web/index.html: the You lane's fixed caption "approve and sign" was false on 21 of 36 teams: FIXED at Splinter's ruling (9553d4d4c0)
- NITs: to #11102

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] web/index.html: the caption is not passed through esc() (safe today; the server admits only nine verbs): DEFERRED to #11102 by Splinter's ruling
- NITs: to #11102

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 3 | BLOCKER | web/index.html marketFlow | BRANCH | False "0 waits" claim | FIXED | 6eea225f26 |
| 2 | 8 | BLOCKER | final-validation | BRANCH | pre-pr red on three guards | FIXED | 6297957077 |
| 3 | 7 | WARNING | web/index.html marketFlowSplit | BRANCH | "you approves" | FIXED | 2590a9ac43 |
| 4 | 9 | WARNING | web/index.html marketFlow | BRANCH | Fixed caption false on 21 teams | FIXED | 9553d4d4c0 |
| 5 | 10 | WARNING | web/index.html marketFlow | BRANCH | Caption not escaped | DEFERRED | #11102 (Splinter 12:13) |

### Outstanding questions
None.

### Checks on the final head
- Rebased onto main cb373c2dea after GitHub refused the pool's rebase merge. `git range-diff` shows all 34 commits identical (`=`), so the reviewed change is unchanged; only main's context moved the diff hash. CI runs again on the rebased head.
- Squashed into one commit on main 36a4ef4fae after GitHub refused the rebase merge a second time (Baron, 15:06). Before squashing, the series rebased cleanly (35 commits, `git range-diff` all `=`), and the squashed commit's tree equals `git merge-tree --write-tree` of main and the reviewed head 8365cee9cd, apart from this file's diff_hash.
- docs/browser-checks/render-marketplace-10403.js: 267 PASS, 0 FAIL (chromium and webkit). Each fix since round 4 was checked against a mutant that put the old code back and failed it.
- engine/teamseed.test.js 37/37; server.test.js art tests 2/2.
- The lane code was run over all 37 published workflow teams (catalogue b296eb378a): 67 gold boxes, every verb agrees with "you", and policy-answers has no You lane by design.
- No em dash added.

### Strengths (across all iterations)
- The art route is a strict allowlist with JSON 404s for every other spelling, tested.
- flowOrder and personSteps are validated all-or-nothing and copied.
- Catalogue text is escaped on every path but the one in #11102.
