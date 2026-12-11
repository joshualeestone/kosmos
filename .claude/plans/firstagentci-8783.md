# firstagentci-8783: FirstAgentUITests runs on CI (kosmos#8783 item 2)

## Finished looks like
FirstAgentUITests (kosmos#8954's two checks: Make an agent on the empty Agents tab, native and board) runs in a CI
iPhone UI job, and its first green run closes #8783 item 2.

## Change
- ios/tools/ui-sample.sh: `FirstAgentUITests:2` joins the lazy arm, in 1/2 (named in lazyfirst).
- ios/Kosmos/NewAgentPicker.swift: the sample's comment no longer says "design shots only", since a CI job now needs it.
- ios/tools/ui-not-on-ci.txt: its "not yet sized" line goes.

## Why 1/2
ui-sample.sh's own forecast after kosmos#10582 (which moved KeyboardSlideUITests back to 2/2) is about 41 minutes of tests
in 1/2 and 45 in 2/2, against a 75-minute limit. The class is two checks, each a cold launch plus a 4 s reading wait, with
one retry on failure: about 1 to 3 minutes.

## Checked
- The iPhone list tests pass: classes-on-ci-9815, shard-9582, shard-8453, tally-7609, zeroran-9811, halfstop-9889.
- With --shard 1/2 the class is listed, and with 2/2 (or either --uikit half) it is not.
- Control: with the class in no list, classes-on-ci-9815 fails, naming it.
- The sizing is this pull request's own ui tests (sample board) 2/2 job (on Baron's UI line, not on the fleet Mac).

## Weakest premise
"1 to 3 minutes" is read from the test's waits, not measured. The PR's first ui tests (sample board) 1/2 job measures it;
if that half comes in near its limit, the class moves to 2/2.
