---
pre_challenge: true
method: challenge-loop
branch: guidedsetup-10405
diff_hash: 1f06529573bd4ee853d800047de76d9e2a65d94c2b84421fb1a8c593b06776bb
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T06:35:05Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes
**Total findings:** 24 (0 BLOCKERs, 19 WARNINGs, 1 CONVENTION, 4 NITs acted on; more NITs noted)
**Fixed:** 20 | **Deferred:** 2 (each re-raised, counted once) | **Asked (awaiting user):** 0

Stacked on origin/marketfields-10403 (kosmos#10403, April). The diff against origin/main carries those commits until
that PR merges; this branch is rebased and the proof regenerated then.

Final validation (6j): the first run was red on three guards (the #6206 service-worker flag on the new design-shots
screen, the #8718 raw-writes census for seedSetupAnswers' 'wx' create, and the #2518 surface gate on four existing
checks that pass unchanged). Fixed in 5092ba0919 with per-check trailers; the second run passed.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html tc-back: a team whose questions are all later looped Back to itself --> FIXED (6249774303)
- [WARNING] web/index.html openTeamCreate: answers dropped when another team was picked while one was being made --> FIXED (6249774303)
- [WARNING] engine/teamseed.js brief: named one setup-answers.md for every team and told the lead to trust it --> FIXED (6249774303): one file per team, brief says ask the person when it is missing or disagrees
- [WARNING] web/index.html copy: "Your answers stay on this computer" is untrue (the brief goes to the provider) --> FIXED (6249774303)
- [WARNING] engine/teamseed.js: a later question answered early skipped its choices check --> FIXED (6249774303)
- [WARNING] branch base: stacked on unmerged marketfields-10403 --> DEFERRED: by design; the PR waits for #10403 and is rebased
- [NIT] message punctuation after a question mark --> FIXED (6249774303)
- [NIT] same team's changed answers on resume --> FIXED (6249774303)
- [NIT] U+0085, U+2028, U+2029 not refused --> FIXED (6249774303)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (branch base, deferred)
- [WARNING] web/index.html tc-back: once making started, Back reopened questions a change could not reach --> FIXED (a953d0e50c)
- [WARNING] web/index.html guidedSetupOpen: a failed load offered no retry --> FIXED (a953d0e50c)
- [NIT] label firstChild dependence undocumented --> FIXED (a953d0e50c)
- [NIT] later answers accepted for keys the page does not show --> noted, intended (the person edits the file)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 6 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/teamseed.js: later questions reached the lead without choices or default --> FIXED (8033e9e238)
- [WARNING] engine/teamseed.js: answered lines carried no key --> FIXED (8033e9e238)
- [WARNING] server.js: an older answers file was presented as a copy of the new answers --> FIXED (8033e9e238)
- [WARNING] web/index.html: the same team re-added while being made asked its questions again --> FIXED (8033e9e238)
- [WARNING] web/index.html guidedSetupOpen: no production caller on this branch --> DEFERRED: April's slice B (Add) calls it; the PR says this branch alone does not meet the card's done-when
- [WARNING] engine/teamseed.js: a padded or double-spaced choice could never be picked --> FIXED (8033e9e238)
- [CONVENTION] README and plan named setup-answers.md --> FIXED (8033e9e238)
- [NIT] gsCollect kept control characters --> FIXED (8033e9e238)
- [NIT] Try again label while loading --> FIXED (8033e9e238)
- [NIT] gs-msg below the footer at phone width --> noted, not changed: focus moves to the field
- [NIT] a later question's help not tested --> FIXED (8033e9e238)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the retry wording, written in iteration 3)
- [WARNING] engine/teamseed.js: an answer could carry <!-- or -->, the markers the brief is rewritten by --> FIXED (0a5e73e011)
- [WARNING] engine/teamseed.js + server.js: a plain retry was told its own file was older --> FIXED (0a5e73e011): compare the text
- [NIT] seedSetupAnswers' doc comment sat on the wrong function --> FIXED (0a5e73e011)
- [NIT] ignored return of seedSetupAnswers --> FIXED (0a5e73e011): comment says the failure is deliberately silent

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 2 (branch base; no production caller)
- [WARNING] engine/projects.js projectFileText had no tests (link, size, folder) --> FIXED (6ea7710ece)
- [WARNING] engine/teamseed.js: an optional now-question left blank vanished from brief and file --> FIXED (6ea7710ece)
- [WARNING] web/index.html tc-back: Back during the name check or project creation returned to the questions --> FIXED (6ea7710ece)
- [NIT] stale file name in the projects test header --> FIXED (6ea7710ece)
- [NIT] the answers file lists keys without their questions --> noted: the "- key: answer" shape is what #10406 reads

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved or deferred):** 2 (no production caller, deferred; retry coverage, resolved in iteration 4 by the route test)
- [NIT] an all-later team sends setup: {} (intended: the lead still gets the questions to ask)
- [NIT] U+2028 in gsCollect (the reviewer confirmed \s covers it)
**Converged** — no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html tc-back | BRANCH | all-later team Back loop | FIXED | 6249774303 |
| 2 | 1 | WARNING | web/index.html openTeamCreate | BRANCH | queued team lost answers | FIXED | 6249774303 |
| 3 | 1 | WARNING | engine/teamseed.js brief | BRANCH | one file name, trusted blindly | FIXED | 6249774303 |
| 4 | 1 | WARNING | web/index.html copy | BRANCH | untrue privacy line | FIXED | 6249774303 |
| 5 | 1 | WARNING | engine/teamseed.js setupAnswers | BRANCH | later choices unchecked | FIXED | 6249774303 |
| 6 | 1 | WARNING | branch base | BRANCH | stacked on #10403 | DEFERRED | by design, rebase after it merges |
| 7 | 2 | WARNING | web/index.html tc-back | BRANCH | Back after start reopened questions | FIXED | a953d0e50c |
| 8 | 2 | WARNING | web/index.html guidedSetupOpen | BRANCH | no retry on failed load | FIXED | a953d0e50c |
| 9 | 3 | WARNING | engine/teamseed.js brief | BRANCH | later lines lacked choices/default | FIXED | 8033e9e238 |
| 10 | 3 | WARNING | engine/teamseed.js brief | BRANCH | answered lines lacked key | FIXED | 8033e9e238 |
| 11 | 3 | WARNING | server.js | BRANCH | older file called a copy | FIXED | 8033e9e238 |
| 12 | 3 | WARNING | web/index.html | BRANCH | re-add while making asked again | FIXED | 8033e9e238 |
| 13 | 3 | WARNING | web/index.html guidedSetupOpen | BRANCH | no production caller | DEFERRED | slice B (April) wires Add |
| 14 | 3 | WARNING | engine/teamseed.js workflowOf | BRANCH | unpickable padded choices | FIXED | 8033e9e238 |
| 15 | 3 | CONVENTION | README, plan | BRANCH | wrong file name | FIXED | 8033e9e238 |
| 16 | 4 | WARNING | engine/teamseed.js | BRANCH | comment markers in answers | FIXED | 0a5e73e011 |
| 17 | 4 | WARNING | engine/teamseed.js, server.js | SELF | retry told its own file was older | FIXED | 0a5e73e011 |
| 18 | 5 | WARNING | engine/projects.js | BRANCH | projectFileText untested | FIXED | 6ea7710ece |
| 19 | 5 | WARNING | engine/teamseed.js | BRANCH | skipped optional question vanished | FIXED | 6ea7710ece |
| 20 | 5 | WARNING | web/index.html tc-back | BRANCH | Back mid name check | FIXED | 6ea7710ece |
| 21 | 6j | BLOCKER | final-validation | BRANCH | #6206, #8718, #2518 guards | FIXED | 5092ba0919 |

