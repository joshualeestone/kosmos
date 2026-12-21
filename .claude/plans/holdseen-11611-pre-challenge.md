---
pre_challenge: true
method: challenge-loop
branch: holdseen-11611
diff_hash: 0dda1805372fe0ec4f5f4b3012ceef5e896d89c9cce9ba5123c95da232b94644
validation: passed
subdir_audit: passed
timestamp: 2026-12-21T00:20:18Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. The loop stopped at round 8 under Splinter's standing usage rule: at most 8 rounds unless a BLOCKER is open, and none was. Round 8 still raised two WARNINGs. Both were fixed in 531f4ff0c9, and final validation passed on that HEAD, but no blind pass reviewed that commit.
**Total findings:** 16 actionable (0 BLOCKERs, 16 WARNINGs, 0 CONVENTIONs) plus NITs
**Fixed:** 14 | **Deferred:** 2 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above (no loop commit existed yet)
- [WARNING] server.js / engine/holdtold.js: the POST did not say which question the page drew, so a tab still showing an old question could mark a new one shown --> FIXED (a0a7f7f6e2): the page sends { question }, and markShown requires it, before and inside the write (409 otherwise)
- [WARNING] web/index.html holdShownSweep: once per (task, question) per page load missed a new hold with the same words --> FIXED (a0a7f7f6e2): an answered key may be sent again after HOLD_SHOWN_AGAIN_MS
- [NIT] plan said "<ago>" and "task list"; the code prints an absolute time in task list --blocked and task show --> FIXED in the plan (a0a7f7f6e2)
- [NIT] isViaScreen trusts any Sec-Fetch-Site without a token (same as the seen route)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (the 400/403 handling sat in iteration 1's sweep rewrite)
- [WARNING] web/index.html: a 400 or 403 counted as an answer and was asked again every minute --> FIXED (2015c905b5): it counts as a failure, is tried once more, then left
- [WARNING] confirm that task show reads the route that adds the null --> FIXED (2015c905b5): both CLIs read GET /api/tasks?project=<id>, and the server test now runs showLines on that real answer
- [NIT] markwords phrases quote titles containing them (intended)
- [NIT] top-level listeners and lifted tests

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html holdShownSweep: a visible but unfocused or occluded window counted as shown --> FIXED (087932c281): document.hasFocus() is required, a focus event sweeps, and the plan's weakest premise names what still counts
- [NIT] the route comment omitted that an unknown task also gets 409 --> FIXED (087932c281)
- [NIT] a 409 resends every minute while a stale card stays drawn
- [NIT] markwords breadth

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2 of the above (comments written in iterations 1 and 3)
- [WARNING] server.js and plan: "an agent cannot mark its own question shown" holds only for token-bearing agents --> FIXED (b2e5b1262d): the comment and plan now say a tokenless local process sending browser headers can, as for the seen route
- [WARNING] web/index.html: the comment did not say a 409 counts as answered and is resent each minute --> FIXED (b2e5b1262d)
- [NIT] markwords breadth; [NIT] comment wrap

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html: a closed task page counts only if closing removes its layout box --> DEFERRED after reading the code: pjView closes every project view by setting the hidden attribute, and the page CSS makes [hidden] display:none !important. Stated in the sweep comment (d85e90628c)
- [WARNING] engine/holdtold.js markShown recorded the person's own hold, which the page and the list skip --> FIXED (d85e90628c), with a server test
- [NIT] engine/holdtold-8259.test.js did not hold the new field to every drop path --> FIXED (d85e90628c): marked() also marks it shown, and ALL includes onHoldShownAt
- [NIT] the page test restated HOLD_SHOWN_AGAIN_MS --> FIXED (d85e90628c): it lifts the page's constant
- [NIT] a project deleted mid-call answers 500; [NIT] HOLD_SHOWN_TRIES never pruned

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the marked row came from the original change; the stamp callback came from iteration 1)
- [WARNING] web/index.html: the task page marked the editable reason row, not the line that draws the question --> FIXED (8ec385cf7f): the marks now go on #tk-hold-until in the step that fills it, and only when a question is drawn. The page test pins this and refuses the old row
- [WARNING] web/index.html: the fails counter is never cleared, so two transient 403s stop a key until reload --> DEFERRED: by design and stated in the comment ("left for the page load"). A reload or a new question starts fresh
- [WARNING] engine/holdtold.js: the stamp callback's outer flags could be stale if mutate retried it --> FIXED (8ec385cf7f): reset at the start of each pass
- [NIT] plan summary omitted focus --> FIXED (8ec385cf7f)
- [NIT] predicate copies could drift (see iteration 7); [NIT] 409 for an unknown project

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the reply handling from iteration 2)
- [WARNING] server.js holdShownOf and markShown used different rules for which holds count --> FIXED (14017477f9): one exported rule, holdtold.waitsOnPerson, used by both. A server test with a closed-but-held row pins them together
- [WARNING] web/index.html: 401, 404 and other 4xx counted as answers and were resent each minute forever --> FIXED (14017477f9): only 2xx and 409 are answers
- [NIT] markShown reads the whole registry; [NIT] HOLD_SHOWN_TRIES never pruned; [NIT] tasklist comment about source position; [NIT] the browser check proves some surface recorded it, not which

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html holdShownKey did not skip closed tasks, which the board's rule refuses --> FIXED (531f4ff0c9), with page test cases for isClosed, closedAt and progress.closed
- [WARNING] engine/tasklist.js shownWords printed "not shown yet" for a closed task --> FIXED (531f4ff0c9), with a CLI test case and a #9203 fixture
- [NIT] the 5 s interval runs for the page's life; [NIT] no Windows runner test (one shared module)
- Not reviewed by a further blind pass (usage rule cap). Final validation passed on 531f4ff0c9.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/holdtold.js markShown | BRANCH | POST did not carry the drawn question | FIXED | a0a7f7f6e2 |
| 2 | 1 | WARNING | web/index.html holdShownSweep | BRANCH | same-words new hold never reported | FIXED | a0a7f7f6e2 |
| 3 | 2 | WARNING | web/index.html holdShownSweep | SELF | 400/403 treated as answers | FIXED | 2015c905b5 |
| 4 | 2 | WARNING | server.js holdShownOf | BRANCH | task show path unverified | FIXED | 2015c905b5 |
| 5 | 3 | WARNING | web/index.html holdShownSweep | BRANCH | visible but unfocused counted | FIXED | 087932c281 |
| 6 | 4 | WARNING | server.js route comment | SELF | overstated screen-only guarantee | FIXED | b2e5b1262d |
| 7 | 4 | WARNING | web/index.html sweep comment | SELF | 409 resend not described | FIXED | b2e5b1262d |
| 8 | 5 | WARNING | web/index.html task page | BRANCH | closed task page and layout box | DEFERRED | pjView sets hidden; display:none |
| 9 | 5 | WARNING | engine/holdtold.js markShown | BRANCH | person's own hold recorded | FIXED | d85e90628c |
| 10 | 6 | WARNING | web/index.html tkPaintHoldUntil | BRANCH | marks on the editable row | FIXED | 8ec385cf7f |
| 11 | 6 | WARNING | web/index.html holdShownSweep | BRANCH | fails never cleared | DEFERRED | by design, stated |
| 12 | 6 | WARNING | engine/holdtold.js stamp | SELF | stale outer flags on retry | FIXED | 8ec385cf7f |
| 13 | 7 | WARNING | server.js holdShownOf | BRANCH | two rules for which holds count | FIXED | 14017477f9 |
| 14 | 7 | WARNING | web/index.html holdShownSweep | SELF | other 4xx treated as answers | FIXED | 14017477f9 |
| 15 | 8 | WARNING | web/index.html holdShownKey | BRANCH | closed tasks not skipped | FIXED | 531f4ff0c9 |
| 16 | 8 | WARNING | engine/tasklist.js shownWords | BRANCH | closed task said not shown | FIXED | 531f4ff0c9 |

