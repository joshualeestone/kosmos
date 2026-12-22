---
pre_challenge: true
method: challenge-loop
branch: mktoff-11116
diff_hash: 1c297e3795e289a7ab3aec0f8afbdfbbe6cd79c850610e887728ba85e45c42ad
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T01:28:17Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2 (this run, after the rebase)
**Converged:** Yes
**Total findings:** 10 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 9 NITs)
**Fixed:** 1 WARNING plus 2 NITs | **Deferred:** 0 | **Asked (awaiting user):** 0

This branch was reviewed before (4 iterations on the history kept as tag mktoff-11116-pre-rebase, dfc548a831), on top of marketon-11111. PR #11117 then merged in a later form, with its own page stub `marketplaceOff` in lib-marketplace-off.js, so the branch was rebuilt on main as one commit (530bcb052d) with these resolutions: the library keeps main's stub and adds `marketplaceOffForThisRun` beside it; the README's one section names both; the two Team shots in mobile-shots.js take the board-level helper (it stubs no route, so no noServiceWorker); the Windows parity entry is dropped, since main has the Windows marketplace verb (#11131). The resolution changed reviewed code, so this run reviewed the whole branch against main again, blind.

Before review: 29 test files that name these paths, 397 tests, 396 pass, 0 fail.

Validation on 939ab8fce9: VALIDATE_RC=0, AUDIT_RC=0; pre-pr ran 860 tests, 858 pass, 0 fail, 2 skipped.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/mktoff-11116.md:23 -- the plan listed a change to tools.windows-kosmos-cli-verbs-parity.test.js that the rebase dropped --> FIXED (583dd1bd46): line removed
- [NIT] .claude/plans/mktoff-11116.md:3 -- "rebased onto main once 11117 merges" was stale --> FIXED (583dd1bd46): the plan names the rebase and the stub it keeps
- [NIT] docs/browser-checks/mobile-shots.js:6436 -- a leak-guard stop skips `after`, so a throwaway board is left with the marketplace off (that runner code is main's, not this branch's)
- [NIT] docs/browser-checks/lib-sandbox-guard.js:88 -- the refusal says "sends POST requests" where these checks write a setting file

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the caller count, written in iteration 1's fix)
- [NIT] .claude/plans/mktoff-11116.md:5 -- "17 callers" is 16 --> FIXED (939ab8fce9): the count deleted, not replaced
- [NIT] docs/browser-checks/lib-marketplace-off.js:42 -- restore writes with fs.writeFileSync rather than the switch's saveFlushed
- [NIT] docs/browser-checks/lib-marketplace-off.js:51 -- after SIGTERM with Playwright's handlers, the exit code is often the check's own 1, not 128+n
- [NIT] docs/browser-checks/README.md:1024 -- one line of the new paragraph is wrapped short
- [NIT] docs/browser-checks/mobile-shots.js:256 -- the `after` fetch has no timeout of its own (as the file's other `after` hooks)
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | .claude/plans/mktoff-11116.md:23 | BRANCH | plan lists a dropped parity change | FIXED | 583dd1bd46 |

### NITs (non-blocking, across all iterations)
- [NIT] plan:3 -- stale rebase sentence (iteration 1, fixed)
- [NIT] mobile-shots.js:6436 -- leak stop skips after (iteration 1, main's code)
- [NIT] lib-sandbox-guard.js:88 -- refusal wording (iteration 1)
- [NIT] plan:5 -- caller count (iteration 2, deleted)
- [NIT] lib-marketplace-off.js:42 -- plain write on restore (iteration 2)
- [NIT] lib-marketplace-off.js:51 -- exit code after a signal (iteration 2)
- [NIT] README.md:1024 -- short line (iteration 2)
- [NIT] mobile-shots.js:256 -- no timeout on the after fetch (iteration 2)

### Strengths (across all iterations)
- requireSandbox runs before the switch is required, and the root written is the one the guard checked; nothing reaches a real person's setting (iterations 1, 2)
- the restore covers exit, an uncaught throw and SIGINT/SIGTERM/SIGHUP, puts back exactly the old file or no file, and fails the run if it cannot (iterations 1, 2)
- both org-chart checks ask the board itself for the setting and fail unless it reads off, which proves the board and the check share a root (iterations 1, 2)
- the Team shots save the position first, turn it off through the person's own route, and put it back in `after`; main's 16 page-stub callers are untouched (iterations 1, 2)
