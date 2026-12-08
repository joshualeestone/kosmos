---
pre_challenge: true
method: challenge-loop
branch: chatfiles-8046
diff_hash: 34eca152e8daa88cefe946af111b6c6dc36c4c80fb8408f0a37e89d8bff47b76
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T03:31:07Z
iterations: 28
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 28
**Converged:** Yes (round 28, on the rebased head: no new BLOCKER, WARNING or CONVENTION; round 27 had also converged before the rebase)
**Total findings:** recorded per round below; rounds 1 to 20 are summarised from their fix commits (the detailed ledger for those rounds was held in the session, and the commit subject is the durable record of what each round fixed).
**Fixed:** every BLOCKER and WARNING raised | **Deferred:** see Final Ledger | **Asked (awaiting user):** 0

Reviewers alternated opus and sonnet throughout (kosmos#2032). Every fix round was followed by the Android unit tests through `tools/queued-heavy.sh` and a control that breaks the code (45 breakages at the end) and must turn the tests red, then puts every file back.

Final gate at 0eb4ed69a0 (the reviewed head, after the rebase onto android-shell-8046 at 382b6ac892): Android unit tests 832, 0 failures; control applied 45, compiled, red, restored; validation helper PASSED (hash 34eca152e8da); subdir audit passed. Earlier gate, before the rebase, at c3ae8f9ef8: unit tests 798, 0 failures; full run-tests 33318 tests, 0 fail, exit 0. The full run-tests at the pushed head is recorded on the pull request.

### Per-Iteration Breakdown

#### Rounds 1 to 16
**Reviewer model:** alternating opus / sonnet
Each round's real findings were fixed in the commit named for it (on the pre-rebase history, folded into the single E1 commit before the rebase onto android-shell-8046):
- [WARNING] round 1: the app a file goes to was the sender's type; now the saved name's extension. No app packages handed over; no crash on a hand-over error --> FIXED
- [WARNING] round 2: a file never handed over was kept; a closed chat did not end its read --> FIXED
- [WARNING] round 3: a fetch outlived its chat; a failed fetch cleared the last file --> FIXED
- [WARNING] round 4: a download wrote in place, so a failed one damaged a kept file; staged now --> FIXED
- [WARNING] round 5: kept extension case broke the FileProvider type on Android 7 to 9; a sweep removed another chat's download --> FIXED
- [WARNING] round 6: the earlier copy was deleted before the new one was in place --> FIXED
- [BLOCKER] round 7: certificates and Wi-Fi setups could reach the installer --> FIXED; the file store got tests
- [WARNING] round 8: a moved-aside copy could be swept by another chat; deletes ran on the main thread --> FIXED
- [WARNING] round 9: the sign-in clear was not the tested path; leftovers sat where no sweep looked --> FIXED
- [WARNING] round 10: a failure could leave a card on Opening, blocking every other card --> FIXED
- [WARNING] round 11: the phone's own type was not checked for installers; octet-stream counted as known --> FIXED
- [WARNING] round 12: the answer checks and the capped copy had no tests; the card lost its tap role --> FIXED
- [BLOCKER] round 13: the account was checked only after the file was placed --> FIXED
- [WARNING] round 14: any 2xx counted as the file; negative sizes read as sizes --> FIXED
- [CONVENTION] round 15: comments still carried round numbers --> FIXED
- [WARNING] round 16: a long name lost its added extension; a compressed answer defeated the cap --> FIXED (identity encoding; 200-byte room); the test's expected length corrected to 200
- [WARNING] round 16 (W1): a second chat's open clears the first chat's kept file --> DEFERRED: accepted cost, written in the plan

#### Round 17
**Reviewer model:** sonnet
- [WARNING] the network half was reasoned, not measured --> FIXED: ChatFileFetchTest against a real local server (ServerSocket, since the JDK server is not on an Android test's classpath)

#### Round 18
**Reviewer model:** opus
- [WARNING] other kept files were cleared before the hand-over succeeded --> FIXED: forgetKeptBut after a hand-over only
- [WARNING] a failed hand-over left no retry --> FIXED
- [CONVENTION] camelCase const val --> DEFERRED: the local majority style (169 against 55)

#### Round 19
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 CONVENTIONs
- [CONVENTION] two KDocs on hand() disagreed; place() did not say what it protects --> FIXED

#### Round 20
**Reviewer model:** opus
- [WARNING] ChatFileOpener's threading was undocumented --> FIXED: main-thread only, said in its KDoc

#### Round 21
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] ChatFileOpener.kt open(): no test of what a tap does --> FIXED (e6db657583): ChatFileOpen.run with injected parts; ChatFileOpenTest per branch
- [WARNING] ChatFileOpener.kt discard: a failed rename left the folder under its kept name --> FIXED (e6db657583): deleted in place
- [NIT] the plan overstated "never by the sender's type" --> FIXED

#### Round 22
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] ChatFiles.kt answerIsTheFile: a non-HTML page from a gate or proxy could be saved as the file --> FIXED (bb51b30744): Content-Disposition attachment required (the server route has sent it since kosmos#389; checked in server.js)
- [WARNING] ChatFileOpener.kt: no check that the Mac is https --> answered then by the plan; enforced in code at round 24
- [NIT] ChatHost.kt: opener keyed on the poller only --> FIXED: keyed on the Mac too

#### Round 23
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
- [NIT] stale KDocs on onComputerLine and opensHere --> FIXED (f33391397b)
- [NIT] a failed re-fetch's hand-over removes the copy opened earlier --> FIXED: named in Accepted costs
- [NIT] no Copy on a file row's words --> FIXED: named as a follow-up in the plan
- [NIT] cardBadge from the raw name --> left
Converged on this round; the branch was then rebased onto android-shell-8046 (header #10362, haptics #10369; two conflicts, both sides kept), so the loop continued on the rebased code.

#### Round 24
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] ChatFiles.kt attachmentRequest: the https rule was only the platform's --> FIXED (52163ccaed): no request to a non-https Mac, tested; the breakage checked on its own

#### Round 25
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] ChatFileOpener.kt hand(): the FileProvider hand-over had no test --> FIXED (f33d2ccccb, 68fb3f7999): ChatFileHandOverTest on Robolectric with the real manifest (URI path, read-only grant, type, no-app line, unshared file); one test, because FileProvider caches its paths per process while Robolectric gives each test its own data folder

