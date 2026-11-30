---
pre_challenge: true
method: challenge-loop
branch: winleak-9278
diff_hash: 7f353148d91eeceabeb95d1f36d5ab6579c4a3d14b9d827ded84f3a149b8bcea
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T03:05:54Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the fleet's 8-round limit; blind reviewers alternating Opus and Sonnet)
**Converged:** No. Round 8 still raised WARNINGs; it raised no BLOCKER. Only round 1 raised a BLOCKER (fixed).
**Total findings:** 1 BLOCKER, 29 WARNINGs, 2 CONVENTIONs, 31 NITs
**Fixed:** the BLOCKER, 25 WARNINGs, both CONVENTIONs and most NITs | **Deferred:** 4 WARNINGs (below) | **Asked:** 0

Self-generated (kosmos#120): the 6c-bis blame lookup was not run per finding in this loop, so no SELF count is recorded.

Each round's fixes were measured on GitHub's Windows runner from the never-merge branch winleak-9278-never-merge
before the next round (runs 46199985744, 46200526110, 46201111533, 46201577168, 46202228769, 46202704675,
46203249869, 46203633506: 22 to 25 pass, 0 fail, from round 1 on, apart from the one over-strict assertion below).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 6 WARNINGs, 0 CONVENTIONs, 3 NITs
- [BLOCKER] tools/lib/test-leak-guard.sh leak_win_join: an msys parent of 1 does not mean orphaned (it means the parent is not a Git Bash process), so another live program's Git Bash process would be stopped --> FIXED (5fbb144464; measured first, run 46199286902: walk through the bash stub)
- [WARNING] rt_stop_own_node_win taskkill //T on a root not re-checked --> FIXED (5fbb144464)
- [WARNING] leak_process_stop_root_win no re-read before taskkill --> FIXED (5fbb144464, second snapshot by pid and ticks)
- [WARNING] leak_names_root_win no prefix boundary --> FIXED (5fbb144464)
- [WARNING] /proc command line read but unused (cost, row injection) --> FIXED (5fbb144464)
- [WARNING] no arm for a row that must read neither orphaned nor ours --> FIXED (5fbb144464)
- [WARNING] start line claims checks run when the snapshot is empty --> FIXED (5fbb144464, each check says so)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] rt_stop_own_node_win taskkill //T walks the tree with no start-time check --> FIXED (61a58b381c)
- [WARNING] an empty second snapshot passes silently --> FIXED (61a58b381c)
- [WARNING] the own-node report names processes that were not stopped --> FIXED (61a58b381c)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] another installation's live bash read as a stub --> FIXED (5f9a85d4ef)
- [WARNING] the ownership walk's reused-pid guard untested --> FIXED (5f9a85d4ef)
- [WARNING] one matcher process per row --> FIXED (5f9a85d4ef, one-pass prefilter)
- [WARNING] test cleanup stopped by substring --> FIXED (5f9a85d4ef)
- [WARNING] plan stale against the code --> FIXED (5f9a85d4ef)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] own-node descendants stopped from one snapshot --> FIXED (e14e7cf8bd, second look)
- [WARNING] a runner missing from the snapshot takes children unchecked --> FIXED (e14e7cf8bd)
- [WARNING] a newline in a command line can add a row --> FIXED (e14e7cf8bd, numeric fields; completed in iteration 7)
- [WARNING] the stub premise is only reasoned --> DEFERRED: it can only miss a leak, never stop the wrong process; named in the plan and the header
- [CONVENTION] the Mac comment sat above the Windows twin --> FIXED (e14e7cf8bd)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] wider stub gap than the header said --> FIXED (7dcf1db8e6)
- [WARNING] the forms arm did not assert pwd -P --> FIXED (7dcf1db8e6)
- [WARNING] Windows arm counts not scoped to their root; program with a space --> FIXED (7dcf1db8e6)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] a root after / or ; missed --> FIXED (8e0b44c2d9, drive form after /, and ; ,)
- [WARNING] a long command line through an environment variable --> FIXED (8e0b44c2d9, stdin)
- [WARNING] the end-of-run stop's act path untested off Windows --> FIXED (8e0b44c2d9)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
- [WARNING] a continuation line starting with four numbers still posed as a row --> FIXED (eae3dce089, both snapshot queries flatten line breaks)
- [WARNING] the exit trap's Windows cost unstated --> FIXED (eae3dce089)
- [CONVENTION] a comment claimed the numeric filter alone prevented it --> FIXED (eae3dce089)

#### Iteration 8
**Reviewer model:** sonnet (whole branch)
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] the run root kt$$ can be shared by two runs at different times --> DEFERRED to card #9349 (pre-existing naming, the Mac shares it; changing it touches every reader)
- [WARNING] forks of the runner would be "ours" if its argv named the root --> DEFERRED: it cannot, run-tests.sh makes the root after it starts
- [WARNING] the own-node tree awk has no Mac-runnable test --> DEFERRED to card #9349

### Changes after the last round

- 58e59e2f10: main merged (clean; the Windows test list kept this branch's ALSO_ROOT line).
- fa0cafd553, 0fc21ab57e: test-only. The new line-break arm proved the fix on the runner (no row posed, run 46203249869) but expected exactly one row carrying the flattened text and saw 2; it now asserts at least one, and its comment states only what was measured. Run 46203633506 then passed every arm, 25 of 25.

## Validation

The full suite through this Mac's local queue (detached-validate.sh, validate-requeue.sh), PASSED attempt 1,
validation_rc=0 audit_rc=0 at head 0fc21ab57e (node 32103 tests, 0 fail; every shell shard green), on the branch
with main merged. Before queueing: the 1777 windows-tests audit and the static guards (143 pass, 0 fail), and
tools/test-test-leak-guard-4273.sh (82 checks).

- c28737bba6: main merged again after #9352 (clean); the Windows job still selects tools.run-tests-winleak-9278.test.js (by its text and by ALSO_ROOT). The Windows-list audits and static guards pass on it (129 pass, 0 fail). The full validation above ran before this merge; the PR CI suite runs on the merge with main.
