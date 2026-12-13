---
pre_challenge: true
method: challenge-loop
branch: taskreview-10592
diff_hash: db36e1406408e8e8805f8941732539c03aa3687dae762cbb3bbc177ef6d2f0bd
validation: focused
subdir_audit: passed
timestamp: 2026-12-13T07:08:56Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No (stopped at the 8-round cap set by the PM, Splinter's standing rule of 10-22 and 10-26: past round 8 only an open BLOCKER continues; round 8 found no BLOCKER, and its two cosmetic findings are fixed)
**Total findings:** 0 BLOCKERs, 22 WARNINGs, 3 CONVENTIONs, many NITs
**Fixed:** 27 | **Deferred:** 9 | **Asked (awaiting user):** 0

**Validation (focused, per Splinter 11-30):** 40 test files chosen for this change and its repo-wide guards (fixture-discipline,
tmpscope-first-9104, node-platform-10135, windows-tests*, web.not-running, web.machine-absence-claims, 1732 audits) run
from the worktree root at 882d8878e6: 634 tests, 624 pass, 0 fail, 10 platform skips, rc 0. The whole suite runs in CI.
Browser check docs/browser-checks/render-taskreview-10592.js: 10 of 10 PASS at light 1400 and dark 390 (queued-heavy,
no SKIPPED line), run at 883e39edc9.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js review - a review does not end `waitingOn: review` --> DEFERRED: decided in the plan (one review may not be the only one awaited)
- [WARNING] engine/tasks.js BUILT_INPUT_KINDS - a changes review is not new input since built --> FIXED (24daa00f71)
- [WARNING] server.task-review-10592.test.js - valve, pane path and null roster untested --> FIXED (24daa00f71, valve; pane path 5)
- [WARNING] server.js review route - hand-rolled caller resolution, can throw --> FIXED (24daa00f71, processCaller)
- [NIT] install/kosmos - refusal printed with a doubled period --> FIXED (24daa00f71)
- [NIT] install/kosmos, kosmos-cli.js - help columns one off --> FIXED (24daa00f71)
- [NIT] engine/taskguide.js - awkward outcome sentence --> FIXED (24daa00f71)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the guide sentence written in iteration 1)
- [WARNING] server.js review route - scope and version not masked --> FIXED (905bfa6b6e)
- [CONVENTION] web/index.html tkActPhrase - stray parentheses --> FIXED (905bfa6b6e)
- [NIT] install/kosmos - --data not --data-binary --> FIXED (905bfa6b6e)
- [NIT] plan - test count --> FIXED (905bfa6b6e)
- [NIT] engine/taskguide.js - "someone" looser than the decision --> FIXED (905bfa6b6e)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] server.js - membership not on task check's terms --> FIXED (54aa5853a4, notOnProjectRefusal)
- [WARNING] server.js - valve refusal offers the screen --> FIXED (54aa5853a4)
- [WARNING] tools/windows/kosmos-cli.js taskReview - --file not resolved from ctx.cwd --> FIXED (54aa5853a4)
- [WARNING] engine/tasks.js review - the builder can review its own mark --> FIXED (54aa5853a4, 409)
- [NIT] engine/feedbackday.js byAgent comment, Windows blank(), inline require, typeof order --> FIXED (54aa5853a4)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/tasks.js - an earlier builder can review --> DEFERRED: the plan's named weakest premise
- [WARNING] engine/tasks.js - a note is flattened to one line --> DEFERRED: as a task message, by design
- [WARNING] server.js - valve checked before, charged after --> DEFERRED: task message's own pattern
- [NIT] status chosen from the error text --> DEFERRED: the file's existing style

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1 of the above (the route comment placed in iteration 3)
- [WARNING] engine/tasks.js review - no placeholder guard --> FIXED (bc96a17e79)
- [WARNING] engine/tasks.js review - builder compared exactly, not by key --> FIXED (bc96a17e79)
- [WARNING] server.js - #768 comment separated from task message --> FIXED (bc96a17e79)
- [NIT] comment wording, 409 tail, closed task decision, body read 400, plan count, pane and finding tests --> FIXED (bc96a17e79)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the feedbackday comment close from iteration 3)
- [WARNING] server.js - key-named token caller has no sessionName --> DEFERRED: not an issue, its card's sessionName is the key (plan says so, 9e58e85804)
- [WARNING] engine/tasks.js - earlier builder --> duplicate of the iteration 4 deferral
- [WARNING] tests should pin approval and changes arms --> confirmed already pinned
- [CONVENTION] engine/feedbackday.js - comment close on its own line --> FIXED (9e58e85804)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the success sentence from the first build)
- [WARNING] install/kosmos, kosmos-cli.js - "not marked built" false when the builder marked it --> FIXED (a7fa97c783)
- [WARNING] server.js - masking before the length checks --> DEFERRED: the setup guide is never on a project, so it is refused before masking matters
- [WARNING] install/kosmos - a node that fails sends an empty body --> FIXED (a7fa97c783, with a test)
- [NIT] plan counts, no-token arm comment, Windows fallback as taskBuilt --> FIXED (a7fa97c783)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the BUILT_INPUT_KINDS note from iteration 1)
- [WARNING] earlier builder, valve order, status by text --> duplicates of iteration 4 deferrals
- [CONVENTION] engine/tasks.js - note splits the doc block --> FIXED (882d8878e6)
- [NIT] install/kosmos - body guard relies on key order --> FIXED (882d8878e6, comment)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/tasks.js review | BRANCH | review does not end waiting review | DEFERRED | plan decision |
| 2 | 1 | WARNING | engine/tasks.js BUILT_INPUT_KINDS | BRANCH | changes review not new input | FIXED | 24daa00f71 |
| 3 | 1 | WARNING | server.task-review-10592.test.js | BRANCH | valve and pane untested | FIXED | 24daa00f71, bc96a17e79 |
| 4 | 1 | WARNING | server.js review route | BRANCH | hand-rolled caller | FIXED | 24daa00f71 |
| 5 | 2 | WARNING | server.js review route | BRANCH | scope and version unmasked | FIXED | 905bfa6b6e |
| 6 | 2 | CONVENTION | web/index.html | BRANCH | stray parentheses | FIXED | 905bfa6b6e |
| 7 | 3 | WARNING | server.js | BRANCH | membership not task check's | FIXED | 54aa5853a4 |
| 8 | 3 | WARNING | server.js | BRANCH | valve offers the screen | FIXED | 54aa5853a4 |
| 9 | 3 | WARNING | tools/windows/kosmos-cli.js | BRANCH | --file not from ctx.cwd | FIXED | 54aa5853a4 |
| 10 | 3 | WARNING | engine/tasks.js | BRANCH | builder reviews own mark | FIXED | 54aa5853a4 |
| 11 | 4 | WARNING | engine/tasks.js | BRANCH | earlier builder can review | DEFERRED | plan weakest premise |
| 12 | 4 | WARNING | engine/tasks.js | BRANCH | note flattened | DEFERRED | as task message |
| 13 | 4 | WARNING | server.js | BRANCH | valve order | DEFERRED | task message pattern |
| 14 | 5 | WARNING | engine/tasks.js | BRANCH | no placeholder guard | FIXED | bc96a17e79 |
| 15 | 5 | WARNING | engine/tasks.js | SELF | builder compared exactly | FIXED | bc96a17e79 |
| 16 | 5 | WARNING | server.js | SELF | #768 comment displaced | FIXED | bc96a17e79 |
| 17 | 6 | WARNING | server.js | BRANCH | paneless caller name | DEFERRED | not an issue |
| 18 | 6 | CONVENTION | engine/feedbackday.js | SELF | comment close | FIXED | 9e58e85804 |
| 19 | 7 | WARNING | install/kosmos | BRANCH | "not marked built" false | FIXED | a7fa97c783 |
| 20 | 7 | WARNING | server.js | BRANCH | masking before lengths | DEFERRED | guide never on a project |
| 21 | 7 | WARNING | install/kosmos | BRANCH | empty body on node failure | FIXED | a7fa97c783 |
| 22 | 8 | CONVENTION | engine/tasks.js | SELF | note splits doc block | FIXED | 882d8878e6 |

