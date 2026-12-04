---
pre_challenge: true
method: challenge-loop
branch: restartlog-9901
diff_hash: 723300516254d6579e6b8a24445297863e34695ad917993523c2e2c153e8b524
validation: passed
subdir_audit: passed
timestamp: 2026-12-04T17:10:13Z
iterations: 15
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 15
**Converged:** Yes (iteration 15 returned no BLOCKER, WARNING or CONVENTION; five NITs)
**Total findings:** 86 (1 BLOCKER, 28 WARNINGs, 0 CONVENTIONs, 57 NITs)
**Fixed:** 27 | **Deferred:** 2 | **Asked (awaiting user):** 0

Reviewer models alternated opus (odd iterations) and sonnet (even iterations). Every pass was a fresh blind agent
given the same template prompt.

Self-generated counts: iterations 1 and 2 reviewed only the original three commits, so 0. From iteration 3 on, almost
every WARNING cited code that an earlier loop fix had written (the carry hand-over, its log lines and its tests all
came out of iteration 1 and grew after). Those counts below are judged from which commit introduced the cited code,
not from a blame lookup run per finding, so read them as approximate.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 0
- [BLOCKER] server.js seen route: "remote access" decided by isLoopbackPeer alone, but Kosmos+ tunnel traffic arrives on loopback --> FIXED (4cf479148b, isLoopbackPeer && !isRemoteRequest)
- [WARNING] engine/whatsnew.js seenBy: anything without "Safari/" named the app window, Firefox included --> FIXED (4cf479148b, positive match plus Firefox and no-UA controls)
- [WARNING] native-app/main.swift carry: relied on page localStorage, which WebKit flushes lazily while the new process starts --> FIXED (4cf479148b, carry moved to the app's UserDefaults)
- [WARNING] native-app.applog-5481.test.js: guard read the text inside logToSystem calls, so a bare logToSystem(line) caller escaped it --> FIXED (4cf479148b, caller count and noteRelaunch structural pin)
- [WARNING] web/index.html wnTakeCarried: removed the carry before the early returns --> FIXED (4cf479148b)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 0
- [WARNING] web/index.html restartHoldWhy: unattended What's New skipped the nothing-to-lose check, so a draft could be lost --> FIXED (42f053d785, updateNothingToLose checked; control for typed words)
- [WARNING] native-app/main.swift: carry record could outlive its restart and re-show a dismissed What's New --> FIXED (42f053d785, removed on every called-off and failed path; pid check)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1
- [WARNING] native-app/main.swift go/once carry path: no test or pin covered the app's side --> FIXED (f08489fcfe, source pins in native-app.whatsnew-hold-9901.test.js)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 2
- [WARNING] native-app/main.swift: 3 s fallback restarted before the page answered, with no re-check --> FIXED (7522f31326, went/once guard; dialog and came-back re-check in go)
- [WARNING] native-app/main.swift carriedWhatsNew: read once and handed to the first web view only, lost if that view never loads the board --> FIXED (7522f31326, documented as the accepted cost in the plan)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 7 NITs
**Self-generated:** 2
- [WARNING] native-app/main.swift relaunchLogLine: unattended line claimed What's New "is shown again" before knowing --> FIXED (a4eaa843d3, wording says "if the page hands it over")
- [WARNING] native-app/main.swift: called-off paths did not reset lastRelaunchLog, so the log's last word was "restart now" --> FIXED (a4eaa843d3, called-off paths log their own line)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2
- [WARNING] native-app/main.swift relaunchWhatsNewAttended: a still reader over 5 minutes counts as away; cost not stated --> FIXED (adc02f2612, accepted cost written in the plan)
- [WARNING] native-app/main.swift hand-over: nothing logged whether What's New went with the restart --> FIXED (adc02f2612, carried: true/false log lines)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 6 NITs
**Self-generated:** 1
- [WARNING] native-app/main.swift relaunch failure: never reached the unified log, and a retry's identical line was deduplicated away --> FIXED (f5f87b8607, relaunchFailed line)
- [WARNING] .claude/plans/restartlog-9901.md: the fix works only from the release after the one that ships it (the old app decides) --> FIXED (f5f87b8607, stated in the plan and on kosmos#9901)

#### Iteration 8
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 3
- [WARNING] native-app/main.swift: the 30 s page rule and 5-minute app rule were not tied together --> FIXED (78de4948e6, comment)
- [WARNING] web/index.html restartHoldWhy: run-on comment --> FIXED (78de4948e6)
- [WARNING] native-app/main.swift: "did not hand over in time" claimed a timeout it cannot tell from other cases --> FIXED (78de4948e6)

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2
- [WARNING] native-app/main.swift: the third silent failure logged "next: wait" while the code gives up and tells the person --> FIXED (b99b88867c, tellsPerson step; pinned to the retry rule)
- [WARNING] native-app/main.swift / web/index.html: the two-hour bound was checked only at launch, so a reload days later could show it --> FIXED (b99b88867c, the bound travels in the injected script)

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** 1
- [WARNING] native-app/main.swift: the carry was not flushed before the new process starts and this one exits --> FIXED (5d57b8c7cb, synchronize)

#### Iteration 11
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 5 NITs
**Self-generated:** 1
- [WARNING] native-app/main.swift makeWebView: self-test web views could take the carry before the main window --> FIXED (2454e0ebcc, isMainWindow; exactly one caller pinned)

#### Iteration 12
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** 1
- [WARNING] web/index.html wnCarry: a highlight the app refuses made the app drop the whole carry --> FIXED (229bfe3b60, page hands over only what the app keeps; test)

#### Iteration 13
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 4 NITs
**Self-generated:** 2
- [WARNING] native-app.whatsnew-hold-9901.test.js: the hand-over decision was checked only by source patterns --> FIXED (6c9f49ab8d, handOver/afterHandOver pure functions run by the self-test on every branch)
- [WARNING] web/index.html wnCarry: "nothing to carry" returned false, which the app reads as wait, so it could hold for ever --> FIXED (6c9f49ab8d, 'nothing' restarts without)

#### Iteration 14
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** 2
**Duplicates of prior findings:** 1 (W2, the accepted cost of a process that never builds a web view)
- [WARNING] native-app/main.swift carriedWhatsNewScript: ran on any page the main window navigates to --> FIXED (d534d949f9, location.hostname === '127.0.0.1')
- [WARNING] native-app/main.swift: a process that never builds the main web view leaves the carry --> DEFERRED: documented accepted cost in the plan since iteration 4; a manual launch within two hours shows that version's What's New once
- [WARNING] web/index.html: What's New over unsent words still holds indefinitely --> DEFERRED (by design, now written in the plan): restarting would lose the words, which is worse than staying on the old version; the system log names the hold

#### Iteration 15
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
**Converged** -- no new actionable findings.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | server.js seen route | BRANCH | loopback alone called remote access "this computer" | FIXED | 4cf479148b |
| 2 | 1 | WARNING | engine/whatsnew.js seenBy | BRANCH | Firefox named the app window | FIXED | 4cf479148b |
| 3 | 1 | WARNING | native-app/main.swift carry | BRANCH | localStorage carry raced the new process | FIXED | 4cf479148b |
| 4 | 1 | WARNING | native-app.applog-5481.test.js | BRANCH | bare logToSystem(line) escaped the guard | FIXED | 4cf479148b |
| 5 | 1 | WARNING | web/index.html wnTakeCarried | BRANCH | carry removed before early returns | FIXED | 4cf479148b |
| 6 | 2 | WARNING | web/index.html restartHoldWhy | BRANCH | unsent words could be lost | FIXED | 42f053d785 |
| 7 | 2 | WARNING | native-app/main.swift | BRANCH | carry outlived its restart | FIXED | 42f053d785 |
| 8 | 3 | WARNING | app side of carry | SELF | untested | FIXED | f08489fcfe |
| 9 | 4 | WARNING | main.swift hand-over | SELF | 3 s timer race, no re-check | FIXED | 7522f31326 |
| 10 | 4 | WARNING | main.swift carriedWhatsNew | SELF | first web view only | FIXED | 7522f31326 |
| 11 | 5 | WARNING | main.swift relaunchLogLine | SELF | line claimed a re-show it could not know | FIXED | a4eaa843d3 |
| 12 | 5 | WARNING | main.swift called-off paths | SELF | log ended on "restart now" | FIXED | a4eaa843d3 |
| 13 | 6 | WARNING | main.swift attended | BRANCH | 5-minute cost unstated | FIXED | adc02f2612 |
| 14 | 6 | WARNING | main.swift hand-over | SELF | carry outcome not logged | FIXED | adc02f2612 |
| 15 | 7 | WARNING | main.swift relaunch failure | BRANCH | failure not in the unified log | FIXED | f5f87b8607 |
| 16 | 7 | WARNING | plan | BRANCH | old app decides; works from next release | FIXED | f5f87b8607 |
| 17 | 8 | WARNING | main.swift thresholds | SELF | 30 s and 5 min untied | FIXED | 78de4948e6 |
| 18 | 8 | WARNING | web/index.html comment | SELF | run-on comment | FIXED | 78de4948e6 |
| 19 | 8 | WARNING | main.swift log wording | SELF | "in time" overclaimed | FIXED | 78de4948e6 |
| 20 | 9 | WARNING | main.swift failure step | SELF | third failure logged "wait" | FIXED | b99b88867c |
| 21 | 9 | WARNING | carry two-hour bound | SELF | checked at launch only | FIXED | b99b88867c |
| 22 | 10 | WARNING | main.swift carry write | SELF | not flushed before exit | FIXED | 5d57b8c7cb |
| 23 | 11 | WARNING | main.swift makeWebView | SELF | self-test views took the carry | FIXED | 2454e0ebcc |
| 24 | 12 | WARNING | web/index.html wnCarry | SELF | refused tile dropped the lot | FIXED | 229bfe3b60 |
| 25 | 13 | WARNING | whatsnew-hold test | SELF | hand-over checked by pattern only | FIXED | 6c9f49ab8d |
| 26 | 13 | WARNING | web/index.html wnCarry | SELF | 'nothing' read as wait | FIXED | 6c9f49ab8d |
| 27 | 14 | WARNING | main.swift carry script | SELF | ran on any navigated page | FIXED | d534d949f9 |
| 28 | 14 | WARNING | main.swift carriedWhatsNew | SELF | no web view leaves the carry | DEFERRED | accepted cost in plan |
| 29 | 14 | WARNING | web/index.html hold | BRANCH | unsent words hold for ever | DEFERRED | by design; in plan |

### Outstanding questions (ASKED, still unresolved when the run ended)
- none

### NITs (non-blocking, across all iterations)
- [NIT] engine/whatsnew.js seenBy: "the Kosmos app window" is a best guess from the user agent; another WKWebView app would match (iterations 5, 13, 15)
- [NIT] native-app/main.swift carry script: checks the host, not the port (iteration 15)
- [NIT] native-app/main.swift: an inactive but visible Kosmos window counts as away after 30 s (iterations 13, 15)
- [NIT] native-app.whatsnew-hold-9901.test.js: app wiring still partly pinned by source patterns; the decision itself is run by the self-test (iterations 13, 14, 15)
- [NIT] native-app/main.swift self-test: carry rows print a relaunch step on failure rather than a readable boolean (iterations 11, 13)
- [NIT] server.js: the seen line is also written for quiet records, so it cannot say a window was shown (iteration 14)
- [NIT] native-app/main.swift noteRelaunch: a wait loop alternating two answers writes a line per switch (iteration 7)
- Earlier NITs (iterations 1 to 12) were either fixed alongside the warnings above or are restatements of these.

### Strengths (across all iterations)
- The carry cannot inject script: the app re-serialises from a whitelist and accepts only an exact round trip; a tampered setting is a self-test row (iterations 1 to 15)
- Only fixed words and two a.b.c versions reach the unified log; one caller, pinned (#5481) (every iteration)
- The new test runs the app's real question against the page's real restart code, red on main, with controls for every other hold (iterations 3 to 15)
- Old pages and old apps keep the old behaviour; the plan says the bound starts one release later (iterations 7 to 15)

Checks at convergence: stale self-test 107 of 107; 134 focused node tests pass (including fixture-discipline and
engine.reachable); full pre-PR validation recorded by validation_log_run_or_skip on this exact tree.
