# kosmos#9889 lever 4, C: main skips its iPhone run on an ios tree a green pull request run already tested

Picked by Baron on the card (comments 7420515863 and his note under it, 12-04): "build it first... It must print which
run it relied on, so a skip is named as a skip and never read as a pass."

## Finished looks like
A push run of ios.yml on main, for a commit that came from a merged pull request whose green pull_request run tested
exactly the ios folder and ios.yml main now holds, starts no Mac job, and says in a notice that it was SKIPPED, NOT
TESTED IN THIS RUN, with the run it relied on. Every other push run tests, as before.

## Why
One iPhone run holds hosted Macs for about 229 minutes. Main's own runs after a merge were 1,305 of 9,752 hosted Mac
minutes (13%) over 55 runs, 12-02 to 12-04 (my measurement on the card, comment 7420500465). When no other iPhone
change merged in between, main's run repeats the pull request's run file for file.

## How
- `route` (ubuntu, seconds) gains a step `tested` and an output `skip`. On the FIRST attempt of a push run on the
  default branch it reads, from GitHub, the tree of `ios/` and the blob of `.github/workflows/ios.yml` at the pushed
  commit (the key), finds the merged pull requests the commit belongs to, and reads the status `ios-tested-tree` on each
  one's head. A success status whose description is exactly the key: `skip=true`, with a notice and a summary line
  naming the run in the status target. A later attempt ("Re-run all jobs") always tests. The record counts only while
  the run it names reads finished, green, a pull_request run of that head by this workflow, at the moment main asks (review 3): a
  re-run still going, or one that went red and could not write its failure, makes main test. The step gives up
  after two minutes and fails nothing; the run then tests.
- `build` and `uibuild` run only when `needs.route.outputs.skip != 'true'` (and still when route failed: its outputs
  are then empty). `ui` and `uikit` follow uibuild's own result, so they are skipped with it and run when it passed.
- `nottested` (ubuntu) runs only on a skip. Its name is "NOT TESTED IN THIS RUN (...)", so the commit's list of checks
  says it, not only the inside of a green run.
- `tested` (ubuntu, last) runs at the end of every pull_request run of this repo's own code: success with the key (the
  one route read at the start of that run, from GitHub, for the merge commit it tests) when
  build, uibuild, ui and uikit all passed, failure otherwise, so a later red replaces an earlier green. It is the only
  job that may write a status; a failure there fails nothing in the run.
- The same guard as the relay's (kosmos#8827), narrowed from the whole tree to what this workflow's path filter names.

## Rejected
- The whole repository tree as the key (the relay's rule): almost every merge to main changes something outside ios/,
  so it would almost never match, and the workflow already says by its path filter that only ios/ and itself matter.
- Recording from inside the last Mac job: there are four last jobs (two matrices); a job that needs all of them is the
  only place that knows every one was green.
- Refusing a green reached by "Re-run failed jobs": the merge is decided on that same green, so main's run would be
  kept only as a second sample of a flaky test, which is not what it is for.
- More files in the key (web/index.html, engine/, server.js, test-support/): a change to any of them starts no ios run
  today, so main's run met them only by chance. The node suite's parity test is the net, and is widened here.

## Tests
- `tools/test-ci-ios-treeskip-9889.sh` (in `test:shell`): the real bodies of both steps, from the parsed workflow, under
  GitHub's shell flags, against a stub gh that answers with GitHub-shaped JSON run through the step's own --jq filter.
  72 checks: the skip case; each way to not skip (another event, another branch, a later attempt, another ios tree,
  another ios.yml, a red or pending record, another context, no record, an unmerged pull request, failed lookups, ios as
  a file, an answer that is not a sha, a record one character longer); the record step for all green and for seven
  not-green results; that what one half writes the other accepts; the wiring, by class (every job on a Mac); what the record's run reads now; six controls.
- `tools/test-ci-ios-route-8993.sh`: its pinned condition on `build` updated.
- `ios.board-parity-7084.test.js`: now also takes the top-level suite (it reads web/index.html and was outside the
  folder scan) and counts server.js and test-support reads.
- `ios/tools/ui-flaky-count.sh`: says what a skipped job can now mean.
- Checked against GitHub by hand, 12-04: the tree and blob lookups return what `git rev-parse <sha>:ios` returns, for a
  main commit and for a pull request's merge commit.

## Not shown, and what will show it
- The workflow on GitHub itself: the two `if` expressions, the record job's implicit "needs passed" across two
  matrices, and the status write with this token. This pull request's own run exercises the pull request half (route
  says "tests", the record job writes after the UI jobs). Main's run after its merge is the first real skip: it must
  show the notice and no Mac job. I read both and put the result on the card.
- How GitHub lists the halves of a matrix job skipped by its condition. Cancelled runs 47329608919 and 47322324964
  list each matrix once under its unexpanded name; I expect a skip to read the same, and `ui-flaky-count.sh` words
  that case. The first real skip confirms it.
- `commits/<sha>/pulls` for a rebase-merged commit: the relay relies on the same call daily; not re-measured here.

## Weakest premise
That the pull request's green is as good as main's would have been. Two things main's run did that a skip does not:
it was a second sample of every UI test (an intermittent failure retried away on the pull request is not met again),
and it met a new runner image or a web, engine or server.js change that landed in between. The first is what the flaky
counter is for, and it now has fewer main samples: a stated cost. The second is the parity test's job. What would
change my mind: a red that only main's run would have caught, twice in a month.

## What is given up, said plainly
- The logic suites also read `web/index.html`, `engine/*.js`, `server.js` and `test-support/mdtable-cases.json`, and
  their runners source `tools/ios-logic-build-cache.sh`. None is in the key, exactly as none is in the path filter.
- `ui-flaky-count.sh` reads main's runs only; skipped runs give it nothing.
- Every Mac validation's node suite now also compiles and runs the top-level logic suite in the parity test: 43 s
  measured on this Mac, 12-04 (the whole parity file 25 of 25).
- A pull request whose run was cancelled or red now also shows a red `ios-tested-tree` status on its head. A record
  that could not be written is a warning in a green job, never a red one.
- Nothing else: the key is read by route at the start of the pull request run and handed to the record job (review 2),
  so a run that ends hours later does not depend on GitHub still serving its merge commit.
