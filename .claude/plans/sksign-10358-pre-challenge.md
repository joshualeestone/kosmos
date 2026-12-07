---
pre_challenge: true
method: challenge-loop
branch: sksign-10358
diff_hash: 9335b5fdb67748fd1ef08f51b99c22738feec367f6dbab30d898593cbf1bfb17
validation: local (full suite through the queue on the fleet Mac, ended 2026-12-07 09:30:45 CST with rc 0 at 43989d0552; node stage 35522 tests, 34862 pass, 0 fail, 660 skipped; shell stage 4 shards all green; browser-check gates green)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-07T15:41:14Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Round 7 found no BLOCKER, no MAJOR and no new MINOR; rounds 2 to 6 found no BLOCKER or MAJOR.
**Total actionable findings:** 0 BLOCKERs, 2 MAJORs, 17 MINORs (plus NITs)
**Fixed:** 2 MAJORs, every MINOR but one | **Left on purpose:** a "next:" line after success (where the pair goes is the sitting runbook's to say, not this tool's)

Each reviewer was a blind subagent given the branch and its diff against origin/main, not my conclusions; Opus and Sonnet alternated (1 Opus, 2 Sonnet, 3 Opus, 4 Sonnet, 5 Opus, 6 Sonnet, 7 Opus). Before round 1, Angel read 8080e7564d (stale .tmp handling, re-verify in place, header, the recovery key named among service keys exits 1); all applied in 8728e32e7c.

### What was measured, and what was not

- The tool reproduces docs/token-format.md's relay test vector byte for byte (root seed 0x09, current 0x07, next 0x08, seq 1, issued 2025-08-24), and the board's verifier takes it; CONTROL: the same set from another key does not verify.
- 60 tests over three files (the new file, engine/manifest-verify.recovery-6609, engine/servicekeys-6587), green.
- Mutations of each guard added in review (bytes compare, keys compare, ENOENT only, recheck before the move, signature renamed back, link refusal, .sig.old refusal, copy fallback, digest required, after-move sha256, terminal refusal in both signers, the hand-check line, the .sig.old note): each turns at least one test red; restored and compared with cmp each time.
- NOT measured: a run with the real recovery key (that is the sitting); the Windows runner (tools/windows-tests.js selects this file; the POSIX-mode arms skip there, the rest are platform-neutral by reading, not by a run); a real terminal on stdin (the test makes process.stdin report isTTY through a preload, Node's documented behaviour for a pty is assumed).

### Per-Iteration Breakdown

#### Iteration 1
**New findings:** 0 BLOCKERs, 2 MAJORs, 5 MINORs
**Self-generated:** 0
- [MAJOR] the bytes read back were signed without being compared with the bytes written, so a swap in a shared folder would be signed and the intended keys printed --> FIXED (compared before signing; the keys printed are the ones the check read)
- [MAJOR] an existing set that could not be read was taken as absent, bypassing the rollback guard; release-keys-sign.js had the same gap --> FIXED (only ENOENT is absent, in both)
- [MINOR] --issued given twice was taken --> FIXED
- [MINOR] the date check differed from the verifier's --> FIXED (realDate exported and used)
- [MINOR] refusal tests asserted exit codes only --> FIXED (each matches its reason, with a control)
- [MINOR] the failed-check and built-in-key branches were unreachable from tests --> FIXED (test-only seams as main's third argument)
- [MINOR] the final check sat outside a try --> FIXED

#### Iteration 2
**New findings:** 0 BLOCKERs, 0 MAJORs, 3 MINORs
**Self-generated:** 0
- [MINOR] a higher set or a folder could appear between the first check and the move --> FIXED (asked again just before the move; tested by planting both mid-run)
- [MINOR] the start of a bad argument was echoed --> FIXED (no argument text is printed)
- [MINOR] no stdin error handler --> FIXED

#### Iteration 3
**New findings:** 0 BLOCKERs, 0 MAJORs, 4 MINORs
**Self-generated:** 1 (my first terminal test only searched the source; its mutation stayed green, so it was replaced by a real run)
- [MINOR] the success line read as if Kosmos had approved the key while none is built in --> FIXED (it says no recovery key is built in and the public half must be compared by hand)
- [MINOR] a failed second move destroyed the previous pair --> FIXED (the previous signature is put back)
- [MINOR] a terminal on stdin waited for a pasted key --> FIXED (both signers refuse it before any read)
- [MINOR] the after-move sha256 comparison was untested --> FIXED

#### Iteration 4
**New findings:** 0 BLOCKERs, 0 MAJORs, 2 MINORs
**Self-generated:** 0
- [MINOR] the restore rewrote the file in place (not atomic) --> FIXED (a hard link .sig.old before the moves, renamed back on failure; a link in place of the .sig is refused)
- [MINOR] a check passing without a digest compared undefined with undefined --> FIXED (a 64-hex digest is required)
- NITs fixed: the exit-2 list, the hand-check line printed first, tests for no previous pair and a failed restore

#### Iteration 5
**New findings:** 0 BLOCKERs, 0 MAJORs, 5 MINORs
**Self-generated:** 0
- [MINOR] with no previous pair the failure message named a .sig.old that did not exist --> FIXED
- [MINOR] a .sig.old that could not be removed was silent --> FIXED
- [MINOR] .sig.old was called a leftover .tmp to move aside, though it may be the only copy --> FIXED (named as the previous signature, "do not delete it")
- [MINOR] a disk without hard links refused every later set --> FIXED (copied aside with COPYFILE_EXCL)
- [MINOR] those paths were untested --> FIXED
- NITs fixed: the leftovers are gitignored; release-keys-sign.js got the stdin error handler

#### Iteration 6
**New findings:** 0 BLOCKERs, 0 MAJORs, 3 MINORs
**Self-generated:** 0
- [MINOR] an OpenSSH key was described as a copy error --> FIXED (named as the wrong format)
- [MINOR] a failed final check did not name the files --> FIXED
- [MINOR] the default UTC date is tomorrow in a Texas evening --> FIXED (said in the usage)
- [NIT] a "next:" line after success --> LEFT (the runbook's to say)

#### Iteration 7
**New findings:** 0 BLOCKERs, 0 MAJORs, 0 MINORs
**Self-generated:** 0
- Convergence round over the whole branch, including whether any new message branch echoes stdin (none does).
