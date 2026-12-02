---
pre_challenge: true
method: challenge-loop
branch: twomacs2-9670
diff_hash: bbefc96cd1c933961d61e8630703eb7b699a1ddb18f1c98f0b99e8e6efeab977
validation: passed
subdir_audit: passed
timestamp: 2026-12-02T15:24:22Z
iterations: 8
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 8 blind reviews (opus and sonnet alternating), after the 6.0 validation
**Converged:** Yes. Round 8 found no BLOCKER. Under the fleet's 8-round cap (Splinter 2026-10-22, Josh told), the loop ships at 8 unless a BLOCKER is open. Round 8's two small warnings were fixed after it, with tests and mutant controls; no reviewer saw those fixes.
**Total findings:** 4 BLOCKERs, 25 WARNINGs, 1 CONVENTION, many NITs
**Fixed:** 4 BLOCKERs, 19 WARNINGs | **Deferred (with reasons, two on the card):** 6 WARNINGs | **Asked:** 0
**Final head:** b8e68985df. Validation and audit passed; LogicTests 30 of 30 suites (main 2923 checks); app build; UI tests 6 of 6 on one simulator, none skipped. The tree stayed clean for the whole run.

### Per-Iteration Breakdown

#### Iteration 0 (6.0 initial validation)
**Reviewer model:** none (validation helper)
**New findings:** 0. pre-pr PASSED, VALIDATION rc=0 AUDIT rc=0.

#### Iteration 1
**Reviewer model:** opus
**New findings:** 2 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0
- [BLOCKER] ContentView.swift:537 - a return to the front called board.start() mid-list: a frozen row and the old one-computer ask --> FIXED (325259eede)
- [BLOCKER] BoardClient.swift:2273 - Continue mid-ask left a row asking for good and removed every Settings Ask --> FIXED (325259eede): an interrupted ask settles not answering
- [WARNING] BoardClient.swift:2273 - list rows outlived the sign-in and overrode Settings --> FIXED (325259eede)
- [WARNING] BoardClient.swift:2273 - none allowed, Continue asks a computer by itself --> DEFERRED: Continue means open the app; recorded on the card, comment 7341598667
- [WARNING] BoardClient.swift:2287 - Settings Ask could cover the app with Kosmos+ is down --> FIXED (325259eede)
- [WARNING] BoardClient.swift:2249 - a Settings Ask was ended by a tab change or return --> FIXED in part (325259eede, the row settles); remainder deferred, see iteration 7
- [WARNING] LogicTests/main.swift:5031 - no client tests for finish, stop or a mid-run start --> FIXED (325259eede)
- NITs: the finishAllowing comment was wrong (fixed); askOne/askEachComputer were exclusive (fixed in iteration 2); Skip label for VoiceOver (fixed); the Settings spinner was not hidden (fixed); force unwraps (left)

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 3 NITs
- [WARNING] BoardClient.swift askOne - a Settings Ask's rows flashed into a later sign-in --> FIXED (420e2a0352)
- [WARNING] BoardClient.swift stopAllowing - a cancelled run could write into a newer one --> FIXED (420e2a0352): run token
- [WARNING] BoardClient.swift - a failed Settings Ask showed nothing --> FIXED (420e2a0352)
- [WARNING] BoardClient.swift - an empty list left nothing knocking --> FIXED (420e2a0352): allowNoList hands over
- NITs: the ended var was captured by a closure (fixed); Done branch rarely seen (left); Skip waits for cancellation (left)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 4 WARNINGs, 0 CONVENTIONs, 4 NITs
- [BLOCKER] ContentView.swift:247 / BoardClient accountChanged - the sign-in's own account change stopped the list before its first read; nothing knocked --> FIXED (bf279f801e)
- [WARNING] BoardClient.swift - a mid-list start() left rows waiting for good --> FIXED (bf279f801e)
- [WARNING] BoardClient.swift - a failed read left askingEach on --> FIXED (bf279f801e, refined in iteration 4)
- [WARNING] SignInView.swift:467 - account-level acked dropped after the list ended --> DEFERRED: acting on it reopens the original bug (the app picks a computer by itself)
- [WARNING] ContentView.swift:259 - Ask again flashed the one-computer screen --> FIXED (bf279f801e)
- NITs: kosmosPlusRefused and macHeld read as not answering (left); settingsAllowRows comment (fixed); duplicate condition (left); finishAllowing did not reset allowNoList (fixed in iteration 4)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 5 WARNINGs, 0 CONVENTIONs, 5 NITs
- [WARNING] BoardClient.swift:2310 - a failed read fell back to the one-computer run --> FIXED (a5a5fb999b)
- [WARNING] BoardClient.swift:2318 - every computer asleep ended the list at once --> FIXED (a5a5fb999b): re-read and ask one that wakes
- [WARNING] ContentView.swift:246 - Continue on the one-computer screen skipped the list's end --> FIXED (a5a5fb999b)
- [WARNING] BoardClient.swift finishAllowing - none allowed, start() picks by itself --> DUPLICATE of iteration 1, deferred on the card
- [WARNING] tests - no BoardClient tests --> REJECTED: make() drives the real BoardClient; mutant controls failed their tests
- NITs: accountChanged with no session (fixed); askOne replaces earlier state (left); doc comment moved back (fixed); long comment (fixed in iteration 6); duplicate condition (left)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 4 WARNINGs, 0 CONVENTIONs, 7 NITs
- [WARNING] BoardClient.swift:2342 - Ask again ignored while the re-read slept --> FIXED (f39ea52930): again replaces the run
- [WARNING] BoardClient.swift:2269 - Skip does not withdraw the request on the computer --> DEFERRED: no withdraw route; on the card, comment 7341736526
- [WARNING] BoardLogic.swift settingsAllowRows - the computer in use could read Not allowed yet --> FIXED (f39ea52930)
- [WARNING] BoardClient.swift accountChanged - stopAllowing emptied the rows first (flash) --> FIXED (f39ea52930)
- [WARNING] ContentView wiring untested --> DEFERRED: SwiftUI wiring has no LogicTests harness; the decision moved into BoardClient in iteration 7
- NITs: loop not indented (fixed); refused remembered asked first (fixed); Done rarely seen, Release-carried sample state, force unwraps, long comment (left)

