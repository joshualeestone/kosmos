---
pre_challenge: true
method: challenge-loop
branch: clonemirror-11923
diff_hash: c662933ca576509c9cf3524db46e03fb4bb5a4b4b06bafe52ccffb9be5a4bff8
validation: passed
subdir_audit: passed
timestamp: 2026-12-28T03:03:36Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4
**Converged:** Yes
**Total findings:** 16 (2 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 9 NITs), plus 1 synthetic validation BLOCKER
**Fixed:** 10 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (ITER_COMMITS empty)
- [WARNING] tools/site-autodeploy.sh:441 - comment claimed cp -c fails where it cannot clone; macOS cp falls back to copyfile --> FIXED (2d9d03b4b4)
- [WARNING] tools/test-site-autodeploy-5589.sh:674 - arms did not prove rsync keeps the clone --> FIXED: inode asserted after the tick; an rsync -I copy fails it (2d9d03b4b4)
- [NIT] test fixtures carried fake digests --> FIXED (2d9d03b4b4)
- [NIT] ceiling skip parses TOO_NEW format silently --> FIXED: comment ties them (2d9d03b4b4)
- [NIT] cp -p copies xattrs rsync never did --> FIXED by -X (2d9d03b4b4), which iteration 2 showed to be wrong

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 2 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 4 of the above (all lines from iteration 1's fix; stored and re-run Origin agreed)
- [BLOCKER] tools/site-autodeploy.sh:447 - macOS cp refuses -c with -X (exit 1, no file), so every clone failed silently --> FIXED: back to cp -c -p (0ff1fdfa45)
- [BLOCKER] tools/test-site-autodeploy-5589.sh:680 - the cp stand-in dropped the flags and so hid it --> FIXED: on macOS the stand-in passes the exact flags to the real /bin/cp; a -X copy fails the arm (0ff1fdfa45)
- [WARNING] tools/site-autodeploy.sh:447 - cp errors discarded with no log --> FIXED: one say line per failed clone, asserted in arm 2 (0ff1fdfa45)
- [WARNING] comments and plan claimed clone with no xattrs --> FIXED: claim deleted, now states xattrs come along (0ff1fdfa45)
- [NIT] test comment named cp -c -p while code used -c -X -p --> FIXED (0ff1fdfa45)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [NIT] dangling symlink destination would be written through by cp
- [NIT] cp -p copies BSD file flags and ACLs
- [NIT] the stand-in's non-Darwin branch never runs (file is macOS-only)
**Converged** at the review level; then 6j validation failed (below).

#### Validation (after iteration 3)
- [BLOCKER] initial-validation: shell.pipefail-ratchet-8195 flagged arm 2's printf | grep -q as an early reader --> FIXED: grep -cF >/dev/null (1e8cd75c67)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [NIT] log wording "copies what is missing" is loose for a partial file (rsync still recopies on size)
- [NIT] non-Darwin stand-in branch dead (duplicate of iteration 3)
**Converged** - no new actionable findings. Validation passed on 1e8cd75c67.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | site-autodeploy.sh:441 | BRANCH | false claim cp -c fails | FIXED | 2d9d03b4b4 |
| 2 | 1 | WARNING | test-site-autodeploy-5589.sh:674 | BRANCH | clone kept not proven | FIXED | 2d9d03b4b4 |
| 3 | 2 | BLOCKER | site-autodeploy.sh:447 | SELF | -c with -X refused | FIXED | 0ff1fdfa45 |
| 4 | 2 | BLOCKER | test-site-autodeploy-5589.sh:680 | SELF | stand-in hid flag refusal | FIXED | 0ff1fdfa45 |
| 5 | 2 | WARNING | site-autodeploy.sh:447 | SELF | cp errors not logged | FIXED | 0ff1fdfa45 |
| 6 | 2 | WARNING | site-autodeploy.sh:439 | SELF | comment claimed no xattrs | FIXED (claim deleted) | 0ff1fdfa45 |
| 7 | 3v | BLOCKER | test-site-autodeploy-5589.sh | BRANCH | pipefail early reader | FIXED | 1e8cd75c67 |

### NITs (non-blocking, across all iterations)
- dangling symlink destination (iteration 3); cp -p copies BSD flags and ACLs (iteration 3); non-Darwin stand-in branch never runs in CI (iterations 3, 4); loose log wording for a partial file (iteration 4). All listed in the PR body as known limits.

### Strengths (across all iterations)
- Mechanism verified by experiment on real tools: cp -c -p keeps mtime to the nanosecond, rsync keeps the clone (same inode), and a changed mtime makes rsync replace it (iteration 3).
- Ceiling skip reuses TOO_NEW, so the two cannot drift; bash 3.2 set -u safe with empty arrays (iterations 2, 3, 4).
- A failed clone falls through to the unchanged rsync and sha256 path, so a bad copy cannot deploy (iterations 1, 3).
