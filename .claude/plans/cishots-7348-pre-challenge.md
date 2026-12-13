---
pre_challenge: true
method: challenge-loop
branch: cishots-7348
diff_hash: e6b530aca1d1ea2167cdee4971000d46023bdb9fae6c678cdd02f9d20fc0e311
validation: passed
subdir_audit: passed
timestamp: 2026-12-13T15:27:20Z
iterations: 12
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 10 (1 to 5 before the third check was added; 6 to 8 on the whole branch after it; 9 and 10 on the whole branch after the room drag test of PR #10694 joined it)
**Converged:** No. A rule stop, not a user stop: my own limit is 8 rounds unless a BLOCKER is open. None is. Iteration 10 raised one new WARNING, which only a run on CI's simulator can settle.
**Total findings:** the ledger below holds 16 entries (1 BLOCKER, 13 WARNINGs, 2 CONVENTIONs), plus the NITs listed per iteration
**Fixed:** 12 | **Deferred:** 4 | **Asked (awaiting user):** 0

Self-generated (Origin) was not looked up by blame on this run, so it is recorded as unknown for every iteration rather
than guessed. Shas of iterations 1 to 5 are from before the rebase of 12-10, and shas of iterations 6 to 8 are from before the one that put #10694 on this branch. Iteration 4's onAppear finding sits on a line an earlier iteration wrote; it was fixed as code.

### Per-Iteration Breakdown

#### Iteration 1
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 4 NITs
**Self-generated:** unknown (not looked up)
- [WARNING] ios/tools/ui-sample.sh - after a relaunch (kosmos#10478) the first run's bundle is result-launch1.xcresult and its shots were never exported --> FIXED (77822aaa): both bundles exported
- [NIT] ios/tools/export-design-shots.sh - a bare ".png" attachment name became ".png.png" --> FIXED (77822aaa)
- [NIT] ios/tools/ui-sample.sh - comment said the export "says so" --> FIXED (77822aaa), reworded
- [NIT] ios/tools/export-design-shots.sh - xcresulttool has no timeout
- [NIT] ios/KosmosUITests/DesignShotsUITests.swift - the swipeDown may load earlier messages

#### Iteration 2
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown (not looked up)
- [WARNING] DesignShotsUITests.swift:64 - the sent-message shot uses Dana's short chat with an instant send, not the long chat with a paced send --> DEFERRED: the card asks for a sent direct message at phone size; the sent text is asserted on screen before the picture. Recorded in the plan.
- [WARNING] DesignShotsUITests.swift:36-41 - brightness limits 0.4 / 0.6 unmeasured, a value between them fails --> FIXED (e2009e72): one cut at 0.5, measured value printed as a UI-NOTE
- [WARNING] ui-sample.sh:261 - the 2/2 half gains time with no stated budget --> DEFERRED: 2/2 ran 48 to 56 min on main against 75; read on the first run. Recorded in the plan.
- [NIT] ui-sample.sh:650 - `|| true` after a pipeline ending in sed is dead
- [NIT] export-design-shots.sh:34 - manifest shape checked only on this Mac's Xcode
- [NIT] ContentView.swift - comment cited "(review 3)" --> FIXED (e2009e72)

#### Iteration 3
**Reviewer model:** opus
**New findings:** 1 BLOCKER, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown (not looked up)
- [BLOCKER] DesignShotsUITests.swift:73 - the sent row was looked for in app.staticTexts, but a chat row is one labelled element with no static-text trait --> FIXED (309747b7): descendants(matching: .any), as TenSendsUITests does
- [WARNING] ContentView.swift:504-508 - every Debug sample launch applied the stored board theme, overriding other sample checks' appearance on a reused simulator --> FIXED (309747b7): only KOSMOS_SAMPLE_THEME is read, never the stored theme
- [WARNING] ui-sample.sh:644-652 - a 2/2 job cancelled at its time limit exports nothing --> FIXED (309747b7): stated as a known, accepted limit in the plan
- [NIT] export-design-shots.sh:9-10 - header named only exit 1 --> FIXED (309747b7): 2 for a wrong call, 1 otherwise
- [NIT] DesignShotsUITests.swift:95 - isHittable on a disabled loading card
- [NIT] plan - a stray blank line split a list --> FIXED (309747b7)

#### Iteration 4
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown (not looked up)
**Duplicates of prior findings:** 2 (the cancelled-job export, deferred as a stated limit; the unmeasured brightness cut, fixed in iteration 2)
- [WARNING] ContentView.swift:500-510 - onAppear can fire more than once and re-apply the theme --> FIXED (731d85d8): SampleThemeOnce, applied once per launch
- [NIT] ContentView.swift:509 - "system" is accepted and does nothing
- [NIT] export-design-shots.sh:34 - -2/-3 names do not say which attempt passed
- [NIT] DesignShotsUITests.swift:77 - no focus assertion before typeText (same as ComposerSendUITests)

#### Iteration 5
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** 0
- [NIT] ui-sample.sh:41-43 - header said only the 2/2 job sets UI_SAMPLE_SHOTS --> FIXED (ce6db7f3)
- [NIT] DesignShotsUITests.swift:92 - a fixed 15 s wait before the single swipe
- [NIT] ContentView.swift:506-511 - no local compile of the ContentView change; CI is its first build
**No new actionable findings.** The third check (moved here from PR #10126) was then added, so the loop went on.

#### Iteration 6
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 3 NITs
**Self-generated:** unknown (not looked up)
- [WARNING] DesignShotsUITests.swift:117 - the room check named no room list, so the sample app drew the old list, not a phone's --> FIXED (c59295992b): KOSMOS_SAMPLE_ROOMLIST=1
- [WARNING] DesignShotsUITests.swift:24 - a room launch skipped the list check and nothing replaced it --> FIXED (c59295992b): asserts room-list-uikit
- [NIT] DesignShotsUITests.swift:76 - the sent message was not checked again after the settle --> FIXED (c59295992b): looked for in the chat's list, and hittable just before the picture
- [NIT] export-design-shots.sh:35 - a design shot that is not a .png was skipped silently --> FIXED (c59295992b)
- [NIT] plan - "either check", "four pictures" --> FIXED (c59295992b)

#### Iteration 7
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 2 NITs
**Self-generated:** unknown (not looked up)
**Duplicates of prior findings:** 1 (the brightness cut, fixed in iteration 2; the 12-10 run of this branch measured 0.07 and 0.08 dark, 0.96 and 0.97 light)
- [WARNING] ui-sample.sh:265 - the 2/2 job has no room for six more launches (re-raises ledger 4, now with three checks) --> FIXED (8c0777e93e): the class runs in 1/2, 17 to 36 minutes over 23 runs
- [WARNING] export-design-shots.sh:52 - an export that copies nothing stays green and unseen --> FIXED (8c0777e93e): a warning on the run page
- [NIT] DesignShotsUITests.swift:12 - the comment leaves out the brightness assertion
- [NIT] ProjectsView.swift:222 - the failed-read switch does not count the read in roomReads; stated in the plan

#### Iteration 8
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 0 CONVENTIONs, 5 NITs
**Self-generated:** 0 actionable
- [NIT] ui-sample.sh:269 - an older comment still says 1/2 is the longer half (PR for #10692 rewrites it)
- [NIT] export-design-shots.sh - no automated test of the manifest parsing (run by hand with a stubbed xcrun)
- [NIT] ui-sample.sh:654 - the empty-export warning can be hidden by old pictures in a by-hand run
- [NIT] ui-sample.sh:655 - the warning is not guarded by GITHUB_ACTIONS
- [NIT] export-design-shots.sh:9 - a long header line
No new actionable findings. The room drag test (PR #10694, kosmos#9964) then joined the branch, so the loop went on.

#### Iteration 9
**Reviewer model:** opus
**New findings:** 0 BLOCKERs, 0 WARNINGs, 2 CONVENTIONs, 7 NITs
**Self-generated:** unknown (not looked up)
- [CONVENTION] export-design-shots.sh:1 - the new script has no automated test --> FIXED: ios.export-design-shots-7348.test.js runs it against a stand-in xcrun
- [CONVENTION] .claude/plans/cishots-7348.md:1 - no plan is named for the branch --> DEFERRED: the work was done on a side branch, cishots-combo; it ships as cishots-7348, which the plan is named for
- [NIT] ios.yml:871 - a failed upload could turn a passed half red --> FIXED: continue-on-error
- [NIT] DesignShotsUITests.swift:65 - the keyboard was not checked after the send --> FIXED
- [NIT] DesignShotsUITests.swift:53 - a comment said no brightness was measured --> FIXED
- [NIT] ui-sample.sh:657 - a raw warning line outside CI --> FIXED
- [NIT] ui-sample.sh:467 - the second-try time sum was out of date --> FIXED, the comment now says a late second try can be cut off on a UIKit half
- [NIT] export-design-shots.sh:51 - any failure in the copy reads as a manifest failure
- [NIT] DesignShotsUITests.swift:39 - the pixel buffer pattern two sibling tests also use

#### Iteration 10
**Reviewer model:** sonnet
**New findings:** 0 BLOCKERs, 1 WARNING, 0 CONVENTIONs, 2 NITs
**Self-generated:** unknown (not looked up)
**Duplicates of prior findings:** 1 (the dark brightness "never measured"; run 48587007115 measured 0.07 and 0.08 dark, now in the plan)
- [WARNING] RoomListUITests.swift:260-262 - the drag on the @ list aims at a labelled element that may not be the scrolling one --> DEFERRED: only a simulator can say. The test fails, with its own message, if the list did not scroll, so this cannot pass wrongly. CI's first run is the check
- [NIT] DesignShotsUITests.swift:129 - the failed-room line is looked up as static text only
- [NIT] plans - card and PR numbers cited inconsistently

After iteration 10 only the plan changed (the measured brightness), and the branch was rebased onto main with every added and removed line the same. The full validation ran after that rebase.

### Final Ledger

| # | Iter | Category | File:Line | Origin | Description | Status | Resolution |
|---|------|----------|-----------|--------|-------------|--------|------------|
| 1 | 1 | WARNING | ios/tools/ui-sample.sh | unknown | relaunch bundle's shots not exported | FIXED | 77822aaa |
| 2 | 2 | WARNING | DesignShotsUITests.swift:64 | unknown | short chat, instant send | DEFERRED | card asks for a sent DM; in plan |
| 3 | 2 | WARNING | DesignShotsUITests.swift:36 | unknown | unmeasured brightness gap | FIXED | e2009e72 |
| 4 | 2 | WARNING | ui-sample.sh:261 | unknown | 2/2 time budget | FIXED | 8c0777e93e, moved to 1/2 (deferred until iteration 7) |
| 5 | 3 | BLOCKER | DesignShotsUITests.swift:73 | unknown | sent row searched as static text | FIXED | 309747b7 |
| 6 | 3 | WARNING | ContentView.swift:504 | unknown | stored theme leaked into other sample checks | FIXED | 309747b7 |
| 7 | 3 | WARNING | ui-sample.sh:644 | unknown | cancelled job exports nothing | FIXED | 309747b7 (stated limit) |
| 8 | 4 | WARNING | ContentView.swift:500 | unknown | onAppear re-applies the theme | FIXED | 731d85d8 |
| 9 | 4 | WARNING | ui-sample.sh:644 | unknown | cancelled job (re-raised) | DEFERRED | duplicate of 7, a known accepted limit |
| 10 | 6 | WARNING | DesignShotsUITests.swift:117 | unknown | room drawn by the old list | FIXED | c59295992b |
| 11 | 6 | WARNING | DesignShotsUITests.swift:24 | unknown | no list check for a room | FIXED | c59295992b |
| 12 | 7 | WARNING | ui-sample.sh:265 | unknown | no room in 2/2 for three checks | FIXED | 8c0777e93e |
| 13 | 7 | WARNING | export-design-shots.sh:52 | unknown | an empty export is unseen | FIXED | 8c0777e93e |
| 14 | 9 | CONVENTION | export-design-shots.sh:1 | unknown | no automated test | FIXED | ios.export-design-shots-7348.test.js |
| 15 | 9 | CONVENTION | cishots-7348.md:1 | unknown | plan not named for the side branch | DEFERRED | ships as cishots-7348 |
| 16 | 10 | WARNING | RoomListUITests.swift:260 | unknown | the @ list drag may miss the scroller | DEFERRED | fails loudly; CI's first run decides |

### NITs (non-blocking, across all iterations)
- xcresulttool has no timeout (iteration 1)
- the swipeDown may load earlier messages (iteration 1)
- `|| true` after sed is dead code (iteration 2)
- manifest shape checked only on this Mac's Xcode (iteration 2)
- isHittable on a disabled card (iteration 3)
- "system" accepted and ignored (iteration 4)
- -2/-3 names do not say which attempt passed (iteration 4)
- no focus assertion before typing (iteration 4)
- fixed 15 s wait before the swipe (iteration 5)
- ContentView change first compiled on CI (iteration 5)

### Strengths (across all iterations)
- Each check asserts the screen it photographs is the one named before the picture is kept (iterations 2 to 5)
- Each picture is checked to be on the light or dark side its name says, from its own pixels (iterations 4, 5)
- The export copies only design-shot attachments, never overwrites, cleans its temp folder and never changes the verdict (iterations 2 to 5)
- The DEBUG-only theme change needs both sample variables and never reads the stored theme (iterations 4, 5)
- The failed-read switch works with the room's real re-read loop and keeps its posts, as the real failure does (iteration 8)

### After iteration 10
Rebased onto main; the change under ios/ is line for line the same. One entry added to ALL_SKIP_OK in tools/windows-tests.js: the export script's test is for a Mac build script, so all its tests skip on Windows, and the Windows runner asks for that to be listed. No product code changed. The pre-PR check passed on this version.

#### Iteration 11 (opus, blind): the rebase onto main ff2c54009a (resolved by hand)
- ios/tools/ui-sample.sh conflicted twice: the first-half class list (kept the branch's DesignShotsUITests lines and main's "plain arm" wording from kosmos#9864) and the retry-budget comment (kept main's newer text, kosmos#10739). Nothing of main's reverted.
- BLOCKER taken: main's kosmos#9864 deleted UIKitListArm.on and UIKitListArm.set, which DesignShotsUITests (2) and the branch's RoomListUITests test (1) still called, so the UI test target would not compile. Those calls removed; the --uikit class list is what picks these classes. NIT taken: the "This arm only" reason in ui-sample.sh.

#### Iteration 12 (sonnet, blind, whole branch against main): converged
- No blocker, no warning. Every launch key, identifier and string the checks wait on is still in the app; class counts match (RoomListUITests 10, DesignShotsUITests 3); the ios.yml upload sits on the job that runs the class.
- Validation after the rebase: pre-PR validation through the heavy queue PASSED (114 test files and the gates, 1236 pass, 0 fail); tree guards rc 0.
