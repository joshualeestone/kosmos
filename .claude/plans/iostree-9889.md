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
- `route` (ubuntu, seconds) gains a step `tested` and an output `skip`. On a push to the default branch it reads, from
  GitHub, the tree of `ios/` and the blob of `.github/workflows/ios.yml` at the pushed commit (the key), finds the
  merged pull requests the commit belongs to, and reads the status `ios-tested-tree` on each one's head. A success
  status whose description is exactly the key: `skip=true`, with a notice naming the run in the status target.
- `build` and `uibuild` run only when `needs.route.outputs.skip != 'true'` (and still when route failed: its outputs
  are then empty). `ui` and `uikit` need `uibuild`, so they are skipped with it.
- A new last job `tested` (ubuntu) runs only in this repo's own pull_request runs and only when build, uibuild, ui and
  uikit all passed. It writes the status on the pull request's head: the key in the description, the run in the target.
  It is the only job that may write a status; a failure there fails nothing.
- The same guard as the relay's (kosmos#8827), narrowed from the whole tree to what this workflow's path filter names.

## Rejected
- The whole repository tree as the key (the relay's rule): almost every merge to main changes something outside ios/,
  so it would almost never match, and the workflow already says by its path filter that only ios/ and itself matter.
- Recording from inside the last Mac job: there are four last jobs (two matrices); a job that needs all of them is the
  only place that knows every one was green.
- A red record when a later run on the same head fails: not built. See the weakest premise.

## Tests
- `tools/test-ci-ios-treeskip-9889.sh` (in `test:shell`): the real bodies of both steps, from the parsed workflow, under
  GitHub's shell flags, against a stub gh. 30 checks: the one skip case and each way to not skip (another event, another
  branch, another ios tree, another ios.yml, no record, unreadable record, no pull request, failed lookups, an answer
  that is not a sha, a record one character longer); the record step's write and its refusals; that what one half
  writes the other accepts; the wiring; three controls (a body that never skips, one that always skips, a prefix match).
- `tools/test-ci-ios-route-8993.sh`: its pinned condition on `build` updated.
- Checked against GitHub by hand, 12-04: the tree and blob lookups return what `git rev-parse <sha>:ios` returns, for a
  main commit and for a pull request's merge commit.

## Not shown, and what will show it
- The workflow on GitHub itself: the two `if` expressions, the record job's implicit "needs passed" across two
  matrices, and the status write with this token. This pull request's own run exercises the pull request half (route
  says "tests", the record job writes after the UI jobs). Main's run after its merge is the first real skip: it must
  show the notice and no Mac job. I read both and put the result on the card.
- `commits/<sha>/pulls` for a rebase-merged commit: the relay relies on the same call daily; not re-measured here.

## Weakest premise
That a green record stays true. The status is written once, by a green run, and never withdrawn: if a later run on the
same head and the same key goes red (a real intermittent failure, not a slow Mac), main still skips. The relay has the
same property. What would change my mind: one case where main's run caught a failure that a green pull request run on
the same tree had passed; then the record should carry the run attempt and be cleared by a red.

## What is given up, said plainly
The logic suites also read `web/index.html` and `engine/*.js`. Those are not in the key, exactly as they are not in the
workflow's path filter; kosmos#7084 covers them in the board's node suite on every validation.
