# wnpool-0866-promoted: record the 0.8.66 promotes in the What's New pool

## Done when
The pool's lastProd and lastProdWin say 0.8.66, its five highlights are marked shown, every note 0.8.66 carried is
stamped with it for Mac and Windows, and `node tools/whats-new-pool.js prod-check` exits 0.

## Decisions
- Written by the tool, not by hand: `node tools/whats-new-pool.js build 0.8.67` read both live pointers and recorded
  them (5 highlights shown, both platforms at 0.8.66). It then refused (rc 3), because no highlight is written for
  0.8.67 yet. That is expected; only the record is committed, as for 0.8.65 (#11456).
- web/whats-new.json is unchanged. It still holds 0.8.66's window; wnpool-0867 replaces it at the freeze.
- Both live downloads, read 2026-12-18 about 13:00 CST: the Mac tarball and the Windows zip were fetched whole, each
  re-hashes to its pointer, and each carries web/whats-new.json byte for byte as it is at the 0.8.66 freeze commit
  (5cffba6776, version 0.8.66). A made-up version answers 404.
- Weakest premise: that neither promote is rolled back. If one were, the next build would compare the pool with prod again.
