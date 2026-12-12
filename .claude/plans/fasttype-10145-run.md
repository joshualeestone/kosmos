# fasttype-10145-run: measure on hosted Macs whether the iPhone room box loses keys at full speed (kosmos#10145)

A measurement, not a change to ship. Draft PR, never merged: it exists only because ios.yml runs on pull requests and
this Mac runs no simulator.

## Finished looks like
- The four hosted UI jobs (lazy list 1/2 and 2/2, UIKit list 1/2 and 2/2) each run FastTypeUITests: the same line typed
  8 times (cut from 20 so a test stays inside ui-sample's 420 s limit) into an empty room box and an empty chat box, one typeText each. Their results (how many rounds came out
  wrong, and at which character) are written on #10145, and the PR is closed unmerged.

## What it changes, on this branch only
- ios/KosmosUITests/FastTypeUITests.swift: the opt-in check (from fasttype-10145, 12-06), unchanged.
- ios/tools/ui-sample.sh: every half runs only FastTypeUITests:2 (not with --build-only), and the test env gains
  TEST_RUNNER_KOSMOS_FASTTYPE=1 on both xcodebuild lines. Marked MEASUREMENT RUN ONLY.

## Reading the result (from the test's own header)
- Room wrong, chat right on the same run: the room's box. Both wrong at about the same rate: XCTest's typing.
  Wrong answers clustered at character 2: the Post button replacing the microphone.

## Review 1
- 20 rounds could pass ui-sample's 420 s per-test limit on a hosted Mac (each key is a round trip): cut to 8.
  Four jobs give 32 room and 32 chat rounds per run.
- The job log carries only "N of 8 lines came out wrong"; the per-round character positions are in the uploaded
  xcresult artifact. A PASS means 0 wrong in both boxes; a SKIPPED line would mean the flag did not reach the test.
- The branch fails the repo's UI-class guard tests on purpose and must never merge: draft, titled DO NOT MERGE.

## Review 2
- A delete lost while clearing left "T" or "The", which the next round would have counted as a key lost at character
  2 (the very signature sought). Clearing now requires an empty box (or its placeholder) and reports any leftover
  separately, "not counted as typing".
- A box that would not empty failed the test before its report was attached. Now it stops the rounds and reports.
- The retry could turn a first failure green (FLAKY) and lose its count. On this branch: no retry, and every test
  has 20 minutes on both arms.

## Review 3
- The emptiness rule called "Te" or "Thee" empty (only a start of the line or its words counted as left over). Empty
  is now nothing, or exactly the box's own placeholder (field.placeholderValue).
- The report counts the rounds actually run, and a clearing leftover fails the test too, so its result bundle is
  uploaded; the report is also printed into xcodebuild's log.

## Review 4
- placeholderValue reads "" while the box still holds words, so reading it once could call an emptied box a leftover.
  Each box's placeholder is now named: "Message Spring catalogue" (room), "Message Dana" (chat), as the app draws them.
- Reading the result: a wrong word at a space is the simulator's autocorrect, not a lost key; a lost or doubled key
  shows as a character difference inside a word (the test quotes what the box read).

## Review 5
- No blocker. Accepted: a clean run leaves no count in the job log. It needs none: a PASS with no SKIPPED line can
  only mean every round ran with 0 wrong, since a stop or a clearing leftover now fails the test.
- Accepted: a key arriving more than 2 s late counts as lost (the question is what a person sees in that time).
