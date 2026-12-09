---
pre_challenge: true
method: challenge-loop
branch: noprompt-10619
diff_hash: 0367986ad14cdb5dd6aefdd195bdf3f92761e61837ff9a62dadb7ed788baea57
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T22:51:34Z
iterations: 4
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 4 (plus the initial validation, which failed once on the tmpscope rule and was fixed)
**Converged:** Yes (iteration 4 raised no new BLOCKER, WARNING or CONVENTION)
**Total findings:** 1 BLOCKER, 7 WARNINGs, 0 CONVENTIONs, 8 NITs
**Fixed:** all BLOCKER and WARNING findings | **Deferred:** 1 (by hand check, below) | **Asked (awaiting user):** 0

Also checked outside the loop: `swiftc -typecheck` on native-app/main.swift at the macOS floor target, 0 errors and no
warning on a changed line (PR CI does not compile the Mac app; only a release cut does).

### Per-Iteration Breakdown

#### Initial validation (6.0)
- [BLOCKER] initial-validation: the new test file did not require tmpscope first (#9104) --> FIXED (2f3da9a536)

#### Iteration 1
**Reviewer model:** opus
**Self-generated:** 0
- [WARNING] native-app/main.swift pageSaidNotice: a person who always has the open conversation in front was never asked --> FIXED (owed question, 2f3da9a536)
- [WARNING] native-app/main.swift: comment stated unmeasured macOS behaviour as fact --> FIXED (2f3da9a536)
- [WARNING] native-app.noprompt-10619.test.js: no pin on the main-thread placement or the owed path --> FIXED (2f3da9a536)
- [NIT] substring stripping in the leftover check --> FIXED (word boundaries)
- [NIT] log tag changed from #9827 to #10619 --> kept; nothing reads the old text

#### Iteration 2
**Reviewer model:** sonnet
**Self-generated:** 1 (the round-1 guard used NSApp.isActive alone)
- [WARNING] native-app/main.swift: NSApp.isActive is true with the window minimised --> FIXED (noticeQuestionSeen, 87d260a470)
- [WARNING] tests read source text only; the owed ask is not seen running on a real Mac --> FIXED in part (@objc, key-window hook, pins); the on-screen check is DEFERRED to a person (see below)
- [NIT] switch-off keeps the question owed (now commented); second activation relies on noticeAskOpen (now re-checks the flag)

#### Iteration 3
**Reviewer model:** opus
**Self-generated:** 1 (round 2's windowDidBecomeKey edit broke an older pin)
- [BLOCKER] native-app.connectrestart-10116.test.js:122 pinned windowDidBecomeKey's one-statement body --> FIXED (ac88aadf71)
- [WARNING] comment said switching on asks the owed question; it did not --> FIXED (the switch now asks, ac88aadf71)
- [NIT] plan design text described round 0; test message wording --> FIXED (ac88aadf71)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Converged.**

### Deferred (with reasoning)
- Seeing the owed question appear on a real Mac: the fleet Mac cannot test it, because macOS's question would show on
  Josh's own screen there. Owed as a hand check after release, and named on the PR.

### NITs (non-blocking)
- [NIT] native-app.noprompt-10619.test.js: the paren count crosses string literals that happen to balance (iteration 4)
- [NIT] native-app/main.swift: noticeQuestionSeen and the notice path's `front` are two copies of one test, kept in step by a test (iteration 4)

### Strengths
- The owed question cannot be asked twice: the flag is re-checked and cleared on the main thread before the one ask.
- Four triggers cover a person who never sees a background notice: activation, the window becoming key, the switch turned on, and the stored switch at load.
- The permission answer reaches macOS's own log in fixed words, with an error's filtered domain and number only, and a test with a working control pins each value.
- Perturbations: nine guards broken by hand across the rounds; each turned a test red.
