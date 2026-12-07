# uiready-9889: iPhone UI jobs on a pull request's first run and when it is ready (kosmos#9889, fix 5, the middle form)

Ruled by Splinter 2026-12-06: build it, shipped OFF. Switching it on is a later ruling after a week's recount.

## Finished looks like
- With the repository variable KOSMOS_IOS_UI_WHEN_READY unset, ios.yml behaves exactly as on main: every run tests the UI.
- With it "on": a pull request of this repo's own code runs uibuild, ui and uikit on its first run of ios.yml and on any
  push while it carries the label ui-ready; a push in between runs route, the logic tests and the simulator build only.
- A head whose UI jobs were skipped on purpose is marked ios-tested-tree PENDING, never success, so main's run and the
  merge pool do not take it for tested.
- tools/test-ci-ios-uiready-9889.sh runs the real step bodies and is in the shell suite (package.json test:shell).

## Decisions
- The label takes effect on the next push; the workflow does not start on a label. Starting on `labeled` would start a
  run for every label on every pull request, switch on or off, and a skipped run's checks could hide a red.
  Rejected: on.pull_request.types with labeled.
- "First" is "no other pull_request run of ios.yml for this branch since the pull request opened has FINISHED green or
  red", asked of GitHub. A run cancelled by the next push gave no verdict and does not count (review 1). Any failure to
  ask means the UI runs.
- A rerun of an in-between run stays skipped (the count still finds others). A rerun of the first run after a later push
  is skipped too; that run is superseded anyway.
- A second run on the same head (closed and opened again) keeps that head's own green record of the same key (review 1).

- After a red first verdict, the fixing push gets no UI run until the label is on (review 2: by design, said in the
  workflow's comment).

## Before the switch is turned on (not part of this change)
- A head pushed without the label ends ios-tested-tree PENDING and stays so. The fleet's merge watchers and the stranded
  report read any pending status as "still running" and would wait or flag for ever (review 1). They must learn to read
  that one status as "needs ui-ready" first. On the card.

## Weakest premise
That builders add the label and push. A forgotten label leaves a head pending, which is visible but waits on a person.

## Not measured
The step against real GitHub (the variable is off; the first live read is when it is switched on). The saving: the
card's count gives about 4,100 Mac-minutes a week as the realistic figure for the stricter form; this form saves less.