### NITs (non-blocking, across all iterations)
- gs-msg can render below the footer at 390px; focus moves to the field (iteration 3)
- the answers file lists keys without questions; kept for the #10406 shape (iteration 5)
- an all-later team sends setup: {} on purpose (iteration 6)

### Strengths (across all iterations)
- The board re-checks every answer against the team's own questions and never trusts the page (all rounds)
- No answers sent leaves specs byte for byte as before, proven by deepEqual (iterations 1, 3, 5)
- The answers file is written with 'wx' under a strict name pattern, only on the making call, never logged (iterations 1, 4, 5)
- The browser check runs on chromium and webkit, refuses agent creation, and covers Back both ways, retries and phone width (iteration 3, 6)

#### Rebase after kosmos#10412 merged: resolution review 1
**Reviewer model:** opus
Rebased this branch's own commits onto origin/main. engine/teamseed.js and its test conflicted with April's merged, stricter rules (line, case-only duplicate choices). Resolved by hand: main's rules kept, this branch's setup fields beside them.
- [WARNING] after the rebase the normalLine test cases were all refused by line too, so the test passed with normalLine reduced to line --> FIXED: tab, no-break space and carriage return cases; mutation shows one test red without normalLine
- [NIT] normalLine's comment described what line already guarantees --> FIXED
- [NIT] normalLine is stricter than the catalogue builder (a tab in a choice drops the workflow) --> DEFERRED: the board drops, never refuses, by design; noted for the catalogue's owner

#### Rebase after kosmos#10412 merged: resolution review 2
**Reviewer model:** sonnet
- No finding above NIT. Checked that nothing outside the two files depends on the old looser line rule (server.js forwards only setup, project and check). Mutations on copies: normalLine reduced to line fails a test; the default-in-choices check removed fails a test.
- [NIT] the normalLine cases sit inside a larger test --> DEFERRED: diagnostic only, the mutation shows they fire

#### Test fix for the interaction with kosmos#10414: review 1
**Reviewer model:** sonnet
With #10414 (the Kosmos+ lock) also on main, the setup-answers route test made a workflow team and got 403 instead of 400. The test now makes this computer a subscriber through engine/remote's own functions, restored in finally. Measured: alone 12 of 12; stacked with #10414's commits 18 of 18 (it failed before the change).
- No finding above NIT.
- [NIT] the require is inline, and the swap is unguarded --> DEFERRED: matches #10414's own test
