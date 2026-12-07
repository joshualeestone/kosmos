# uiready-9889: iPhone UI jobs on a pull request's first run and when it is ready (kosmos#9889, fix 5, the middle form)

Ruled by Splinter 2026-12-06: build it, shipped OFF. Switching it on is a later ruling after a week's recount.

## Finished looks like
- With the repository variable KOSMOS_IOS_UI_WHEN_READY unset, ios.yml behaves exactly as on main: every run tests the UI.
- With it "on": a pull request of this repo's own code runs uibuild, ui and uikit on its first run of ios.yml and on any
  push while it carries the label ui-ready; a push in between runs route, the logic tests and the simulator build only.
- A head whose UI jobs were skipped on purpose is marked ios-tested-tree FAILURE with the words UI NOT TESTED, never success and never pending, so main's run and the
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

## The reader question (was: before the switch is turned on)
- DECIDED 2026-12-06 (Splinter asked for the reader question to be settled): a skipped head reports a RED status, not
  pending. Review 1 found that merge watchers and the stranded report read any pending status as "still running"; a
  sweep found more than thirty such readers on the fleet Mac, most of them one agent's own script. Every one already
  reads a red as "not mergeable, read it". So no reader has to change.
  Rejected: pending (every reader waits), no status at all (the checks read all green and an untested head could be
  merged), a second status name (it would stay red on a head that later went green unless written on every run, switch
  off included). Weakest premise: that a red on every in-between push is read, not rerun or "fixed".

## Weakest premise
That builders add the label and push. A forgotten label leaves a head red with words that say what to do; it waits on a person.

## Not measured
The step against real GitHub (the variable is off; the first live read is when it is switched on). The saving: the
card's count gives about 4,100 Mac-minutes a week as the realistic figure for the stricter form; this form saves less.
