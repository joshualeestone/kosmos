# uitests-batch: four iPhone UI test changes in one pull request

Asked by Splinter, 2026-12-11. Every change under ios/ needs a full iPhone UI run on hosted Macs before it merges. These
four change no line a person's app runs, so they share one run. Each was reviewed on its own branch; its plan and review
record are beside this file.

| was | card | owner | what it does | plan |
|---|---|---|---|---|
| PR #10053 | kosmos#8632 | April | FilesSortUITests: the Files sort driven on an agent's and a project's Files | filesortui-8632.md |
| PR #10174 | kosmos#8955 | April | AgentActionsUITests, restart and remove each ask first, runs on CI | agentactionsci-8955.md |
| PR #10518 | kosmos#9889 | PigeonPete | DiagnosticSwitchUITests opens the app two times fewer | uifast-9889.md |
| PR #10581 | kosmos#10404 | Angel | TextSizeUITests reaches an older message with slow drags, never a fling | textsizeswipe-10404.md |

The one line in the app is in KosmosApp.swift, Debug builds only: KOSMOS_SAMPLE_FILES_SORT_UNSET forgets the two saved sort orders.

## Finished looks like
- The pull request's UI run is green. "ui tests (sample board) 1/2" shows AgentActionsUITests (1) and TextSizeUITests (4)
  run and pass; 2/2 shows FilesSortUITests (2) and DiagnosticSwitchUITests (3). A pass that skipped them is not a pass.
- Each change is here as reviewed (same patch-id, code files only), except the list lines of #10174, below.

## Set by hand
#10174's two lines in ios/tools/ui-sample.sh: main had reworded the line above and moved two classes between the halves.
Main's words and places stay. April's two later commits, which never reached that pull request, are in: the class comes
off ios/tools/ui-not-on-ci.txt (a class is on one list or the other), and its comment gives the reason for its half.

## When it opens
Pull requests #10746 and #10742 are green and go first. #10746 changes the same line of ui-sample.sh (lazyfirst). A pull
request's first push runs the whole iPhone UI suite, so this one opens after those two have merged and it is rebased on
them: one run, not two. The four old pull requests close with a link after this one has merged, not before.

## Rejected
- Four pull requests: four UI runs of four hosted Mac jobs each, for changes no person sees.
- Adding PR #10187 (already running its own) or #10751 (red for a reason of its own): a red there would hold these.

## Weakest premise
That the added minutes fit. 1/2 gets AgentActionsUITests and #10746's FirstAgentUITests, 2/2 gets FilesSortUITests; none
has a measured hosted time on today's split. The halves were forecast at about 41 and 45 minutes of a 75 minute limit.
If the run goes red, the four branches still exist and can be split out again.