### NITs (non-blocking, across all iterations)
- [NIT] server.js - status code chosen by matching the error text (iterations 4, 6, 8): the file's existing task-route style
- [NIT] install/kosmos - the error parser stops at an escaped quote (iteration 7): the shared parser of every verb
- [NIT] install/kosmos - _task_review_parse exits from a helper (iteration 6): it runs in the main shell in both passes

### Strengths (across all iterations)
- A review is its own `reviewed` row: no built mark, state or check changes, pinned by deepEqual before and after (every round)
- The Mac body is built by node from the environment and sent on stdin, so the words never reach argv (iterations 1, 3, 7)
- Mac and Windows CLIs agree on usage, refusals, verb lists and answers (iterations 2, 5, 8)
- Every refusal test has a control arm that records (iterations 1, 7)

### After the cap: the full suite's guards (commit af4b8326e6)

The PR's first CI run (48342853975, 48342853935) was red on repo-wide guards the focused set did not run. These are fixed in af4b8326e6:
- the browser-checks README and gated.txt;
- the first-run look;
- the #8318 answer key (now `number`);
- the pinned AGENT_TOKEN_ROUTE_PATTERNS and Mac subcommands;
- a missing Windows skip;
- the phone's `reviewed` phrase (ios taskpage suite 1237/1237 on this Mac).

