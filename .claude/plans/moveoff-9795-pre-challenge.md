---
pre_challenge: true
method: challenge-loop
branch: moveoff-9795
diff_hash: b961baead5347501d54d4e3278947efc81fe0ee7f56d6d0ab92638ff1977aeda
validation: passed
subdir_audit: passed
timestamp: 2026-12-03T17:54:05Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Splinter's usage rule, 2026-10-22: past 8 only with a BLOCKER).
No round after round 2 found a BLOCKER. Round 8's one WARNING (wording for a usage refusal on a Working row) was fixed
in 8c912a3ec2 and measured by the unit tests and the browser check instead of a ninth round.
**Total findings:** 25 (2 BLOCKERs, 12 WARNINGs, 0 CONVENTIONs, 11 NITs)
**Fixed:** 21 | **Deferred:** 4 | **Asked (awaiting user):** 0

### Validation
- Unit tests: the 23 autobalance test files (top folder and engine/), 361 tests, 0 fail, on 8c912a3ec2.
- Browser checks alone through tools/browser-checks.sh with KOSMOS_BC_CI_ALLOWLIST, on 2d5490cafe (8c912a3ec2 plus a
  plan-only commit): render-autobalance-7152 PASS and render-settings-nav PASS, 280 PASS lines, 0 FAIL lines from a check.
  The run's 2 FAILED lines name render-acct-add-4386, a check name I mistyped that does not exist (never ran).
- Control, earlier (0145d4ca6e): render-autobalance-7152 against main's page, 60 FAIL; the claims can fail.
- Mutation: removing the agent guard on works lines fails automove-7548's "recent() draws the mover" (round 5); removing
  the mover's keptFor skip fails the round 7 rebuild test.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
- [BLOCKER] engine/autobalance-sweep.js recent(): undrawn decision and works-yes lines took the ten slots, so the last real move could vanish --> FIXED (0145d4ca6e)
- [WARNING] web/index.html paintAutobalance: a repaint closed an open history --> FIXED (0145d4ca6e)
- [WARNING] web/index.html paintAutobalance: a repaint dropped focus from Show history / Sign in again --> FIXED (0145d4ca6e)
- [NIT] server.js comment named the old lines --> FIXED (0145d4ca6e)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 1 NIT
- [BLOCKER] engine/autobalance-sweep-7152.test.js and engine/automove-7548.test.js read decision lines through recent() --> FIXED (098461935b)
- [WARNING] server.autobalance-7152.test.js same --> FIXED (098461935b)
- [NIT] autobalance.outside still computed by the route --> DEFERRED: kept with a comment; removing it is a separate server change

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] focus() scrolled the page on a repaint --> FIXED (330bf317eb, preventScroll)
- [WARNING] one wording for every stopped login --> FIXED (330bf317eb, per state)
- [WARNING] switching off left the last move on screen until the next read --> FIXED (330bf317eb)
- [NIT] the guard test could not fail --> FIXED (330bf317eb, mutation-proven)
- [NIT] a move from another year showed no year --> FIXED (330bf317eb)
- [NIT] comments --> FIXED (330bf317eb)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] web/index.html one(): "login expired" ignored the row's loginStopsAt rule --> FIXED (9980d6eb36)
- [WARNING] docs/browser-checks/README.md render-autobalance-7152 row described the old design --> FIXED (9980d6eb36)
- [NIT] server.js outside still computed --> DEFERRED: duplicate of iteration 2
- [NIT] toggle listener after innerHTML --> NO CHANGE: the reviewer said not a bug

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] web/index.html one(): a signed_out row says "not connected", the line said "signed out" --> FIXED (8042991ced)
- [WARNING] engine/automove-7548.test.js:618 agentless works-yes line no longer tested the guard --> FIXED (8042991ced)
- [NIT] browser check login fixtures never drew "login expired" --> FIXED (8042991ced)
- [NIT] mobile-shots.js comment --> FIXED (8042991ced)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT
- [WARNING] engine/autobalance-sweep.js KEEP_LINES trim could drop the last real move --> FIXED (5b76e99129)
- [NIT] summary tap target 24px on phones --> DEFERRED: .linkish as used elsewhere; a site-wide tap-size rule is its own card
**Duplicates:** server outside (iteration 2)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 (the WARNING came from iteration 6's fix)
- [WARNING] engine/autobalance-sweep.js trim kept a move whose works line was dropped; a restart re-watched it --> FIXED (b0db6f9134, keptFor marker skipped by engine/automove.js)
- [NIT] trim and recent() chose the last move differently --> FIXED (b0db6f9134, one isLastMove)
- [NIT] browser check movingNow fixture on a Working row --> FIXED (b0db6f9134, refused row)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] web/index.html one(): a usage refusal on a Working row read "not connected" --> FIXED (8c912a3ec2, "needs signing in again")
- [NIT] trim picks by file order, recent() by time --> DEFERRED: needs over 500 lines with a late-written move; noted
- [NIT] keptFor skip also skips rule 8 rest for that line --> DEFERRED: main dropped the line entirely, so no regression
**Duplicates:** server outside; unit tests cannot reach the repaint code (the browser check covers it)
Stopped at the cap; nothing open is a BLOCKER.

