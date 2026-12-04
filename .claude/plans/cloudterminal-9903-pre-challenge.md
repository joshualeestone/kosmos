---
method: challenge-loop
branch: cloudterminal-9903
diff_hash: 29aca754cade95e87710003785ed6223b834b3a32d7103a2049b6727e4e69983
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
