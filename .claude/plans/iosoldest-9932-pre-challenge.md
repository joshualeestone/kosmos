---
pre_challenge: true
method: challenge-loop
branch: iosoldest-9932
diff_hash: 891fd191d3105b85d7912fdd69c9c8039788052fd7b73845b9d225ea84f9bf9d
validation: passed
subdir_audit: passed
timestamp: 2026-12-17T08:26:28Z
iterations: 5
converged: true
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
