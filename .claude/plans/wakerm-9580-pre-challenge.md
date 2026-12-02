---
pre_challenge: true
method: challenge-loop
branch: wakerm-9580
diff_hash: bfdf736c0a2d3b07d396cd250a6e6b9ae8e5caeb64782060f3e294f82b478d64
validation: passed
subdir_audit: passed
timestamp: 2026-12-01T12:32:26Z
iterations: 1
converged: true
---

# Pre-challenge: wakerm-9580 (kosmos#9580)

#### Iteration 1 (blind review, general-purpose, read-only, ran the test file)

No bugs. Checked:
- the tmpscope comment is true: tmpscope is line 2 and points TMPDIR at a per-process kts- folder before SANDBOX is made by mkdtempSync, and its exit sweep removes that whole folder inside a try.
- maxRetries covers ENOTEMPTY: the repo needs Node 26 (package.json engines, .nvmrc); Node's rmSync with maxRetries retries EBUSY, EMFILE, ENFILE, ENOTEMPTY and EPERM (from the docs).
- the rejected alternative was rejected for the right reason: server.close() clears no intervals and wakeTick has no exported stop; a check already running with the fake gh can still save after the hook.

[WARNING] retries alone make a red rarer, not impossible: an 11th collision still throws. TAKEN: the remove is wrapped in try (best effort), as server.world-boot-sandbox-2628 does; tmpscope removes what is left (a0a042b616).
[WARNING] the worst case is about 5.5 s of retries (linear backoff), with no hang. LEFT: acceptable in an after hook.
[NIT] the plan's "75 unref'd intervals" did not match a count. TAKEN: it is 75 .unref() calls; the plan says so.
[NIT] the comment said "the repo's other board tests" use this form. TAKEN: it names server.world-boot-sandbox-2628, the one close match.

Measured: the race not reproduced in place (120 runs of the file on main, four lanes, 0 reds); the mechanism alone (a folder whose root entry is recreated while removed) fails ENOTEMPTY 68 of 100 with main's options, 0 of 100 with the retries.

Validation: tools/pre-pr.sh PASSED at 06:32 CST on a0a042b616 with QUEUED_HEAVY_ANNOUNCE=0 (65 test files and the gates, 485 passed, 0 failed); the file itself 4 of 4.
Converged at iteration 1.