Validation of the fix: the failed guards and every test that reads docs/browser-checks, 86 files, 1535 tests, 0 fail, 1 skip.

**Reviewer model:** sonnet (one blind review of that commit)
- [WARNING] ios/Kosmos/TaskPageLogic.swift - Swift counts characters where JS counts UTF-16 units in the fingerprint cut --> DEFERRED: differs only for a malformed fingerprint; the board stores only sha256: or pdf-normalized: plus hex
- [NIT] require order, README row placement --> left as they are
- No BLOCKER. Swift and page phrases checked identical for every input class.

### Rebase onto main 4c43316ce4 (resolved by hand, re-reviewed 1 round)

engine/tasks.js conflicted with kosmos#10598: main's pairSaidCounts and its export sat where review() and its exports go. Both sides were kept, and the export line is the union of the two.
Validation on the rebased tree: focused set plus guards, 157 files, 2206 tests, 0 fail, 1 skip.

**Reviewer model:** opus (one blind review of the resolution)
- No BLOCKER or WARNING. A diff of the two diffs shows the branch's code byte-identical apart from the export line. Main's server.js, install/kosmos and web/index.html changes touch nothing the review route uses. pairSaidCounts counts only `said` rows, so reviews add no pair turns.
- [NIT] tools/windows-tests.js row order --> left: an object key with no order meaning

### Rebase onto main 2b9809e1cf (resolved by hand, re-reviewed 1 round)

The 12 commits were squashed into one (kept as backup-taskreview-1213) and rebased onto main 2b9809e1cf on 2026-12-13.
Five files conflicted, each with additions from both sides in the same place:
- taskactphrase.js, web/index.html and TaskPageLogic.swift: main's check-corrected case and this branch's reviewed case. Both kept.
- tasks.js exports: main's line, plus review, REVIEW_OUTCOMES, REVIEW_SCOPE_MAX and REVIEW_VERSION_MAX.
- install/kosmos: main's _task_check_* helpers and its _task_check_groups call, plus this branch's _task_review_parse and its review) case.

A blind Opus review compared the feature diff before and after the rebase. The two match line for line apart from the export line, nothing of main's is reverted, and nothing blocks the merge. No issues found that need a fix.
- Its NIT, no Swift test for reviewed, is fixed: 3 lines in ios/LogicTests/taskpage/main.swift. run-taskpage.sh passes 1267 of 1267.
- Focused tests: 30 files, 494 tests, 489 pass, 0 fail.
