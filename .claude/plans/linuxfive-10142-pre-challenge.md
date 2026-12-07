---
pre_challenge: true
method: challenge-loop
branch: linuxfive-10142
diff_hash: b2b586cd22aa73c2ab6da352433c541cba1faab8d9bfa957b3fbbd8c8d5b4d5e
validation: passed (the repo's pre-PR set on e21cfd3e80: 103 test files and the gates, 1,327 tests, 0 fail; the five files green on a Mac and on hosted ubuntu, run 47590747353)
subdir_audit: passed
timestamp: 2026-12-07T15:51:03Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes, at iteration 6 (iterations 4 and 5: the kosmos#10173 time limit; 6: its list as a file stdin, below). Earlier: at iteration 3 (its one WARNING is a duplicate of iteration 2's, deferred; four NITs).
**Total findings:** 15 (0 BLOCKERs, 3 WARNINGs of which 1 is a duplicate, 0 CONVENTIONs, 12 NITs)
**Fixed:** 6 | **Deferred:** 1 | **Asked (awaiting user):** 0

This branch is stacked on nodelinux-10135 (pull request #10163). Each reviewer read this branch's own diff
(origin/nodelinux-10135...HEAD) with no knowledge of earlier rounds. The diff hash above is against origin/main, as
the gate computes it, so it also covers the branch below.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/updating-988.test.js:513: clearInstallMarker would throw on a null path if called before the installed root is set --> FIXED (765f0ea03c)
- [NIT] engine/updating-988.test.js:524: the fixture's assert names the exit handler
- [NIT] engine/manipcheck-5683.test.js:1611: the gap between birth and turn-on is below a coarse disk's step --> widened and said (4fc3703dfa)
- [NIT] tools/site-deploy-kick.sh:96: the shape check changes nothing on a Mac

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1 of the above (the placement of the fixture's assert, added in this branch before the loop's fixes; a code point, fixed)
- [WARNING] server.update-pause-6620.test.js:66: off the list, this file runs on a split pull request only on ubuntu with the Linux service check stood in for, so its Mac path is covered only by main's full Mac run --> DEFERRED: that is the split's design (kosmos#10135) and holds for every file off the list; said in the plan and the pull request
- [NIT] engine/startplugins-5774.test.js:442: a stale comment --> FIXED (4fc3703dfa)
- [NIT] engine/startplugins-5774.test.js:21: a stale comment --> FIXED (4fc3703dfa)
- [NIT] engine/updating-988.test.js:524: the assert ran before the fixture's resets --> FIXED (4fc3703dfa)
- [NIT] tools/node-macos-only.txt:177: out of alphabetical order --> FIXED (4fc3703dfa)
- [NIT] engine/manipcheck-5683.test.js:1611: the gap, and what each platform relies on --> FIXED (4fc3703dfa)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (the update-pause coverage point, iteration 2, deferred)
- [NIT] tools/node-macos-only.txt:181: where the entry sits among its neighbours
- [NIT] tools/site-deploy-kick.sh:96: the comment gives the Linux reason only
- [NIT] engine/manipcheck-5683.test.js:1614: the gap (iterations 1 and 2)
- [NIT] engine/updating-988.test.js:512: other tests that begin an install by another path could meet a stale marker; the new assert makes that loud
**Converged**: no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/updating-988.test.js:513 | BRANCH | null path in the marker clear | FIXED | 765f0ea03c |
| 2 | 2 | WARNING | server.update-pause-6620.test.js:66 | BRANCH | Mac path uncovered on a split pull request | DEFERRED | the split's design; said in the pull request |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] engine/updating-988.test.js:524: the fixture's assert names the exit handler
- [NIT] tools/site-deploy-kick.sh:96: the comment gives the Linux reason only
- [NIT] engine/manipcheck-5683.test.js:1614: a 50 ms gap depends on the disk's birth-time step

### Strengths (across all iterations)
- The deploy kick is fixed in the script, not hidden in the test
- Each test now writes what the arm under test reads, on every host
- The fixture that hid a refused install now fails loudly
- The file that still skips a test on ubuntu stays listed

Rebased onto main after #10163 merged; the hash is retaken and the four changed test files were run again (149 pass).

#### Iteration 4 (2026-12-07, kosmos#10173 time limit, Opus, blind, read-only)

Why: Baron's merge probe on main e1f4b0efe2 hung 16 minutes in this branch's own tools.node-platform-10135.test.js
(the node-shard.js child of the "command line" test, 0% CPU). It did not reproduce here (5 of 5 in a detached tmux
session as the probe runs it, 3 of 3 bare, about 1 s each), so the fix is a time limit, not a cause.
Commit 05ff8edffe: a 60 s limit (SIGKILL) on the node-shard.js spawnSync calls, failures naming the signal.
Measured: node-shard.js made to hang fails the test in 60 s with "ETIMEDOUT (signal SIGKILL)"; restored, 10 of 10.
Findings:
- [WARNING] three more spawnSync calls (run-tests.sh at :136, ci-suite-matrix.js at :154, bash -c at :175) had no
  limit. FIXED in c3b0d4d60f: LIMIT and said() moved to the top; 5 of 5 calls carry ...LIMIT.
- [NIT] said() was blank on an outside kill and printed "(signal null)" on ENOENT. FIXED: it names the spawn error,
  status, signal and stderr; checked by hand on ENOENT, SIGTERM, and exit 3 with stderr.
- [NIT] the comment said "at once" and asserted the child was blocked on its input (not measured). FIXED.
- [NIT] 60 s is not scaled by KOSMOS_TEST_TIME_SCALE. DEFERRED, stated in the comment: the children do milliseconds of work.

#### Iteration 5 (2026-12-07, Sonnet, blind, read-only, the whole change since e520ec3189)

No findings. Checked: the five spawnSync sites (116, 122, 138, 156, 178) all end in ...LIMIT and no options object
sets timeout or killSignal; said() on a timeout, an outside kill, ENOENT and a non-zero exit; the new
cli.status assertion cannot fail where the test passed before; the comment is true; a bash child whose grandchild
sleeps 8 s returns at the 1 s limit, so the bash cases do not get around it. 10 of 10 pass.

**Converged at iteration 5.** Not rebased: the merge with main e1f4b0efe2 is clean (merge-tree), and the file passes
10 of 10 on that merge.

#### Iteration 6 (2026-12-07, Sonnet, blind, read-only, the stdin commit dc7482264f)

The change: node-shard's file list goes in a temp file that is the child's stdin (stdio [fd, 'pipe', 'pipe']), not
spawnSync `input` (a unix socket). Measured before it: 500 runs of the exact call (both lists, in a detached tmux)
never hung; a control, the same socket stdin with its end withheld, waits (fd 0 a unix socket, still waiting at
5 s), and the list as a file stdin ends in 42 ms with the 76 Mac files. The file passes 10 of 10.

- No BLOCKER or WARNING. Checked: an integer stdio[0] is the child's fd 0 (a regular file, measured on a copy); the fd
  is closed and the dir removed in `finally` on every path; both calls keep their args, lists and assertions; no other
  call hands node-shard a socket stdin; tools/windows-tests.js selects this file, and the close-then-remove order is
  the one Windows needs.
- [NIT] not taken: the comment reads as if the hang's cause were known. Stated here instead: the cause is NOT found
  (nobody saw why the socket's end never reached the child); this change removes the socket from the path, and the
  60 s limit stays as the backstop. [NIT] not taken: writeFileSync/openSync sit before the try (tmpscope removes the
  dir at exit). [NIT] Windows behaviour of an fd stdin is reasoned, not run; the PR's Windows job is the first run.

**Converged at iteration 6.** Not rebased.
