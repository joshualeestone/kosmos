---
pre_challenge: true
method: challenge-loop
branch: autorestart-11999
diff_hash: 2461324bdaa0b53d51d4a5a7c1764e83a7886e5dfb3a15692de072a0a080852a
validation: passed
subdir_audit: passed
timestamp: 2026-12-30T18:51:21Z
iterations: 19
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 19
**Converged:** Yes. Iteration 19 raised no BLOCKER, WARNING or CONVENTION (3 NITs). The 8-round cap that stopped this loop at iteration 8 was withdrawn by Splinter for every card at 12:02 on 2026-12-30; the loop then ran on under the skill's own rule.
**Total findings:** 94 (3 BLOCKERs, 31 WARNINGs, 1 CONVENTION, 59 NITs), counted from the per-iteration lists below
**Fixed:** 85 | **Deferred or declined:** 9 (kosmos#12005, the plan's Known limits, or declined with reasons below) | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [BLOCKER] engine/autorestart.js - a restart could drop words unsent in the box --> FIXED (93d4a96b11: judge waits on card.unsentInput, passOnce reads the live box)
- [WARNING] engine/autohandoff-sweep.js - restartsAgent promised a restart to a card the idle test can never pass --> FIXED (93d4a96b11: isNamedOurs and swarm checks)
- [WARNING] engine/autorestart.js - no session-start check, so a session restarted another way could be restarted for the old handoff --> FIXED (93d4a96b11)
- [WARNING] engine/autorestart.js - PARTIAL was retried as a refusal --> FIXED (93d4a96b11: maybe-restarted, never retried on that ask)
- [WARNING] engine/autorestart.js - heldByMove not read again after the fresh read --> FIXED (93d4a96b11)
- [NIT] restartedNote wording --> FIXED (93d4a96b11)
- [NIT] pickup tell doubled the DM note --> FIXED (93d4a96b11)
- [NIT] a test name said minutes for passes --> FIXED (da04062559)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the room note wording from iteration 1)
- [WARNING] engine/autohandoff-sweep.js:124 - a restart promised to an agent with no launch job (restart refuses it) --> FIXED (003b0cb318: create.hasJob in restartsAgent; cannotStart gives up at once)
- [WARNING] engine/autorestart.js:59 - a card missing from a partial roster read dropped the wait --> FIXED (003b0cb318)
- [WARNING] web/index.html:21453 - the Auto-save setting did not say it restarts --> FIXED (003b0cb318, page and iPhone; browser check b566684336)
- [WARNING] server.js - PARTIAL told only the agent --> FIXED (003b0cb318: maybeRestartedNote to the person)
- [WARNING] engine/autohandoff-sweep.js:142 - the restart room note dropped the manual way --> FIXED (003b0cb318: kept as a second sentence)
- [NIT] server.js - an await between the last checks and the restart --> FIXED (003b0cb318: autorestartRestart takes the pass's start)
- [NIT] server.js - steady passes counted calls, not minutes --> FIXED (003b0cb318: MIN_GAP_MS)
- [NIT] tests - the default restart closure was never run --> FIXED (003b0cb318)
- [NIT] plan file wording and file list --> FIXED (003b0cb318)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 1 CONVENTION, 3 NITs
**Self-generated:** 1 of the above (the autohandoffTick doc comment displaced by this branch's insert)
- [WARNING] engine/autorestart.js / server.js - "3 tries per climb" held only per band; a later band re-asked and re-promised --> FIXED (900cbe56c5: autorestartGivenUp per climb, cleared with the band)
- [WARNING] server.js - PARTIAL re-ask on a later band was not documented --> FIXED (900cbe56c5: comment; intended)
- [CONVENTION] server.js - autohandoffTick's doc comment separated from it --> FIXED (900cbe56c5)
- [NIT] engine/autorestart.js - one pane listing per entry per pass --> FIXED (900cbe56c5: one listing a tick)
- [NIT] server.js - the room note and the ask decided on different rows --> FIXED (900cbe56c5: p.restarts)
- [NIT] server.js - pending never cleared when the pass is off --> FIXED (900cbe56c5: comment, accepted)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1 of the above (the restart room note on COULD_NOT)
- [WARNING] server.js - the room told "Kosmos has asked" on a prompt that reached nothing --> FIXED (2e53e4fbd0)
- [WARNING] engine/status.js:2253 - a Monitor watch ("1 monitor", "1 shell, 1 monitor", both measured on a real pane 2026-12-30) read as nothing running --> FIXED (2e53e4fbd0: backgroundJobsInRow sums every item; the usage mover gains it too)
- [NIT] PARTIAL with cannotStart sent the person to a restart that refuses --> FIXED (2e53e4fbd0)
- [NIT] a missing pass did not reset the steady count --> FIXED (2e53e4fbd0)
- [NIT] seam names gaveUp / givenUp easy to swap --> FIXED (2e53e4fbd0: tellGaveUp, tellMaybe)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] engine/autorestart.js - a band prompt and a cached pre-prompt idle row could count the second steady pass --> FIXED (950b93d232: a later ask resets steady)
- [NIT] engine/restartrunning.js - a monitor called "background command" --> DEFERRED: kept; a monitor runs a command in the background (also listed on kosmos#12005)
- [NIT] judge - switched off after the ask waited with no end --> FIXED (950b93d232: drop)
- [NIT] server.js - in-memory maps --> FIXED (950b93d232: comment, accepted)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 1 of the above (the session-start baseline from iteration 1)
**Duplicates of prior findings (confirmed resolved):** 1 (the monitor wording)
- [WARNING] engine/autorestart.js:121 - a restart between the ask and the first pass became the baseline --> FIXED (3e546574de: a first start later than the ask drops the wait)
- [NIT] engine/autorestart.js:235 - waits never logged --> FIXED (3e546574de: logged on a change of reason)
- [NIT] in-session timers are not "running" --> DEFERRED: Known limits in the plan file; a restart ends a /loop or a wake-up, and Kosmos cannot see one
- [NIT] tests replace every real default --> FIXED (3e546574de: the real reads exist under the names called)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 2 of the above (the aria-label and the plan line from iteration 2)
- [NIT] a compaction inside a busy pass kept the old climb's wait --> FIXED (897bce5a4c: the minute drops a wait under the threshold)
- [NIT] condition 1 not read again before the restart --> FIXED (897bce5a4c)
- [NIT] web/index.html:21454 - unscoped aria-label promised a restart on Windows --> FIXED (897bce5a4c: old label kept)
- [NIT] give-up marks not cleared on Auto-save off or removal --> FIXED (897bce5a4c)
- [NIT] plan line claimed an iOS accessible-name change --> FIXED (897bce5a4c)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings (confirmed resolved):** 1 (the monitor wording)
- [WARNING] engine/autorestart.js:89 - a null memory reading (a just-cleared session) could be restarted onto the old handoff --> FIXED (deecacc86a: null waits on the minute pass and the fresh check)
- [NIT] engine/autorestart.js:65 - an UNCONFIRMED re-prompt resets steady every minute --> DEFERRED: kosmos#12005 (fails toward not restarting)
- [NIT] engine/status.js - monitor wording --> DEFERRED: kosmos#12005

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] server.js autorestartTick - Auto-save off never cleared give-up marks when nothing waited --> FIXED (f7e9fe425a)
- [WARNING] server.js autohandoffTick - give-up marks dropped on an incomplete roster --> FIXED (f7e9fe425a)
- [NIT] a dropped wait after a memory drop never told the agent --> FIXED (f7e9fe425a: notRestartingLine)
- [NIT] fresh check did not re-read the runner --> FIXED (f7e9fe425a)
- [NIT] hasJob cost and short cut prefixes undocumented --> FIXED (f7e9fe425a: comments)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 1 NIT
**Self-generated:** 1 (the iteration-9 minute-sweep line)
- [WARNING] server.js - a fresh session could be told the restart is off --> FIXED (966a407f86: the minute marks the climb ended; the pass, which compares session starts, drops it)
- [WARNING] engine/autorestart.js - an UNCONFIRMED re-ask reset steady every minute --> FIXED (966a407f86: only a placed re-ask resets)
- [NIT] pickup reads the synchronous roster --> FIXED later (759e871035)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
- [WARNING] engine/autorestart.js - a sweep during the fresh read could re-ask or replace the wait --> FIXED (5b1f882a72: sameWait)
- [NIT] tellAgent with an unread start; stopped-card reason; Auto-save off silent; docblock; short-cut test --> FIXED (5b1f882a72)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 1 WARNING, 0 CONVENTIONs, 3 NITs
- [BLOCKER] engine/status.js - a running background helper agent read as nothing running --> FIXED (615cd0cebe, 6824d2770c: the task list under the footer, measured on a real pane 2026-12-30, counts)
- [WARNING] engine/autohandoff.js - the prompt never asked the agent to stop watches it no longer needs --> FIXED (615cd0cebe)
- [NIT] comment placement --> FIXED (615cd0cebe); pickup roster --> FIXED later; monitor wording --> DECLINED (as iteration 5)

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/status.js - task rows added into backgroundShells doubled the restart confirm's wording --> FIXED (b8700c93c6: backgroundTasks card field)
- [NIT] a line that did not land left no trace; a Clear told about a handoff; comma in a task description; plan file --> FIXED (b8700c93c6)

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/status.js - only the macOS glyph opened the list --> FIXED (9ef5b56fe5: "●", "◯ main", focused forms)
- [WARNING] engine/status.js - focused list forms read 0 --> FIXED (9ef5b56fe5)
- [WARNING] no end-to-end test of the backgroundTasks card field --> FIXED (9ef5b56fe5: fleet card with the measured screen)
- [NIT] duration in the wait reason; roster in autorestartSay; progress count --> FIXED (9ef5b56fe5); band map across Auto-save off and on --> DEFERRED (plan Known limits)

#### Iteration 15
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] engine/status.js - an unread footer read as nothing running --> FIXED (5c92bd7be0: footerRead card field)
- [WARNING] engine/progress.js - one helper said twice --> FIXED (5c92bd7be0)
- [NIT] wrapped description counted; doc placement; statusline note --> FIXED (5c92bd7be0); hint sentence order --> DECLINED (wording only)

