# uilabeltests-9889: the ui-ready label starts UI test jobs that were stopped after a green UI build

Card: kosmos#9889 (fix 5, the label half).

## What was seen (2026-12-08)

Three iPhone pull requests had their runs cancelled after the UI build had ended green, so their four UI test jobs were cancelled. The label `ui-ready` was then put on each. The job `ios ui-ready label` ended green each time with "nothing to start: the ios run for this head has its UI jobs already (success)". The cancelled jobs were re-run by hand.

## Cause

The job's step decided from the `ui build (sample board)` job alone. Any ended UI build but a skipped or cancelled one read as "the UI is tested or being tested". The four test jobs were never read.

## The change

- `.github/workflows/ios-ui-label.yml`: when the UI build is green, the step reads the four UI test jobs of the run's latest attempt as one word.
  - going (one is queued or running): nothing to start.
  - ran (each ended green or red): nothing to start. A red test is a verdict; the label does not run it again.
  - untested (none queued or running, and one was cancelled or skipped, or none is listed): once the run has ended and the pull request's head is still this one, it asks GitHub for "Re-run failed jobs", which runs the cancelled and failed jobs again on the build the run already has. It says so, with the new attempt number.
  - A run still being stopped is waited for; one that does not end in time is a red job, nothing started.
  - A refused start is a red job that names "Re-run failed jobs" to press by hand.
- A UI build that ended red is unchanged: nothing to start. Its red is a verdict.
- `tools/test-ci-ios-uilabel-9889.sh`: the fake job list can hold the four test jobs; the case seen and its neighbours; a control that runs the step with the new read taken out and sees the old green "nothing to start".

## Decided, and what was rejected

- "Re-run failed jobs", not "Re-run all jobs": the build and the logic tests are green and cost Mac minutes; route is not asked again, and it had already taken the UI jobs in this run. Rejected: re-running everything, as the skipped-UI path does (there route must decide again, here it must not).
- No job list at all under a green build on a finished run is read as untested, never as green.
- Weakest premise: that GitHub's "Re-run failed jobs" always includes cancelled and skipped jobs under a green dependency. Measured today by hand on three runs (attempt 2 queued the four test jobs); not measured for a run whose test jobs were skipped but none cancelled.

## Not changed

- The first gap of the same day (a label on a pull request whose stored merge commit predates this workflow is heard by nothing) ends by itself and has no workflow run to put words in.
