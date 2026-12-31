---
pre_challenge: true
method: challenge-loop
branch: wnpool-0885
diff_hash: f12564a393c981e7b0e708f6e9cea3b82d4b4a395beebdd974f172386a0b65de
validation: passed (yarn test:pre-pr 738 tests, 737 pass, 0 fail, 1 skipped, rc 0, on c5e7a3699a)
subdir_audit: passed (no subdir CLAUDE.md in the diff)
timestamp: 2026-12-31T18:15:41Z
iterations: 1
converged: true
---

# wnpool-0885: challenge-loop proof

## Iteration 1 (sonnet, blind): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT. Converged.

Findings:
- [NIT] the Browser-check trailer said the text was "passed by whats-new-check.js", but no What's New text changes; only release/whats-new-pool.json does, and no web/ file is touched, so the gate in tools/run-tests.sh:1521-1536 does not need the trailer. Fixed: the trailer now says exactly that.
- [NIT] the message said the 0.8.85 build "still has no Mac highlight" without saying that build refused (exit 3, tools/whats-new-pool.js:908-909) after writing lastProd. Fixed: the message now says it.

What the reviewer checked, each with no finding:
- docs/releasing.md:46-61 and tools/whats-new-pool.js:695-701: a Windows release that showed no window and skipped versions is recorded by setting lastProdWin by hand, then running stamp. The commit does that and nothing else.
- No Windows-only line needed marking shown, since no Windows version between 0.8.79 and 0.8.84 was released.
- The diff is lastProd from the build, the one hand lastProdWin edit, and 5 shipped.windows stamps, which is what stampShipped writes.
- No Mac stamp is missing.
- ec41e51dbb is the app commit in the served 0.8.84 Windows manifest.
- web/whats-new.json at ec41e51dbb is the 0.8.83 list with no "also", so 0.8.84 showed no window.
- Served state: the Mac and Windows prod pointers both name 0.8.84; the Windows zips and manifests for 0.8.80 to 0.8.83 answer 404, and 0.8.79 and 0.8.84 answer 200.
- The 7 What's New test files: 92 of 92 pass. tools prod-check exits 0. The worktree stayed clean.
- Not checked by the reviewer: the Linux pointer. I read it myself at 12:09: latest-linux.json names 0.8.84, sha 557ca0d2a6f0, and the tarball re-hashes to it.

## Final ledger
0 [BLOCKER], 0 [WARNING], 0 [CONVENTION]; 2 [NIT] fixed. Converged at iteration 1.

Validation: yarn test:pre-pr 738 tests, 737 pass, 0 fail, 1 skipped, rc 0, run on c5e7a3699a.