#### Iteration 16
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
- [WARNING] server.js - the restart's pickup polled the synchronous roster on the board's thread --> FIXED (759e871035: an off-thread copy; item 4 of kosmos#12005 folded in)
- [NIT] PARTIAL line lacked the credential warning; not-restarting wording when the level is raised --> FIXED (759e871035)

#### Iteration 17
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
- [WARNING] engine/status.js - a statusline reading "● main" could hide the footer --> FIXED (942138beab: list opens only after a blank row; only task rows skipped)
- [WARNING] engine/status.js - an empty rule counted as a footer read --> FIXED (942138beab)
- [NIT] long list past the box window; no clock --> FIXED (942138beab)

#### Iteration 18
**Reviewer model:** sonnet
**New findings:** 1 BLOCKER, 0 WARNINGs, 0 CONVENTIONs, 0 NITs
- [BLOCKER] render-talk-goldencard-2519.test.js - the golden card did not know the two new card fields --> FIXED (d78c2902bd: fixture and inventory; then every test file naming the touched code run, 33 files, 906 pass)

#### Iteration 19
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs (converged)
- [NIT] the PARTIAL line is typed without waiting for a new session --> DEFERRED (true either way; the person is told separately)
- [NIT] the pickup's roster copy is the most expensive new steady load --> DEFERRED (bounded: off the thread, one restart a minute)
- [NIT] a "●"-headed statusline after a blank row could skip "●" footer items --> DEFERRED (fails toward fewer jobs for the mover only; restart unaffected)

### Final Ledger

| # | Iter | Category | Origin | Description | Status | Resolution |
|---|------|----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | BRANCH | restart could drop unsent words | FIXED | 93d4a96b11 |
| 2 | 1 | WARNING | BRANCH | promise to a card the idle test cannot pass | FIXED | 93d4a96b11 |
| 3 | 1 | WARNING | BRANCH | no session-start check | FIXED | 93d4a96b11 |
| 4 | 1 | WARNING | BRANCH | PARTIAL retried | FIXED | 93d4a96b11 |
| 5 | 1 | WARNING | BRANCH | move hold not re-read | FIXED | 93d4a96b11 |
| 6 | 2 | WARNING | BRANCH | no launch job | FIXED | 003b0cb318 |
| 7 | 2 | WARNING | BRANCH | partial roster dropped the wait | FIXED | 003b0cb318 |
| 8 | 2 | WARNING | BRANCH | setting text silent on restart | FIXED | 003b0cb318 |
| 9 | 2 | WARNING | BRANCH | PARTIAL silent to the person | FIXED | 003b0cb318 |
| 10 | 2 | WARNING | SELF | room note lost the manual way | FIXED | 003b0cb318 |
| 11 | 3 | WARNING | BRANCH | give-up per band, not per climb | FIXED | 900cbe56c5 |
| 12 | 3 | WARNING | BRANCH | PARTIAL re-ask undocumented | FIXED | 900cbe56c5 |
| 13 | 3 | CONVENTION | SELF | doc comment displaced | FIXED | 900cbe56c5 |
| 14 | 4 | WARNING | SELF | room note on COULD_NOT | FIXED | 2e53e4fbd0 |
| 15 | 4 | WARNING | BRANCH | Monitor read as nothing running | FIXED | 2e53e4fbd0 |
| 16 | 5 | WARNING | BRANCH | band prompt vs cached idle row | FIXED | 950b93d232 |
| 17 | 6 | WARNING | SELF | restart before the first pass | FIXED | 3e546574de |
| 18 | 8 | WARNING | BRANCH | null fill restarted | FIXED | deecacc86a |
| 19 | 8 | NIT | BRANCH | UNCONFIRMED re-prompt resets steady | FIXED | 966a407f86 |
| 20 | 5,8 | NIT | BRANCH | monitor called background command | DEFERRED | kosmos#12005 |
| 21 | 6 | NIT | BRANCH | in-session timers | DEFERRED | plan Known limits |
| 22 | 9 | WARNING | BRANCH | Auto-save off kept give-ups | FIXED | f7e9fe425a |
| 23 | 9 | WARNING | BRANCH | give-ups dropped on a partial roster | FIXED | f7e9fe425a |
| 24 | 10 | WARNING | SELF | fresh session told restart is off | FIXED | 966a407f86 |
| 25 | 10 | WARNING | BRANCH | unconfirmed re-ask reset steady | FIXED | 966a407f86 |
| 26 | 11 | WARNING | BRANCH | sweep during the fresh read | FIXED | 5b1f882a72 |
| 27 | 12 | BLOCKER | BRANCH | background helper read as nothing running | FIXED | 615cd0cebe |
| 28 | 12 | WARNING | BRANCH | prompt silent on standing watches | FIXED | 615cd0cebe |
| 29 | 13 | WARNING | SELF | helper doubled in the confirm | FIXED | b8700c93c6 |
| 30 | 14 | WARNING | SELF | macOS glyph only | FIXED | 9ef5b56fe5 |
| 31 | 14 | WARNING | SELF | focused list forms | FIXED | 9ef5b56fe5 |
| 32 | 14 | WARNING | SELF | no end-to-end card-field test | FIXED | 9ef5b56fe5 |
| 33 | 15 | WARNING | BRANCH | unread footer read as nothing running | FIXED | 5c92bd7be0 |
| 34 | 15 | WARNING | SELF | progress said one helper twice | FIXED | 5c92bd7be0 |
| 35 | 16 | WARNING | BRANCH | pickup on the board's thread | FIXED | 759e871035 |
| 36 | 17 | WARNING | SELF | "● main" statusline hid the footer | FIXED | 942138beab |
| 37 | 17 | WARNING | SELF | empty rule read as a footer | FIXED | 942138beab |
| 38 | 18 | BLOCKER | SELF | golden card missing the new fields | FIXED | d78c2902bd |
| 39 | 14 | NIT | BRANCH | band map across Auto-save off and on | DEFERRED | plan Known limits |
| 40 | 19 | NIT | BRANCH | PARTIAL line before the new session | DEFERRED | true either way |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- Listed per iteration above; all fixed except the DEFERRED and DECLINED ones named there.

### Strengths (across all iterations)
- The rules are a pure, injected module that fails closed: an unreadable running list, box, fill, hold or roster never restarts (iterations 1 to 19).
- One restartsAgent answer drives the prompt wording, the recorded ask and the room note (iterations 3 to 19).
- Tests read real fleet cards with the real idle and running readers, with controls that can fail; every guard added in the loop was shown red by a mutant before commit.
- The footer and task-list readers rest on wordings measured on a real pane (iterations 4 and 12).
