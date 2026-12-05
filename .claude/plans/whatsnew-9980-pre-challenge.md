---
pre_challenge: true
method: challenge-loop
branch: whatsnew-9980
diff_hash: 002e5152cd487954fc47812688ab8e5b98bd201341432af7fbeaf23d62ea09f9
validation: failed (helper unavailable on this box: no npm/yarn on PATH for the repo type-check step; validated instead by running the What's New, update and policy test files with the no-schtasks preload, listed below)
subdir_audit: passed
timestamp: 2026-12-05T05:50:05Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3 (a fresh blind reviewer each round, given the code and the card's background)
**Converged:** Yes. Round 3 found nothing above NIT; one NIT is fixed (no seen record means none is written).

#### Iteration 1
- [WARNING] the page could ask before the helper wrote update-status.json (it writes it after proving the new board), so a rollback could still be announced. FIXED: the journal (written before the swap, kept after) decides first.
- [NIT] a stale rollback record could hide a forward move to the same version by paths that write no record. Narrowed by the journal-first rule; kept.
- [NIT] Mac rollbacks not covered. Not applicable: there is no rollback press off Windows (rollbackOffer is null).

#### Iteration 2
- [WARNING] after a rollback the OLDER build's board and page run, and they know none of this: the measured case itself would still be announced. FIXED: the rollback press, in the newer build, raises seen-version.json to the target, so every page returns quietly on seen === current.
- [NIT] a journal held past the quick read budget falls through to the record. Kept (bounded, about 40 ms).
- [NIT] the route test matches source text. Kept.

#### Iteration 3
- No issues above NIT. Checked: a rollback that does not take (the target is always older, so nothing a person had not seen is hidden), a later forward move, concurrency with /api/whats-new/seen (both synchronous, atomic writes), the press's cost, named worlds, the tests' sandbox, the Browser-check trailer.
- [NIT] with no seen record, a write for a rollback that then did not start would announce the newer version. FIXED: no record, no write.
- [NIT] a commit message says the change covers a Mac rollback; there is no Mac rollback press. Said here.
- [NIT] another named world first opened on the older build can still announce once. Kept (the existing once-per-world behaviour).

## Validation run on this box
- web.whatsnew-rollback-9980.test.js 11/11; 8 fail on the old code.
- What's New, update and policy test files: 331 tests, 329 pass, 2 skipped, 0 fail.
