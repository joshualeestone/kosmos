---
pre_challenge: true
method: challenge-loop
branch: holdshown-12072
diff_hash: d3046c4e25f181dbd23df360ba9ac6787258174f6feb7890b438b9f60f876424
validation: passed
subdir_audit: passed
timestamp: 2026-12-31T23:52:03Z
iterations: 3
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 3
**Converged:** Yes. Round 3 (whole branch) found no BLOCKER, WARNING or CONVENTION.
**Total findings:** 1 BLOCKER, 4 WARNINGs, 1 CONVENTION, plus NITs
**Fixed:** all BLOCKER, WARNING and CONVENTION findings | **Deferred:** NITs listed below | **Asked (awaiting user):** 0

The branch sits on origin/main ed7ba2c18d (Baron's iPhone turn). The full kosmos suite passed on HEAD d92585ab95
with a clean tree (validation rc 0, subdir audit rc 0). The only commit after that run is this proof file.

No Swift compiler runs on this Mac: the Swift has been read, never compiled. The PR's CI is its first compile.
Round 2's blocker (a local used before its declaration) is REASONED, not measured.

### Per-Iteration Breakdown

#### Iteration 1 (initial commit 49041dff18)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, NITs
- [WARNING] the off-screen control could not fail: it sat behind the 60 s throttle --> FIXED (fresh page, with a positive arm)
- [WARNING] markHoldShown split markSeen from its doc comment --> FIXED (placed after markSeen)
- [WARNING] a comment said holdShown meant "being saved" --> FIXED (the !holding guard added, comment corrected)
- [WARNING] the mark ran before the activity read, delaying the first read --> FIXED (runs after)
- [NIT] taken: !gone, an m.page != nil premise, a resend-after-minute test. Not taken: a holdShown guard test, a cancel test.
Fixed in c2a8ebc23b.

#### Iteration 2
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 0 WARNINGs, 1 CONVENTION, NITs
- [BLOCKER] `let key` used `project` before `let (project, number)` in the same scope; Swift rejects it (REASONED) --> FIXED (declaration moved first)
- [CONVENTION] the !holding reason was wrong: the lines ARE drawn while holding --> FIXED (comment)
- [NIT] taken: a real nil "no answer" in the retry test; the plan's "once" wording.
Fixed in d92585ab95.

#### Iteration 3
**Reviewer model:** sonnet, whole branch
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs, all deferred:
- the `await markHoldShown()` in the tick guard's else branch can never send (dead, harmless)
- the two-failure cap lasts as long as the model
- the plan says "once more" where the code resends every 60 s
- the server.js / holdtold.js comments name only the web as a sender
**Converged.**

### Final Ledger

| # | Iter | Category | File | Description | Status |
|---|------|----------|------|-------------|--------|
| 1 | 1 | WARNING | ios/LogicTests/taskpage/main.swift | off-screen control could not fail | FIXED |
| 2 | 1 | WARNING | ios/Kosmos/TaskPageModel.swift | doc comment split | FIXED |
| 3 | 1 | WARNING | ios/Kosmos/TaskPageModel.swift | holdShown comment wrong | FIXED |
| 4 | 1 | WARNING | ios/Kosmos/TaskPageModel.swift | mark delayed first read | FIXED |
| 5 | 2 | BLOCKER | ios/Kosmos/TaskPageModel.swift | local used before declaration | FIXED |
| 6 | 2 | CONVENTION | ios/Kosmos/TaskPageModel.swift | !holding reason wrong | FIXED |

### Scope decisions
- Task page only, not the Tasks list: the list has no presence gate, so it would mark questions shown on an
  unattended phone. Weakest premise: someone reads the question in the list and answers in chat without opening it.
- Android needs no change: it shows tasks in a WebView of the board page, whose own holdShownSweep already runs.
