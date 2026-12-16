# wnpool-0862-promoted: record the 0.8.62 promotes in the What's New pool (kosmos#11126)

## Done when
The pool's lastProd and lastProdWin say 0.8.62, its four highlights are marked shown, every note 0.8.62 carried is stamped
with it for Mac and Windows, and `node tools/whats-new-pool.js prod-check` exits 0.

## Decisions
- Written by the tool, not by hand: `node tools/whats-new-pool.js build 0.8.63` read both live pointers and recorded them.
  It then exited 3, because no highlight is written for 0.8.63 yet. That is expected; only the record is committed.
- web/whats-new.json is unchanged. It still holds 0.8.62's window, and the next release's own change replaces it.
- Both live downloads were fetched whole on 2026-12-16 at 07:35 CST: each re-hashes to its pointer, and each carries the
  four highlights marked here. A made-up version answers 404.
- Rejected: holding this for the 0.8.63 highlights, as was done for 0.8.61. The next cut stops until the record is on main.
- Weakest premise: that neither promote is rolled back. If one were, the next build would compare the pool with prod again.
