---
pre_challenge: true
method: challenge-loop
branch: missedtell-10146
diff_hash: 6d2337f8ea7df0c87ba17f5634e4b8f3be29bdf98e7d16104de631fc88501c16
validation: passed
subdir_audit: passed
timestamp: 2026-12-05T23:47:08Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Iteration 8 (a whole-branch pass with nothing pre-cleared) returned 0 findings.
**Total findings:** 26 (1 BLOCKER, 12 WARNINGs, 2 CONVENTIONs, 11 NITs)
**Fixed:** 18 | **Deferred:** 8, each stated below | **Asked (awaiting user):** 0
**Design review:** Mona Lisa, kosmos#10146: kept in Needs Your Decision, with her sentence; a yes once it was in.
**Validation at 55beecaf39:** 491 targeted tests (server.test.js and the engine, server and web suites for this change), 0 failed; iOS tasks logic 173/173; the full web suite (503 files, 4163 tests, 0 failed) ran at dc62e9291f, and nothing under web/ changed after it.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [BLOCKER] the icon counted a task nobody is on, which the Tasks page reads as scheduled, so the badge never cleared --> FIXED (4d6f6d2bc2, whoOf skip, tested)
- [WARNING] the icon counted a task twice when its holder already needs the person --> FIXED (4d6f6d2bc2, the needs-you map, as heldForPersonCount)
- [WARNING] tasks every few minutes flashed red after a short sleep --> FIXED (4d6f6d2bc2, excluded)
- [NIT] cost on every status poll --> FIXED (4d6f6d2bc2, down times checked first)

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] a nap of a few minutes put an hourly task on the person --> FIXED (4f6a7edb1e, LONG_DOWN_MS, tested)
- [WARNING] the project tile does not flag these tasks while the icon counts them --> DEFERRED to kosmos#10153 (already true for person-reviewed misses before this branch)
- [NIT] a task stays on the person until it runs (down times kept 90 days) --> DEFERRED, deliberate, stated in the plan
- [NIT] the comment's "as personReviewMissed" does not read repeatReviewerSetAt --> DEFERRED, correct as written (no reviewer named)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] after a night asleep each daily task went red the moment its owner was told --> FIXED (3cbfa76785, WAKE_WINDOW_MS, tested)
- [CONVENTION] the kosmos#9655 comment sat above missedWhileDown --> FIXED (3cbfa76785)
- [NIT] the "answers at once" comment was false --> FIXED (3cbfa76785)

#### Iteration 4
**Reviewer model:** sonnet
**Self-generated:** 2
- [WARNING] a sleep split by a dark wake was measured in pieces --> FIXED (7fecbae5dc, joinedDowns, tested)
- [WARNING] the every-few-minutes test could not fail without its rule --> FIXED (7fecbae5dc)
- [CONVENTION] the status route read a second clock --> FIXED (7fecbae5dc)
- [NIT] the LONG_DOWN_MS comment overclaimed for split sleeps --> FIXED (7fecbae5dc)

#### Iteration 5
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] the red row had the same words as a miss the owner answers --> FIXED (333b4ad11b, repeatMissedDown and the page sentence; wording by Mona Lisa in 802e7540f1)
- [WARNING] boardup's 200-entry cap can drop the down time behind a rare miss --> DEFERRED, accepted limit stated in the plan (reasoned, not measured)
- [NIT] kosmos task show's line reads unjoined down times --> DEFERRED, rare, stated in the plan
- [NIT] a redundant final missedRuns walk --> FIXED (333b4ad11b)
- [NIT] joinedDowns runs per task --> DEFERRED, bounded at 200 entries

#### Iteration 6
**Reviewer model:** sonnet
**Self-generated:** 0
- [WARNING] the iPhone app drew the row without the reason --> FIXED (e970f31ef4, TasksLogic.swift and its logic tests)
- [WARNING] the closed-task skip and the decision check on the flag had no failing test --> FIXED (dc62e9291f, tests; redundant guard removed)
- [NIT] a decision row's age is dropped when a missed run also waits --> DEFERRED, the existing behaviour for person-reviewed misses

#### Iteration 7
**Reviewer model:** opus
**Self-generated:** 1
- [WARNING] the row said "Kosmos was not running then" of a latest run missed while it ran --> FIXED (55beecaf39, the latest missed run decides, tested)
- [NIT] the needs-you map is built twice in the status route --> DEFERRED, the held-for-you block's shape is pinned by engine/holdforperson-7788.test.js
- [NIT] the count runs with the icon count switched off --> FIXED (55beecaf39)

#### Iteration 8
**Reviewer model:** sonnet
**Self-generated:** 0
- No findings.

### Mutants (each guard removed once; a named test failed every time)
route wiring, icon sum term, any-miss rule, no-owner skip, needs-you skip, minutes exclusion, LONG_DOWN_MS, WAKE_WINDOW_MS, joinedDowns, closed skip, decision check on the flag, iPhone parse, latest-slot rule.

### Addendum after convergence (test only)
The 10146 server test used a fixed 9am rule, so it failed when run between about 9:15 and 11am local time (today's run fell after the down time it set). Its rule's time is now three hours before the test runs, always inside that down time. No product code changed; diff_hash recomputed.

### Addendum: browser check (CI gate #1720)
CI refused the web/ change with no browser-check assertion. docs/browser-checks/render-tasks-view-3559.js now renders the
row of a run missed while Kosmos was not running (Needs Your Decision, Mona Lisa's sentence), headless, light and dark,
with the same miss and no down time kept as its control: All checks passed. No product code changed; diff_hash recomputed.

Rebased onto main f7ecc7f1e1 on 2026-12-07 23:10 CST. One conflict, resolved by hand: server.test.js UNREAD_ON_PURPOSE, where main added the boardMemory entries (kosmos#10380) and this branch adds missedForYou; both kept, nothing else changed. The full engine and server tests ran: 1337 pass, 1 fail in engine/replynudge.allowance-10151.test.js, a main file this branch does not touch, refused by main's #10167 sandbox guard when run outside the repo runner. diff_hash recomputed.

Rebase onto main 2026-12-10 (Ice Cream Kitty): one conflict, server.test.js UNREAD_ON_PURPOSE, where main rewrote the boardMemory entries (#10380); kept main's lines and added only missedForYou. range-diff: 19 of 20 commits identical; commit 2 has identical changed lines, only its context moved. diff_hash restamped.

Rebased again onto main d90d34b51e for its iPhone UI turn (#10533 merged), no conflicts; the changed lines are identical (a -U0 hash of cd407e43fd21 before and after). diff_hash restamped.