#### Iteration 6
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
- [WARNING] ContentView knock-again - the retry fired once only --> FIXED (dc1558443b): the list retries its own read
- [WARNING] ContentView scenePhase - no recovery on a return while the list was in charge --> FIXED (dc1558443b, corrected in iteration 7)
- [WARNING] BoardClient accountChanged - an ended list was not asked again --> FIXED (dc1558443b)
- [CONVENTION] plan did not record the loop's additions --> FIXED (dc1558443b)
- NITs: Skip cancellation latency (left); Skip only on the asking row (by design); settingsAllowRows comment garbled (fixed); large code at large type (left); auto-finish untested in UI (left)

#### Iteration 7
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 3 WARNINGs, 0 CONVENTIONs, 7 NITs
- [BLOCKER] ContentView.swift:550 - a return asked an ended list again, including a computer that said no --> FIXED (1b5b96a919): resumeAllowing acts only on an interrupted list and keeps its answers
- [WARNING] BoardClient.swift:2270 - a Settings Ask lives only as long as the generation --> DEFERRED: the row settles Not answering with Ask offered again, and a later Allow shows on the next read of the computers
- [WARNING] ContentView wiring untested --> FIXED in part (1b5b96a919): the decision to resume is now BoardClient.resumeAllowing, tested
- [WARNING] BoardClient.swift:2317 - phase left at kosmosPlusDown; an unreadable 2xx was not retried --> FIXED (1b5b96a919)
- NITs: Ask again knocked a sign-in-again cloud row (fixed); test comment (fixed); others (left)

