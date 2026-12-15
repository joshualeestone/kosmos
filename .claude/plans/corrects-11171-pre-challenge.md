---
pre_challenge: true
method: challenge-loop
branch: corrects-11171
diff_hash: 9f8aeee854619c1226ca49953d11c13a75ea366463bd73e3ce00371eac282978
validation: passed
subdir_audit: passed
timestamp: 2026-12-15T18:43:50Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes. Round 6, a whole-branch read, found nothing above a NIT; round 7 read the one commit made after it and found nothing above a NIT.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
- [IMPORTANT] everyone the first post reached became asked: correcting an answer or an @all put it on their waiting lists --> FIXED
- [IMPORTANT] a second correction naming the first post missed whoever the one between them asked --> FIXED: the whole family is told
- [IMPORTANT] new words for an answer to the person lost its link to them (no names-you notice, could be held) --> FIXED
- [IMPORTANT] a pinned post that was replaced looked current in the Pinned strip --> FIXED, with a check arm
- [NIT] a dead jump in the archive view; a quadratic walk on one long chain --> FIXED
- [NIT] the direct-message hint after a third correction; --no-reply not inherited --> KEPT, in the plan

#### Iteration 2
**Reviewer model:** sonnet
- [IMPORTANT] a correction woke a swarm switched off since --> FIXED
- [NIT] the replaced button's spoken name did not hold its visible words --> FIXED
- [NIT] no test for two corrections in flight at once --> FIXED; the first version of that test could not fail and was rewritten

#### Iteration 3
**Reviewer model:** opus
- [IMPORTANT] a held post that was corrected was still announced as waiting beside its correction --> FIXED
- [IMPORTANT] an ask vanished from the waiting list when its replacement never asked that reader --> FIXED
- [NIT] the mark without a jump had a pointer cursor --> FIXED
- [NIT] a mistyped id leaves a refused row in the room; answering the old id leaves the correction listed --> KEPT

#### Iteration 4
**Reviewer model:** sonnet
- [IMPORTANT] a correction whose typing failed dropped the held first post --> FIXED: it is left out of the wording only, and put back with the rest

#### Iteration 5
**Reviewer model:** opus
- [IMPORTANT] a one-word correction was refused as agreement-only --> FIXED
- [NIT] a correction still being typed was not in its family --> FIXED
- [NIT] a comment did not say how an unconfirmed one counts --> FIXED

#### Iteration 6
**Reviewer model:** sonnet
- [NIT] the pins check's README row does not name its new assertion --> KEPT
- [NIT] a recorded one-word correction still reads as agreement when later posts are judged --> KEPT: touches only a later agreement-only post
- [NIT] in a paused room a held first post can still be told later with no mark in that line --> KEPT: the room shows it
- [NIT] reading aloud does not say a post was replaced, as for "Also answers" --> KEPT

After round 6: the first full validation failed on one test (the control of the Windows `kosmos msg --help` test, which the new `kosmos post --corrects` made untrue). That control, two lines of browser-check docs and one sentence of the plan were corrected; no product code changed. The second full validation is clean.

#### Iteration 7
**Reviewer model:** sonnet
**Scope:** the commit made after round 6 only (test control, docs, plan sentence).
- [NIT] the control catches a leak of the exact msg help wording only --> KEPT: that wording is what it guards
