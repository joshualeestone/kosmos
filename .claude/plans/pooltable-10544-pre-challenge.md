---
pre_challenge: true
method: challenge-loop
branch: pooltable-10544
diff_hash: 0d5436caaa5a5572513fc4cd82249e544ad902434b02532787b63f08699a12e1
validation: passed (yarn test:pre-pr PREPR_RC=0, 819 tests, 818 pass, 0 fail, after the rebase onto main c0a03bf229, on 09244d9612)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T11:27:25Z
iterations: 16
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 16
**Converged:** Yes (round 16: 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 1 NIT, fixed)
**Total findings:** 65 (6 BLOCKERs, 23 WARNINGs, 2 CONVENTIONs, 34 NITs)
**Fixed:** every BLOCKER, WARNING and CONVENTION | **Accepted residuals:** listed below | **Asked (awaiting user):** 0

Scope: slice a2 of the poolup plan (section 1): the NAME TABLE file (header, journal, compaction, readings) and the
UNKNOWN reading taken at parse in backupstate. Caps and eviction, the HEAD pass, scan keys, the run and rotation are
later slices. The pool switch (KOSMOS_BACKUP_POOL) stays off by default, so no person's backup reads this file yet.

Validation: yarn test:pre-pr PREPR_RC=0, 819 tests, 818 pass, 0 fail, after the rebase onto main c0a03bf229, run on 09244d9612.
The first yarn test:pre-pr after convergence (on 54e2e445e0) was RED on two repo gates no review round ran:
engine.reachable (readHeader, startTable, loadTable exported and reachable from nowhere: EXCUSED until slice d wires
them) and the #1732 Windows coupling audit (three inline O_NOFOLLOW opens: captured once as NOFOLLOW, as
engine/securewrite.js does, with a classified inventory row). Both fixed in b9e43c5f77; the table's own tests did not
change.

Mutants, each red then restored (cmp clean) from round 7 on: the unsettled check on append and on compaction, the
timer-limit cap, the compaction's on-disk guard (whole, and its inode arm alone), the flush on demote and on drop, the
knownEnd bound, the per-path queue, the stale refusal, the bump on a failed write, startTable in the queue, the write
count taken before the read, the bump at start, the torn-tail reset after an append and after a compaction, the stale
refusal in every queued job. Two guards I added in round 11 behind the queue were unreachable (their mutants survived)
and were removed rather than shipped untested.

### Accepted residuals (each reviewed, none can lose an acknowledged record)
- The synchronous final write in compaction and startTable has no deadline.
- No test for the 'toolarge' read path (it needs a string over 512 MiB).
- appendLine's lstat checks (link, inode) overlap the checks on the opened file; they add value mainly on Windows.
- Only leading NUL bytes are stripped at load: a power cut mid-flush can read as corrupt, which costs a rotation.
- The write-count bumps on compaction and abandonment, the knownEnd resets, the unsettled counter's decrement, the
  this.broken check and the Math.max after a failed truncate are belt-and-braces: no loss without them.
- A seal acknowledged by a table is gone after a later startTable on the path: startTable replaces on purpose.
- The plan file keeps the <branch>.md name every sibling slice plan and the PR gate use.

### Per-Iteration Breakdown (odd rounds opus, even rounds sonnet)

#### Iterations 1 to 6 (before a session restart; fixes from the commits)
- r1 (1B 2W 5N, b041f5a65a): one queue for every change and compaction, memory only after disk, a failed append cut back, the proved seal first, a byte-counted torn tail, lstat on append.
- r2 (1B 2W 5N, ad1e0ead61): write at goodLen (Windows cannot truncate an append handle), UNKNOWN with no state file, any lstat error but ENOENT is a table there, signed stat times, long paths, coded toolarge, snapshot at compaction start.
- r3 (1B 3W 2N, d0f3cb6b65): an extension keeps later seals, no-flush disks, appends refuse a replaced or shortened file, a write deadline retires the table.
- r4 (2B 2W 2N, 23b966f9b5): an abandoned write is fenced (stop checks, the path unsettled until it settles), the size guard holds on a retry, load and header reads under their deadline.
- r5 (0B 3W 3N, f60af2cef7): close under the deadline, the opened file rechecked, NUL bytes a lost record, flushed demote and drop.
- r6 (0B 1W 4N, b94bbe958c): a failed close fails the write, our own deadline sentinel, BigInt inodes, a hung readFile test, a dropped block's UNKNOWN.

#### Iteration 7 (0B 1W 1N, 67a95c317c)
- [WARNING] append and compaction did not check the unsettled marker: a second table could write where a hung write lands --> FIXED
- [NIT] a deadline past 2^31 ms fired at once --> FIXED

#### Iteration 8 (0B 2W 1C 3N, 7b89b4362d)
- [WARNING] a compaction renamed over a file another writer grew or replaced --> FIXED (the append's guards, read synchronously before the write)
- [WARNING] the flush on demote and drop was untested --> FIXED (tests)
- [CONVENTION] the slice plan was not committed --> FIXED (kept the <branch>.md name, see residuals)
- [NIT] x3 --> accepted (residuals) or covered by later rounds

#### Iteration 9 (1B 1W, a2ea989644)
- [BLOCKER] with a torn tail, the size guard let a cut or rename destroy another writer's flushed seal --> FIXED (knownEnd)
- [WARNING] two tables appending at once on one path --> FIXED (one job queue per path)

#### Iteration 10 (0B 1W 1N, b1622ae3f4)
- [WARNING] no size check can tell another table's bytes from a torn tail of the same length --> FIXED (a per-path write count; a stale table never writes)
- [NIT] comments said per table --> FIXED

#### Iteration 11 (0B 1W, 9975ad83cc)
- [WARNING] startTable did not wait in the path's queue --> FIXED

#### Iteration 12 (0B 2W 1N, 4f08ccad46)
- [WARNING] x2 the compaction size guard and the knownEnd bound had no test that fails without them --> FIXED (an outside writer)
- [NIT] the same-size swap case no longer reached the inode check --> FIXED

#### Iteration 13 (0B 1W 1N, 1637783b0d)
- [WARNING] the write count taken before the read had no test --> FIXED
- [NIT] the start's bump had no test --> FIXED

#### Iteration 14 (0B 1W 4N, fd32247d05)
- [WARNING] the torn-tail reset after an append and after a compaction had no test --> FIXED
- [NIT] a stale table could answer 'known' --> FIXED (every queued job refuses)
- [NIT] x3 --> accepted (residuals)

#### Iteration 15 (0B 0W 1C 1N, 6329f3455e)
- [CONVENTION] two link tests returned early on Windows --> FIXED (they run there: a file symlink, else a junction)
- [NIT] a comment wrap --> FIXED

#### Iteration 16 (0B 0W 0C 1N, 54e2e445e0)
- [NIT] 50 ms write deadlines could flake on a slow runner --> FIXED (500 ms where the gate holds the write)
