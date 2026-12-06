---
pre_challenge: true
method: challenge-loop
branch: windowended-10200
diff_hash: 3456408d3817eadec0fd93fab55eae912196b0b274b6517ccc33ae05279a0df4
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T09:24:15Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. The loop stopped at the 8-round cap (Splinter's usage rule of 10-22). Round 8 found 0 BLOCKER, 2 WARNING and 5 NIT; all seven were fixed or documented. Round 2 had the only BLOCKER.
**Total findings:** 37 (1 BLOCKER, 18 WARNINGs, 2 CONVENTIONs, 16 NITs)
**Fixed:** 33 | **Documented, not changed:** 4 | **Asked (awaiting user):** 0
**Validation:** passed. Every round ran the new test file and the 13 existing web test files that lift these functions (168 tests, all passing), and the matching server.test.js tests (picker, paintAddAgents, #2804, pjMember: 10 pass). Each new check has a mutant on a copy that turns it red.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
- [WARNING] staleReadMsg clause untested --> FIXED (test, mutant red)
- [WARNING] "or sign in here" where there is no button --> FIXED
- [NIT] a try around a plain assignment --> FIXED
- [NIT] the text scan's limit unstated --> FIXED

#### Iteration 2
**Reviewer model:** opus
- [BLOCKER] the flag was sticky, so a later real sign-out read "nobody signed you out" --> FIXED (latest answer wins; test)
- [WARNING] model line and member picker still said signed out --> FIXED
- [WARNING] no painter run in a test --> FIXED (sign-in box run)
- [WARNING] the short sentence gave no way back --> FIXED
- [NIT] the staleReadMsg slice anchored on a comment --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
- [WARNING] model line said "window closed" under a 403 --> FIXED (gated on BOARD_SIGNED_OUT; run test)
- [WARNING] the tile lost the earlier model --> FIXED (run test)
- [WARNING] the agent page note not rewritten when the answer changed --> FIXED (kind relay-ended)
- [CONVENTION] text pins instead of runs --> FIXED for the model lines
- [NIT] x2 copy --> FIXED

#### Iteration 4
**Reviewer model:** opus
- [WARNING] staleReadMsg missed the ended note after the flag changed --> FIXED (WINDOW_ENDED_LONG)
- [WARNING] nothing tied the field to the relay's body --> FIXED (the relay's body verbatim in the test)
- [WARNING] org note and agent page only text-checked --> FIXED (typed-sentence scan); browser-check arm DOCUMENTED below
- [NIT] x4 copy, strict mode, tick race --> FIXED or documented

#### Iteration 5
**Reviewer model:** sonnet
- [WARNING] the agent page wording untested --> FIXED (pin, mutant red)
- [WARNING] the add-agents box untested --> FIXED (pin, mutant red)
- [CONVENTION] text pins break on a reformat --> DOCUMENTED (said so in the test)
- [NIT] x3 one way back, why nothing is drawn --> FIXED

#### Iteration 6
**Reviewer model:** opus
- [WARNING] the copy spoke from the far computer's side --> FIXED (opened from Kosmos on this phone or computer)
- [WARNING] "sign in again" in the long form --> FIXED
- [WARNING] no browser check sends window_ended --> DOCUMENTED (follow-up)
- [NIT] x4 redundant clause, tick race comment, bold line, comments in the scan --> FIXED

#### Iteration 7
**Reviewer model:** sonnet
- [WARNING] the tick poll's call untested --> FIXED (pin, mutant red)
- [NIT] x3 non-boolean flag, guard pin, wording --> FIXED or kept (sign in does reopen the window: Josh 01:09)

#### Iteration 8
**Reviewer model:** opus
- [WARNING] the org-note guard was not pinned --> FIXED (pin, mutant red)
- [WARNING] the sign-in box's bold line named an action it has no button for --> FIXED ("This window's time ran out.")
- [NIT] "Kosmos here" vague --> FIXED (on this phone or computer)
- [NIT] "or sign in" twice on the agent page --> FIXED ("until then")
- [NIT] two names for one event --> FIXED ("time ran out" everywhere)
- [NIT] the comment said "no cause" --> FIXED
- [NIT] WINDOW_ENDED not cleared where BOARD_SIGNED_OUT goes false --> DOCUMENTED (every reader is gated; said in the comment)

### After the loop
- CI's browser-check gate (#1720) asked for an assertion. Added: Scenarios 4 and 4b in docs/browser-checks/render-device-signed-out-401-718.js (window_ended wording on the org note, the card and the projects list; then a real sign-out flips it back without a reload). Run alone through queued-heavy at 03:2x CST: 30/30 passed.

### Deferred (documented, not changed)
- Text pins for painters that need the DOM; they break on a reformat, on purpose.
- WINDOW_ENDED is not cleared on recovery; every reader is gated on BOARD_SIGNED_OUT.
- Overlapping tick polls answering out of order, as for BOARD_SIGNED_OUT since #718.
