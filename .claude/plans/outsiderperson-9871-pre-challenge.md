---
pre_challenge: true
method: challenge-loop
branch: outsiderperson-9871
diff_hash: 0512294ba524eaaa2dc940fc78b4f7a0b4aeb4c273488867f4aaf57fbd008052
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T09:33:14Z
iterations: 9
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 9 (8 blind rounds plus the final whole-branch round)
**Converged:** No. Stopped at round 8 by Splinter's standing review usage rule (2026-10-22, restated 2026-10-26 m510): a review stops at 8 rounds unless a BLOCKER is open, and WARNINGs past 8 go to a follow-up card. No BLOCKER was open at round 8. Round 7 alone returned no NEW finding; the static guards run before queueing then found one (fixture-discipline), which reopened the loop for round 8.
**Total findings acted on:** 30 (1 BLOCKER, 21 WARNINGs, 8 CONVENTIONs)
**Fixed:** 24 | **Deferred:** 5 | **Follow-up card:** 1 (kosmos#9872) | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/messages.js @-loop: an @-name beside a member who was woken says nothing --> DEFERRED: #8566's rule for headers (a woken member can answer); widening it changes headers too
- [WARNING] engine/messages.js @-loop: code words after @ (@media, @param, @Override) read as names --> FIXED (capitalised only, code-word list)
- [WARNING] server.js withAddMemberHint: an ambiguous name is told it is no agent --> FIXED (rosterAnyNamed)
- [CONVENTION] plan file name has no timestamp --> DEFERRED: the repo's find pattern matches it
- [NIT] duplicate beforeEach/after in the new test file --> FIXED

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (stale unmatchedNote doc comment)
- [WARNING] engine/messages.js: unlisted annotations (@Transactional, @MainActor) mid-sentence --> FIXED (an @-word counts only placed as an address)
- [WARNING] server.js: refusal ignores roster.complete (kosmos#9217) --> FIXED
- [WARNING] server.task-person-9871.test.js: no token-only coverage --> FIXED (board-auth test with control)
- [CONVENTION] server.js: rosterAnyNamed split rosterNameFor from its doc comment --> FIXED
- [CONVENTION] engine/messages.js: unmatchedNote doc and caller comment stale --> FIXED
- [NIT] @O'Brien cut at the apostrophe --> FIXED; [NIT] part vs task wording --> FIXED; [NIT] plan test section stale --> FIXED

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/messages.js: outside-Kosmos advice stated as fact for a possible typo --> FIXED (conditional wording)
- [WARNING] server.js: task add refusal names a task number that does not exist --> FIXED (add it first)
- [WARNING] server.js: a member on another computer typed by a shown name --> FIXED in part (shown names matched); residual written at the code
- [NIT] a quote-line @-name; [NIT] @Dr.Smith; [NIT] W1 unpinned (pinned by the CONTROL list)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 1 CONVENTION, 4 NITs
**Self-generated:** 0 of the above
- [BLOCKER] server.js: a stopped agent with a profile (not on the pane roster) is told it is no agent --> FIXED (registeredAnyNamed; unreadable survey counts as named)
- [WARNING] engine/messages.js: line-start arm admits annotations at a line start --> FIXED (opening the post only; residual recorded)
- [WARNING] engine/messages.js: non-ASCII names cut short (@Jos) --> FIXED (\p{L} with the u flag)
- [CONVENTION] cli.post-ambiguous-4653 / tools.windows-kosmos-cli-ambig-4653 fixtures no longer as the engine sends --> FIXED (both carry the new sentence; both CLIs print it whole)
- [NIT] room sentence prints <project-id>; [NIT] apostrophe dropped in refusal; [NIT] --who me for a cardless caller; [NIT] @Example.com

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (helper placement)
- [WARNING] server.js: a roster with no complete flag taken as complete --> FIXED (=== true; both callers pass safeRoster's flagged rows; test pins unset)
- [WARNING] engine/messages.js: "ping @Foo!" before punctuation is told --> DEFERRED: conditional sentence, placement is the only signal
- [NIT] registeredAnyNamed between rosterNameFor and its comment --> FIXED

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 5 NITs
**Self-generated:** 2 of the above (comments written by earlier fixes)
- [WARNING] server.js: "add it with --who me" refused for a cardless caller --> FIXED (wording works for both)
- [WARNING] engine/messages.js: a pasted block opening or ending on an annotation --> FIXED (in a post of more than one line, read from the raw text, only , : ? ! count)
- [WARNING] engine/messages.js: names in another script share an empty dedup key --> FIXED
- [CONVENTION] comment claims the loop reads as outsidersNote reads --> FIXED
- [CONVENTION] doc list describes header parts only --> FIXED
- [NIT] three blank lines --> FIXED; [NIT] AT_CODE_WORDS comment credit --> FIXED; others NIT, not taken (see Final Ledger)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 (two WARNINGs restated the round 5 and round 3 deferrals; 2 NITs)
**Self-generated:** 0
**Duplicates of prior findings (confirmed resolved or deferred):** 2
Then the static guard set run before queueing failed fixture-discipline: [BLOCKER] final-validation: fixture-discipline.test.js (a roster built by hand in server.task-person-9871.test.js) --> FIXED (copies the installed fleet's real rows)

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the round 6 dedup fix compared only one side)
- [WARNING] engine/messages.js: a comma-separated list of annotations reads as @-names --> FOLLOW-UP CARD kosmos#9872 (8-round rule)
- [NIT] dedup compares the fallback key on one side only --> FIXED
- [NIT] agentnudge "park it on them" pronoun --> FIXED

#### Iteration 9 (final whole-branch read, no plan file)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs; 4 WARNINGs, three restating the round 1 and round 3 deferrals; 1 CONVENTION, 3 NITs
**Self-generated:** 0
- [WARNING] token-only callers: does any CLI match the old refusal text --> checked: none in install/ or tools/ (control search found install/kosmos for a present phrase)
- [CONVENTION] review-round notes in code comments --> FIXED (moved to the plan)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/messages.js @-loop | BRANCH | silent beside a woken member | DEFERRED | #8566 rule |
| 2 | 1 | WARNING | engine/messages.js @-loop | BRANCH | code words read as names | FIXED | 94b7e51784 |
| 3 | 1 | WARNING | server.js withAddMemberHint | BRANCH | ambiguous name called no agent | FIXED | 94b7e51784 |
| 4 | 1 | CONVENTION | .claude/plans | BRANCH | plan name has no timestamp | DEFERRED | find pattern matches |
| 5 | 2 | WARNING | engine/messages.js @-loop | BRANCH | mid-sentence annotations | FIXED | bf38a2e334 |
| 6 | 2 | WARNING | server.js withAddMemberHint | BRANCH | ignores roster.complete | FIXED | bf38a2e334 |
| 7 | 2 | WARNING | server.task-person-9871.test.js | BRANCH | no token-only test | FIXED | bf38a2e334 |
| 8 | 2 | CONVENTION | server.js rosterAnyNamed | BRANCH | splits a doc comment | FIXED | bf38a2e334 |
| 9 | 2 | CONVENTION | engine/messages.js unmatchedNote | SELF | stale doc comment | FIXED | bf38a2e334 |
| 10 | 3 | WARNING | engine/messages.js | BRANCH | advice stated as fact | FIXED | 80bce574da |
| 11 | 3 | WARNING | server.js notAnAgentRefusal | BRANCH | task number that does not exist | FIXED | 80bce574da |
| 12 | 3 | WARNING | server.js | BRANCH | member on another computer | FIXED in part | 80bce574da, residual at code |
| 13 | 4 | BLOCKER | server.js withAddMemberHint | BRANCH | stopped agent called no agent | FIXED | 60df2a400a |
| 14 | 4 | WARNING | engine/messages.js | BRANCH | line-start annotations | FIXED | 60df2a400a |
| 15 | 4 | WARNING | engine/messages.js | BRANCH | non-ASCII names cut | FIXED | 60df2a400a |
| 16 | 4 | CONVENTION | cli 4653 fixtures | BRANCH | fixture not as engine sends | FIXED | 60df2a400a |
| 17 | 5 | WARNING | server.js | BRANCH | unflagged roster as complete | FIXED | 50192969fc |
| 18 | 5 | WARNING | engine/messages.js | BRANCH | "ping @Foo!" told | DEFERRED | conditional sentence |
| 19 | 6 | WARNING | server.js notAnAgentRefusal | SELF | --who me for cardless caller | FIXED | 4d37b7bb33 |
| 20 | 6 | WARNING | engine/messages.js | BRANCH | pasted block ends on annotation | FIXED | 4d37b7bb33 |
| 21 | 6 | WARNING | engine/messages.js | SELF | empty dedup key, other script | FIXED | 4d37b7bb33 |
| 22 | 6 | CONVENTION | engine/messages.js | SELF | comment claims outsidersNote reading | FIXED | 4d37b7bb33 |
| 23 | 6 | CONVENTION | engine/messages.js | BRANCH | doc list header-only | FIXED | 4d37b7bb33 |
| 24 | 7 | BLOCKER | server.task-person-9871.test.js | SELF | hand-built roster (fixture-discipline) | FIXED | 5ec7de0a8e |
| 25 | 8 | WARNING | engine/messages.js | BRANCH | comma list of annotations | FOLLOW-UP | kosmos#9872 |
| 26 | 8 | NIT | engine/messages.js | SELF | dedup one-sided | FIXED | dab3ac0d0b |
| 27 | 8 | NIT | engine/agentnudge.js | BRANCH | pronoun | FIXED | dab3ac0d0b |
| 28 | 9 | WARNING | server.js | BRANCH | CLI matches old text? | DEFERRED | measured: none |
| 29 | 9 | CONVENTION | server.js, engine/messages.js | SELF | review notes in comments | FIXED | 807853e522 |
| 30 | 6 | NIT | server.js notAnAgentRefusal | BRANCH | apostrophe dropped | DEFERRED | name sits in a single-quoted --because |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] room sentence prints <project-id> though the room knows it (iterations 4 and 8)
- [NIT] test-order coupling in server.task-person-9871.test.js, documented beside the test (iterations 6 and 8)
- [NIT] mixed header and @ forms in one sentence (iteration 6)
- [NIT] CJK names (no case) stay silent (iteration 7)
- [NIT] a 40-character cut of a typed name is untested (iteration 9)

### Strengths (across all iterations)
- The refusal fails closed toward the old line wherever "no agent" cannot be proven: incomplete or unflagged roster, ambiguous name, shown name, stopped agent with a profile, unreadable survey; each with a control that can return the dangerous answer.
- No double quote in any string the Mac CLI reads with sed; asserted directly against a hostile typed name; both CLIs print the new room sentence whole.
- Every reader of a changed sentence was updated: the 8566 engine test, the Mac and Windows 4653 fixtures, the 9810 nudge test.
- Mutation checks on every new guard (ambiguity, complete flag, shown name, registered survey, opens arm, ASCII class, one-line rule, dedup key) each failed their tests and were restored.

### Validation
Detached pre-pr on head 807853e522, 03:25 to 03:32 CST: 2385 tests, 0 fail, audit clean, validation-log hash 0512294ba524 (the same diff as this proof). Pre-pr runs 127 test files and the gates; CI runs the rest. The static guard set (510 files, 4212 tests) passed after the fixture-discipline fix.
