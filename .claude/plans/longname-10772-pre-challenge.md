---
pre_challenge: true
method: challenge-loop
branch: longname-10772
diff_hash: cb8058a94ed7d5cfc146b22e0bf3751d8c935d121f6f860b0ea637f120047e94
validation: tools/pre-pr.sh passed on the reviewed code (1279 pass, 0 fail); render-permcard-6727 and the three leak-guard shell tests passed; the full suite runs on the PR's CI
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-11T10:11:05Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5 (one blind reviewer at a time, Sonnet and Opus in turn; rounds 4 and 5 covered the whole branch)
**Converged:** Yes. Round 5 raised no BLOCKER and no WARNING, and no code changed after it. The rebase onto main after it changed only main's own version number.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs
- [WARNING] engine/chat.js: a name drawn over more rows was shown with false spaces --> FIXED (joined by width)
- [WARNING] engine/status.js: a file named like a question could be read as the question --> FIXED (no buttons)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING
- [WARNING] engine/status.js: words inside the file shown could take the prompt's buttons away --> FIXED (only rows of the prompt's own box count)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs
- [WARNING] engine/chat.js: the card's name could hold a control character --> FIXED
- [WARNING] engine/status.js: the refusal reached past the prompt's own box --> FIXED
- [WARNING] engine/status.js: a space lost after a hyphen at a row's end --> KEPT (display only; the comment says so, and a press compares the raw rows)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 4 NITs
- [WARNING] engine/status.js: an older footer was still missed at widths where "ctrl+g" starts a row --> FIXED (joined from the topmost row; every width from 26 to 100 is tried with five editor names)
- [WARNING] engine/status.js: a digit could still go into the free row when the footer names no editor --> FIXED (the rows themselves are asked too)
- [WARNING] engine/status.js: a hook's reason above "Do you want to proceed?" took the buttons away --> FIXED
- [NIT] a name in wide characters can show a false space --> KEPT (display only)
- [NIT] four lines no test could fail --> FIXED for three; the guard for a reply directly above a box with no rules left has no test that fails without it
- [NIT] "measured from 70 to 26 columns" overstated --> FIXED
- [NIT] Vim editing mode may change the older footer --> NOT DONE here (read from the program, never seen on a screen)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 5 NITs
- [NIT] engine/chat.js: a name broken inside a word without a hyphen has no capture --> KEPT (display only)
- [NIT] engine/status.js: with no rule above the question the join width is unknown --> KEPT (display only)
- [NIT] engine/status.js: a free row with no "Chat about this" under it is not recognised once typed over --> KEPT (no version seen draws that)
- [NIT] engine/permgrow.js: a grown window may be put back while the free row is highlighted --> KEPT (nothing is pressed or typed)
- [NIT] the plan says every older capture reads as before --> KEPT, corrected here: the captures added with this branch from 2.1.337 read differently, as intended; every capture that was already in the repo reads as before
**Converged** - no new actionable findings.
