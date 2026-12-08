# uilabeltests-9889: the ui-ready label starts UI test jobs that were stopped after a green UI build

Card: kosmos#9889 (fix 5, the label half).

## What was seen (2026-12-08)

Three iPhone pull requests had their runs cancelled after the UI build had ended green, so their four UI test jobs were cancelled. The label `ui-ready` was then put on each. The job `ios ui-ready label` ended green each time with "nothing to start: the ios run for this head has its UI jobs already (success)". The cancelled jobs were re-run by hand.

## Cause

The job's step decided from the `ui build (sample board)` job alone. Any ended UI build but a skipped or cancelled one read as "the UI is tested or being tested". The four test jobs were never read.

## The change

- `.github/workflows/ios-ui-label.yml`: when the UI build is green, the step reads the UI test jobs of the run's latest attempt as one word.
  - going (one is queued or running): nothing to start.
  - ran (none going or cancelled, and one ended red, or every one listed ended green): nothing to start. A red test is a verdict; the label does not run it again. How many are listed is not counted, since the halves may change.
  - stopped (none going, one cancelled): once the run has ended and the pull request's head is still this one, it asks GitHub for "Re-run failed jobs", which runs the cancelled and failed jobs again on the build the run already has. Then it LOOKS: it says "started" only once a UI test job of the new attempt is seen queued or running. Not seen in time is a red job.
  - unstarted (none going, cancelled or red; one skipped, or none listed): the run was stopped before the test jobs were made. It takes the existing "Re-run all jobs" path, which looks at the new attempt's UI build.
  - odd (any other conclusion): red, with words of its own. Never read as tested.
  - A finished run that lists a test job still queued or running is not a list to act on: red, as the UI build arm already did.
  - A run still being stopped, or whose test jobs are not listed yet, is waited for; one that does not settle in time is a red job, nothing started.
  - A refused start is a red job that names what to press by hand.
- A UI build that ended red is unchanged: nothing to start. Its red is a verdict.
- `tools/test-ci-ios-uilabel-9889.sh`: the fake job list can hold the test jobs, before and after a start; the case seen and its neighbours; cases where a new attempt starts no test job (red, never "started"); a control that runs the step with the reads taken out and sees the old green "nothing to start".

## Decided, and what was rejected

- "Re-run failed jobs" for cancelled test jobs, not "Re-run all jobs": the build and the logic tests are green and cost Mac minutes; route is not asked again, and it had already taken the UI jobs in this run. Measured on three runs on 2026-12-08: the failed-jobs attempt queued the four cancelled test jobs, and the job list of that attempt reads "going".
- Review round 1 changed the first design, which sent skipped and unlisted test jobs down the same path and said "started" on a new attempt number alone. "Re-run failed jobs" is not known to make jobs that were skipped under a green dependency, and no real run with that shape was found to measure. So those take the whole re-run. The new failed-jobs path says "started" only after it has seen a test job of a new attempt going. The older whole-run path looks too, but when it cannot see in time it still ends green with "asked to run again; not seen in time" beside a warning: that is how it was before this change, and it is not changed here.
- Weakest premise: that a skipped test job under a green UI build only happens when the run was stopped. If GitHub ever lists one for another reason, the label re-runs the whole run, which costs minutes and is never a false green.

- Review round 2: a job that ran into its 75 minute limit is listed as cancelled (ios.yml says so), so the label runs it again too. Kept on purpose: the label is somebody asking for the UI on this head, that job gave no verdict, and the two cannot be told apart from the job list. The cost is one more long job per label put on, by a person's own act.

- Review round 3, two things:
  - A label that lands while the run is still being stopped saw a test job running beside cancelled ones and read it as "going", a green "nothing to start" for a UI about to be untested. That mix is now its own word, "stopping": waited for, and red if it does not settle. An attempt started by "Re-run failed jobs" lists no cancelled job beside the going ones (measured on three), so the two are not confused. This narrows the gap and does not close it: between a stop being asked for and the first job turning cancelled, all test jobs still read as running, and GitHub shows no pending stop. The head stays red in that case and the label off and on again cures it.
  - Test jobs that were never made are NOT listed as skipped or absent, as round 1 assumed: on a run stopped before the matrix was filled in, GitHub lists them under the name as written in ios.yml (the matrix expression unfilled) and as cancelled. Measured under a cancelled UI build; the same under a green one is reasoned. A name of that shape now reads "unstarted" whatever its result, so it takes the whole re-run. The skipped and none-listed readings stay as a second net.

## Not changed

- The first gap of the same day (a label on a pull request whose stored merge commit predates this workflow is heard by nothing) ends by itself and has no workflow run to put words in.
