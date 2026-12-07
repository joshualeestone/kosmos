# iosone-8993: one routed iPhone logic build at a time on our own Macs

Asked by Splinter 2026-12-07 11:14 CST, after Josh ran Xcode's first-launch setup on the old Mac and its probe passed on both runners (run 47875933114). Card kosmos#8993.

## Why
Both kosmos-ci runners are on one Mac and both carry the label `kosmos-ci`, so with KOSMOS_CI_IOS_JOBS=build two logic builds can run there at once. That Mac showed macOS's out-of-application-memory box at 11:11 the same day.

## The call
The routed build asks for a label named by a new repo variable, KOSMOS_CI_IOS_LABEL, instead of `kosmos-ci`. The label is put on ONE runner through the API. Routed builds then queue on that runner in GitHub's ordinary queue. Unset, or any value that is not `kosmos-ci-<lower-case letters, digits, dashes>`, is `kosmos-ci`, as before. `ci-runner-setup.sh verify` names such an extra label and no longer calls it a problem.

## Rejected
- A concurrency group on the job. Reasoned from GitHub's documented rule, not measured here: a group keeps one job running and one waiting, and a newer arrival cancels the one waiting. That is a red job for no code reason.
- A wait step inside the job: it would hold the second runner idle while it waits, slowing the node suites the merge pool needs.
- Changing what `register` puts on a runner: the label is one API call on one runner, and a re-registered runner without it is caught by the order of work below (the variable is set only after the label is read back).

## Weakest premise
That one logic build beside one node suite fits in that Mac's memory. This change stops two logic builds at once, not that pair. A routed job dying beside a node suite means the variable goes off.

## Order of work at switch-on (after merge)
1. Add the label to one runner: POST repos/joshualeestone/kosmos/actions/runners/<id>/labels, read it back.
2. Set KOSMOS_CI_IOS_LABEL to it. 3. Read the first routed run's runner name.
To undo: delete the variable (both runners again), then the label.

## Measured
- tools/test-ci-ios-route-8993.sh: all passed, 35 ok. A first form of the label check used the range a-z and let `kosmos-ci-IOS` through (the test caught it); the letters are now spelled out.
- tools/test-ci-runner-setup-4601.sh: all passed, 279 ok. A first form failed 50 cases: grep finding nothing is rc 1 under pipefail and -e; fixed.
