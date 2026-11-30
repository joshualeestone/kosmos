---
pre_challenge: true
method: challenge-loop
branch: cursorino-9397
diff_hash: 4bc60bb4f91ee59eac457e4a201d720eef452a31d283f19dce5a4473ce60da10
validation: passed
subdir_audit: passed
timestamp: 2026-11-29T19:37:24Z
iterations: 1
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 1
**Converged:** Yes. Round 1 found no bug; its one robustness nit was fixed and re-measured on Windows.

**Validation:** full suite on this Mac at fc173e6a40: node 32,278 tests, 31,678 pass, 0 fail, 0 cancelled, 600 skipped; shell shards 1-4 all passed; rc 0. On windows-latest (never-merge probes): run 46296828678 and, with the review change, run 46297327420: with the fix 3 of 3 green, the new collision arm included; with usage.js reverted that arm fails ("the exact id"). Probe 46296520090 measured the mechanism: ids past 2^53, number ids rounding.

#### Iteration 1
- No bugs.
- BigInt and number ids never meet for one file across passes: EXACT_IDS is fixed for the process, and on Windows every successful pass stores the exact BigInt.
- A failed exact read after a good pass rebuilds (the safe direction); the rebuild pass stores the file fresh, so there is no rebuild loop.
- The dev comparison uses devExact only when present.
- Cost: one extra bigint fstat per listed file per pass, on Windows only, on an already open handle; the require in the loop is a cache lookup and is not circular.
- s.ino and s.dev have one reader (usage.js); DAY_CURSOR lives in memory only; inoExact and devExact are non-enumerable, so nothing serialises them.
- The moved finder matches the old one line for line; the #7229 wrapper returns the same pair or null and sets the same GAVE_UP message.
- The new arm's preconditions (same size, same number ino after the replacement) and the restored mtime leave the id as the only check, so it fails loudly without the fix (30 tokens counted where a full read gives 20).
- windows-tests.js selects the file, and the renames stay on one volume, where an NTFS rename keeps the file id.
- [NIT] A failed exact read on both passes (-1n on each) matched itself and switched the identity check off. Fixed: it falls back to the number id. Re-probed on Windows (run 46297327420).
- [NIT] The comment calls the stat the opened file's while exactOpenedStatAsync mutates it in place. Kept: the same pattern as the other callers.
