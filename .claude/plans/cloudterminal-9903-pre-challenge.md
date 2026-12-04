---
method: challenge-loop
branch: cloudterminal-9903
diff_hash: 6f6a63542ddd5d510d9bbdd2bceeaa4c0137f025e4680cd5cc005bcf91861f32
date: 2026-12-04 10:20 CST
---

Method detail: blind general-purpose reviewer, 1 round, then each fix verified by a mutant.

Round 1 (blind, given the diff and card only):
- [WARNING] "Nothing for you to do" unproven: a board that will not stop can stop every night's try. FIXED: said only on a first stop; after that, where to look (login.kosmosplus.com).
- [WARNING] Retry hours dropped minutes (wrong in half-hour zones; en-GB showed "08 and 10"). FIXED: hour and 2-digit minute.
- [WARNING] The time assertion copied the product's hr(), so it could not go red. FIXED: hard-coded Asia/Kolkata arms in en-US and en-GB; a mutant without minutes turns exactly those two rows red.
- [NIT] Restart=on-failure covers a crash, not a hang; the fallback sentence covers the hang. Kept.
- [NIT] worldswStuckStep() and the world-switch "taking a while" sentence still say kosmos restart with no Cloud branch; reachability on Cloud unproven. Left for a follow-up note on #9903, outside this card's two surfaces.
- [STRENGTH] Cloud rows go red on main (17 of 23 fail there); Linux and Mac controls pin the old words.
- [STRENGTH] The slot key is stable across polls, so the role=status note is not re-announced.
- [CONVENTION] No em dashes in the new copy or the check.

Converged: no BLOCKER raised; every WARNING fixed and its fix shown able to fail.
Check: docs/browser-checks/render-cloud-restart-9903.js 23 of 23 on the branch.
Unit: web.update-abort-2055.test.js and web.win32-board-copy.test.js 54 of 54.

Update 11:46 CST: CI found two gate misses, both fixed: the browser-checks README did not list the new check (browser-checks-indexed.test.js, now 1 of 1), and the surface gate wanted per-check trailers for utoast/utxt reused in the Cloud-only branch (gate run locally: rc 0).
Update 11:59 CST: CI found a third wiring miss, the new check was not in docs/browser-checks/gated.txt (tools.browser-checks-wired.test.js #1387). Added; that file passes 11 of 11 from the worktree, and fails with main's list (control). All browser-check wiring tests now pass locally.
