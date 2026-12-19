# launchhang-10478: a retry that hung inside the app launch is APP DID NOT LAUNCH too (kosmos#10478)

Card: kosmos#10478 (claimed:icecreamkitty). Splinter 12-19 00:11 asked me to push it as far as it goes without its event.

## What happened after the first slice (PR #10483, merged 12-09)
Run 49083655211, job 151011267873 (12-13, PR #10965, touches only task logic): `AIPoliciesUITests.testAIPoliciesRowOpensTheNativeList`,
first in shard 1/2. The first try failed "Timed out while launching application via Xcode" (65 s). The retry ran 420 s
and was stopped by the 7-minute allowance. The job said STILLRED and TIMED OUT, never APP DID NOT LAUNCH, and got no
new simulator. The result bundle (artifact ui-result-49083655211-1-0) shows both tries inside "Open io.kosmos.app >
Launch io.kosmos.app", the retry's only message "Test exceeded execution time allowance of 7 minutes": no step ran.
`launch_only` refuses any test with a try stopped at its allowance (review 2 of #10483: a hang can be the app's fault).

## Change (ios/tools/ui-sample.sh, inside the #10478 block)
- `launch_hung <Class.test>`: reads `xcrun xcresulttool get test-results tests` and `... activities --test-id` for each
  result bundle of the run (a bundle that does not hold the test is skipped). True only when, in every bundle that holds
  it, each failed try's messages are all the launch words or the allowance; across those bundles at least one try was
  stopped at the allowance and at least one said "Timed out while launching application"; and in each try any allowance
  stop is a DIRECT child of "Launch <app>" in the try's first step after setup, with no stop anywhere else in that try.
  Unreadable or anything else: false (a real red). Known conservative reads: a launch inside "Set Up", a try with two
  allowance messages, an unreadable first bundle.
- `launch_only`: a test with a try stopped at its allowance (its "exceeded execution time allowance" line, or such an
  error line) is decided by `launch_hung` alone. Every other test keeps the #10483 rule exactly (its now-redundant last
  line, the allowance refusal, moves to the top as that branch).

## Tests (ios.ui-sample-relaunch-10478.test.js)
- The fake xcrun answers xcresulttool from fixtures shaped like that run's bundle, and stays out of sim.txt.
- The 12-13 shape gets a new simulator, with and without the stopped try's "failed" line. Two tries both hung in the
  launch with no launch timeout anywhere stay red (review 2).
- Controls that stay real reds: an unreadable bundle, no bundle folder at all, a hang after the launch, a failed check beside the hang, a try with no
  message, the test missing from the bundle, no allowance try in the bundle.
- Summary: APP DID NOT LAUNCH only when the bundle shows the hang in the launch.
- Real data, a one-off check by hand (not in the repo: the bundle is a 7-day CI artifact): the helper run on the 12-13
  bundle itself said yes for that test, no for a passing test and for a missing one, before and after review round 1.
- Review round 1: the stop counts only inside "Launch <app>" in the try's first step after setup (several tests launch
  the app again later); after a relaunch, a bundle whose tries failed with launch words alone is consistent; fixtures
  for a later launch, a stop inside and outside, two stops with one inside, and the two-bundle summary. Review 2: a stop under the idle wait,
  two stops per try against none, the test id checked. Review 3: background assertion is not the timeout. Review 4: a
  log error line that is not a launch failure is a real red even with no bundle from the relaunch run.

## Weakest premise
Three sightings of this shape, all a first test on a cold simulator. It cannot be caused here (no simulator on the fleet
Mac); the hosted macOS CI is where it shows, and the card stays open for one live RELAUNCHED or APP DID NOT LAUNCH line.
