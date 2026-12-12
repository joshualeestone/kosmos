# announced-10894: a live heavy-run announcement holds a test's inner run-tests.sh (#10894)

tools.shell-shard-4317 "#6791 review 2" starts tools/run-tests.sh with every KOSMOS_* and AGENT_WORKFORCE_* variable
dropped. That drops KOSMOS_ANNOUNCED_RUN and the machine-claim cookie, so under a cut or promote announcement (#10628)
the inner stub run waits behind it until the 120 s timeout, and the probe goes red (#10753, 12-11).

## The call
Give the inner run its own run-marker folder (KOSMOS_RUN_MARKER_DIR under the test's stub dir), as it already gets
KOSMOS_IGNORE_MACHINE_CLAIM and the suite and harness switches. A new arm writes a live announcement into the HOME the
run would otherwise read and asserts the stub run still finishes.

## Rejected
- Passing KOSMOS_ANNOUNCED_RUN through: it would let a test claim to be the announced run.
- A new switch in run-tests.sh to skip the announcement: the marker dir already isolates it, with no new code path.

## Measured
- The new arm is red with the marker line removed (held until the timeout) and green with it.
- grep: no other *.test.js that starts run-tests.sh drops KOSMOS_* by pattern; the others inherit the environment,
  so a run holding the machine claim passes its cookie on.

## Weakest premise
That the default marker folder is only ever $HOME/.cache/kosmos-run-markers. If a future change reads the announcement
from elsewhere, this arm goes red, which is the signal wanted.
