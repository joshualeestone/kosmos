---
pre_challenge: true
method: challenge-loop
branch: refusalcode-8738
diff_hash: a680cd36f04f8495dc7a2bd5f0a719bc507c8bc6092715796e88b569d36065c4
validation: passed
subdir_audit: passed
timestamp: 2026-12-22T19:06:55Z
iterations: 5
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 5
**Converged:** Yes
**Total findings:** 6 (0 BLOCKERs, 6 WARNINGs, 0 CONVENTIONs, 15 NITs)
**Fixed:** 5 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupupload.js:563 - a structured refusal with no code (the tunnel drops one failing its rule) read as "no code" even when the sentence names one --> FIXED: refusalOfAnswer takes each field structured, else from the sentence (d218b73eca)
- [NIT] engine/backupsnapshot.js:184 - say lostAnswer's status comes from askSigned --> taken (d218b73eca)
- [NIT] engine/handoversend.js:433 - the /done rule repeated in two modules --> taken: /done uses refusalOfAnswer (d218b73eca)

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/backupsnapshot.js:972 - no test of refusalFields on the chunk-grant failure, where "too big" is answered --> FIXED: a chunk-grant 413 arm; removing refusalFields there turns it red (4fc4ec4203)
- [WARNING] engine/backupupload.js:573 - a structured refusal behind a neutral sentence is no longer retryLater, untested --> FIXED: a structured 409 arm asserts retryLater undefined (4fc4ec4203)
- [NIT] askSigned, uploadChunks, uploadManifest docs did not list status --> taken (4fc4ec4203)
- [NIT] module header said refusals reach the board only as text --> taken (4fc4ec4203)
- [NIT] engine/personalbackup.js:559 still reads org_consent_changed from the sentence --> out of this slice (personal backup, not hand-over); noted on #8738 as a follow-up

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1 of the above (refusalOfAnswer's comment, from iteration 1's fix)
- [WARNING] engine/backupupload.js:186 - the status and code can come from two sources; the comment did not say so --> FIXED: the comment says the pair can mix (05c50efa1f)
- [WARNING] engine/backupsnapshot.js:183 - lostAnswer lost its sentence fallback, so an uploader given in deps with only a sentence would lose the 5xx resend --> FIXED: falls back to the sentence for a status-less result; a test arm, red without it (05c50efa1f)
- [NIT] header line wrap --> taken (05c50efa1f)
- [NIT] /done calls refusalOfAnswer inline --> left: the module is required lazily, as the rest of handoversend does

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/handoversend.js:390,471 - the sender reads only r.code; a code-less result naming a final code in its sentence is an ordinary try, unlike lostAnswer --> DEFERRED as designed (the card asks that the decision not follow wording; the plan names it as its weakest premise; a test pins it); a line in the FINAL_CODES header now says a code-less result is never final (76d02188fd)
- [NIT] lostAnswer comment named both upload paths; only uploadManifest reaches it --> taken (76d02188fd)
- [NIT] a mixed-source arm with differing statuses --> taken (76d02188fd)
- [NIT] export order --> taken (76d02188fd)

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | engine/backupupload.js:563 | BRANCH | code-less structured refusal read as no code | FIXED | d218b73eca |
| 2 | 2 | WARNING | engine/backupsnapshot.js:972 | BRANCH | chunk-grant fields untested | FIXED | 4fc4ec4203 |
| 3 | 2 | WARNING | engine/backupupload.js:573 | BRANCH | retryLater change untested | FIXED | 4fc4ec4203 |
| 4 | 3 | WARNING | engine/backupupload.js:186 | SELF | mixed sources not said | FIXED | 05c50efa1f |
| 5 | 3 | WARNING | engine/backupsnapshot.js:183 | BRANCH | lostAnswer lost its sentence fallback | FIXED | 05c50efa1f |
| 6 | 4 | WARNING | engine/handoversend.js:390 | BRANCH | sender has no sentence fallback | DEFERRED | by design; stated at FINAL_CODES |

### Controls

- The two behaviour tests fail against main's backupupload.js, backupsnapshot.js and handoversend.js, and pass on the branch.
- Removing refusalFields from the chunk-grant failure, reading askSigned's status from the sentence, parsing the sentence in the sender, dropping the fallback for a code-less structured refusal, and dropping lostAnswer's sentence fallback each turn their own arm red.

### Validation

First run: 1 fail of 1224, `backuppdf-10780.test.js:237` "refused in 5009 ms" (a 5 s timing bound) with load 18 on 12 cores and a 3.23x time scale; no PDF file is touched here, and the test alone passed in 1.6 s. Second run on the same head: PASSED, hash a680cd36f04f, 1224 tests, 1222 pass, 0 fail.

### NITs (non-blocking, left as is)
- [NIT] engine/backupsnapshot.js:936 - other fail() paths carry no code or status; they were never code-bearing (iteration 5)
- [NIT] engine/backupsnapshot.js:187 - nothing reads status or code from a snapshot result yet besides the sender (iteration 5)
- [NIT] the main-code control was not re-run by the reviewer (iteration 5)

### Strengths (across all iterations)
- One rule, refusalOfAnswer, for askSigned and /done, replacing two hand-written ones
- Tests that fail on main's code, field by field and end to end
- The new status field collides with nothing (S3 PUT outcomes use httpStatus)
