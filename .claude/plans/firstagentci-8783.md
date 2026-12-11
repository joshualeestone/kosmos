# firstagentci-8783: FirstAgentUITests runs on CI (kosmos#8783 item 2)

## Finished looks like
FirstAgentUITests (kosmos#8954's two checks: Make an agent on the empty Agents tab, native and board) runs in a CI
iPhone UI job, and its first green run closes #8783 item 2.

## Change
- ios/tools/ui-sample.sh: `FirstAgentUITests:2` joins the lazy arm, in 2/2 (it is not named in lazyfirst).
- ios/tools/ui-not-on-ci.txt: its "not yet sized" line goes.

## Why 2/2
On the last main runs (12-08 and 12-09) 2/2 ran 45 to 53 minutes and 1/2 ran 37 to 66, against a 75-minute limit. The class
is two checks with a 4 s reading wait each, about a minute.

## Checked
- The iPhone list tests pass: classes-on-ci-9815, shard-9582, shard-8453, tally-7609, zeroran-9811, halfstop-9889.
- With --shard 2/2 the class is listed, and with 1/2 it is not.
- Control: with the class in no list, classes-on-ci-9815 fails, naming it.
- The sizing is this pull request's own ui tests (sample board) 2/2 job (on Baron's UI line, not on the fleet Mac).

## Weakest premise
"About a minute" is read from the test's waits, not measured. If the 2/2 job comes in near its limit, the class moves to 1/2.
