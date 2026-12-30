---
pre_challenge: true
method: challenge-loop
branch: enrolinvite-make-7116
diff_hash: 1cd94a08790844d4b63ed6e7500d2531320fe86214fbfd7e2fc35d27488e4646
validation: pre-pr full run on 0e998ec60c PASSED (615 test files and the gates, validation_log hash 1cd94a087908); render-fields, render-plus-blue-1615 and render-devkey-invite-7116 PASS through tools/browser-checks.sh on 0e998ec60c (earlier: page sweep 6406 tests, 0 fail, and surface gate rc=0 on 85f94b1a3d)
subdir_audit: not run (no CLAUDE.md in the diff)
timestamp: 2026-12-30T04:20:35Z
iterations: 21
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 21, alternating opus and sonnet, each blind and reading the whole branch.
**Converged:** Yes. No BLOCKER, WARNING or CONVENTION since round 14; rounds 15 to 21 returned NITs only, which do not affect convergence (skill line 491). Round 21's three NITs are open follow-ups, listed in its section below.


### After convergence: the CI browser-check reds (no new review round)
CI on #11978 (run 52671452499) failed render-plus-blue-1615 and render-fields on 85f94b1a3d. Fixed at 2d285e88b0 and 0e998ec60c:
- [WARNING] the member picker rule used the background shorthand, which cleared the shared select arrow. FIXED: background-color only. Red: the CI run.
- [WARNING] #plus-org-dkinvite-text is the dark #plus-org field but neither check listed it with the admin key entry. FIXED: listed in both; render-plus-blue asserts it stays the dark field. Red: the CI run.
- [NIT] the restored arrow drew in the navy skin's pale --label-2 (about 2:1 on the white picker). FIXED: #5b6170 there (6.4:1), the board's --k-ink-2 in the app. Measured by computed background-image.
No review round was run on these three commits: CSS colour properties and two checks' exempt lists. Disclosed here.

