---
pre_challenge: true
method: challenge-loop
branch: groupmsg-10591
diff_hash: 545ec82fea1d033e2e27f7c4543c50719579f0a8870e50cbf0557873406c7b51
validation: passed
subdir_audit: passed
timestamp: 2026-12-09T16:53:11Z
iterations: 15
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 14
**Converged:** Yes (iteration 14 raised no new BLOCKER, WARNING or CONVENTION after deduplication; no ASKED findings)
**Total findings (new, actionable):** 1 BLOCKER, about 50 WARNINGs, 2 CONVENTIONs, plus NITs
**Fixed:** all but the deferrals listed below | **Deferred:** 9 | **Asked (awaiting user):** 0

Validation (validation_log_run_or_skip + audit_subdir_claudemd_changed_paths) ran after every fix commit. Final gate
(6j) on HEAD e135842b14: PASSED, hash dc5761a8225c, 6146 pass, 0 fail, VAL rc=0, AUDIT rc=0. Three validation runs
(2, 10 and an earlier one) were voided because the tree was edited while they ran; each was re-run on the clean commit.

Every fix that changed behaviour has a test, and each such test was shown red with the fix reverted (a control) before
being trusted; the controls are listed per iteration.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 9 WARNINGs, 1 CONVENTION
**Self-generated:** 0 of the above (ITER_COMMITS was empty)
- [BLOCKER] engine/messages.js groupOthers - a typed name in "also to" could close the envelope bracket and forge a marker in every other copy --> FIXED (e1829dfdbe): names checked against the envelope charset; only resolved names reach "also to"
- [WARNING] engine/messages.js - group text stored unmasked --> FIXED (e1829dfdbe)
- [WARNING] engine/messages.js - whole-set checks ran after the row was written --> FIXED (e1829dfdbe)
- [WARNING] install/kosmos - a group could be dropped into the one-agent outbox --> FIXED (e1829dfdbe)
- [WARNING] install/kosmos - --status wording for a group --> FIXED (e1829dfdbe)
- [WARNING] engine/messages.js - copies delivered serially --> FIXED (e1829dfdbe): parallel, one start per tick
- [WARNING] engine/messages.js - case and display-name resolution missing --> FIXED (e1829dfdbe)
- [WARNING] engine/messages.js - case-fold duplicates kept --> FIXED (e1829dfdbe)
- [WARNING] server.js - starting agents not waited for --> FIXED (e1829dfdbe)
- [WARNING] tests thin --> FIXED (e1829dfdbe)
- [CONVENTION] plan scope unclear --> FIXED (e1829dfdbe): slices stated, Addresses not Fixes
- [NIT] install/kosmos - CLI decodes only \" and \n (later widened to \\ in iteration 4)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 6 WARNINGs
**Self-generated:** 2 of the above (comments written in iteration 1)
- [WARNING] install/kosmos - a refusal containing a quote was truncated --> FIXED (ed992c13e8)
- [WARNING] server.js - starting waits ran one by one --> FIXED (ed992c13e8)
- [WARNING] engine/messages.js - the sender's own name kept in the list --> FIXED (ed992c13e8)
- [WARNING] engine/messages.js - a send id reused with other words reused the group --> FIXED (ed992c13e8)
- [WARNING] engine/messages.js - key-order comment and groupOthers comment wrong --> FIXED (ed992c13e8), comments reduced
- [WARNING] row.to keeps unresolved names --> DEFERRED: it records what was asked; slice 2 --corrects re-resolves (plan)
- Validation 1 red on #1397 (group kind unclassified) --> FIXED (web/index.html ROOM_NOT_SPEECH); validation 2 red on the browser-check trailer gate --> FIXED (9667e74800 trailer)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 7 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 (copySendId from iteration 1)
- [WARNING] engine/messages.js copySendId - derived from send id and name only, so a new group folded copies into an older group's --> FIXED (ef3df7f25f): group id in the hash; control red
- [WARNING] engine/groupmsg-10591.test.js - new-words test never checked what the agent received --> FIXED (ef3df7f25f)
- [WARNING] install/kosmos - "some" says resend is safe but the send id was deleted --> FIXED (ef3df7f25f): id kept for some/none/maybe
- [WARNING] install/kosmos - "maybe" told the sender not to resend even to undelivered agents; skipped _keep_piped --> FIXED (ef3df7f25f)
- [WARNING] engine/messages.js - a refused set left no refused event --> FIXED (ef3df7f25f)
- [WARNING] engine/messages.js - a set naming no agent still wrote a row --> FIXED (ef3df7f25f)
- [WARNING] server.js - starting wait ran before cheap checks --> FIXED (ef3df7f25f)
- [CONVENTION] engine/messages.js rowShaped - no rule for kind group --> FIXED (ef3df7f25f), malformed-row test
- [NIT] refusal echoed the typed name uncapped --> FIXED; [NIT] two spellings of a non-agent are two lines --> left; [NIT] wrongWorld send-id file left --> FIXED

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs (2 more were duplicates of recorded calls)
**Self-generated:** 0
- [WARNING] install/kosmos - an escaped backslash before n split a line --> FIXED (7f8a9b8b69): \\ decoded first via a placeholder; control red
- [WARNING] engine/messages.js - two identical concurrent sends could make two groups --> FIXED (7f8a9b8b69, 1c601aad0d): GROUPS_IN_FLIGHT; control with an injected await between lookup and write red without the map, green with it
- [WARNING] "also to" names a refused copy --> DEFERRED: it names who it was sent to; the sender's report says what happened (plan)
- [WARNING] concurrent copies and the pair limit --> DEFERRED: each copy is a different pair, as sendPostAsync (#4765)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 5 NITs
**Self-generated:** 0
- [WARNING] engine/messages.js - a synchronous throw in one copy escaped the group --> FIXED (e479a30f4b): each copy starts inside a promise
- [WARNING] engine/messages.js - recentSameSend, msgKey and keptEarly ignored the group, so a same-words copy folded into another group's --> FIXED (e479a30f4b): group id in the match and key; control red; one-agent control green
- [WARNING] engine/messages.js - repeat matched on resolved names, so a name resolving only on retry made a new group --> FIXED (e479a30f4b): match on names as typed (row.asked); control red
- [WARNING] key order the CLI parses was untied to the engine --> FIXED (e479a30f4b): engine test serializes the real answer through the CLI's patterns
- [NIT] resolved sessionName not charset-checked --> FIXED; [NIT] --status for the group id --> CLI says --status takes each agent's id; others left

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 NIT
**Self-generated:** 1 (in-flight key from iteration 4)
- [WARNING] engine/messages.js - in-flight key ignored words and names --> FIXED (ae415ec1b3); control red
- [WARNING] install/kosmos - "board may be older" printed after any refusal (a token one) --> FIXED (ae415ec1b3): only after the no-such-agent wording; control red
- [NIT] JSDoc above the wrong declaration --> FIXED

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 3 WARNINGs, 4 NITs
**Self-generated:** 1 (send-id keep from iteration 3)
- [WARNING] install/kosmos + engine - a kept group send id was reused for 24 hours, folding a later identical message into the old group --> FIXED (d57422d392): 30-minute board window (CLI keeps 30, later 25); control red
- [WARNING] engine/messages.js - a broken copy's line carried raw exception text --> FIXED (d57422d392): fixed sentence, error to the board log
- [WARNING] engine/messages.js - a display name with an apostrophe refused the whole set --> FIXED (d57422d392): only resolved names must keep the envelope charset; a typed non-agent gets its own line and never reaches an envelope; controls red
- [NIT] "brackets" vs parentheses, crypto hoist, if-form, control test changed two variables --> FIXED

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 2 NITs (1 WARNING read-checked and not an issue)
**Self-generated:** 1 (JSDoc ordering from iteration 6)
- [WARNING] engine/messages.js - JSDoc still above the Map --> FIXED (62860be4de)
- [WARNING] server.js - starting wait gated on the envelope charset, skipping it for punctuated display names --> FIXED (62860be4de)
- [WARNING] readers assuming string `to` --> DEFERRED after reading: room posts already store an array `to`; the one string reader checks typeof
- [NIT] comma-split comment --> FIXED

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 3 NITs
**Self-generated:** 0
- [WARNING] install/kosmos - a group with no send id was retried after a timeout, delivering twice --> FIXED (78a7e98129): not retried, reported as a maybe (not tested: needs a board hanging past 15 s)
- [WARNING] install/kosmos - the generic "error" match ran before the group answer, so an agent named error read as a refusal --> FIXED (78a7e98129); control red
- [WARNING] engine/messages.js - a reused group's "also to" came from the new resolution, not its own names --> FIXED (78a7e98129)
- [WARNING] server.js - --in-reply-to refusal not logged --> FIXED (78a7e98129)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 NIT (others duplicates)
**Self-generated:** 0
- [WARNING] engine/messages.js list(agent) - the group row appeared on agent pages beside the copies --> FIXED (038ca4d880); control red
- [NIT] duplicated comment --> FIXED; asked-less rows comment --> FIXED

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 5 NITs
**Self-generated:** 0
- [WARNING] engine/messages.js - thousands of names were each resolved before the size check, and all logged --> FIXED (40480b766d): refused over 2 x GROUP_MAX before lookup, logged names capped; control red
- [WARNING] server.js - route group branch untested (raised in 3 iterations) --> FIXED (14e96c461b): server.groupmsg-10591.test.js drives the real route (raw answer via CLI patterns, --in-reply-to refusal and event, starting wait with a control); control red
- [NIT] reply flag not in the keys --> FIXED, control red; [NIT] CLI window equal to the board's --> FIXED (25 vs 30); [NIT] newest-first --> FIXED

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs (others duplicates)
**Self-generated:** 1 (doc comment from iteration 3)
- [WARNING] engine/messages.js - doc comment overstated which checks precede the row --> FIXED (421d97ccf7)
- [WARNING] engine/messages.js - GROUPS_IN_FLIGHT had no age bound --> FIXED (421d97ccf7): SEND_DEDUP_WINDOW_MS, as inFlightTwin (not tested: needs a copy that never settles)
- [WARNING] install/kosmos - an unreadable report printed nothing --> FIXED (421d97ccf7); control red

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 6 NITs
**Self-generated:** 0
- [WARNING] engine/messages.js - the repeat search walked the whole log on every first send --> FIXED (a04024a086): newest first, stops at the window
- [NIT] held duplicate said "had arrived" --> FIXED, tested; [NIT] route refused-name shape --> FIXED (groupNamesForLog); [NIT] trailing comma (leo,) went as a one-name list --> FIXED, control red; [NIT] empty names in the in-flight key --> FIXED; [NIT] maybe vs timeout wording --> DEFERRED (plan: maybe is deliberately more cautious)

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
**Duplicates of prior findings:** 2 WARNINGs (group id and --status: resolved in iteration 5 by the CLI's per-agent --status line, slice 2 adds group --status; usage text: slice 3 per plan)
**Converged** - no new actionable findings.

#### Iteration 15 (after CI: windows shard 1 failed the file whose every test skips; e12489e135 lists cli.groupmsg-10591.test.js in ALL_SKIP_OK)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs after dedup, 2 NITs
**Self-generated:** 0
- [WARNING] install/kosmos --in-reply-to rebuild uses the raw comma string --> DEFERRED: the list-with---in-reply-to refusal runs first and its CLI test fails if that guard goes, so the rebuild never sees a list
- [WARNING] engine/messages.js group row written before copies --> DEFERRED: the plan's record-what-was-asked call; slice 2a --status reads the copies' states, not row.to
- [WARNING] server.js group refusal logged only with an agent token --> DEFERRED: an unattributed sender has no name to log the refusal under
- [WARNING] install/kosmos sed parse of the group answer --> DEFERRED: names are JSON-escaped, so no line can forge the outcome key; effect bounded to the sender's own exit code (same class as ledger #6)
- [CONVENTION] usage text --> duplicate of #9; [CONVENTION] proof file in diff --> by design
- [NIT] fromPane unused in groupSend; [NIT] rowShaped does not check asked
Validation 15 on e12489e135: 6517 pass, 0 fail.
**Converged** - no new actionable findings.

### Final Ledger (deferrals and open items)

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 2 | WARNING | engine/messages.js groupSend | BRANCH | row.to keeps names as typed | DEFERRED | Records what was asked; slice 2 --corrects re-resolves |
| 2 | 4 | WARNING | engine/messages.js groupOthers | BRANCH | "also to" names a refused copy | DEFERRED | Names who it was sent to; sender's report has the outcome |
| 3 | 4 | WARNING | engine/messages.js groupSend | BRANCH | concurrent copies and pair limit | DEFERRED | Each copy is a different pair (#4765 shape) |
| 4 | 8 | WARNING | engine readers | BRANCH | readers assuming string to | DEFERRED | Read: posts already use array to; string reader checks typeof |
| 5 | 13 | NIT | install/kosmos maybe | BRANCH | maybe vs timeout wording | DEFERRED | A copy may sit typed in an input box |
| 6 | 1 | NIT | install/kosmos | BRANCH | JSON escapes beyond \\ \" \n print raw | DEFERRED | Garbles only the sender's own terminal |
| 7 | 3 | NIT | engine/messages.js | BRANCH | two spellings of a non-agent are two lines | DEFERRED | Harmless; no copy goes to either |
| 8 | 5 | NIT | engine/messages.js | BRANCH | setup-guide mask logs per copy | DEFERRED | Idempotent masking, log noise only |
| 9 | 14 | WARNING | install/kosmos help | BRANCH | usage text silent on the comma list | DEFERRED | Slice 3 (help text, Windows CLI, agent instructions); PR says Addresses |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- Untested by design: the no-send-id timeout retry path (needs a board hanging past 15 s) and the in-flight age bound (needs a copy that never settles). Both recorded in the plan.
- Envelope documentation for "also to" in the agent instructions is slice 3.

### Strengths (across all iterations)
- Fails closed on an older board: the list arrives as one string and is refused as no such agent; nothing is half-delivered.
- Only resolved session names inside the envelope charset are written into another copy's "also to"; forgery attempts are tested with controls.
- Copies are ordinary message rows tagged with the group id, so the hourly limit, held queue, masking and status work unchanged.
- Repeat safety at three levels (derived per-copy send ids, group id in the fold match and key, the in-flight map), each with a control.
- Coverage at engine, route and CLI, with the CLI parsing pinned against the route's real serialized answer.
