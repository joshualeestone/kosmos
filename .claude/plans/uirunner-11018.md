# uirunner-11018: let each iPhone UI half run on our own runners when the switch names it

Card: kosmos#11018 (measurement of 12-13 and the recommendation are on the card). Splinter 15:20 CST 12-13: build the PR (no effect until the variable names a half); once merged, try ONE half first, after posting the Agent1s box's free memory and disk; the second half goes to him first.

## Where things stand

- `.github/workflows/ios.yml`'s route job already sends the logic `build` to the self-hosted Mac (label kosmos-ci, or KOSMOS_CI_IOS_LABEL) when KOSMOS_CI_IOS_JOBS names `build`, test.yml's kill switch KOSMOS_CI_RUNNER is `on`, and the code is this repo's own (kosmos#8993). The variable reads `build` since 12-08.
- The four UI halves (`ui` 1/2, 2/2 and `uikit` 1/2, 2/2) always ran on macos-latest. On 12-13 they were 81% of hosted-Mac minutes (2981 of 3681) and waited a median 73 to 123 minutes, while both kosmos-ci runners sat idle in 569 of the 906 minutes a Mac job waited.

## What changes

- route's decide step reads four more whole tokens in KOSMOS_CI_IOS_JOBS: `ui-1`, `ui-2`, `uikit-1`, `uikit-2`, one per half. Each is routed by exactly the rules `build` already has (kill switch `on`, own code, the label). It writes `ui1_runner`, `ui2_runner`, `uikit1_runner`, `uikit2_runner` (macos-latest unless named) and says in the log where each half runs.
- `ui` and `uikit` need `[route, uibuild]` and run each half where route said: `runs-on: fromJSON(matrix.shard == '1/2' && (ui1 || macos-latest) || (ui2 || macos-latest))`. Their `if` still reads uibuild alone, so a failed route skips no half: it gives no output and the half runs on macos-latest.
- A routed half first checks the runner has Xcode, its first-launch setup, an iOS runtime (the same check `build` has) and the Simulator's hardware keyboard off (ui-sample.sh refuses it on), after the #9889 early stop, which stays the first step. It then deletes any `kosmos-ui-sample-<pid>` simulator left on that runner's user whose process is gone or is no longer the UI test script (a half killed at its time limit; a pid reused since); one whose process is still that script is kept, so the sweep is safe even if two runners ever share a user (today they are kosmos-ci and kosmos-ci2). A failed preflight turns the half red with the fix named (take its token out); it does not fall back to macos-latest, as `build` does not, so the trial is watched.
- uibuild stays on macos-latest. A routed half whose Xcode differs from uibuild's (today 27.0 on the box, 26.6 hosted) builds the app itself; ui-sample.sh already does that, said in one line, never red for it.

Per half, not per job, because Splinter asked for one half first: both runners are on one Mac (#8761), so one booted simulator there is the trial.

## Tests

- tools/test-ci-ios-route-8993.sh: the wiring (route outputs, needs, runs-on per half, the preflight, uibuild still hosted) and 14 cases on the REAL decide body (12 routings plus the log line and the warning) (nothing named, today's `build`, one half, two, all five, bare `ui`/`uikit` name nothing, whole tokens only, a fork's PR, the kill switch off, the label, the log line, the refused-label warning), with a control (the uikit-1 line removed moves nothing); a label routes to its own letter, so a half ignoring KOSMOS_CI_IOS_LABEL fails. Three committed wiring mutants the check refuses, each for its own reason (uikit's halves swapped, ui's `if` reading route, a half with no macos-latest fallback). ui's preflight body run under bash -e with a stand-in xcrun, xcodebuild and defaults (uikit's copy pinned equal to it). The stand-in xcrun fails `simctl shutdown` on a shut-down device as simctl does (exit 149), so the case covers a booted leftover and a shut-down one; it cannot model anything else simctl does on a real Mac. The preflight deletes both leftovers, exits 0, and keeps a live run's and every other device (red with the shutdown's `|| true` removed), refuses a hardware keyboard, and three controls: without the sweep loop nothing is deleted; without the live-run check the running half's simulator is; with a check that the pid merely exists, a reused pid keeps its leftover. The live script is a stand-in blocked on a fifo, named ui-sample.sh (no sleep in the test).
- Pins updated for `needs: [route, uibuild]`, each with its reason kept: tools/test-ci-ios-treeskip-9889.sh, tools/test-ci-ios-uiready-9889.sh (ui and uikit still follow uibuild alone in their `if`), ios.uibuild-8993.test.js, ios.ui-classes-on-ci-9815.test.js (its mutant now adds a different job: route is allowed because ARM_IF never reads it).

## Not done here

- Setting the variable. That is a change to the Agent1s box and is Splinter's (#11018 has the box's memory and disk read at 15:21 CST).
- uibuild on the self-hosted Mac (3.5 min a run, 2% of hosted minutes).

## Weakest premise

Not yet seen: a simulator booting under the runner's launchd service on that Mac (only `build`, which boots none, has run there).

That a simulator half runs on the Agent1s box at about the hosted speed beside a node shard. Unmeasured; the trial of one half is the measurement. With Xcode 27.0 there against uibuild's 26.6, the half also builds the app itself, beside a node shard, against a 75-minute limit sized for hosted halves of about 45 minutes with the shared build: the first trial's duration is read and posted on #11018 before a second half is named.

Known residual: a half killed at its time limit can also leave ui-sample.sh's mktemp build folder in that user's TMPDIR. macOS clears TMPDIR files older than three days; the before and after disk reads on #11018 will show whether that is enough.
