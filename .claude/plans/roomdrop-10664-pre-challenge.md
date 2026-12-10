---
pre_challenge: true
method: challenge-loop
branch: roomdrop-10664
diff_hash: 5e2d22cccec55fe05236499781ecd8211a6529913fbc92c901ec7556465baba2
validation: passed (at 5446d20c58, rebased on main 63be0cb1ca, through kosmos heavy: ios/LogicTests run-room.sh VERDICT PASS 1331/1331, and run-files 142/142, run-newtask 124/124, run-taskpage 1233/1233, run-models 113/113, the other suites that compile BoardRoom.swift; a broken copy with the withoutGone call removed FAILS 5 of 1331; typecheck of ios/Kosmos/*.swift with swiftc -typecheck -target arm64-apple-ios16.0-simulator against the iPhoneSimulator 27.2 SDK: exit 0. These are the only iPhone measurements: no simulator runtime on this Mac, so the room was never seen refreshing on a device or simulator)
subdir_audit: passed (no CLAUDE.md under ios/; the root CLAUDE.md is the only one in scope)
timestamp: 2026-12-10T08:27:55Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

kosmos#10664, iPhone half only: an open project room drops, at the next refresh, a row the newest page no longer
carries (a post deleted on the board, a row the board now hides). Board.withoutGone runs on refreshRoom's merge path,
comparing each row's stored time as text, the computer's own order, against the page's first timed row. Eight blind
review rounds, reviewer model alternating Opus and Sonnet. **Not converged:** round 8 returned one WARNING, fixed after
the cap and unreviewed (below). Stopped at the 8-round cap with no BLOCKER open. Rebased onto main 63be0cb1ca before
this proof: all 9 commits applied unchanged (git range-diff), and the checks above were run again at the rebased head.

## Commit ids
Rebased ids (pre-rebase in brackets): d960346a4c (ccf42ffd4b), 3ef43f0068 (3f201ecce4), ae9bb86ae4 (46187ea721),
40d186a3df (bff548394e), 3032cfbca0 (dcb08fcb9c), 32da9bc6c4 (730b390c50), 5d17be4752 (a8affabe03), 2d6295dc3f
(441f03dedb, the last head reviewed), 5446d20c58 (110679032a, after round 8).

## Not reviewed by a second reader
**5446d20c58**: roomRowsDropped skips the withoutGone filter on a replace (a page sharing no row with what was shown),
so a replace of rows that all sort past the page's edge still counts as a drop for the list. Test: lateShown/farPage.

## Iteration 1 (Opus)
- [WARNING] parsed date vs the computer's text order at the edge's second: fixed (then superseded by iteration 4).
- [NIT] unread guard unreachable on the paged route (503): fixed, comment and plan say defence only.
- [NIT] stale earlier-page cursor when the page reaches the live start: deferred, main's behaviour, nothing breaks.
- [CONVENTION] ios/README.md room paragraph: fixed.

## Iteration 2 (Sonnet)
- [WARNING] reverse-order snapshots: duplicate of the plan's named weakest part.
- [WARNING] no test of an archive move reaching the merge with a gone row: fixed (movedGone).
- [NIT] x3: plan tidied (fixed); parse cost and in-file control deferred with reasons.

## Iteration 3 (Opus)
- [WARNING] a post gone from the middle counted as an earlier-page drop and sent the reader to the top: fixed,
  roomRowsDropped(merged:) and ProjectsView passes the page only when no archive move.
- [NIT] Kosmos line case: fixed (test). Weakest-part wording: fixed. Shared time helper, block case: deferred.

## Iteration 4 (Sonnet)
- [WARNING] text vs parsed order beyond milliseconds: fixed, compare atRaw as text.
- [WARNING] empty page at the live start: decided intended (an empty room), pinned by a test.
- [WARNING] replace still a drop untested: fixed (test).

## Iteration 5 (Opus)
- [WARNING] only the newest page's span is covered: stated in the plan's Done when and on the card.
- [CONVENTION] plan said at, code reads atRaw: fixed. [NIT] wiring pinned by source text, edge from the page's first
  timed row, README wrap, Kosmos line at the edge: fixed.

## Iteration 6 (Sonnet)
- [WARNING] a stored time not in Z: fixed, kept never dropped (test).
- [WARNING] archive rows, folded refusals: not issues (separate archive state; folding is display-only), plan says so.

## Iteration 7 (Opus)
- [WARNING] shape beyond the Z suffix: fixed, Board.isoZ (tests and controls).
- [WARNING] skipped unparsed rows move the edge later: safe direction, stated in a comment.
- [NIT] README timed, long comment line: fixed. withoutGone twice per read: deferred, plan says why.

## Iteration 8 (Sonnet)
- [WARNING] a replace of rows all past the edge was not a drop: fixed after the cap, unreviewed (5446d20c58).
- [NIT] README long line: fixed. Other NITs: duplicates.

## Weakest part
Two reads in flight: a later-started read whose snapshot the computer took earlier could lack a post an earlier read
showed; it goes and comes back on the next refresh. And only the newest page is covered: a post deleted further up,
on an earlier page already loaded, stays until the room is reopened.
