# kosmos#10478: a test whose app never launched gets a new simulator, and is named as that

Diagnosis and the sightings are on #10478 (comment 7515966321): 6 of 90 red iPhone UI jobs, 11-24 to 12-08, were red
only because the simulator timed out launching the app, and the summary printed it as a failed check.

## Changes
1. ios/tools/ui-sample.sh, after #9811's zero-ran retry: a relaunch block (between `# kosmos#10478 START` and `END`).
   When every still-red test is launch-only (`launch_only`), the simulator is replaced and only those tests run once
   more, within UI_SAMPLE_RELAUNCH_MAX (1) and UI_SAMPLE_RELAUNCH_BEFORE (2700 s), with a 420 s per-test allowance.
2. The same script's summary: APP DID NOT LAUNCH lines and annotation; the relaunch note on the PASS and FAIL lines;
   the last failure words after a relaunch; RELAUNCHED in place of FLAKY for a clean pass on the new simulator.
3. ios/tools/ui-flaky-count.sh counts RELAUNCHED.
4. Tests: ios.ui-sample-relaunch-10478.test.js (new); one pin widened in ios.ui-sample-zeroran-9811.test.js.

## Not changed
The workflow (it still decides by the PASS line), the tests themselves, and #9811's wording for a failed boot.

## Proof on CI
After the iPhone hold lifts (#10314): the next launch timeout should print the relaunch line and either RELAUNCHED or
APP DID NOT LAUNCH. Until one happens, the CI run proves only that the normal path is unchanged.
