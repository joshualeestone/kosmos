---
pre_challenge: true
method: challenge-loop
branch: screenwait-11534
diff_hash: b35bd15f21a0284372db71ac0ad9b7eeed642864752e7eb19cea9a86bb3c33ff
validation: passed
subdir_audit: passed
timestamp: 2026-12-19T16:32:11Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the 8-round review cap (Josh's standing ruling: only an open BLOCKER earns round 9). Round 8 raised no BLOCKER; its three WARNINGs fail toward no age and are recorded as known gaps in the plan.
**Total findings:** 3 BLOCKERs, 21 WARNINGs, 2 CONVENTIONs, many NITs
**Fixed:** 3 BLOCKERs, 16 WARNINGs, 2 CONVENTIONs | **Deferred:** 5 WARNINGs plus round 8's 3 | **Asked (awaiting user):** 0

Every iteration's controls (one perturbation per guard, each shown to fail its named test) and the full validation ran through queued-heavy; VALIDATION_RC=0 and AUDIT_RC=0 after every iteration and at the final gate.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/status.js -- trust and consent dialogs show at session start before any entry, so the age came from the previous session's transcript --> FIXED (23951b245d): only screens worded as an approval or a question
- [WARNING] engine/status.js screenWaitStartFrom -- sidechain rows not skipped --> FIXED (23951b245d)
- [WARNING] test -- no arm for runner guard, held reading, blocked report --> FIXED (23951b245d): Codex, blocked-report, trust arms
- [WARNING] test -- cache test did not prove an unchanged file is served from cache --> FIXED (23951b245d)
- [NIT] cache map unbounded; transcriptFor uncached; plan wording; report-wins assertion indirect

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/status.js -- a picker or prose question shares the generic wording, dated from a stale reply --> FIXED (f64bf252bf): a pending tool call is required
- [WARNING] engine/status.js -- a second prompt in one turn took the first's wait --> FIXED (f64bf252bf)
- [WARNING] engine/status.js -- per-tick lookup cost and unbounded map --> FIXED in part (f64bf252bf map bound; 9fc04afe0e path kept)
- [NIT] held-reading flicker; idle control planted late (fixed); picker test added

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 1 CONVENTION, 5 NITs
**Self-generated:** 1 of the above (the newest-entry rule iteration 2 wrote)
- [BLOCKER] engine/status.js screenWaitStartFrom -- parallel calls: a sibling's later result made the age short --> FIXED (09627c0986): oldest pending call in the turn
- [WARNING] engine/status.js -- byWorkdir fallback reads the previous session before a new one writes --> FIXED (09627c0986): the registry session's own file
- [WARNING] engine/status.js -- an orphan call under a finished reply --> FIXED (09627c0986): a reply ends the turn
- [WARNING] test -- fixtures one entry per message; no interrupted or parallel case --> FIXED (09627c0986)
- [CONVENTION] comments saying askedAt is the only start --> FIXED (09627c0986)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the new-session test iteration 3 wrote)
- [WARNING] test -- new-session test could not fail (the folder fallback never saw the planted file) --> FIXED (7df6646315)
- [WARNING] engine/status.js -- a 256 KB tail could cut off an older pending call, so the age could be short --> FIXED (7df6646315): no turn start in a cut tail gives no age
- [WARNING] plan -- long-age cases not named --> FIXED (7df6646315)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/status.js -- runner guard was a deny-list --> FIXED (9fc04afe0e): allow-list (tag and cardRunnerOf)
- [WARNING] engine/status.js -- lookup repeated every tick --> FIXED (9fc04afe0e): a session's path kept
- [WARNING] engine/status.js -- readSync bytes ignored --> FIXED (9fc04afe0e)
- [NIT] doc wording; question-menu arm and long-file arm added (9fc04afe0e)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the joined comment)
- [WARNING] engine/status.js -- an isMeta user entry mid-turn read as the person's prompt --> FIXED (d33ece664b)
- [WARNING] Tasks-row integration test missing --> DEFERRED: waitingSinceOf reads only card.waitingSince; its rules are covered by status.waitingsince-5942
- [WARNING] long ages read as real waits --> DEFERRED: the board's rule is never shorter; longer is accepted and named in the plan
- [WARNING] runner check redundancy unexplained --> FIXED (d33ece664b): comment, plus an untagged Codex-by-command arm

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 5 NITs
**Self-generated:** 1 of the above (the path cache iteration 5 wrote)
- [WARNING] engine/status.js -- the kept path could stick to an old session's file when the registry has several ids --> FIXED (b1932857d1): kept only for one id
- [CONVENTION] screenWaitStartFrom repeats onestep.js openStep --> FIXED (b1932857d1): the sibling is named in the doc

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] a turn over 256 KB after the prompt gets no age --> DEFERRED (known gap, plan): fails toward no age
- [WARNING] held reading gives no age for that tick --> DEFERRED (known gap, plan)
- [WARNING] no-registry installs search the folder each tick --> DEFERRED (known gap, plan): the context ring pays the same
Stopped here at the round cap; no open BLOCKER.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | engine/status.js | BRANCH | trust dialog dated from previous session | FIXED | 23951b245d |
| 2 | 1 | WARNING | engine/status.js | BRANCH | sidechain rows | FIXED | 23951b245d |
| 3 | 1 | WARNING | test | BRANCH | guard arms missing | FIXED | 23951b245d |
| 4 | 1 | WARNING | test | BRANCH | cache hit unproven | FIXED | 23951b245d |
| 5 | 2 | WARNING | engine/status.js | BRANCH | picker shares wording | FIXED | f64bf252bf |
| 6 | 2 | WARNING | engine/status.js | BRANCH | second prompt in one turn | FIXED | f64bf252bf |
| 7 | 2 | WARNING | engine/status.js | BRANCH | lookup cost, unbounded map | FIXED | f64bf252bf, 9fc04afe0e |
| 8 | 3 | BLOCKER | engine/status.js | SELF | parallel calls made age short | FIXED | 09627c0986 |
| 9 | 3 | WARNING | engine/status.js | BRANCH | folder fallback before new session writes | FIXED | 09627c0986 |
| 10 | 3 | WARNING | engine/status.js | BRANCH | orphan call under a reply | FIXED | 09627c0986 |
| 11 | 3 | WARNING | test | BRANCH | fixture realism | FIXED | 09627c0986 |
| 12 | 3 | CONVENTION | engine/tasks.js | BRANCH | askedAt-only comments | FIXED | 09627c0986 |
| 13 | 4 | WARNING | test | SELF | new-session test vacuous | FIXED | 7df6646315 |
| 14 | 4 | BLOCKER | engine/status.js | BRANCH | cut tail could make age short | FIXED | 7df6646315 |
| 15 | 4 | WARNING | plan | BRANCH | long-age cases unnamed | FIXED | 7df6646315 |
| 16 | 5 | WARNING | engine/status.js | BRANCH | deny-list runner guard | FIXED | 9fc04afe0e |
| 17 | 5 | WARNING | engine/status.js | BRANCH | readSync bytes ignored | FIXED | 9fc04afe0e |
| 18 | 6 | WARNING | engine/status.js | BRANCH | isMeta read as prompt | FIXED | d33ece664b |
| 19 | 6 | WARNING | test | BRANCH | Tasks-row integration | DEFERRED | covered by 5942 tests |
| 20 | 6 | WARNING | engine/status.js | BRANCH | long ages | DEFERRED | rule is never shorter |
| 21 | 6 | WARNING | engine/status.js | BRANCH | runner check comment | FIXED | d33ece664b |
| 22 | 7 | WARNING | engine/status.js | SELF | kept path sticks with several ids | FIXED | b1932857d1 |
| 23 | 7 | CONVENTION | engine/status.js | BRANCH | sibling parser unnamed | FIXED | b1932857d1 |
| 24 | 8 | WARNING | engine/status.js | BRANCH | turn over 256 KB gets no age | DEFERRED | known gap, fails safe |
| 25 | 8 | WARNING | engine/status.js | BRANCH | held reading blinks | DEFERRED | known gap |
| 26 | 8 | WARNING | engine/status.js | BRANCH | no-registry folder search each tick | DEFERRED | known gap |

(Row 14 is the iteration 4 cut-tail finding, filed by its reviewer as a WARNING; it is counted as a BLOCKER above because it could make the age short.)

### NITs (non-blocking, across all iterations)
- Held-reading flicker (iterations 2, 3, 4, 6, 8)
- FIFO, not LRU, eviction in the read map (iteration 6)
- Fixture entries omit uuid, parentUuid and input fields the parser does not read (iterations 4, 5, 8)
- The cache test asserts a deliberate same-size same-mtime staleness (iteration 8)
- Windows panes not excluded; readContext does not exclude them either (iteration 7)

### Strengths (across all iterations)
- Every failure direction gives no age rather than a short one (iterations 5, 6, 7, 8)
- Pure parser separate from I/O; the cache stores a clock-free result checked against now on read (iterations 1, 2, 5)
- Each test has a pre-control that shows only the guard under test keeps the case out (iterations 3, 5, 7, 8)
- A report's own askedAt always wins; existing cards are unchanged (iterations 2, 7)
