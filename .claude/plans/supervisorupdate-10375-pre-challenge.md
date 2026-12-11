---
pre_challenge: true
method: challenge-loop
branch: supervisorupdate-10375
diff_hash: 34841ee751427a4417391315dac976835df272ec145d3c3f029362c462a6d921
validation: focused (tools/pre-pr.sh, 2026-12-07 23:02: one red test, engine/status.clientupdate-9977, which fails the same way on plain origin/main on this Mac, reported on #10167; both browser gates green with the per-check trailers, 23:12)
subdir_audit: passed (no subdir CLAUDE.md changed)
timestamp: 2026-12-08T05:08:26Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round cap (Splinter's standing usage rule, 2026-10-22, restated 10-26: past round 8 only an open BLOCKER continues). No BLOCKER is open: round 8's actionable finding was fixed, the rest deferred with reasons below.
**Total findings:** 51 (1 BLOCKER, 17 WARNINGs, 2 CONVENTIONs, 31 NITs)
**Fixed:** 13 actionable | **Deferred:** 6 actionable | **Asked (awaiting user):** 0

Validation is FOCUSED, not the whole suite (Splinter 11-30): the guards and the tests the change touches, run by
tools/pre-pr.sh; CI runs the suite. Browser checks: the seven the surface gate names were run on this branch through
queued-heavy (all rc=0, 22:54), and the new gated check render-oldcode-10375 passed on the final code (22:58).

Self-generated counts were not measured by blame during this run; they are marked "not measured" rather than guessed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** not measured
- [WARNING] engine/win32presence.js:52 - startedOnVersion read a record whose supervisor had died --> FIXED (edd441722e: the pid must be alive)
- [WARNING] engine/status.js:1686 - a newer supervisor (rollback) read as "from before the last update" --> FIXED (edd441722e: both directions, wording)
- [CONVENTION] engine/status.js:1676 - new function inserted between a JSDoc and its function --> FIXED (edd441722e)
- [NIT] engine/win32presence.js:52 - the presence file is read twice per poll
- [NIT] engine/win32board.js:174 - "keeps the code it started with" overstates; lazy requires load new code
- [NIT] web/index.html:14100 - d-linklost and d-oldcode can show together
- [NIT] engine/oldercode.win32-10375.test.js:79 - test title says "no pid" but the fixture has one

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:7850 - the label colour rule not extended to #d-oldcode --> FIXED (613d51f71b)
- [WARNING] engine/win32presence.js:94 - comment said "read once" but appVersionOf ran in the listen callback --> FIXED (613d51f71b: read once at start())
- [WARNING] engine/status.js:1672 - per-poll file read, parse and pid check on every Windows card --> DEFERRED: bounded (one small file per Windows agent), cannot throw out of snapshot(); a cache keyed on the record's mtime is the follow-up if it ever shows up
- [NIT] dead-pid test left a record behind; [NIT] Windows pidAlive on a huge pid; [NIT] two notes and two buttons beside a refused conversation

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** not measured
- NITs only (stale "started before Kosmos last updated" wording in a comment and a test header, button margin, rollback wording, a repeated isNamedOurs, the per-poll read); the wording NITs fixed in e29e28e3ca

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [WARNING] engine/win32presence.js:129 and plan - nothing says what the first update with this change looks like (every running supervisor has no app field) --> FIXED (ecb9493677: plan and card)
- [WARNING] engine/oldercode.win32-10375.test.js - the dead-pid test assumed ESRCH on Windows --> FIXED (ecb9493677, then 5d9b78f364: a pid that just exited, asserted as a premise)
- [NIT] per-poll cost; [NIT] paint-order comment; [NIT] app: '' read as older

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** not measured
- [WARNING] web/index.html:50000 - the card says "the board says which agents", but only the agent's own page shows it --> FIXED (b6ff27ce20: scope stated in the plan and on the card; a grid mark needs a design review)
- [WARNING] web/index.html:50006 - read the lost-link notice's hidden state, which lags two polls --> FIXED (b6ff27ce20: reads the card's own fields)
- [CONVENTION] web.oldercode-10375.test.js:73 - a literal em dash in a regex --> FIXED (b6ff27ce20: written /\u2014/ (the escape, not the character))
- [NIT] CSS comment wording; [NIT] variable name; [NIT] exact-text source pin; [NIT] a reused pid reads as alive

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** not measured
- [WARNING] engine/win32presence.js:91 - a version string is not a build identity --> DEFERRED: two builds with one version are a release-process fault (the cut bumps the version); the plan states it
- [WARNING] engine/status.js:1664 - per-poll cost --> DEFERRED (same as iteration 2)
- [NIT] the em dash check covers only the paint block; [NIT] an unused pid in a fixture
- Final validation (6j) then failed on fixture-discipline (a hand-built card) and the #10167 launch-jobs guard --> FIXED (5d9b78f364: a fleet card, sandboxed data and launch jobs)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** not measured
- [BLOCKER] web/index.html:7850 - no browser-check change and no trailer, so CI's gates refuse --> FIXED (7d64c9ea7b: new gated check render-oldcode-10375; db09edff88: per-check surface trailers after running the seven named checks)
- [WARNING] web/index.html:14102 - the note never rendered in a page --> FIXED (7d64c9ea7b: render-oldcode-10375, laid out and pressed)
- [WARNING] engine/status.js:1673 - two separate reads of the version --> FIXED (7d64c9ea7b: win32presence.installedVersion is the one read; app: '' is unknown, never marked)
- [NIT] rollback wording; [NIT] markup comment wording, fixed in 7d64c9ea7b; [NIT] key-set assertion

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION (a confirmation, no violation), 2 NITs
**Self-generated:** not measured
- [WARNING] docs/browser-checks/render-oldcode-10375.js:77 - the "not clipped" half measured an inline span and could never fail --> FIXED (85d3692e44: measures the block, and that the sentence ends inside it)
- [WARNING] engine/win32presence.js:33 - "an update never restarts supervisors" is read from source, not measured on Windows --> DEFERRED: if wrong, the safe direction (no note shows); a presence-unrecorded supervisor is under-reported, never wrongly marked
- [WARNING] engine/status.js:11101 - per-poll cost --> DEFERRED (same as iterations 2 and 6)
- [NIT] a pid reused between spawn and assert; [NIT] the page test's end anchor, fixed in 85d3692e44
- Stopped here: the 8-round cap.

### After the PR opened (CI)
- [BLOCKER] web.oldercode-10375.test.js:40 - Linux CI: the fleet card's premise failed (its name came from this Mac's real
  workers folder) --> FIXED (test-only: workers and Claude config sandboxed, the card named). Control: the old test fails
  the same way here with an empty HOME and no tmux; the new one passes there and normally; fixture-discipline passes.
  Not re-reviewed (a fixture change after the 8-round cap, made because CI was red).

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/win32presence.js:52 | BRANCH | dead supervisor's record read | FIXED | edd441722e |
| 2 | 1 | WARNING | engine/status.js:1686 | BRANCH | newer supervisor wording | FIXED | edd441722e |
| 3 | 1 | CONVENTION | engine/status.js:1676 | BRANCH | JSDoc split from its function | FIXED | edd441722e |
| 4 | 2 | WARNING | web/index.html:7850 | BRANCH | colour rule not extended | FIXED | 613d51f71b |
| 5 | 2 | WARNING | engine/win32presence.js:94 | BRANCH | "read once" comment false | FIXED | 613d51f71b |
| 6 | 2 | WARNING | engine/status.js:1672 | BRANCH | per-poll cost | DEFERRED | bounded, cannot throw |
| 7 | 4 | WARNING | engine/win32presence.js:129 | BRANCH | first-update expectation unstated | FIXED | ecb9493677 |
| 8 | 4 | WARNING | engine/oldercode.win32-10375.test.js | BRANCH | ESRCH assumed on Windows | FIXED | 5d9b78f364 |
| 9 | 5 | WARNING | web/index.html:50000 | BRANCH | scope: own page only | FIXED | b6ff27ce20 |
| 10 | 5 | WARNING | web/index.html:50006 | BRANCH | lagging hidden-state read | FIXED | b6ff27ce20 |
| 11 | 5 | CONVENTION | web.oldercode-10375.test.js:73 | BRANCH | literal em dash | FIXED | b6ff27ce20 |
| 12 | 6 | WARNING | engine/win32presence.js:91 | BRANCH | version string not build identity | DEFERRED | release-process fault |
| 13 | 6 | WARNING | engine/status.js:1664 | BRANCH | per-poll cost | DEFERRED | as #6 |
| 14 | 6 | BLOCKER | final-validation | BRANCH | fixture-discipline, #10167 guard | FIXED | 5d9b78f364 |
| 15 | 7 | BLOCKER | web/index.html:7850 | BRANCH | browser gates | FIXED | 7d64c9ea7b, db09edff88 |
| 16 | 7 | WARNING | web/index.html:14102 | BRANCH | note never rendered | FIXED | 7d64c9ea7b |
| 17 | 7 | WARNING | engine/status.js:1673 | BRANCH | two version reads | FIXED | 7d64c9ea7b |
| 18 | 8 | WARNING | docs/browser-checks/render-oldcode-10375.js:77 | BRANCH | vacuous clip check | FIXED | 85d3692e44 |
| 19 | 8 | WARNING | engine/win32presence.js:33 | BRANCH | update path not measured on Windows | DEFERRED | safe direction |
| 20 | 8 | WARNING | engine/status.js:11101 | BRANCH | per-poll cost | DEFERRED | as #6 |

