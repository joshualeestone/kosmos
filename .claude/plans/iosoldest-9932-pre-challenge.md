---
pre_challenge: true
method: challenge-loop
branch: iosoldest-9932
diff_hash: 1ecd6577ea755267106bc598fe8bbb984d635e6789ae37db851e996766cef0f5
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T09:23:18Z
iterations: 8
converged: false
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 2, blind (Opus, Sonnet).
**Converged:** round 2 found no defect.

### Round 1 (Opus): 1 blocker, 3 should-fix, 4 nits
- [BLOCKER] every test in the new file skipped on Windows, so the windows job would go red. Taken: the workflow text checks run in a test with no skip.
- [SHOULD-FIX] simctl create's own words were hidden for every run. Taken: the last refusal is printed in the FAIL line.
- [SHOULD-FIX] --oldest had no floor at the app's deployment target. Taken: never below IPHONEOS_DEPLOYMENT_TARGET (16.0), with a 15.5 runtime in the stand-in.
- [SHOULD-FIX] "--only ," ran the whole UI target. Taken: refused.
- Nits taken: the failure line names the phones it tried; the workflow comment says a ui-sample.sh PR takes one more hosted Mac; a run by hand never cancels the nightly. Not taken: the hardware-keyboard preference on a dev Mac (it is the script's existing guard).

### Round 2 (Sonnet): no findings, 1 nit (not taken)
- The floor is the highest target's minimum; both targets are 16.0 today.

### Validation
- ios.ui-sample-oldest-9932.test.js 5/5; every ios.ui-sample-* file and engine/windows-tests-1777: 72 pass, 0 fail. Workflow lints (ci.main-runs-finish-4021, ios.ui-classes-on-ci-9815, every-test-runs, no-mac-shell-9889, node-platform-10135, shell-shard-4317, fixture-discipline, engine.reachable, pipefail-ratchet-8195): pass.
- Perturbed and red: --oldest taking the newest, the unknown-class refusal, the deployment-target floor.
- Nothing booted on this Mac: the stand-in xcrun answers the lists. The real run is this PR's own ios-oldest run on a hosted Mac.

### Iteration 3 (Sonnet, 12-11, the macos-15 move): No issues found
- Checked: the Xcode 26 picker against the macos-15 image's paths, including the .0 symlinks (it takes 26.3); --oldest caps at the selected SDK and floors at iOS 16, so it picks 18.5; the "e" then plain model fallback reaches a model iOS 18.5 accepts. [NIT] left: DEVELOPER_DIR is not needed beside a global xcode-select.

### Iteration 4 (Opus, 12-17, the iOS 17 commits 8ab6cc50c7 and fc6e35b650): 3 warnings, 1 convention, 2 nits
- [WARNING] .claude/plans/1329-acceptance-pre-challenge.md was still in this branch's diff, recording an OrbLogic fix that cece6ab426 undid. FIXED (980cdf04de): restored to main's.
- [WARNING] EndPullUITests traced every launch, the main iOS 26 runs included, where each trace line is a file write that can shift the timed pull checks. FIXED (980cdf04de): traced only when TEST_RUNNER_KOSMOS_UI_TRACE=1, which only ios-oldest.yml sets.
- [WARNING] ios/KosmosUITests/TextBox.swift: the 8 lookups by placeholderValue are unmeasured on iOS 17, where the box is a text view. DEFERRED: none of those classes is in the oldest-iOS job, and on iOS 26 the query finds the same box; the plan says to switch one to its label if it is ever drawn on iOS 17 and misses.
- [CONVENTION] the plan did not mention the text-box helper or the end-pull trace. FIXED (980cdf04de): two plan lines.
- [NIT] ui-sample.sh's trace heading named only keyboard checks. FIXED (980cdf04de). [NIT] the redundant per-launch trace key: gone with the change above.

### Iteration 5 (Sonnet, 12-17, at 980cdf04de): no new findings, converged
- [WARNING] the placeholder lookups on iOS 17: the same as iteration 4's deferral. Its example (ComposerSendUITests) matches by label, not placeholder, and passed on iOS 17.5 in runs 49979592573 and 49988678167.
- Checked: TEST_RUNNER_KOSMOS_UI_TRACE reaches the test process (ui-sample.sh runs xcodebuild with no env filtering); the main CI is untouched; the regexes are ERE and correct; the Swift and YAML are well formed.

### Validation (12-17, hash 891fd191d310 at 980cdf04de)
- validation_log_run_or_skip PASSED (queued-heavy "pre-pr iosoldest-9932"); subdir CLAUDE.md audit rc=0.
- ios.ui-sample-oldest-9932 5/5, ui-sample-relaunch-10478 8/8, ui-sample-shard-9582 6/6, uibuild-8993 7/7, ui-sample-crashed-11064 9/9.
- The oldest-iOS job itself stays red on iOS 17.5 (15 of 36), all of them #11349 (a drag never scrolls the list there), which is an app fault outside this card.

### Way 2 (Baron 12-17 m16020): the 15 drag checks expected to fail below iOS 18, naming #11349 (1546c7b9cf onward)

### Iteration 6 (Opus, at 1546c7b9cf): 3 warnings, 3 nits
- [WARNING] the workflow header's "WHAT GREEN CERTIFIES" no longer held below iOS 18. FIXED (80d0ee7c24): it says the 15 are excused and EndPull's two "does nothing" pulls pass either way.
- [WARNING] the room jump has no drag, so "a drag never scrolls" does not explain it. FIXED (80d0ee7c24): its own reason, unproven.
- [WARNING] the end-pull trace no longer prints for the excused end-pull checks. DEFERRED, documented in the plan and the workflow header: #11349 traces on its own branch.
- [NIT] the name said iOS 17 but covers iOS 16 too: renamed knownToFailBelowIOS18. [NIT] nothing shows what a green run excused: each call prints a UI-NOTE. [NIT] the plan said 33 tests: 36. All FIXED (80d0ee7c24).

### Iteration 7 (Sonnet, at 80d0ee7c24): 1 warning, 3 nits
- [WARNING] the room jump's UI-NOTE ran past ui-sample.sh's 200-character cut, losing "cause unproven". FIXED (1f283ce945): a short reason and the bare test name (longest line about 164).
- [NIT] nothing pinned the excused set. FIXED (1f283ce945): a test pins the count per class, below iOS 18 only, not strict (perturbed: removing one call turns it red). [NIT] the helper comment now says an excused check reads as passed. [NIT] EarlierPages setUp: not this diff.

### Iteration 8 (Opus, at 1f283ce945, the 8-round cap): 2 warnings, 3 nits, no blocker
- [WARNING] the pin test counts calls per class rather than naming the 15 methods, so moving a call within a class, into a shared helper, or into a comment would pass. DEFERRED: it catches a call in any other class and any change of count; the cases it misses are deliberate edits a reviewer sees, and all 15 calls are temporary (out when #11349 is fixed).
- [WARNING] the expected failure covers each excused check's opening controls and launch too, so below iOS 18 those 15 prove nothing. DEFERRED: that is what "excused" means in the workflow header; said in plain words on PR #10814 and #11349 rather than reopening the code past the cap.
- [NIT] the helper checks are presence-only regexes; [NIT] "drag checks" includes the room jump; [NIT] the header could say the excused set also decides what the job certifies. Not taken (cap).

### Validation at 1f283ce945
- ios.ui-sample-oldest-9932 6/6 (the new pin test included); full validation queued as "pre-pr iosoldest-9932 r8".
