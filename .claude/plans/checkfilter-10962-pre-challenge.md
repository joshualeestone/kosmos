---
pre_challenge: true
method: challenge-loop
branch: checkfilter-10962
diff_hash: 1ab95a8ade8b0ae02b0114233eece3b555947579ade7c2e4bc4199c6ce91d4b4
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T02:02:18Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the review-loop cap (Splinter's standing rule: at most 8 rounds unless a BLOCKER is open). No BLOCKER was raised in any round; round 8's one WARNING was fixed.
**Total findings:** 31 (0 BLOCKERs, 14 WARNINGs, 2 CONVENTIONs, 15 NITs)
**Fixed:** 14 | **Deferred:** 4 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html tkActFilterPaint: label changes and aria-pressed too ("Show everything, pressed") --> FIXED (c532107002): no aria-pressed, the label names the action
- [WARNING] web/index.html click handler: toggling collapsed opened rollups and re-read the whole list --> FIXED (c532107002): open rollups kept, list live region quieted, count in its own live region
- [WARNING] web/index.html paintTaskActivity: empty path left tkEvents stale --> FIXED (c532107002)
- [NIT] the choice survives a round trip, undocumented --> FIXED (c532107002), later superseded by iteration 6
- [NIT] browser check swallowed a wait with .catch --> FIXED (c532107002)
- [NIT] click handler covered only by the browser check

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the browser-check header)
- [WARNING] web/index.html: #tk-act-only not a 44px touch target --> FIXED (aea94ff8cf): joins the subtasks' touch-size rule; the check measures it (a control without the rule read 24px)
- [WARNING] render-checkfilter-10962.js header said "pressed" --> FIXED (aea94ff8cf)
- [WARNING] no check-corrected row ever drawn in the browser check --> FIXED (aea94ff8cf): the task is closed and a check re-reported
- [CONVENTION] kept-events assignment written twice --> FIXED (aea94ff8cf): one keepForFilter helper
- [NIT] the count's live region re-set unchanged words --> FIXED (aea94ff8cf)
- [NIT] a CONTROL message named a run note it did not hold --> FIXED (aea94ff8cf)
- [NIT] the aria-pressed unit assertion adds little

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] web/index.html mark(): lines the filter hides were marked seen (#6947) --> FIXED (8200e0bcfb): a draw that hides lines does not mark; "Show everything" starts the read that marks; unit test with a control and a mutant
- [WARNING] the click handler's stale-key guard has no unit test --> DEFERRED: the page's tests lift paintTaskActivity alone; the handler is covered by the gated browser check, and the file header now says so
- [NIT] the toggle redraw copies the quiet-redraw pattern
- [NIT] one slot per task, undocumented
- [NIT] the only-check-results case is unit-tested only

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 1 of the above (the touch-size comment)
- [WARNING] rollups open before filtering came back closed after "Show everything" --> FIXED (0994daaf16): kept on the holder and reopened; browser-check arm, red on a mutant
- [WARNING] "Show everything marks seen" had no test --> FIXED (0994daaf16): unit test, and a browser arm posting a message while filtered (red on two mutants: the click's read removed, the guard removed)
- [CONVENTION] the touch-size rule's comment and the README row were not true for the new button --> FIXED (0994daaf16)
- [NIT] the count counts events, not rows (two quiet runs are one row)
- [NIT] the comment said "the next read" where the click starts it --> FIXED (0994daaf16)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] unread stays lit while the filter is on --> DEFERRED: by design per the plan; lines the person has not seen are not seen
- [WARNING] the click handler repeats paint logic --> DEFERRED: sharing it would change every test harness that lifts paintTaskActivity alone; the browser check covers the handler and goes red on each half
- [WARNING] the unit test's header did not say what only the browser check covers --> FIXED (e05e67e72e)
- [NIT] "review N" labels in comments (the page's own convention)
- [NIT] one slot per task
- [NIT] the tap-lands-on-the-count claim is unmeasured

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] a choice that outlived leaving the task left that conversation unmarked as seen on every later visit --> FIXED (fa318668a7): openTaskPage clears the choice; browser arm "coming back opens it unfiltered", red on a mutant
- [NIT] the count's live region speaks on a poll while filtered
- [NIT] turning off announces only the button's new name
- [NIT] tkRollsKept never cleared --> FIXED (fa318668a7): cleared by openTaskPage
- [NIT] the review-4 unit test imitates the click by hand
- [NIT] the no-filter-line CONTROL is weak alone
- [NIT] the CSS tap comment describes the "on" state only

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] the filter could re-engage silently when the line becomes useful again --> DEFERRED: not reachable; the choice is set only while the line shows, events are only appended (so a useful line stays useful), and openTaskPage clears the choice
- [WARNING] the click handler has no unit coverage --> duplicate of iteration 3 (deferred); the check is in gated.txt, which CI's browser-checks job runs
- [NIT] the typeof guard exists for tests that lift paintTaskActivity alone
- [NIT] mark() re-marks only via the click path

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above
- [WARNING] web/index.html openTaskPage: comment said the choice stays while the code clears it --> FIXED (0a41f783a9): the claim deleted
- [NIT] the toggle body could be a liftable function
- [NIT] a rollup's data-first key can change if a run arrives while filtered
- [NIT] the gap between button and count is also in the hit area

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | web/index.html tkActFilterPaint | BRANCH | label and aria-pressed both | FIXED | c532107002 |
| 2 | 1 | WARNING | web/index.html click handler | BRANCH | rollups collapse, list re-read | FIXED | c532107002 |
| 3 | 1 | WARNING | web/index.html paintTaskActivity | BRANCH | empty path stale events | FIXED | c532107002 |
| 4 | 2 | WARNING | web/index.html | BRANCH | touch target under 44px | FIXED | aea94ff8cf |
| 5 | 2 | WARNING | render-checkfilter-10962.js:8 | SELF | header said pressed | FIXED | aea94ff8cf |
| 6 | 2 | WARNING | render-checkfilter-10962.js | BRANCH | no check-corrected row drawn | FIXED | aea94ff8cf |
| 7 | 2 | CONVENTION | web/index.html | BRANCH | kept-events written twice | FIXED | aea94ff8cf |
| 8 | 3 | WARNING | web/index.html mark() | BRANCH | hidden lines marked seen | FIXED | 8200e0bcfb |
| 9 | 3 | WARNING | web.task-checkfilter-10962.test.js | BRANCH | click handler not unit-tested | DEFERRED | browser check covers it |
| 10 | 4 | WARNING | web/index.html click handler | BRANCH | rollups not restored across a cycle | FIXED | 0994daaf16 |
| 11 | 4 | WARNING | web.task-checkfilter-10962.test.js | BRANCH | Show-everything seen untested | FIXED | 0994daaf16 |
| 12 | 4 | CONVENTION | web/index.html:7193 | SELF | touch comment and README row | FIXED | 0994daaf16 |
| 13 | 5 | WARNING | web/index.html mark() | BRANCH | unread lit while filtered | DEFERRED | by design per plan |
| 14 | 5 | WARNING | web/index.html click handler | BRANCH | repeats paint logic | DEFERRED | test harness cost; check covers |
| 15 | 5 | WARNING | web.task-checkfilter-10962.test.js | BRANCH | header scope | FIXED | e05e67e72e |
| 16 | 6 | WARNING | web/index.html openTaskPage | BRANCH | choice outlives leaving | FIXED | fa318668a7 |
| 17 | 7 | WARNING | web/index.html tkActFilterPaint | BRANCH | silent re-engage | DEFERRED | not reachable |
| 18 | 8 | WARNING | web/index.html openTaskPage | SELF | comment contradicts code | FIXED | 0a41f783a9 (deleted) |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- the count says "lines" but counts events (two quiet runs are one row) (iteration 4)
- the count's live region speaks on a poll while filtered; turning off announces only the button name (iteration 6)
- the no-filter-line CONTROL is weak on its own; positive arms carry it (iteration 6)
- the toggle body could be lifted for a unit test (iterations 1, 6, 8)
- a rollup's data-first key can change if a run arrives while filtered (iteration 8)

### Strengths (across all iterations)
- tkActOnlyChecks is pure and its unit test has a control: a message or run note naming a check is not a result
- the filter redraws from events already read, keyed by task, and refuses a click for another task's events
- what counts as seen (#6947) is tested both ways with controls, in the unit test and the browser check
- the browser check runs light 1400 and dark 390, and every arm added in the loop went red on a mutant before it was kept
