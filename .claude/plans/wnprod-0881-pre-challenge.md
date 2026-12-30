---
pre_challenge: true
method: challenge-loop
branch: wnprod-0881
diff_hash: fc5798dd89b1702330820d8f6934e490a698cee3b7b2c4337d8a1dd991eaf528
validation: passed
subdir_audit: passed
timestamp: 2026-12-30T17:04:33Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes
**Total findings:** 2 (0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs)
**Fixed:** 1 | **Deferred:** 1 | **Asked (awaiting user):** 0

Change: release/whats-new-pool.json records prod 0.8.81 (the tool's output after the 0.8.81 promote ended 10:57 CST), plus the plan.
The reviewer (sonnet, blind) re-ran `tools/whats-new-pool.js build 0.8.82` with --pool/--out on origin/main's pool in a scratch
folder: byte-identical to the committed file; lastProdWin stays 0.8.79; web/whats-new.json correctly unchanged (the build exits 3,
no 0.8.82 highlights) and still passes whats-new-check.js 0.8.81 --platform=mac.

- [NIT] .claude/plans/wnprod-0881-20261230.md:4 (fixed, 300060ceb6): the plan cited #5713 in docs/releasing.md; the post-promote build is the #7349 note.
- [NIT] commit 8757b9ab21 trailer (kept): the Browser-check trailer says "What's New text only" though only the pool record changes; the trailer is the
  required form for What's New commits, and no window text changes either way.

Validation: yarn test:pre-pr PASSED (80 test files and the gates), log wnprod-0881-prepr.log, 11:04 CST.
