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

The one change in the app is in KosmosApp.swift, Debug builds only: KOSMOS_SAMPLE_FILES_SORT_UNSET forgets the two saved sort orders.

## Finished looks like
- The pull request's UI run is green. "ui tests (sample board) 1/2" shows AgentActionsUITests (1), FilesSortUITests (2)
  and TextSizeUITests (4) run and pass; 2/2 shows DiagnosticSwitchUITests (3). A pass that skipped them is not a pass.
- Each change is here as reviewed (same patch-id, code files only), except the list lines of #10174 and the half of #10053, below.

## Set by hand
#10174's two lines in ios/tools/ui-sample.sh: main had reworded the line above and moved TextSizeUITests to the other half.
Main's words and places stay. April's two later commits, which never reached that pull request, are in: the class comes
off ios/tools/ui-not-on-ci.txt (a class is on one list or the other), and its comment gives the reason for its half.

FilesSortUITests is named in lazyfirst, so it runs in 1/2. Its own branch left it in 2/2 and named this move for when that
half nears its limit. It has: on 12-11 2/2 took 62.9 and 55.2 minutes (#10746, #10742) and 1/2 took 43.9 and 52.7, of 75,
and this class takes 4 to 5.5. Found by the review of this branch.

## When it opens
Pull requests #10746 and #10742 are green and go first. #10746 changes the same line of ui-sample.sh (lazyfirst) and the line above ours in ui-not-on-ci.txt. A pull
request's first push runs the whole iPhone UI suite, so this one opens after those two have merged and it is rebased on
them: one run, not two. The four old pull requests close with a link after this one has merged, not before.

## Rejected
- Four pull requests: four UI runs of four hosted Mac jobs each, for changes no person sees.
- Adding PR #10187 (already running its own) or #10751 (red for a reason of its own): a red there would hold these.

## Weakest premise
That the added minutes fit. 1/2 gets FilesSortUITests (4 to 5.5 minutes in three jobs) and AgentActionsUITests (under one), so
about 49 to 60 minutes of 75 by adding past jobs up; this branch itself is not measured until its own run.
If the run goes red, the four branches still exist and can be split out again.
