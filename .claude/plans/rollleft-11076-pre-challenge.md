---
pre_challenge: true
method: challenge-loop
branch: rollleft-11076
diff_hash: d3a972bc9bed3cda5d28dff53898c0f25cf3d86574dbd8268814093ff9394a31
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T06:55:58Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8
**Converged:** No. Stopped at the fleet's standing review cap of 8 rounds (Splinter's rule, one reviewer at a time), not at a user request inside this run. Round 8 read the whole branch and found no BLOCKER; its two WARNINGs are recorded below as deferred with reasons.
**Total findings:** 46 (0 BLOCKERs, 20 WARNINGs, 1 CONVENTION, 25 NITs)
**Fixed:** 34 | **Deferred:** 12 | **Asked (awaiting user):** 0

Validation: validation-log PASSED for hash d3a972bc9bed (stack typescript; 2130 tests, 2015 pass, 0 fail, the rest skipped off Windows); tree guards rc 0 (1997 pass, 0 fail). Run through queued-heavy.sh, label "monalisa rollleft-11076 validation".

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [WARNING] server.js:21871 - seen-version record written after the wait, so the board stopping could skip it --> FIXED (0ea777801c): written before the wait
- [WARNING] server.js:21829 - route comment still promised the 200 before the helper stops the board --> FIXED (0ea777801c)
- [WARNING] engine/update.win32-rollback-11076.test.js - no test drives the route's 409 --> FIXED (0ea777801c): server.test.js route test with a 200 control; mutated route fails it
- [WARNING] server.js:21884 - updatePressThrew gate rethrow inside a promise is an unhandled rejection --> DEFERRED: it still fails a test run, which is its purpose; production only logs
- [NIT] engine/update.js:1871 - reason said twice ("did not roll back: the rollback did not start") --> FIXED (0ea777801c)
- [NIT] engine/update.js:1874 - a not-started journal with no reason was not a refusal --> FIXED (0ea777801c)
- [NIT] server.js:21862 - a second tab during the wait is answered already --> DEFERRED: pre-existing in another form; the page disables its button

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] server.js:21868 - a refused press has raised the seen record --> DEFERRED: whatsnew.seenAfterRollback raises only when seen is older than the target, so a refused rollback loses nothing (its own doc says so)
- [WARNING] engine/update.js:1865 - helperFirstWord did not tie the journal to this press --> FIXED (add8dc52b5): rollbackToPrevious returns the journal token; only that journal answers; stale-journal test and no-token control
- [WARNING] engine/update.js:1865 - single-flight held during the wait --> FIXED (add8dc52b5): stated as accepted in the comment
- [NIT] engine/update.js:1458 - say resetCache clears the seam --> FIXED (add8dc52b5)
- [NIT] engine/update.js:1850 - two writers of a refusal's end --> FIXED (add8dc52b5): comment

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/update.js:1871 - a helper that ends without writing the journal is still answered ok; plan overclaimed --> FIXED (576f261f36): plan and comment narrowed to what the code does
- [WARNING] engine/update.js:1952 - the witness trusted any not-started journal --> FIXED (576f261f36): token check; test against a stale journal
- [NIT] web/index.html:28487 - no progress line during the wait --> DEFERRED: see iteration 5
- [NIT] engine/update.js:1824 - already dropped from the 200 --> FIXED (576f261f36)
- [NIT] .claude/plans/rollleft-11076.md - plan lists stale fields and test counts --> FIXED (576f261f36)
- [NIT] engine/update.js:1838 - never-rejects comment rests on an unstated condition --> FIXED (576f261f36)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 2 NITs
**Self-generated:** 0
- [WARNING] web.whatsnew-rollback-9980.test.js:166 - slice terminator no longer exists, so the test read the rest of server.js --> FIXED (a72604aa2e): cut at the route's own .catch line, asserting it was found
- [WARNING] server.js:21870 - seen-record trade-off not recorded --> FIXED (a72604aa2e): comment states it
- [CONVENTION] .claude/plans/rollleft-11076.md - plan name has no timestamp --> DEFERRED: the PR gate finds the plan by branch name
- [NIT] engine/update.js:1452 - doc detached from windowsJournalRead and stale --> FIXED (a72604aa2e)
- [NIT] engine/update.js:1890 - the 8 s is unmeasured --> DEFERRED: Homer's live run measures it (card comment)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] web/index.html:28486 - the dialog shows only a disabled button for up to the wait --> DEFERRED: call written on the card (issuecomment-7690095589); a page line needs a browser check for a Windows-only dialog, for a wait not yet measured; Homer's run decides
- [WARNING] engine/update.js:1886 - a press with no token polled the full 8 s (3017 file took 8.3 s) --> FIXED (cd1b932300): answered at once; that file now 0.33 s
- [NIT] engine/update.js:1963 - forward witness wording changed untested --> FIXED (cd1b932300): test
- [NIT] engine/update.js:1890 - a throwing journal read could reject or crash --> FIXED (cd1b932300): read as not yet; test; mutation fails it
- [NIT] engine/win32update.js:1860 - comment claimed more than oldBuildOf proves --> FIXED (cd1b932300)
- [NIT] engine/win32update.test.js:504 - test title overstated what it covers --> FIXED (cd1b932300)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs (1 WARNING and 1 NIT were duplicates of accepted entries)
**Self-generated:** 0
- [WARNING] .claude/plans/rollleft-11076.md:10 - the plan overclaimed past the 8 s bound --> FIXED (7852cc965e)
- [WARNING] engine/win32update.js:1865 - an unprovable leftover refuses with no next step --> FIXED (7852cc965e): the sentence says move or delete that folder, then press Roll back again
- [WARNING] engine/update.js:1892 - the ok answer is often lost to the board stopping --> FIXED (7852cc965e): stated in the plan (duplicate of iteration 1's comment fix)
- [NIT] engine/update.win32-rollback-11076.test.js:176 - installer seam not reset --> FIXED (7852cc965e)
- [NIT] engine/update.js:1952 - two comments --> FIXED (7852cc965e)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/win32update.js:1876 - recursive rm on the board's thread (Defender froze the board before) --> FIXED (00c0374a66): set aside only; the next start's sweep removes it; mutation fails a test
- [WARNING] engine/update.js:1946 - forward witness change not in the plan --> FIXED (00c0374a66): plan line
- [NIT] engine/win32update.js:1876 - "not started" said twice --> FIXED (00c0374a66)
- [NIT] engine/win32update.js:1878 - bare error code read as a file name --> FIXED (00c0374a66)
- [NIT] engine/update.js:1879 - helper's own older sentences now reach the dialog --> DEFERRED: those texts predate this change and belong to the helper
- [NIT] server.js:21885 - already re-labels a tiny race with a forward update --> DEFERRED: window is tiny and the earlier branch answers the honest case

#### Iteration 8 (whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [WARNING] engine/update.js:1963 - the forward witness reads no token --> DEFERRED: duplicate of iteration 7's documented forward behaviour; begin() writes a fresh journal before it spawns, and a mismatch is wording only
- [WARNING] engine/win32update.js:1881 - oldBuildOf's raw reason in a person-facing sentence --> DEFERRED: the weakest wording in the change, but the next step after it is plain; a rewrite of the old-builds vocabulary is its own card
- [NIT] engine/win32update.js:1858 - doc said removed, code sets aside --> FIXED (4ab5c884d4)
- [NIT] engine/win32update.js:1879 - log line read like a failure --> FIXED (4ab5c884d4)
- [NIT] engine/win32update.test.js:2160 - log assertion matched "not wholly removed" --> FIXED (4ab5c884d4): exact line
- [NIT] engine/update.js:1851 - hypothetical in a comment --> DEFERRED: accurate as written

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | server.js:21871 | BRANCH | seen record could be skipped | FIXED | 0ea777801c |
| 2 | 1 | WARNING | server.js:21829 | BRANCH | stale route comment | FIXED | 0ea777801c |
| 3 | 1 | WARNING | engine/update.win32-rollback-11076.test.js | BRANCH | no route test | FIXED | 0ea777801c |
| 4 | 1 | WARNING | server.js:21884 | BRANCH | gate rethrow in a promise | DEFERRED | still fails a test run |
| 5 | 2 | WARNING | server.js:21868 | BRANCH | refused press raised seen | DEFERRED | raise-only, loses nothing |
| 6 | 2 | WARNING | engine/update.js:1865 | BRANCH | journal not tied to press | FIXED | add8dc52b5 |
| 7 | 2 | WARNING | engine/update.js:1865 | BRANCH | single-flight during wait | FIXED | add8dc52b5 |
| 8 | 3 | WARNING | engine/update.js:1871 | BRANCH | silent helper exit; plan overclaim | FIXED | 576f261f36 |
| 9 | 3 | WARNING | engine/update.js:1952 | BRANCH | witness trusted any journal | FIXED | 576f261f36 |
| 10 | 4 | WARNING | web.whatsnew-rollback-9980.test.js:166 | BRANCH | stale slice terminator | FIXED | a72604aa2e |
| 11 | 4 | WARNING | server.js:21870 | BRANCH | trade-off unrecorded | FIXED | a72604aa2e |
| 12 | 4 | CONVENTION | .claude/plans/rollleft-11076.md | BRANCH | no timestamp in plan name | DEFERRED | gate keys on branch |
| 13 | 5 | WARNING | web/index.html:28486 | BRANCH | no progress line | DEFERRED | call on card |
| 14 | 5 | WARNING | engine/update.js:1886 | BRANCH | 8 s wait with no token | FIXED | cd1b932300 |
| 15 | 6 | WARNING | .claude/plans/rollleft-11076.md:10 | BRANCH | plan overclaim past 8 s | FIXED | 7852cc965e |
| 16 | 6 | WARNING | engine/win32update.js:1865 | BRANCH | no next step on refusal | FIXED | 7852cc965e |
| 17 | 6 | WARNING | engine/update.js:1892 | BRANCH | ok answer often lost | FIXED | 7852cc965e |
| 18 | 7 | WARNING | engine/win32update.js:1876 | BRANCH | rm on board thread | FIXED | 00c0374a66 |
| 19 | 7 | WARNING | engine/update.js:1946 | BRANCH | forward witness not in plan | FIXED | 00c0374a66 |
| 20 | 8 | WARNING | engine/update.js:1963 | BRANCH | forward witness no token | DEFERRED | documented, wording only |
| 21 | 8 | WARNING | engine/win32update.js:1881 | BRANCH | raw reason wording | DEFERRED | next step is plain |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- [NIT] server.js:21862 - second tab answered already during the wait (iteration 1, deferred)
- [NIT] engine/update.js:1890 - the 8 s wait is unmeasured (iteration 4, deferred to Homer's run)
- [NIT] engine/update.js:1879 - the helper's older sentences reach the dialog (iteration 7, deferred)
- [NIT] server.js:21885 - already re-labels a tiny race (iteration 7, deferred)
- [NIT] engine/update.js:1851 - hypothetical in a comment (iteration 8, deferred)
- All other NITs fixed, listed per iteration above.

### Strengths (across all iterations)
- The leftover is cleared under the update lock, before the kept build moves, so every refusal touches nothing (iterations 1, 3, 7, 8).
- oldBuildOf's sameVersion reuses the whole old-builds proof and only swaps the version comparison; tested on both sides (iterations 1, 2, 3).
- The journal token ties the press and the witness to this attempt's journal; stale-journal tests with controls (iterations 3, 4, 8).
- beginRollback never rejects, and a refusal by the preparation or the helper frees single-flight for a retry (iterations 1, 7).
- No em dashes in any added line (checked by reviewers in every round).