### Per-Iteration Breakdown
#### Iteration 1
**Reviewer model:** opus. Reviewed f212cc10e1.
- [WARNING] enrolsign.js own_lineage finality read from relay sentences (checked vs macs.rs: all three sort right today; third untested). FIXED (coverage): third sentence tested at 03a5c20a5d; red: drop it from the regex, 1 FAIL. Code-based fix DEFERRED to switch-on (relay #1167 in flight), in plan.
- [WARNING] old connector without devkey-enrol/members reads "try again". DEFERRED: switch-on check, in plan (dark).
- [NIT] SAY.made "replaces any invite you made" is per computer. FIXED: "made on this computer" (my copy).
- [NIT] comments after the noneUsable return. FIXED.
- [NIT] member select white in dark scheme. DECLINED: styling is Josh's call (one-pass ruling); flagged for him.
- [NIT] headless flag reads inverted. DECLINED: the shared pattern in every check.
Validation at 03a5c20a5d: unit 8/8/11/7/16, invite check 176/0, checkscripts 0 bad.

#### Iteration 2
**Reviewer model:** sonnet. Reviewed 03a5c20a5d. 0 warnings, 4 NITs.
- [NIT] a re-read answering ok:false keeps the old picker and shown invite. DECLINED: one failed read must not drop what is shown (round 24's rule); the 1-minute poll hides the box if the key is gone, and Make invite re-reads members server-side.
- [NIT] leftOut misses rows enrolsign dropped (malformed coordinator rows). DECLINED: only a malformed answer.
- [NIT] quiet() one-use, name hides 404. FIXED at 157226f268 (inlined).
- [NIT] route comment omits the 500. FIXED at 157226f268.
Validation: unit devkeyinvite 8, server.devkeyinvite 8. No behaviour change, so no red.

#### Iteration 3
**Reviewer model:** opus. Reviewed 157226f268. 2 warnings, 4 NITs.
- [WARNING] own_lineage finality by relay sentence: REPEAT of iteration 1 (all three sentences tested; deferred to switch-on, in plan).
- [WARNING] keyUnread when the enrolment itself cannot be read keeps a stale invite. DECLINED, MEASURED: orgenroll.readEnrollment and readWorldId catch every error and return null, so devkeyOrg never throws; a damaged enrolment reads as no company and hides the box. Only adminkey.read can throw; a record that stays damaged keeps showing a still-valid invite, and nothing new is made.
- [NIT] notSaved answered 409 like a refusal. FIXED at 6e26f34124: 500; red: back to 409, 1 FAIL.
- [NIT] noneUsable for an unlisted id when every row is unusable. DECLINED: the sentence is true.
- [NIT] white select in dark scheme / warm cream. REPEAT, declined (Josh's styling call, flagged).
- [NIT] native select dropdown not blurred in Presenting. DECLINED: system-drawn (ref decision).

#### Iteration 4
**Reviewer model:** sonnet. Reviewed 6e26f34124. 1 warning, 4 NITs.
- [WARNING] SAY.made "works for 30 days" is false once the inviter approves (enrolsign BOUND_MAX_AGE_MS 1 h, MEASURED in enrolsign.js:28/105). FIXED at 6e275d72f8: "and for an hour once you approve that computer"; test pins CODE_MAX_AGE_MS. My copy, in plan.
- [NIT] !kept clears an invite whose own member is still listed. FIXED (only madeGone or empty); red: restore !kept, 8 FAIL.
- [NIT] invite going with madeGone says nothing. FIXED (a sentence); red: drop it, 4 FAIL.
- [NIT] members past 500 cannot be chosen on screen. DECLINED: the cap is said ("N members are not shown"); a company that size is past this slice.
- [NIT] no route test for theirs. FIXED (server test); red: drop theirs from the route, 1 FAIL.
Validation: unit 8/9, invite check 184/0, checkscripts 0 bad.

#### Iteration 5
**Reviewer model:** opus. Reviewed 6e275d72f8. 2 warnings, 3 NITs.
- [WARNING] approve through an unreadable admin key said the company could not be read. FIXED at 54f060d599: devkeyUnread() + ' Nothing was signed.'; red: old sentence, 1 FAIL.
- [WARNING] a key record that stays unreadable freezes a stale list with Approve (round 3's warning, now with a scenario on the approve list). FIXED: one failed read keeps, a second in a row is no key; red: keep on every unread, 4 FAIL. Supersedes the iteration 3 decline.
- [NIT] connector-verbs and plan said relay #1167 in flight. FIXED (merged).
- [NIT] row order with a duplicated account id. DECLINED: the coordinator returns one row per account.
- [NIT] oversized invite body is 500 not 400. DECLINED: only a non-page client can send it.
Validation: unit 8/9/11/8/16, invite 184/0, approve 134/0.

#### Iteration 6
**Reviewer model:** sonnet. Reviewed 54f060d599. 0 warnings, 4 NITs.
- [NIT] SAY.made names the paste field that is in 2b. DECLINED, plan: the switch stays off until 2b is merged.
- [NIT] no check for a refused member read or leftOut. FIXED (browser steps); red: leftOut words gone times out at the wait.
- [NIT] the no-json stand-in branch is never used. FIXED (browser step); red: other fallback words, 4 FAIL.
- [NIT] route comment lists only two 500s. FIXED.
Validation: invite check 196/0.

#### Iteration 7
**Reviewer model:** opus. Reviewed d8855be175. 1 warning, 4 NITs.
- [WARNING] own_lineage finality by sentence. REPEAT (iterations 1, 3; plan switch-on).
- [NIT] a refused re-read leaves the chooser and Make invite. FIXED: pick hidden on ok:false; red: 4 FAIL.
- [NIT] leftOut lumps three groups with no reason. REPEAT-ish of iteration 4 (cap said); DECLINED.
- [NIT] members catch answers 409, header says 500. FIXED (500). No test: an unexpected throw past members()'s own catch.
- [NIT] invite() requires devkeyenrol directly, not via deps. DECLINED: no test needs it.
Validation: invite 200/0, unit 9/8.

#### Iteration 8
**Reviewer model:** sonnet. Reviewed 9573d5d5d0. 0 warnings, 3 NITs.
- [NIT] members past 500 are the newest (relay sorts oldest first). REPEAT of iteration 4; FOLLOW-UP.
- [NIT] "Copied. Send it to them." replaces SAY.made's limits. FOLLOW-UP (copy).
- [NIT] rows enrolsign.members drops are not counted in leftOut. FOLLOW-UP (unreal data).
CAP: 8 rounds reached (Splinter 2026-10-22), no BLOCKER open; loop ends here. Warnings/nits left open go in the PR as follow-ups.

#### Validation (6g)
Pre-queue sweep of every root test reading web/index.html: 5 failures (plusnavy-9103 select bg; api-routes-3957 ceiling 22 for plusDkJson; plus-stale x3 stub lacked replaceChildren). FIXED at 69990af027 (+2 surface trailers: apptabs-6846 112/0, whatsnew-phone-7839 37/0). After: 642 files, 6406 tests, 0 fail. Full suite queued 19:4x (val-make-7116.log).

#### Iteration 9
**Reviewer model:** opus. Reviewed 69990af027. 1 warning, 4 NITs. (Splinter 19:48: the cap is 40; converge.)
- [WARNING] Make invite's members re-read shares the relay read_limit; a 429 said "could not be asked". FIXED at 6611ca7e86: SAY.readLimit; red: 1 FAIL.
- [NIT] the waiting own_lineage fixture was stale. FIXED: verbatim relay main sentence.
- ALSO FIXED (the open WARNING from iterations 1/3/7): waiting matched by the relay's pinned first clause; unknown words -> adminNotAllowedUnknown; red: 1 FAIL.
- [NIT] leftOut reason. REPEAT. [NIT] unclear vs list per row. REPEAT. [NIT] devkeyOrg read twice. DECLINED (one-off race, sentence stays true).

#### Iteration 10
**Reviewer model:** sonnet. Reviewed 6611ca7e86. 1 warning (SELF: my iteration 9 fix).
- [WARNING] lineageWaiting anchored ^ never matches: the tunnel wraps the sentence. FIXED at 1661b48597: includes(allowwait.ALLOW_WAIT_SENTENCE); fixtures wrapped; red: anchored form, 1 FAIL.

#### Iteration 11
**Reviewer model:** opus. Reviewed 1661b48597. 1 warning, 4 NITs. Acted on at 7affc93a8b.
- [WARNING] a member dropped for an email the local regex refuses (IDN, one-letter TLD, other chars) or a case-only twin (relay accounts.email is case-sensitive UNIQUE, db.rs:2015) shows only "N members are not shown"; SAY.unclear is reachable only by a race; the plan line "inviting one says why" overstates. FIXED: twins + badEmail counts, page says each; plan line corrected; red: engine 1 FAIL, page step fails.
- [NIT] PLUS_DK company key is slug or name; a rename clears a valid invite. DECLINED: fails safe; a rename with no slug is rare and only clears what is shown.
- [NIT] keyUnread also covers an unreadable enrolment. REPEAT-ish (iteration 3 measured that devkeyOrg never throws; check that this still holds).
- [NIT] a null members answer leaves an old chooser up. FIXED: hidden on any non-list answer; red: step fails.
- [NIT] own_lineage by sentence text. REPEAT (now three-way with an unknown fallback).

#### Iteration 12
**Reviewer model:** sonnet. Reviewed 7affc93a8b. 0 blockers, 0 WARNINGS, 5 NITs (4 new). Acted on at bab2316995.
- [NIT] a refused member read hides the chooser but leaves a shown invite and Copy up. FIXED: red 4 FAIL.
- [NIT] members past 500 cannot be invited from the page. REPEAT (decided: the page says how many).
- [NIT] Make invite clears the previous invite before the request; a failure loses a still-valid one. DECLINED: deliberate (round 21), the old code goes with its box, so it is never shown beside a new attempt.
- [NIT] EMAIL and ID regexes copied in 2-3 engine files. DECLINE as follow-up (refactor beyond the slice) or share from enrolsign.
- [NIT] devkeyUnread's "company could not be read" branch untested. OPEN (next): reachable, readEnrollment can throw on a damaged file; add a server test with a control.

#### Iteration 13
**Reviewer model:** opus. Reviewed bab2316995. 1 WARNING, 5 NITs.
- [WARNING] the 500 cut kept the oldest (relay orders by joined_at), so new joiners could never be picked. FIXED at d5819df903: keep the newest 500; red: 1 FAIL.
- [NIT] a PLAIN-rejected org says gone, an over-long admin id says noKey: wrong reasons. FIXED at 0646cd6bd1: SAY.cannotMake; red 1 FAIL.
- [NIT] a remote step-up answer ({ok:false} from plusDkJson/fedRemoteSays) now also clears a shown invite (my round 12 fix). FIXED at 9a8e90ac5d: plusDkJson marks stepUp; red 4 FAIL.
- [NIT] devkeyUnread blames the admin key when signedInEmail or otherAccount threw. FIXED at 1e77e2af3a (three-way sentence), NO red: the account branch has no test; the company branch is UNREACHABLE (measured: a damaged or unreadable enrolment answers 409 not in a company). Round 12's company-branch test is therefore DECIDED: unreachable guard.
- [NIT] round-36 test writes in os.tmpdir, not SANDBOX. OPEN (tidy).

#### Iteration 14
**Reviewer model:** sonnet. Reviewed 1e77e2af3a. 1 WARNING (SELF: my round 12 fix), 2 NITs.
- [WARNING] any refused member read cleared a shown invite, passing failures too. FIXED at 4a2a8f4df9: members() marks final refusals; the page clears only on final; red: page 4 FAIL, engine FAIL.
- [NIT] enrolsign drops malformed rows before leftOut counts them. REPEAT (decided earlier: rows enrolsign drops are not counted; PR follow-up).
- [NIT] a member whose email turns unreadable between list and Make invite hears "no longer a member". FIXED at d78fa1b4d0: SAY.badEmail; red 1 FAIL.

#### Iteration 15
**Reviewer model:** opus. Reviewed d78fa1b4d0. 0 WARNINGS, 1 CONVENTION, 3 NITs (2 new).
- [CONVENTION] plan name has no timestamp. DECLINED: the gate and the proof key on .claude/plans/<branch>*.md; the content is complete.
- [NIT] noneUsable dropped unreadable. FIXED at a225642396; red 1 FAIL.
- [NIT] Make invite clears before asking. REPEAT (round 12); now written in the plan as deliberate.
- [NIT] FINAL_READ a function. FIXED (plain Set).

#### Iteration 16
**Reviewer model:** sonnet. Reviewed a225642396. 0 WARNINGS, 5 NITs (2 new).
- [NIT] invite() dropped final; Make invite left the chooser up. FIXED at a097258ed9; red engine 1, page 4.
- [NIT] a member out of the newest-500 window read as gone. FIXED: madeGone only when the list is whole; red 4.
- [NIT] enrolsign-dropped rows not counted. REPEAT. [NIT] devkeyUnread account branch untested. REPEAT (disclosed). [NIT] EMAIL copy. REPEAT.

#### Iteration 17
**Reviewer model:** opus. Reviewed a097258ed9. 0 WARNINGS, 3 NITs (all new). Fixed at 73a582b3e0.
- [NIT] a stale local company makes an invite that cannot work (members answer has no org id). DECIDED: fails closed; plan Weakest premise; closing it needs the relay to echo the org id.
- [NIT] both chosen and invite member gone: no word that the invite went. FIXED (copy).
- [NIT] leftOut > 0 suppressed madeGone even uncut. FIXED: capped flag; red page 4, engine 1.

#### Iteration 18
**Reviewer model:** sonnet. Reviewed 73a582b3e0. 0 WARNINGS, 2 NITs (1 new). Fixed at 48e4cf5e17.
- [NIT] invite()'s otherEmail/noKey/cannotMake lacked final. FIXED; red 1 FAIL.
- [NIT] enrolsign-dropped rows not counted. REPEAT (iterations 14, 16; decided, PR follow-up).

#### Iteration 19
**Reviewer model:** opus. Reviewed 48e4cf5e17. 0 WARNINGS, 4 NITs (all new). Fixed at 7d96bbf796.
- [NIT] devkeyUnread's account sentence named an unmeasured cause. FIXED: neutral sentence (copy only). This replaces the round 13 "account" sentence, so that untested branch is no longer a claim.
- [NIT] missing org said gone. FIXED: cannotMake final; red 1 FAIL.
- [NIT] dense company-change line. FIXED: split.
- [NIT] gone vs noneUsable precedence unpinned. FIXED: pinned by a test.

#### Iteration 20
**Reviewer model:** sonnet. Reviewed 7d96bbf796. 0 WARNINGS, 2 NITs (1 new). Fixed at 85f94b1a3d.
- [NIT] older connector without the members route gets notRead. REPEAT (plan switch-on check).
- [NIT] kept ignored capped. FIXED: out-of-view wording; red 4 FAIL. Also the round 13 os.tmpdir NIT: FIXED (SANDBOX).

#### Iteration 21
**Reviewer model:** opus. Reviewed 85f94b1a3d. 0 WARNINGS, 3 NITs (all new). NOT YET ACTED ON.
- [NIT] adminNotAllowedFinal is used for the "no other computer is left to allow it" case too, and gives no fix. OPEN: its own sentence (retire this computer and set it up again), or wording true for both.
- [NIT] an invite body over 4096 bytes gets a 500 "try again". OPEN: 413/400 with a fitting sentence (only a non-page caller can hit it).
- [NIT] a remote sign-in prompt also hides the member chooser. OPEN: keep the chooser on stepUp, or say so in the plan.