#### Round 26
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [WARNING] ChatFileOpener.kt / ChatHost.kt: a file arriving after the person left the app was "handed over" into Android's silent background-start block --> FIXED (c3ae8f9ef8): not foreground means not handed over, removed, a try again offered; tested

#### Round 27
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Converged** - no new actionable findings.

#### Round 28 (after the rebase onto android-shell-8046 at 382b6ac892, search #10392)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
The rebase had one conflict (ChatScreen `Conversation`'s call and parameters: search's `loaded` and this branch's `files`, both kept). Since round 27 the branch also gained the debug-only device-check fixture (ChatFixtureActivity, `fetchInstead` on ChatFileOpener) and `Chat.replyGist` naming a file-only message's first file. The reviewer read the whole branch with those three named as newest.
- [NIT] ChatLogic.kt replyGist: the first file's name is not capped like text (iPhone parity; the head is two lines at most) --> left
- [NIT] ChatFileOpener.kt fetchInstead is public surface though only the debug fixture sets it --> left (null by default, ChatHost never passes it)
- [NIT] ChatFixtureActivity.kt: its scope is never cancelled; stillCurrent is always true --> left (debug fixture, said in its KDoc)
- [NIT] ChatFixtureActivity.kt fixturePdf: offsets checked by hand, consistent --> no change
**Converged** - no new actionable findings.

### Final Ledger (deferred items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 16 | WARNING | ChatFileOpener.kt | BRANCH | another chat's open clears the kept file | DEFERRED | accepted cost, in the plan |
| 2 | 18 | CONVENTION | ChatFiles.kt | BRANCH | camelCase const val | DEFERRED | local majority style |

### Outstanding questions (ASKED, still unresolved when the run ended)
None.

### NITs (non-blocking, across all iterations)
- [NIT] ChatLogic.kt replyGist: a first file name is not capped like text (round 28)
- [NIT] ChatFileOpener.kt: fetchInstead is public surface, set only by the debug fixture (round 28)
- [NIT] ChatFixtureActivity.kt: scope never cancelled; stillCurrent always true (round 28)
- [NIT] ChatFileCards.kt: the card shows the raw name, so a bidi override can disguise the label (what opens is still decided by the saved, cleaned name) (round 27)
- [NIT] ChatFileOpener.kt fetch: a refused request or answer logs nothing, which would help the device check (round 27)
- [NIT] ChatFileOpener.kt hand: the viewer opens as its own task from the application context (round 27)
- [NIT] ChatFileFetchTest / ChatFileOpenTest: the cancel tests also catch a timeout (round 27)
- [NIT] MainActivity.kt: forgetAll lists and renames on the main thread at sign-in (rounds 26, 27)
- [NIT] ChatFiles.kt savedName lowercases text after the last dot that is not an extension (round 25)
- [NIT] ChatFiles.kt: fileAnswerAccepted's web-document branch is iPhone parity only, unreachable here (rounds 24, 25)
- [NIT] a non-https Mac's card says "try again" rather than the computer line (round 26)
- [NIT] cardBadge reads the raw name (round 23)

### Strengths (across all iterations)
- Row paths pinned to `/api/attachment/<24 hex>` on the chat's own Mac over https; redirects off; only a 200 download is the file; the cap on declared length and while reading.
- What reaches another app is decided by the saved name's extension; web, markup, installers, certificates, unknown types and oversized files never do.
- Staged downloads, the earlier copy kept until the new one is in place, the account checked before placing, a closed chat ending its read at once.
- Decisions pulled into JVM-testable units, with a real local server, a branch-by-branch tap test and a Robolectric hand-over test on the real manifest.
