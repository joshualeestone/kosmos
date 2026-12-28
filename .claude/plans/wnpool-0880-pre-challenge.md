---
pre_challenge: true
method: challenge-loop
branch: wnpool-0880
diff_hash: 801894a198be5631ff5fe1d9c818d79e76b24e9d9d9a7abf7d938f7b28b01d89
validation: passed (prod-check exits 0; the six whats-new-pool test files 95/95; yarn test:pre-pr 735 tests, 734 pass, 1 skipped, 0 fail)
subdir_audit: passed
timestamp: 2026-12-28T16:43:53Z
iterations: 2
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2
**Converged:** Yes
**Total findings:** 2 (0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 1 NIT)
**Fixed:** 2 | **Deferred:** 0 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 1 WARNING
- WARNING (fixed): the commit carried a `Browser-check:` trailer saying What's New text was built and passed whats-new-check.js. Nothing under web/ changes and no What's New text was built, and tools/lib/browser-check-gate.sh applies only to web/ changes, so the trailer was false and unneeded. Dropped from the message; the diff is unchanged.
- Verified: build 0.8.80 on a scratch copy of origin/main's pool exits 3 and is byte-identical to the committed pool (cmp 0); the untouched copy differs (control).
- Verified: only lastProd and lastProdWin change (0.8.78 -> 0.8.79); all 476 items identical; none has since, shownIn or shipped 0.8.79.
- Verified: served latest.json, latest-linux.json and latest-win.json all name 0.8.79 (11392e06fc40, 78d5c7cd18bf, 7f8a23597fe0); Mac and Linux tarballs re-hash to their pointers.
- Verified: web/whats-new.json at the 0.8.79 version commit 35b4db9e81 is for 0.8.78, so 0.8.79 showed no window.
- Verified: prod-check exits 0 on the new pool, and also on the old pool ("nothing to record before this cut"), as the plan says.

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 1 NIT
- NIT (fixed): a blank line separated `Co-Authored-By` from `Agent:`, so git read only one trailer. The two lines are now adjacent and `%(trailers)` shows both.
- Verified: no Browser-check trailer and no claim about What's New text; the gate needs none for this diff.
- Verified: the diff is release/whats-new-pool.json (2/2) and the plan file only; the rebuild at the base is byte-identical again.
- Verified: no em dash in the message or the added lines.