#### Iteration 8 (reads the whole branch)
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- [WARNING] BoardClient.swift:1521 - an account change carried the old account's allowed rows --> FIXED after round 8 (b8e68985df): keep nothing; tested, mutant control failed
- [WARNING] BoardClient.swift:2304 - Skip waits on a cancelled call --> NO CHANGE: the live env's URLSession.data(for:) and Task.sleep are cancellation-aware (BoardClient+App.swift:28, :33)
- [WARNING] BoardClient.swift:2262 - a stray resume after stopAllowing --> FIXED after round 8 (b8e68985df): allowRunIsList reset; tested, mutant control failed
- NITs: duplicate condition and Done branch, sample state in Release, no VoiceOver announcement on change, repeated interruption marking (left)

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | BLOCKER | ContentView.swift:537 | BRANCH | return restarts the board mid-list | FIXED | 325259eede |
| 2 | 1 | BLOCKER | BoardClient.swift:2273 | BRANCH | Continue mid-ask leaves a row asking | FIXED | 325259eede |
| 3 | 3 | BLOCKER | ContentView.swift:247 | BRANCH | sign-in's account change stops the list | FIXED | bf279f801e |
| 4 | 7 | BLOCKER | ContentView.swift:550 | BRANCH | a return asks an ended list again | FIXED | 1b5b96a919 |
| 5 | 1 | WARNING | BoardClient.swift:2273 | BRANCH | none allowed, Continue asks by itself | DEFERRED | card 7341598667 |
| 6 | 3 | WARNING | SignInView.swift:467 | BRANCH | acked dropped after the list ended | DEFERRED | acting on it reopens the bug |
| 7 | 5 | WARNING | BoardClient.swift:2269 | BRANCH | Skip does not withdraw the request | DEFERRED | card 7341736526 |
| 8 | 5 | WARNING | ContentView wiring | BRANCH | wiring untested | DEFERRED | resume moved into BoardClient (iter 7) |
| 9 | 7 | WARNING | BoardClient.swift:2270 | BRANCH | Settings Ask tied to generation | DEFERRED | settles, re-askable, next read shows an Allow |
| 10 | 8 | WARNING | BoardClient.swift:1521 | BRANCH | old account's rows carried | FIXED | b8e68985df |
| 11 | 8 | WARNING | BoardClient.swift:2262 | BRANCH | stray resume after stop | FIXED | b8e68985df |

Every other WARNING is FIXED in the commit named in its iteration above.

### NITs (non-blocking, across all iterations)
- [NIT] SignInView.swift allowListSteps - allowDone && allowOpens == nil worked out twice; Done rarely seen because the list finishes at once (iterations 2, 5, 7, 8)
- [NIT] SignInView.swift:642,661 - allowList! force-unwrapped after a where clause (iterations 1, 3, 5, 7)
- [NIT] BoardClient.swift sink - macHeld, macRefused and kosmosPlusRefused all read Not answering (iterations 3, 7)
- [NIT] ContentView.swift - sample @State carried in Release (iterations 5, 8)
- [NIT] SignInView.swift allowRow - no VoiceOver announcement when a row changes; mixed indentation (iterations 7, 8)
- [NIT] BoardClient.swift runAllowList - interruption marked at five exits (iteration 8)

### Strengths (across all iterations)
- The run token with the generation guard: no late write lands in a newer list, and no row is left spinning (iterations 2 to 8)
- Board.settle is a small pure state machine: a late no cannot undo a skip, and an allow always counts (all iterations)
- The fake-world tests drive the real BoardClient, counting knocks per host; each fix has a mutant control that fails its test (iterations 5 to 8)
- Accessibility: one element per row, Skip and Ask as separate 44 pt buttons measured in UI tests, the code read a character at a time (all iterations)

### Rebase onto main after #9624 merged (2026-12-02T11:08:01Z)
The branch was stacked on #9624 (ef3b0ae8b0). After #9624 merged, its 18 commits were moved onto main b0ca1262cb with no conflicts; the code is unchanged and the diff now holds only this card's 12 files. Re-run on head 6632f23b91: 30/30 logic suites, the build, 6/6 UI tests passed (AllowList 2, SettingsComputers 1, TextSetup 3), pre-pr PASSED (77 test files and the gates), VALIDATION rc=0 AUDIT rc=0, tree clean. diff_hash recomputed against the new base.

### Rebase onto main ad67683835 (12-02)
Clean rebase (merge-tree exit 0, no markers). On d1b6ee39ad: 19 ios node files 119/119, 30/30 logic suites, the build, AllowList/SettingsComputers/TextSetup UI 6/6. On ad67683835, after CI's AttachMenuUITests red on the old merge base: the whole AttachMenuUITests class twice, 28/28, on this tree and on main alike. diff_hash recomputed for the rebased diff.
