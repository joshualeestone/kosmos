# fasttype-10145-run: measure on hosted Macs whether the iPhone room box loses keys at full speed (kosmos#10145)

A measurement, not a change to ship. Draft PR, never merged: it exists only because ios.yml runs on pull requests and
this Mac runs no simulator.

## Finished looks like
- The four hosted UI jobs (lazy list 1/2 and 2/2, UIKit list 1/2 and 2/2) each run FastTypeUITests: the same line typed
  20 times into an empty room box and an empty chat box, one typeText each. Their results (how many rounds came out
  wrong, and at which character) are written on #10145, and the PR is closed unmerged.

## What it changes, on this branch only
- ios/KosmosUITests/FastTypeUITests.swift: the opt-in check (from fasttype-10145, 12-06), unchanged.
- ios/tools/ui-sample.sh: every half runs only FastTypeUITests:2 (not with --build-only), and the test env gains
  TEST_RUNNER_KOSMOS_FASTTYPE=1 on both xcodebuild lines. Marked MEASUREMENT RUN ONLY.

## Reading the result (from the test's own header)
- Room wrong, chat right on the same run: the room's box. Both wrong at about the same rate: XCTest's typing.
  Wrong answers clustered at character 2: the Post button replacing the microphone.