Origin was assigned by reading what each finding cited against this loop's own commits, not by a per-line blame run.

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] isViaScreen accepts a tokenless request with browser headers (same as the seen route; now stated) (iterations 1, 4)
- [NIT] the new list phrases quote task titles that contain them (intended, as for other marks) (iterations 2, 3, 4, 8)
- [NIT] a 409 is resent each minute while a stale card stays drawn (stated in the comment) (iteration 3)
- [NIT] HOLD_SHOWN_TRIES is never pruned for the page's life (iterations 5, 7)
- [NIT] markShown reads every project to find one (iteration 7)
- [NIT] the browser check proves some surface recorded it, not which one; the others are pinned by source tests (iteration 7)
- [NIT] no Windows runner test; both CLIs print from one shared module (iteration 8)

### Strengths (across all iterations)
- Read before write: a repeat report never moves the project's updatedAt, and a test asserts it (all rounds)
- The mark joins HOLD_TOLD_FIELDS, so it is dropped on every path the told and answered marks are, and the 8259 test holds it to each (iterations 3, 5, 6)
- null for not yet against no key for an older board, so old boards print nothing (iterations 1, 4, 7)
- The browser check has a control that a new question starts unshown (iterations 1, 3, 7)
- The wording says "shown", never "seen" or "read", and the plan names its weakest premise (all rounds)
