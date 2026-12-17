# wnpool-0863-promoted: record the 0.8.63 promotes in the What's New pool (kosmos#11258)

## Done when
The pool's lastProd and lastProdWin say 0.8.63, its five highlights are marked shown, every note 0.8.63 carried is stamped
with it for Mac and Windows, and `node tools/whats-new-pool.js prod-check` exits 0.

## Decisions
- Written by the tool, not by hand: `node tools/whats-new-pool.js build 0.8.64` read both live pointers and recorded them.
  It then refused, because no highlight is written for 0.8.64 yet. That is expected; only the record is committed.
- web/whats-new.json is unchanged. It still holds 0.8.63's window, and the next release's own change replaces it.
- Both live downloads were fetched whole on 2026-12-16 at 22:02 CST: each re-hashes to its pointer, and each carries exactly
  the five highlights marked here. A made-up version answers 404.
- Rejected: holding this for the 0.8.64 highlights. The next cut stops until the record is on main.
- Weakest premise: that neither promote is rolled back. If one were, the next build would compare the pool with prod again.
