# wnpool-0865-promoted: record the 0.8.65 promotes in the What's New pool

## Done when
The pool's lastProd and lastProdWin say 0.8.65, its five highlights are marked shown, every note 0.8.65 carried is stamped
with it for Mac and Windows, and `node tools/whats-new-pool.js prod-check` exits 0.

## Decisions
- Written by the tool, not by hand: `node tools/whats-new-pool.js build 0.8.66` read both live pointers and recorded them
  (5 highlights shown; 10 notes stamped for the Mac, 9 for Windows, because "Agents keep their AI account after a restart"
  is tagged for the Mac only). It then refused, because no highlight is written for 0.8.66 yet. That is expected; only the
  record is committed.
- web/whats-new.json is unchanged. It still holds 0.8.65's window, and the next release's own change replaces it.
- Both live downloads, read 2026-12-17 21:50 CST: the Mac pointer's sha is the staging build already checked byte for byte
  (its What's New equals the file merged at a1510ec593); the Windows zip was fetched whole, re-hashes to its pointer, says
  0.8.65, and its What's New is the same file. A made-up version answers 404.
- Weakest premise: that neither promote is rolled back. If one were, the next build would compare the pool with prod again.
