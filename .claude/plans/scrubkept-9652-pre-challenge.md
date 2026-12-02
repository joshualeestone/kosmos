---
pre_challenge: true
method: challenge-loop
branch: scrubkept-9652
diff_hash: 3dd4ca619800c476705f45da3fa1ccc644c2f3a569012156d85bab7e0e3485dc
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T00:50:57Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** Yes. Round 8, a whole-branch read, found no new issues. One change came after it: the #1732 Windows-coupling inventory rows were pointed at the moved temp-root list, because validation went red on them. That change touches only the inventory's text, and validation then passed.
**Fixed:** every BLOCKER and WARNING below | **Deferred/accepted:** 4 | **Asked (awaiting user):** 0

Validation: tools/pre-pr.sh through the heavy-run queue, 70 test files, 1009 tests, 1007 pass, 0 fail, plus the build (hash 3dd4ca619800). Static guard set from the worktree: 4202 pass, 0 fail. The browser-check surface gate passes. CI runs the whole suite.

### Per-Iteration Breakdown

#### Iteration 1 (opus)
- [WARNING] os.tmpdir() alone as the temp root: TMPDIR=/ would make every gone folder a leftover --> FIXED (2890ab6a0c, fixed roots plus a guarded Windows temp folder)
- [WARNING] existsSync treated every stat error as gone --> FIXED (2890ab6a0c, only ENOENT/ENOTDIR)

#### Iteration 2 (sonnet)
- [WARNING] home-or-above test missed the home folder itself --> FIXED (d4c5259fe4)

#### Iteration 3 (opus)
- [WARNING] on a Mac or Linux, os.tmpdir() as a root follows a lasting TMPDIR --> FIXED (aa8459ec1c, the fixed four only off Windows; pure exported leftoverRoots(platform,tmp,home), tested)

#### Iteration 4 (sonnet)
- [WARNING] test fixtures built from os.tmpdir(), so a custom TMPDIR made the controls vacuous --> FIXED (3b697654e3, literal /tmp plus precondition; mutant measured red)
- [NIT] live temp folder never removed --> FIXED (3b697654e3)
- [NIT] narrow the skip by name shape --> DECLINED (plan: a leftover need not have that shape)

#### Iteration 5 (opus)
- [WARNING] connect accepts a temp folder, so a connected agent could lose its redaction once its folder was wiped --> FIXED (5ddce24975, connectedAs is never a leftover)
- [WARNING] no test for a stat error other than gone, or for a relative folder --> FIXED (5ddce24975, each mutant measured red)
- [NIT] fixed Windows list; 8.3 short names --> DECLINED (plan)

#### Iteration 6 (sonnet)
- [WARNING] every profile's folder was stat'ed, so a hung share could stall a send --> FIXED (903f9afe32, path test first; the old order measured red)
- [NIT] case-sensitive roots on a Mac --> ACCEPTED (fails toward keeping the name)

#### Iteration 7 (opus)
- [WARNING] os.homedir() as a default parameter; a throw ended the profile loop and leaked every name --> FIXED (4998d8c8ff, catch keeps the name, home and temp read only on Windows; the round-6 code measured leaking)
- [NIT] two copies of the temp-root list --> FIXED (4998d8c8ff, sandboxed() maps over LEFTOVER_ROOTS)

#### Iteration 8 (sonnet, whole branch)
- No new issues.

### Residual, accepted
An agent connected to a temp folder before 11-07 (no connectedAs yet) whose folder is later wiped loses its redaction. No sturdier field exists (see the plan).
