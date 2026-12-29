---
pre_challenge: true
method: challenge-loop
branch: enrolscreen-7116
diff_hash: dea160439d762e97b194954419f8c4f6575f6af0d6fbd7a589f9f13c5ba49a43
validation: full suite via tools/run-tests.sh in the shared queue on 05706e469f: 41111 tests, 40411 pass, 1 fail, 699 skipped; the one failure was this branch's (web.open-sentence-1199: an inline capitalizer), fixed in c961da3b60 by using asSentence; then every test file that reads web/index.html rerun on c961da3b60: 717 files, 0 failing; render-devkey-approve-7116 passes in Chromium and WebKit
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-29T20:32:36Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8, alternating opus and sonnet, each blind and reading the whole branch.
**Converged:** Yes, at the 8-round cap: no BLOCKER in any round, and every WARNING taken. Round 8's one warning was a sentence, fixed in 05706e469f; the nits left are named below with reasons.
**Total actionable findings:** 0 BLOCKERs, 21 WARNINGs (plus NITs)
**Fixed:** 0 BLOCKERs, 21 WARNINGs | **Named as residuals:** NITs only, below | **Asked:** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 7 WARNINGs, 5 NITs
- [WARNING] the re-check compared only the fingerprint, which does not cover the inviter, code hash or nonce --> FIXED (789ac1bed6): the page sends back seadmin's challenge (SHA-256 of the bytes) and the invite flag; both are compared on a fresh read
- [WARNING] the company named in the bytes was never checked --> FIXED (789ac1bed6): another company's entry is refused
- [WARNING] the email was shown as fact --> FIXED (789ac1bed6): "as Kosmos+ names it"
- [WARNING] devkey_already_enrolled said "start again" --> FIXED (789ac1bed6)
- [WARNING] a loose regex mapped invite-store errors to "look again" --> FIXED (789ac1bed6): exact sentences
- [WARNING] the switch-off GET test could not fail --> FIXED (789ac1bed6): a real admin key record, Kosmos+ calls counted; other-email case tested
- [WARNING] "no longer waiting" was untrue for an admin who already approved --> FIXED (789ac1bed6)
- [NIT] N1 only signing failures say press again --> FIXED; N2 "Its key" --> FIXED; N3 "request" --> FIXED; N4 unused fields dropped --> FIXED; N5 member screen --> LEFT (slice 2, before switch-on)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 9 NITs
- [WARNING] the coordinator's email was free text beside the button --> FIXED (b31fe9f38e): only a plain address
- [WARNING] the unusual-characters line pointed at a name not shown --> FIXED (b31fe9f38e)
- [WARNING] "did not take" said when unknown --> FIXED (b31fe9f38e): "may have arrived"
- [WARNING] two tests would pass with wrong code (rows leak, guard one way) --> FIXED (b31fe9f38e), with a mutant
- [NIT] duplicate ids, the waiting sentence, the approval count --> FIXED; the other six --> LEFT with reasons in the plan

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 7 NITs
- [WARNING] a coordinator with the routes off (404) or org_not_admin showed an error every minute --> FIXED (6a3904f328)
- [WARNING] a second admin was not told who sent the invite --> FIXED (6a3904f328): "Invited by", from the signed bytes
- [NIT] nits 1, 3, 4 --> FIXED; 2, 5, 6, 7 --> LEFT with reasons in the plan

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 3 NITs
- [WARNING] "Invited by" printed free text --> FIXED (5ca41f889b): plain address only, else marked unusual
- [WARNING] a refusal with no code read as "did not answer" --> FIXED (5ca41f889b): read by status
- [WARNING] "try again" when the row then left the list --> FIXED (5ca41f889b): the list is read again
- [NIT] all three --> FIXED

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] a refusal of the request itself (401/403 with a code) read as an ended entry --> FIXED (32f8bf5de0)
- [NIT] 1, 2 --> FIXED; 3 --> LEFT (as iteration 3's nit 2)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 2 NITs
- [WARNING] a minute's read could slip another request under the Approve button --> FIXED (35d983549e): order first shown, and a changed request says so
- [NIT] 2 --> FIXED; 1 --> LEFT (slice 3 sends the email)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 3 NITs
- [WARNING] escrowd refusing this admin's own key said "try again" --> FIXED (f07fee9fa7): "ask another admin"
- [WARNING] a lost answer after the computer left the list said nothing useful --> FIXED (f07fee9fa7)
- [NIT] 2 --> FIXED; 1, 3 --> LEFT with reasons in the plan

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 3 NITs
- [WARNING] the lost-answer sentence advised starting again when the approval usually arrived --> FIXED (05706e469f)
- [NIT] 2, 3 --> FIXED; 1 --> LEFT (the row that moves up shows its own key and signs only its own challenge)
