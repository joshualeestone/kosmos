# textsizewait-10068: TextSizeUITests timing on a loaded runner

Card: #10068 (TextSizeUITests red on main bac01f64fb, run 47510353626, job 145648855367).

## Finding (measured from the xcresult)
- `testTheRowIsOneStepperAndAStepGrowsThePreview` failed on both tries at "the row's value at the default".
- All six app hierarchies captured in that test (setup and teardown, both tries) show `settings-text-size-row`
  with value `100% (default)` and no `settings-text-size-reset`. The failure-time snapshot holds the same value.
- So the app was right; the 5 s predicate wait missed it. The run was about 2x slower than green, and the failed
  3 s Reset wait (correct at the default) triggered XCTest triage collection before the value check.

## Change (test only)
- `resetIfNeeded`: return when the row already reads `100% (default)`; otherwise wait 10 s for Reset (tearDown's
  wait), tap it, and wait for it to go.
- `waitValue`: 15 s. An expectation returns at the match, so a pass costs nothing extra.

## Rejected
- A product fault in Settings > Text Size: every captured hierarchy contradicts it.
- Moving the test to another shard: the timing is the defect, not the shard.

## Validation
- No simulator boot on this Mac (Splinter, 2026-12-05 07:29). Focused node tests (every *.test.js that reads
  Swift or lists repo files) locally; the iOS UI shard runs in CI.