### Iteration 9 (past the cap, on a BLOCKER: Mortals validation red)
Mortals validation of 24a0250cec failed (status failed, hash 7718a78c5491): fixture-discipline (the new test hand-built
a roster row) and the browser-check surface gate (render-signin-visible-3892.js, via the shared `linkish` token).
Fixed in 5db9b6f55c: a real test-support/fleet card in a sandboxed data root, and a Browser-check-surface trailer.
The surface gate is green with the trailer and red with it stripped (control). Both test files: 33 pass, 0 fail.
- [BLOCKER] Mortals validation red on 24a0250cec: FIXED in 5db9b6f55c (round 9's reason for passing the cap).
- Round 9 reviewer (Sonnet, a different model from rounds 1 to 8, blind, given only the fix commit): 0 BLOCKER,
  0 WARNING, 0 CONVENTION. 1 NIT: the trailer says "the Settings auto-move row", which covers both the Sign in again
  button and the Show history summary; the commit body names both. DEFERRED, no change.
- Mortals revalidation of the new head is pending; it waits for the build-82 push hold to lift.

### Final Ledger

| # | Iter | Category | File | Origin | Description | Status | Resolution |
|---|------|----------|------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/autobalance-sweep.js | BRANCH | undrawn lines take slots | FIXED | 0145d4ca6e |
| 2 | 1 | WARNING | web/index.html | BRANCH | repaint closes history | FIXED | 0145d4ca6e |
| 3 | 1 | WARNING | web/index.html | BRANCH | repaint drops focus | FIXED | 0145d4ca6e |
| 4 | 2 | BLOCKER | engine tests | BRANCH | read decisions via recent() | FIXED | 098461935b |
| 5 | 2 | WARNING | server.autobalance-7152.test.js | BRANCH | same | FIXED | 098461935b |
| 6 | 2 | NIT | server.js | BRANCH | outside still computed | DEFERRED | separate change |
| 7 | 3 | WARNING | web/index.html | BRANCH | focus scrolls | FIXED | 330bf317eb |
| 8 | 3 | WARNING | web/index.html | BRANCH | one wording | FIXED | 330bf317eb |
| 9 | 3 | WARNING | web/index.html | BRANCH | off keeps last move | FIXED | 330bf317eb |
| 10 | 4 | WARNING | web/index.html | BRANCH | stopsAt ignored | FIXED | 9980d6eb36 |
| 11 | 4 | WARNING | docs/browser-checks/README.md | BRANCH | stale row | FIXED | 9980d6eb36 |
| 12 | 5 | WARNING | web/index.html | BRANCH | signed_out wording | FIXED | 8042991ced |
| 13 | 5 | WARNING | engine/automove-7548.test.js | BRANCH | guard untested | FIXED | 8042991ced |
| 14 | 6 | WARNING | engine/autobalance-sweep.js | BRANCH | trim drops last move | FIXED | 5b76e99129 |
| 15 | 6 | NIT | web/index.html | BRANCH | summary tap size | DEFERRED | own card |
| 16 | 7 | WARNING | engine/autobalance-sweep.js | SELF | kept move re-watched | FIXED | b0db6f9134 |
| 17 | 8 | WARNING | web/index.html | BRANCH | Working row wording | FIXED | 8c912a3ec2 |
| 18 | 8 | NIT | engine/autobalance-sweep.js | BRANCH | order vs time | DEFERRED | rare |

### NITs (non-blocking, across all iterations)
- Deferred: server outside count (2), summary tap size (6), trim order vs time (8), kept line skips rest (8).

### Strengths (across all iterations)
- The page and the engine agree on what is drawn, so no hidden line takes a slot (iterations 4 to 8).
- Every status-line state is tested in the unit test and the browser check, in both engines and both widths (5 to 8).
- The record file keeps every line it wrote before; only what Settings receives is narrowed (4 to 8).
- The trim, recent() and the mover share one isLastMove test, with a control showing the mark stops a re-watch (8).

### Rebase onto main (Ice Cream Kitty, 2026-12-03T20:33:28Z)
- Rebased 1b91404043 onto origin/main (680a33a32f), 83 commits newer, after Baron lifted the build-82 hold (14:32 CST). merge-tree predicted no conflicts.
- The +/- lines of the branch diff are byte-identical before and after the rebase (sha256 compared); diff_hash recomputed to the new base.
- Re-run on the new base: every autobalance/automove test file plus each test file the branch changes, 12 files, 226 tests, 226 pass, 0 fail.
- validation: passed. It read failed-then-fixed because the previous Mortals push run went red on the hand-built row test, fixed in 5db9b6f55c (round 9). Browser checks run on the PR.
