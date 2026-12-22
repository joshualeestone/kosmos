---
pre_challenge: true
method: challenge-loop
branch: talkmac-11651
diff_hash: 8dd57f2053aad25f3056d0683155c9ccab6ae591f288283ff29b151471b0d391
validation: focused
subdir_audit: passed
timestamp: 2026-12-22T05:41:47Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 (the cap; past round 8 only an open BLOCKER continues, and none is open)
**Converged:** No. Round 8 still found 1 MAJOR. It and every other round 8 finding are fixed, and each has a browser-check row that can fail; no round 9 ran.
**Total findings:** 2 BLOCKERs, 19 MAJORs, 37 MINORs, 19 NITs (rounds 1 to 8, per the commit messages)
**Fixed:** all BLOCKERs and MAJORs; all MINORs; NITs fixed except where noted below | **Deferred:** 0 | **Asked (awaiting user):** 0

**Validation (focused, as Splinter asked on 11-30; CI runs the whole suite):**
- `web.talkmac-11651.test.js` 8/8.
- Guards: browser-checks-*, tools.browser-checks-*, tmpscope-first-9104, fixture-discipline, tools.all-node-tests-considered-1934, web.voice-4409, web.dm-send-shows-now and the mute tests. 242 pass, 0 fail, on the rebased head.
- Browser checks on the rebased head: render-talkmode-11651 ALL PASS (40 rows), render-voice-4409 rc 0, render-agentmute-11485 rc 0.
- render-convmode-5624 fails C1, C21 and C21b on main 38563f3c1f as well. #11492 put `#d-mute` between `#d-conv` and search. Told on kosmos#11485; this branch does not touch those rows.
- Both browser gates (per-check surface lines and the coarse trailer) rc 0.
- Mutants: each MAJOR fix since round 3 was removed in turn and its row failed (restored by cp, checked with cmp). Two mutants did not fail their row, and both are recorded honestly:
  - Round 5's hfListen guard: the tick and the stopped handler also end Talk on another mic.
  - Round 7's repaint on edit: the page already repaints on input.

**After round 8 (Baron's design review, m17717 to m17721), two commits with no review round, by the round-8 cap:**
- 355a2851fd / now rebased: design-shot screens for Talk mode in docs/browser-checks/mobile-shots.js (button, listening, counting).
- the 44 px commit: Talk's button and the bar buttons are 44 px under `@media (pointer: coarse)`.
- Rebased onto main 95ff95a5bd (after #11680, which fixes main's render-convmode-5624 reds). The rebase changed no line of this branch (git diff -U0 comparison without hunk headers was equal); docs/browser-checks/README.md took main's render-convmode-5624 row.
- On the rebased head: the focused set above 242 pass, 0 fail; both browser gates rc 0.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 7 MAJOR, 4 MINOR, 2 NIT. All fixed (commit "review 1").

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 2 MAJOR, 9 MINOR, 3 NIT. All fixed except one NIT: the reviewer said no row carries data-kosmos, but the `.msg` branch does set it.

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 MAJOR, 5 MINOR, 3 NIT. All fixed.
- [BLOCKER] Answering a permission after an unsure send sent the same words again --> FIXED, rows H25.

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 1 MAJOR, 6 MINOR, 2 NIT. All fixed.
- [MAJOR] A choice card with no request id was read as a reply, so speech could answer it --> FIXED, H26.

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 3 MAJOR, 4 MINOR, 3 NIT. All fixed.
- [MAJOR] Talk took the mic back from another mic --> FIXED, H29.
- [MAJOR] Words typed during a card or a reading were later sent automatically --> FIXED, H30.
- [MAJOR] A card that came up during the stop was answered by the dictated words --> FIXED, H31.

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 1 MAJOR, 3 MINOR, 2 NIT. All fixed.
- [MAJOR] A read-aloud press outside the conversation played into Talk's open mic --> FIXED, H33.

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKER, 1 MAJOR, 3 MINOR, 3 NIT. All fixed.
- [MAJOR] A send kept in the thread as failed read "Sent. Waiting" --> FIXED: sendTalk records its verdict (TALK_VERDICT), H35.

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKER, 1 MAJOR, 3 MINOR, 1 NIT. All fixed.
- [MAJOR] After a verdict failure, Cancel put Talk straight back on Not sent --> FIXED: Cancel ends the watch, and a verdict is read once, H35b.

### Rebase
Rebased onto origin/main 38563f3c1f before the push. The one conflict was CSS: #11485's `.mutebtn` rules and this branch's `.hfbtn` rules, added at the same place. Both were kept, and the other eight commits applied unchanged. Every check above was rerun on the rebased head.

### Final Ledger
2 BLOCKERs found and fixed. No open BLOCKER at the cap.
