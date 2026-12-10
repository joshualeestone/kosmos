---
pre_challenge: true
method: challenge-loop
branch: qhself-10676
diff_hash: 4485c166eb3bb55cfb6137428fd58168620c1d8edede4e383d7099126f0497dc
validation: passed
subdir_audit: passed
timestamp: 2026-12-10T15:29:46Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped after iteration 8 by the standing review-loop rule from Splinter (who runs this fleet's review usage): at most 8 rounds unless a BLOCKER is open. No BLOCKER was open after iteration 1. Iteration 8 raised two WARNINGs; both are fixed in c181c59508 and were not re-reviewed by a ninth pass.
**Total findings:** 1 BLOCKER, 18 WARNINGs, 0 CONVENTIONs, about 20 NITs
**Fixed:** 18 | **Deferred:** 1 | **Asked (awaiting user):** 0

The full test file `tools/test-queued-heavy-4977.sh` ran on every iteration head (254 OK before the branch, 274 OK at c181c59508). Each new guard was checked with a mutant that removes it, and every mutant turned exactly its own arm red. Final validation (`yarn test:pre-pr` through the validation helper) passed on c181c59508, and the subdir CLAUDE.md audit passed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus (recorded before a context summary; not re-read from the run)
**New findings:** 1 BLOCKER, 3 WARNINGs
**Self-generated:** 0 of the above
- [BLOCKER] tools/queued-heavy.sh: `cp -p` onto the read-only (555) `.bak` fails, so a second update failed --> FIXED (44f887a034: new file plus mv)
- [WARNING] tools/queued-heavy.sh: updating only when the lib head equals origin/main missed script-only merges --> FIXED (44f887a034: the queue files diff instead)
- [WARNING] plan: a claim the code did not hold --> FIXED (44f887a034)
- [WARNING] tools/queued-heavy.sh: the "not updated" line was not rate-limited --> FIXED (44f887a034: 10-min stamp)

#### Iteration 2
**Reviewer model:** sonnet (recorded before a context summary; not re-read from the run)
**New findings:** 2 WARNINGs, NITs
**Self-generated:** 1 of the above (the stamp, written in iteration 1)
- [WARNING] tools/queued-heavy.sh: GNU `stat -f` means filesystem status and does not fail --> FIXED (2c51439c5e: perl, then GNU, then BSD, each validated; refuse without an octal mode; refuse on a failed chmod)
- [WARNING] tools/queued-heavy.sh: the 10-min stamp blocked the retry as well as the line --> FIXED (2c51439c5e: it limits only the line; new arm)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 3 WARNINGs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/queued-heavy.sh: parse gate ran `bash` from PATH, not /bin/bash 3.2 --> FIXED (e0b2e63a88)
- [WARNING] tools/queued-heavy.sh: comment and plan claimed every case prints a line; early returns are silent --> FIXED (e0b2e63a88: claim narrowed)
- [WARNING] tools/queued-heavy.sh: queue-file list repeated as a literal --> FIXED (e0b2e63a88: one QH_QUEUE_FILES; QUEUED_HEAVY_LIB arm added)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 4 WARNINGs, 2 NITs
**Self-generated:** 1 of the above (the plan's re-exec sentence)
- [WARNING] tools/queued-heavy.sh: the printed rollback did not hold (the next join updated again); no way to stay back --> FIXED (ba725b06c1: `.hold` file, arm and control)
- [WARNING] plan: the --queued-args re-exec sentence was wrong --> FIXED (ba725b06c1: deleted)
- [WARNING] tests: no mutant for the default-checkout guard --> FIXED (mutant red on its arm; hold mutant red on both hold arms)
- [WARNING] tools/queued-heavy.sh: history walk on every join for a hand-installed copy --> FIXED (ba725b06c1: verdict kept in the stamp)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/queued-heavy.sh: queue files checked against the running copy's list, not the new copy's --> FIXED (af10ebfd06: the new copy's list read from its blob; arm; mutant red)
- [WARNING] tools/queued-heavy.sh: a waiter whose re-exec lands after the swap reads an old args file --> FIXED (af10ebfd06: stated at the exec and in the plan)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 4 NITs
**Self-generated:** 1 of the above (the "cannot change" comment, written in iteration 4)
- [WARNING] tools/queued-heavy.sh: cached history verdict claimed it "cannot change" --> FIXED (2e3224f857: comment deleted; cache keyed on the origin/main commit)
- [WARNING] tools/queued-heavy.sh: a copy installed by hand mid-update could be overwritten --> FIXED (2e3224f857: the kept copy's blob checked before the swap)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/queued-heavy.sh: an unreadable QH_QUEUE_FILES line in the new copy passed silently --> FIXED (1eef356012: refused; arm; mutant red)
- [WARNING] tests: the changed-mid-update and mode refusals were untested --> FIXED (1eef356012: cp and chmod shims on PATH, no seam in the script; both mutants red)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 2 WARNINGs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] tools/queued-heavy.sh: the unquoted lists would glob --> FIXED (c181c59508: a list with a glob character refuses; arm; mutant red)
- [WARNING] plan: a merged regression reaches every machine at its next join --> FIXED (c181c59508: stated in the plan with the brake)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | tools/queued-heavy.sh | BRANCH | cp -p onto a read-only .bak | FIXED | 44f887a034 |
| 2 | 1 | WARNING | tools/queued-heavy.sh | BRANCH | head==main missed script-only merges | FIXED | 44f887a034 |
| 3 | 1 | WARNING | plan | BRANCH | claim the code did not hold | FIXED | 44f887a034 |
| 4 | 1 | WARNING | tools/queued-heavy.sh | BRANCH | line not rate-limited | FIXED | 44f887a034 |
| 5 | 2 | WARNING | tools/queued-heavy.sh | BRANCH | GNU stat -f | FIXED | 2c51439c5e |
| 6 | 2 | WARNING | tools/queued-heavy.sh | SELF | stamp blocked retries | FIXED | 2c51439c5e |
| 7 | 3 | WARNING | tools/queued-heavy.sh | BRANCH | bash -n from PATH | FIXED | e0b2e63a88 |
| 8 | 3 | WARNING | tools/queued-heavy.sh | BRANCH | silent early returns overclaimed | FIXED | e0b2e63a88 |
| 9 | 3 | WARNING | tools/queued-heavy.sh | BRANCH | queue-file list duplicated | FIXED | e0b2e63a88 |
| 10 | 4 | WARNING | tools/queued-heavy.sh | BRANCH | rollback did not hold | FIXED | ba725b06c1 |
| 11 | 4 | WARNING | plan | SELF | wrong re-exec sentence | FIXED | ba725b06c1 |
| 12 | 4 | WARNING | tests | BRANCH | no mutant for default-checkout guard | FIXED | mutant run |
| 13 | 4 | WARNING | tools/queued-heavy.sh | BRANCH | history walk every join | FIXED | ba725b06c1 |
| 14 | 5 | WARNING | tools/queued-heavy.sh | BRANCH | new copy's queue files not checked | FIXED | af10ebfd06 |
| 15 | 5 | WARNING | plan | BRANCH | args file across versions | FIXED | af10ebfd06 |
| 16 | 6 | WARNING | tools/queued-heavy.sh | SELF | "cannot change" comment | FIXED | 2e3224f857 |
| 17 | 6 | WARNING | tools/queued-heavy.sh | BRANCH | hand install mid-update | FIXED | 2e3224f857 |
| 18 | 7 | WARNING | tools/queued-heavy.sh | BRANCH | unreadable QH_QUEUE_FILES passed | FIXED | 1eef356012 |
| 19 | 7 | WARNING | tests | BRANCH | refusals untested | FIXED | 1eef356012 |
| 20 | 8 | WARNING | tools/queued-heavy.sh | BRANCH | unquoted lists glob | FIXED | c181c59508 |
| 21 | 8 | WARNING | plan | BRANCH | fleet-wide reach of a bad merge | FIXED | c181c59508 |
| 22 | 6 | NIT | tools/queued-heavy.sh | BRANCH | args format promise has no test | DEFERRED | one-line comment at the exec; the format is unchanged by this branch |

### NITs (non-blocking, across all iterations)
- Stray `.new.<pid>` / `.bak.<pid>` after a SIGKILL mid-update (iterations 3, 5): left; harmless and never run.
- Two concurrent updaters after a stale-lock takeover could leave `.bak` holding the new copy (iteration 3): rare; the installed copy stays correct.
- No arm runs a waiter across the swap (iterations 3, 7): reasoned from the atomic mv, not tested.
- A `.bak` left when the final mv fails is not named in the line (iteration 8).
- A stale origin/main in the lib refuses a newer copy as from elsewhere (iteration 8): safe direction; now in the plan.

### Strengths (across all iterations)
- The new text comes from git's own object, its blob id is re-checked, and it must parse under /bin/bash before an atomic mv replaces the copy.
- Every refusal leaves the old copy in place and names its reason; a copy edited by hand, a link, a non-default lib and a held copy are never written.
- Each guard has an arm with a control that can come out the other way, and a mutant run showed each arm red without its guard.
