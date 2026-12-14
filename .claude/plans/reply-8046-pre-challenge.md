---
pre_challenge: true
method: challenge-loop
branch: reply-8046
diff_hash: 20a0f7abf2d50d111b3557ec3af2ceed9abf3ce43312b5de01789d6ce7eb4d43
validation: passed
subdir_audit: passed
timestamp: 2026-12-08T06:41:00Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7, on android-shell-8046 at 669d401b90 (part 2 squashed and rebased onto it as 78f503296c; the earlier
proof, written before the rebase, was dropped). Under Splinter's 8-round cap (Liu Kang m8970).
**Converged:** Yes. Iteration 7 raised only NITs, none of them new in kind (all six repeat earlier rounds' NITs or are
iPhone parity notes).
**Total findings:** 7 actionable (0 BLOCKERs, 6 WARNINGs, 1 CONVENTION), plus 2 WARNINGs that repeated #1; 22 NITs.
**Fixed:** 4 | **Deferred:** 3 | **Asked (awaiting user):** 0
**Diff reviewed:** `git diff origin/android-shell-8046...HEAD` (the PR's base). The hash above is the hook's
`origin/main...HEAD` form.
**Final validation:** c9b4dd5e11 (the last code change), Gradle testDebugUnitTest + assembleDebug through
tools/queued-heavy.sh: 847 tests, 0 failures, 0 errors, 0 skipped (ChatReplyTest 15, ChatReplyHeadTest 8, ChatPollerTest
43); the emulator checks in the same turn all as expected, FATAL 0. After it: comments, the plan, the evidence README and
run.sh only (iteration 7 diffed c9b4dd5e11 against HEAD and confirmed the .kt changes are comment lines). At 172503b5e8,
on the same app: six fresh-install cold first Replies all drew the strip, then run.sh with its own expected answers gave
CHECKS_WRONG=0, FATAL 0. The validation helper is not used in this repo's Android lane: the full suite goes through the
shared heavy queue.
**Reviewer models:** opus (iterations 1, 3, 5, 7), sonnet (iterations 2, 4, 6).

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] .claude/plans/reply-8046.md:41 and evidence README: the recorded test and device runs predate the rebase --> FIXED (rerun at c9b4dd5e11: 847/0, device checks as expected; plan and README updated in 1d48c74915, 6e8ae8784a)
- [WARNING] ChatScreen.kt:251-263: forgetting the Reply once its message is not shown has no test --> FIXED (c9b4dd5e11: Chat.replyTarget, ChatReplyTest.theReplyIsForgottenOnceItsMessageIsNotShown)
- [NIT] ChatReplyTest: the send-as-new no-send test takes a path the UI does not offer
- [NIT] ChatScreen.kt: no TalkBack action for Send as a new message on the pending bubble
- [NIT] ChatScreen.kt:73-77: import order
- [NIT] plan:3-5: still says part 1 is unmerged --> applied in c9b4dd5e11
- [NIT] fixture: onSendAsNew not passed --> applied in c9b4dd5e11 (logged)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatPoller.kt:424-445: Send as a new message clears replyTo before deliver; the comment said "only as it goes" --> FIXED (a8de78508b: the comment says the reply stays dropped once sent, as the iPhone's BoardClient.retry line 1150)
- [NIT] ChatScreen.kt: onSend reads the drawn reply, not the live one
- [NIT] ChatLogic.kt: the Mac's refusal wording is matched by prefix
- [NIT] ChatScreen.kt: the announce is not gated on TalkBack

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 (2 WARNINGs, both #1 again: the plan's Verified and the README cite runs before the rebase; #1 was not yet applied then)
**Self-generated:** 0
**Duplicates of prior findings:** 2 (fixed with #1 in 1d48c74915)
- [NIT] run.sh: accelerometer_rotation not restored (the read-only boot drops it)
- [NIT] ChatScreen.kt: silent focus catch --> comment added in 1d48c74915
- [NIT] ChatScreen.kt: Try again on a reply refused for good resends reply_to (the iPhone does the same)
- [NIT] ChatReplyTest: the kept-by-the-read no-send case is not tested
- [NIT] import order

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 1 CONVENTION, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatScreen.kt:~255: a read without the original drops the Reply for good, with no notice --> DEFERRED: by design, recorded in the plan (the strip never comes back unasked); now unit-tested through Chat.replyTarget (#2)
- [CONVENTION] evidence README: TalkBack never run on a device --> DEFERRED: stated as not run in the README, the plan (its weakest part) and the PR body
- [NIT] announce: a comment for its API 36 replacement
- [NIT] onSend reads the drawn reply
- [NIT] retryPending writes replyTo on a plain retry too

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0 of the above
- [WARNING] evidence README:8: the one cold first Reply that drew no strip was never explained --> FIXED as far as it can be: tried six times on fresh installs at 172503b5e8 with the device log kept, all drew the strip and the keyboard; recorded as not reproduced and not explained (4461f5aa93)
- [NIT] run.sh: `has` never fails --> applied in 172503b5e8 (expected answers, CHECKS_WRONG)
- [NIT] onSend reads the drawn reply; [NIT] keyboard shown after a failed focus; [NIT] Try again on refused-for-good (iPhone parity); [NIT] import order; [NIT] announce TODO

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0 of the above
- [WARNING] ChatScreen.kt:1160-1186: the agent's file messages (and blank-text ones) get no menu, so no Reply, where the iPhone offers it --> DEFERRED: since E1 a file row is drawn as FilesBubble cards with no long-press menu at all; Reply goes into E1's own menu follow-up for file rows (Johnny took it, m8972); the plan states it (addca440e8, 06dfb77b37)
- [NIT] README: re-check the sha before merge
- [NIT] run.sh: say it is this machine's

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 0
**Converged** — no new actionable findings.
- [NIT] the Mac's second refusal keeps its own "Send it as a new message." beside the button (iPhone parity)
- [NIT] keyboard shown after a failed focus; [NIT] the forget effect's guard is untested at screen level; [NIT] Try again on refused-for-good (iPhone parity); [NIT] import order; [NIT] a send cancelled by a rotation and then failing puts no strip back (the bubble keeps its replyTo)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | plan:41, evidence README | BRANCH | recorded runs predate the rebase | FIXED | rerun at c9b4dd5e11; 1d48c74915, 6e8ae8784a |
| 2 | 1 | WARNING | ChatScreen.kt:251-263 | BRANCH | forgetting the Reply untested | FIXED | c9b4dd5e11 |
| 3 | 2 | WARNING | ChatPoller.kt:424-445 | BRANCH | comment on when Send as a new message drops the reply | FIXED | a8de78508b |
| 4 | 4 | WARNING | ChatScreen.kt:~255 | BRANCH | the Reply is dropped for good when its message leaves | DEFERRED | by design, in the plan; tested via #2 |
| 5 | 4 | CONVENTION | evidence README | BRANCH | TalkBack not run on a device | DEFERRED | stated as not run everywhere |
| 6 | 5 | WARNING | evidence README:8 | BRANCH | the cold first-Reply miss unexplained | FIXED | 6 cold runs, not reproduced; 172503b5e8, 4461f5aa93 |
| 7 | 6 | WARNING | ChatScreen.kt:1160-1186 | BRANCH | no Reply on file rows, which have no menu | DEFERRED | E1's file-row menu follow-up (Johnny, m8972); in the plan |

### Outstanding questions (ASKED, still unresolved when the run ended)
- None.

### NITs (non-blocking, across all iterations)
- onSend sends the drawn reply rather than reading the live one (iterations 2, 4, 5)
- import order and fully qualified LocalView / withFrameNanos in ChatScreen.kt (iterations 1, 3, 5, 7)
- keyboard?.show() runs after a focus request that threw (iterations 5, 7)
- Try again on a reply the Mac refused for good resends reply_to; the iPhone does the same (iterations 3, 5, 7)
- the Mac's refusal wording matched by prefix (iteration 2); the second refusal's own "Send it as a new message." stays (iteration 7)
- announceForAccessibility: not gated on TalkBack, no API 36 note (iterations 2, 4, 5)
- tests: the no-send path the UI offers (holdForPress, or a read that finds it kept) (iterations 1, 3); the forget effect's guard at screen level (iteration 7)
- no TalkBack action for Send as a new message on the pending bubble (iteration 1)
- run.sh: accelerometer_rotation not restored; machine-specific paths (iterations 3, 6)
- retryPending writes replyTo on plain retries too (iteration 4)
- a send cancelled by a rotation then failing puts no strip back (iteration 7)

### Strengths (across all iterations)
- The logic is a checkable line-for-line port of the iPhone's answerable, replyRefusedForGood, withoutStripInstruction, pendingRepliesUnderOriginal and BoardClient.retry (every iteration)
- The strip's behaviour around a send is a pure function (Chat.sendAnswering) with a test for each branch (iterations 1, 2, 3, 5, 7)
- The Reply is saved by the original's `at` under the session and the opening, and the forget effect cannot clear a newer Reply (iterations 1, 3, 5)
- Poller tests check the real request bodies: reply_to on a send and a retry, none on Send as a new message (iteration 7)
- The evidence checks itself (CHECKS_WRONG) and says plainly what was not run or not explained (iteration 7)
