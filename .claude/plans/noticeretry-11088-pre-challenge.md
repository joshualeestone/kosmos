---
pre_challenge: true
method: challenge-loop
branch: noticeretry-11088
diff_hash: 1aba75a815d0a8d52a4b3376e699cd587bf83506ab4e7a1376072aeaa43269db
validation: passed
subdir_audit: passed
timestamp: 2026-12-14T15:03:08Z
iterations: 7
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 7
**Converged:** Yes
**Total findings:** 13 actionable (0 BLOCKERs, 11 WARNINGs, 2 CONVENTIONs), plus NITs
**Fixed:** 12 | **Deferred:** 1 | **Asked (awaiting user):** 0

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosNotice/NotificationService.swift:151 - the record's read-change-write is locked only in one process; concurrent extensions can drop an entry, unstated in doc and plan --> FIXED (1c1eebbc99, stated as accepted in doc and plan)
- [WARNING] ios/KosmosNotice/NotificationService.swift:86 - out-of-time could overwrite a truer reason already kept for the same id --> FIXED (1c1eebbc99, replacing: false, settled() clears asking)
- [NIT] server.js:11338 - missing space before ( --> FIXED
- [NIT] server.js:11310 - phonenotice required three times --> FIXED
- [NIT] server.js:11338 - a lost answer resends the missed entries --> FIXED (doc names it)
- [NIT] ios/KosmosNotice/NoticeLogic.swift:226 - non-askable ids consume the cap --> FIXED (not kept)
- [NIT] ios/LogicTests/main.swift:6987 - the budget check's message overstated what it proves --> FIXED

#### Iteration 2
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosNotice/NotificationService.swift:345 - a gateway 502/503/504 while the tunnel reconnects was never retried --> FIXED (f62b95384e, worthRetrying)
- [NIT] server.js:11320 - duplicate require --> FIXED
- [NIT] docs/phone-notifications.md:174 - stray hard wrap --> FIXED
- [NIT] ios/LogicTests/main.swift:439 - a check that cannot fail; no cross-language reasons test --> FIXED (JS test reads the Swift enum)
- [NIT] ios/KosmosNotice/NotificationService.swift:356 - unreadable also covers a name mismatch --> FIXED (doc)

#### Iteration 3
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosNotice/NotificationService.swift:92 - at the time limit the keychain write came before the hand-over --> FIXED (839d88211b)
- [NIT] ios/KosmosNotice/NoticeLogic.swift - + in the query read as a space by the board --> FIXED (%2B, with control)
- [NIT] ios/KosmosNotice/NotificationService.swift:281 - too-big does not clear carried entries --> FIXED (plan names it)
- [NIT] ios/KosmosNotice/NotificationService.swift:35 - no-session entries can crowd the cap (fixed by iteration 4's per-computer cap)

#### Iteration 4
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 of the above
- [WARNING] ios/KosmosNotice/NoticeLogic.swift:91 - one shared cap lets another computer's unsendable entries push out the signed-in computer's --> FIXED (1108c7b767, five per computer, twenty in all)
- [WARNING] ios/KosmosNotice/NotificationService.swift:366 - any JSON 404 cleared the record without the board having logged it --> FIXED (1108c7b767, the board's answer confirms; relay 404s checked: empty body)
- [NIT] NotificationService.swift:61 - tiny out-of-time window after a 404
- [NIT] NotificationService.swift:158 - no-session write before finish
- [NIT] SessionKeychain.swift:118 - sign-out does not clear the record
- [NIT] NoticeLogic.swift:120 - %2B also applies to id=
- [NIT] engine/phonenotice.test.js:181 - the nesting case stops at the length check

#### Iteration 5
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2 of the above
- [WARNING] .claude/plans/noticeretry-11088.md - the "slow keychain cannot cost the notice" wording covered only one path --> FIXED (6cbe7c5ba3, plan narrowed)
- [WARNING] ios/KosmosNotice/NotificationService.swift:501 - the count was only checked for presence --> FIXED (6cbe7c5ba3, must equal what was carried)
- [NIT] cancellation subtlety, a long doc line, the retry loop has no unit test

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 2 CONVENTIONs, 3 NITs
**Self-generated:** 3 of the above
- [WARNING] ios/KosmosNotice/NotificationService.swift:395 - a logged count let one refused entry pin the whole record --> FIXED (d4ae6e3ab9, missedRead counts entries read)
- [WARNING] ios/KosmosNotice/NotificationService.swift:299 - a failed keychain read was treated as empty and written over --> FIXED (d4ae6e3ab9)
- [CONVENTION] ios/KosmosNotice/NoticeLogic.swift:153 - boardAnswered comment claimed removal it no longer does --> FIXED
- [CONVENTION] .claude/plans/noticeretry-11088.md - plan omitted the gateway retry --> FIXED
- [NIT] a large gateway page reads as too-big; a tiny out-of-time window; the try range comment --> try range FIXED

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0 of the above
**Duplicates of prior findings:** 1 (a try that timed out on the phone but reached the board is logged twice: the documented lost-answer case)
- [NIT] NoticeLogic.swift:158 - worthRetrying comment states today's board behaviour as an invariant
- [NIT] NoticeLogic.swift:84 - timeoutInterval 10 on every try (bounded by the resource timeout)
- [NIT] NoticeLogic.swift:201 - the query cap is before percent-encoding
**Converged** - no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | NotificationService.swift:151 | BRANCH | concurrent record writes unstated | FIXED | 1c1eebbc99 |
| 2 | 1 | WARNING | NotificationService.swift:86 | BRANCH | out-of-time overwrote a truer reason | FIXED | 1c1eebbc99 |
| 3 | 2 | WARNING | NotificationService.swift:345 | BRANCH | gateway 5xx not retried | FIXED | f62b95384e |
| 4 | 3 | WARNING | NotificationService.swift:92 | BRANCH | keychain write before the hand-over | FIXED | 839d88211b |
| 5 | 4 | WARNING | NoticeLogic.swift:91 | BRANCH | one cap shared by all computers | FIXED | 1108c7b767 |
| 6 | 4 | WARNING | NotificationService.swift:366 | BRANCH | any JSON 404 cleared the record | FIXED | 1108c7b767 |
| 7 | 5 | WARNING | noticeretry-11088.md | SELF | plan wording wider than the code | FIXED | 6cbe7c5ba3 |
| 8 | 5 | WARNING | NotificationService.swift:501 | SELF | count only checked for presence | FIXED | 6cbe7c5ba3 |
| 9 | 6 | WARNING | NotificationService.swift:395 | SELF | refused entry pinned the record | FIXED | d4ae6e3ab9 |
| 10 | 6 | WARNING | NotificationService.swift:299 | BRANCH | failed keychain read written over | FIXED | d4ae6e3ab9 |
| 11 | 6 | CONVENTION | NoticeLogic.swift:153 | SELF | stale boardAnswered comment | FIXED | d4ae6e3ab9 |
| 12 | 6 | CONVENTION | noticeretry-11088.md | BRANCH | plan omitted the gateway retry | FIXED | d4ae6e3ab9 |
| 13 | 7 | WARNING | NotificationService.swift:216 | BRANCH | a phone timeout the board answered logs twice | DEFERRED | the documented lost-answer case |

### NITs (non-blocking, across all iterations)
- [NIT] tiny out-of-time window after a board 404, before settled() (iterations 4 and 6)
- [NIT] no-session and other-computer records are written before the hand-over (iteration 4)
- [NIT] sign-out and a fresh install do not clear the notice-missed item (iteration 4)
- [NIT] the retry loop in messageContent has no unit test; its schedule does (iteration 5)
- [NIT] a gateway page over 16 KiB reads as too-big (iteration 6)
- [NIT] worthRetrying's comment, the per-try timeoutInterval, and the query cap measured before encoding (iteration 7)

### Strengths (across all iterations)
- The board logs only a six-character ref, the kind, a reason from a fixed set and a bounded integer; never an id or words (every iteration)
- The try schedule is a pure function bounded by construction, with worst-case and control tests (iterations 1, 2, 7)
- A JS test holds the board's reasons equal to the Swift enum (iterations 4, 6)
- Cancellation is checked after every fetch and sleep; the content handler is called once (iterations 1 to 7)

### Validation
Tree guards 1997 pass, 0 fail; browser-check surface gate rc 0; validation_log_run_or_skip PASSED (pre-pr 669 pass, 0 fail, 1 skipped) for hash 1aba75a815d0; subdir audit rc 0; iOS LogicTests 3288/3288; iphoneos typecheck clean.
