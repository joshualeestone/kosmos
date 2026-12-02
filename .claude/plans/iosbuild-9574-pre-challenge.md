---
pre_challenge: true
method: challenge-loop
branch: iosbuild-9574
diff_hash: 97dc7bcce00e973677c79d1b9c5d9349beb2f619c6d3f064c0f69aff38b06f1d
validation: alone on the mini, ios.board-parity-7084 24/24 pass at 129.9 s cold and about 46 s warm with the cache; ios.logic-build-cache-9574.test.js drives the cache with a stand-in xcrun (hit, miss on changed source, miss in another folder with a reuse control there, off switch). Full suite left to CI.
subdir_audit: not run (no subdirectory CLAUDE.md changed)
timestamp: 2026-12-01T09:53:22Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes (round 2: no BLOCKER or WARNING)

#### Iteration 1
- BLOCKER: the key held source contents but not their path. Several suites compile #filePath in and read web/ and fixtures from it, so worktree B reusing A's binary would test A's page --> FIXED in 2bb6af4588: each file argument's absolute path and the SDK path are in the key; the test asserts another folder builds its own, with a control that a second run there reuses it.

#### Iteration 2
- No BLOCKER or WARNING.
- NIT: the key used the path as resolved, but swiftc embeds the path as the runner names it (#filePath), so a symlinked checkout would key apart from what the binary holds --> FIXED in f54d0af14d: the logical path (cd + pwd, not pwd -P).
- NIT: a hit on a read-only cache failed, because the touch that keeps the 14-day clock fresh returned non-zero --> FIXED: the touch is best effort; the copy is what serves the hit.
- Checked by the author (not claimed for the reviewer): the runners' build lines are byte-identical, so ios/tools/check-logic-onone.sh reads the same 32 commands.
- Checked by the author (not claimed for the reviewer): a miss writes beside and renames into place, so two runs on one key never leave half a binary.
- Checked by the author (not claimed for the reviewer): KOSMOS_SWIFT_CACHE=off builds every time, and any xcrun call other than swiftc with -o goes straight through.