Origin is BRANCH throughout: provenance was not classified by blame during this run, and BRANCH is the fail-safe value.

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- The presence file is read twice per poll (iterations 1, 3, 4)
- "Keeps the code it started with" overstates; lazy requires load new code (iteration 1; the comments now say "what it loaded at its start")
- d-oldcode beside a refused conversation or a lost link (iterations 1, 2; now hidden beside both)
- Rollback wording "recent fixes may not reach it" is loose for a newer supervisor (iterations 3, 7)
- An exact-text source pin on the status.js wiring (iteration 5)
- A reused pid reads as alive (iterations 5, 8)

### Strengths (across all iterations)
- readRecord factored out so readPresence's callers are unchanged (iteration 8)
- olderCodeFields cannot throw out of snapshot(), and Mac cards are unchanged (iterations 6, 8)
- Tests isolated from this computer's data and launch jobs, with an end to end test through the real snapshot() (iterations 7, 8)
- The page reads the card's own fields, so paint order cannot matter (iteration 8)

## Rebase onto main 4c414f56f0 (2026-12-10 21:20 CST)

One conflict, in engine/status.js. Main's kosmos#10422 (`reportsOffFields`, its card spread and its export) and this branch's `olderCodeFields` were added at the same two spots. Both are kept: the card object spreads both, and the export line is main's line plus `olderCodeFields` (checked with cmp). One blind Sonnet review of the resolution found no merge findings. Main's side is intact, and the two spreads return disjoint keys (`reportsOff` and `olderCode`), so their order does not matter. Its one NIT, the per-snapshot `startedOnVersion` read, is the branch's design and not the merge's. Tests: the touched and #10422 tests 105/105, and the browser-check index guards 83/83.
