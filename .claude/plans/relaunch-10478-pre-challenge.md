---
pre_challenge: true
method: challenge-loop
branch: relaunch-10478
diff_hash: 3086a4efaf0b77d858a73885e82bfd873e87bc6e40ece0218bdb85efe2b8e362
validation: pre-pr.sh PASSED on c24772e6f0 (529 pass, 0 fail, 06:06 CST)
subdir_audit: ios/tools/ui-sample.sh, ios/tools/ui-flaky-count.sh, ios.ui-sample-relaunch-10478.test.js, ios.ui-sample-zeroran-9811.test.js, .claude/plans/
timestamp: 2026-12-08T12:06:34Z
iterations: 4
converged: true
---

# kosmos#10478: a test whose app never launched gets a new simulator, and one still red that way is named as that

Measured 11-24 to 12-08: in 6 of 90 red iPhone UI jobs (3 on main), the whole red verdict was a simulator that timed out
launching the app, printed exactly like a failed check. Diagnosis and the sightings table are on #10478.

What it does, in ios/tools/ui-sample.sh after #9811's zero-ran retry:
- When EVERY still-red test failed only with the launch-timeout or background-assertion words (and every failed try left
  such a line, and none was stopped at its time allowance), the simulator is replaced and only those tests run once more.
  At most 1 test by default, not past 45 minutes into the script, and the rerun gets a 7-minute per-test allowance, so
  it fits the job's 75. Once only. Any other failure line is a real red and is never run again.
- A test still red only for a launch is printed APP DID NOT LAUNCH, with its own error annotation.
- A test that passed cleanly on the new simulator is named RELAUNCHED, not FLAKY; ui-flaky-count.sh counts it.

### Iteration 1 (Opus)
- [WARNING] the bare "Failed to launch" also matches a crash at launch. FIXED: a launch timeout line is required.
- [WARNING] "ran no step" is false for tests that relaunch the app partway. FIXED: "a launch timeout, not a failed check".
- [WARNING] after a relaunch the summary kept the FIRST failure words, hiding a real failure on the new simulator. FIXED: last words after a relaunch.
- [WARNING] a relaunched pass counted FLAKY. FIXED: named RELAUNCHED.
- [WARNING] the 75-minute sum held for one test, cap was 3. FIXED: cap 1 by default.
- [WARNING] the lazy arm has no per-test allowance, so a rerun could hang to the job limit. FIXED: the rerun gets 420 s.
- [NIT] #9811's first simulator not deleted again if both fire. FIXED. [NIT] a failed relaunch boot says "(for the second try)": not changed (pinned by #9811's test; the job is red either way).

### Iteration 2 (Sonnet)
- [WARNING] the launch words still held the bare "Failed to launch" prefix, so a timeout then a crash on the retry qualified. FIXED: only the timeout and background-assertion words (all 8 real sightings carry them, checked).
- [WARNING] a try that failed with no failure line, or was stopped at its allowance, beside a launch timeout qualified. FIXED: failure lines must be at least the failed tries, and no allowance stop.
- [NIT] RELAUNCHED invisible to ui-flaky-count.sh. FIXED: counted.

### Iteration 3 (Opus)
- [WARNING] a test that failed a real check on the new simulator and then passed on xcodebuild's retry was named RELAUNCHED. FIXED: a mark line before the relaunch run; RELAUNCHED only when no try failed after it.

### Iteration 4 (Sonnet)
- No BLOCKER, no WARNING. Two nits: the "(for the second try)" wording (as above), and line-count accounting errs toward a real red (the safe direction). Converged.

Tests: ios.ui-sample-relaunch-10478.test.js (8 tests) runs the block, the FAIL summary and the flaky report as bash
against a scripted xcodebuild and the real tally; 19 mutants over the four commits each turn it red. One pin in
ios.ui-sample-zeroran-9811.test.js widened to let the relaunch note follow the retry note on the PASS line.

Not proven here: that a new simulator gets the app running. That is seen on CI once the iPhone hold lifts (#10314).

- Plan file added after the gate (text only); hash reset to include it.
