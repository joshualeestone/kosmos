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

## The label half (PigeonPete, 2026-12-07; ruled by Splinter 05:39, handed over by Mona Lisa 05:51)

**Ruling:** putting the label on must itself start the UI jobs on the head as it stands, so a builder who forgot it
adds a label and pushes nothing. Before the variable goes on: one pull request through the whole path (push without
the label; label on, no push; push after the label; merge only on green), and the control with the variable off.

**Why not `types: [labeled]` on ios.yml (rejected).** Three costs, the third found while designing it:
1. a run would start for every label on every iPhone pull request;
2. it would sit in ios.yml's concurrency group and cancel the run in flight;
3. a run whose jobs all stand down still writes a check per job, "skipped", and the pull request's list of checks
   shows the newest result per name. A label would write "skipped" over a red "logic tests + simulator build".

**What was built instead.**
- `.github/workflows/ios-ui-label.yml`: starts on `labeled` only, same paths as ios.yml, one job with a name of its
  own, a concurrency group of its own that is never cancelled. For the label `ui-ready`, the variable "on" and this
  repo's own code it finds ios.yml's run for the head, and: UI build not skipped or cancelled, nothing to do; else
  stop the run if still going, wait for it to end, and start it again. Anything it cannot do is a red job whose words
  say what to do by hand.
- `ios.yml`, route's ui step: the label is also read from GitHub as it is now (`pulls/<number>`), because a run
  started again carries its first event. True tests the UI; false goes on to the count as before; anything else is
  unsure and tests the UI. The two messages now say the label needs no push.

**Run here (at the first commit; the review sections below carry the later counts).** `tools/test-ci-ios-uilabel-9889.sh` (new, in `test:shell`) 27 arms; `tools/test-ci-ios-uiready-9889.sh`
43 (was 31); treeskip 72; route 19; pre-pr passed (64 test files and the gates). Fifteen mutants, each red: always
restart; cancelled counts as tested; no wait after the stop; a refused start is green; any head's run is taken;
unreadable jobs restart blindly; any label starts it; switch not needed; ios.yml's group shared; no wait for route;
the stop not sent; the live label ignored; unreadable labels skip the UI; the label matched loosely; ios.yml starts
on a label.

**NOT measured, and only the whole-path test can:** that GitHub lets the workflow's own token stop and start another
workflow's run (`actions: write`); that a run started again reads the repository variable and the label as they are
then; that its record step writes the head's status over the red one; and what the pull request's list of checks
shows while the run is going again.

**Given up, said plainly:** a run started again tests the merge it first checked out, not a fresh merge with main;
an in-between push's logic build that was still going is stopped and run again, so its minutes so far are spent twice.

**Weakest premise:** `pulls/<number>` is readable with the `pull-requests: read` that route already holds. If it is
not, every in-between push reads "labels could not be read" and tests the UI: safe, and the lever then saves nothing.
The whole-path test's first step shows which.

### Label half, review 1 (Sonnet, blind): NOT CONVERGED, three warnings, all fixed
1. Before route has ended GitHub lists the UI build as queued whether or not it will run, so "queued" was taken for
   "the UI jobs are there" and the job went green while route went on to skip them. Fixed: the job reads route's own
   job and waits until it has ENDED before reading the UI build at all. (The reviewer reasoned this from how GitHub
   lists jobs; it is not measured. The fix is right either way: it reads nothing until route has answered.)
2. A run started again joins ios.yml's group and would cancel a NEWER push's run if the head moved while the job
   waited. Fixed: the pull request's head is asked before the stop and again before the start; a moved head is left
   alone (the newer push's event carries the label), an unreadable one is red.
3. The concurrency group sat on the workflow, where every label takes a place and GitHub keeps one waiting run per
   group: another label could push a waiting ui-ready run out with no red line. Fixed: the group is on the job.
Nits taken: the helper no longer shadows a shell builtin; the two messages say "on (or off and on again)", for a
label that is already on. `tools/test-ci-ios-uilabel-9889.sh` is 35 arms; eight more mutants, each red.

### Label half, review 2 (Opus, blind, whole change): NOT CONVERGED, two warnings, both fixed
1. Between route ending and GitHub marking its dependants there may be a moment where the UI build is still listed
   queued; reading "queued" then as "it will run" could end green while the UI build goes on to be skipped. Fixed:
   after route ends, a UI build still queued (or not listed) is asked about SETTLE_TRIES more times (6, five seconds
   apart) before "queued" is believed. A UI build really waiting for a Mac stays queued and is left alone.
2. The arm for a run id that is not a number did not test that guard ("50 1" split into a valid 50). Fixed: the id is
   now "5x1", and the arm asserts it reaches no address. The mutant that deletes the guard is red.
Nits taken: a head's run not listed yet is asked about a few times before red; a jobs list with no route in it is
unreadable, never "run it all again"; "started" now says the run was ASKED to run again and that its route decides;
the head check is said to narrow the gap, not close it; "given up" names the finished logic build that runs again.
Nit left, said here: two ui-ready events seconds apart can leave the second red with by-hand words although the first
already started the run. Harmless; the words are wrong for that one case.

**NOT measured, added by this round:** whether a job whose `if` is false stays out of its job-level concurrency
group; how long GitHub takes to mark a skipped dependant after route ends (the 30 seconds allowed is a guess);
whether a run started again re-reads repository variables.

### Label half, review 3 (Sonnet, blind, whole change): NOT CONVERGED, two warnings (one cause), fixed
The settle reads shared the wait's count, so a route that ended on the last read the wait allowed skipped them and
"queued" was believed at once: green with no UI jobs. Fixed: the settle reads are a loop of their own with their own
count. New arm: route ends on the last allowed read (WAIT_TRIES 1), then the UI build is skipped: stopped and started
again. Nits taken: the summary file is cleared per arm; the header says a run stopped by hand is started again.
**NOT measured, added:** whether `paths` filters a `labeled` event as it does a push (if not, a ui-ready label on a
pull request with no iPhone change ends red "no ios run for this head" after about 30 seconds); a Dependabot pull
request's token is read-only, so there the start would be red with the by-hand words.
Mutants this round: no settle loop (red), settle sharing the wait's count (red), route wait off (red). A settle loop
with NO bound does not go red: it never ends, and the test hangs with it (found the hard way; stopped by hand). On
GitHub the job's 10-minute limit is what ends such a loop. No arm guards the bound itself.

### Label half, review 4 (Opus, blind, whole change): NOT CONVERGED, one warning, fixed
A run the label started again hours later can go all green and yet read no key (GitHub no longer serves its merge
commit); the record step then wrote nothing, so the head's red "UI NOT TESTED" stayed and only a push could clear it,
the very thing this change says is not needed. Fixed in ios.yml's record step: all green, no key, and the head's
ios-tested-tree is the red "UI NOT TESTED" one: a green is written over it whose words are no key, so main matches
nothing and tests the merge again. Any other state on the head is left as it was. Seven arms in
`tools/test-ci-ios-uiready-9889.sh` (50 in all).
Nits taken: a closed or merged pull request is left alone; a finished run that lists its UI build as still going is
unreadable, not "already there"; the job's limit is 15 minutes (its waits add up to 7); three comments corrected.
Nits left, said here: two pull requests on one head share the newest run of either; an unrelated later label writes
"skipped" over this job's own earlier red line (the red status on the head stays).
The reviewer, from memory and unmeasured: `paths` does filter a labeled event; the job's token with actions write
can run another workflow's run again.

### Label half, review 5 (Sonnet, blind, whole change): NOT CONVERGED, two warnings, both fixed
1. A run started again runs with the workflow file it BEGAN with, so a run from before this change cannot read a label
   put on later: it skips the UI jobs again while the label job said "started", green. (The same happens if the label
   is taken off meanwhile.) Fixed: after the start the job LOOKS. It waits for the new attempt's route to end; a UI
   build skipped again, or route's own notice saying so, is a RED job that says to push an empty commit. If it cannot
   see in time, it says so in a warning and gives no verdict.
2. The settle wait was a time bound: a UI build listed queued for longer than 30 seconds after route decided to skip
   would still be read as "it will run". Fixed with the one answer that does not depend on time: route's own notice
   ("UI JOBS SKIPPED, NOT TESTED ON THIS PUSH"), read from its job's annotations (`checks: read`). Said: stop and
   start at once. Not said: the settle reads go on as before.
Nits taken: any red on the head is replaced by the no-key green when a run is all green (a stopped attempt's red was
left before); the "no labels at all" arm now really has none; an arm for a UI build not listed after route ends.
Tests: label 57 arms, uiready 50. The job's limit is 20 minutes (waits add up to 10).
**NOT measured, added:** that a notice written by a step is readable at `check-runs/<job id>/annotations` with the
job's id, and at once. If it is not: before the start the job falls back to the settle reads; after the start it gives no verdict (a warning), never a green one.

### Label half, review 6 (Opus, blind, whole change): NOT CONVERGED, one warning, fixed
After the start, ONE read of "route ended, UI build queued or not listed, no notice" ended green with "its route took
the UI jobs". Fixed: a job that has not begun is never called taken. Queued or not listed is asked about again
(route's notice makes it red at once); the green verdict needs the UI build going or ended; anything unseen in time
is the warning with no verdict. Also from its nits: only the NEW attempt's jobs are read (by each job's own attempt
number), so an old skipped job is never "skipped again"; a run started again that was itself stopped (a newer push)
gives no verdict instead of a red telling the builder to push; route's live label read ignores case, as GitHub's
label names do. Label test 64 arms.
**Said plainly, with the variable UNSET:** the record step's new write is not behind the variable. An all-green run
that read no key, on a head holding a red ios-tested-tree, now makes one more read and writes a green with no key
(for example a hand "Re-run all jobs" after a red, once the merge commit is no longer served). It is true, and main
still tests. Everything else is as before when the variable is unset.
Nits left: one failed jobs read before the wait is a red job (safe, sometimes a false alarm); a later run that skips
the UI on a head holding the no-key green writes the red "UI NOT TESTED" back (true of that run).

### Label half, review 7 (Sonnet, blind, whole change): CONVERGED, no blocker, no warning
Nits left, all said by the reviewer and kept here:
- route ended, GitHub slow past 30 seconds to mark the UI build skipped AND the notice unreadable: "nothing to start
  (queued)" on a head whose UI did not run. The red status stays on the head, so it is not silent.
- a pull request opened with ui-ready already on: if ios.yml's run is not listed within 30 seconds the label job is
  red "no ios run yet", though that run's own event carries the label and tests the UI. A false alarm with words.
- more than 100 jobs in a run would hide the UI build from the read (not reachable today).
**The one thing that decides the whole feature, still NOT measured:** that the job's token may start another
workflow's run again. The whole-path test is its first measurement.
Seven rounds, one reviewer at a time, Sonnet and Opus alternating, every round on the whole change; rounds 1 to 6
each found one to three real defects, all fixed with an arm and a mutant.

### Baron's answer on red or pending (2026-12-07 06:39 CST, his merge gates)
RED stays. His pool and hand-merge gates count a check green only when it passes; a pending check makes a watcher wait
on the head with no end, and a red ends the wait and prints the check's name and link. Two things he asked for, both
now fixed points of this change:
1. the status name stays `ios-tested-tree` and its words start "UI NOT TESTED on this push". His pool will print that
   as "not yet tested, needs the ui-ready label", not as a failed test, and never rerun for it.
2. when the label runs the ios run again, the status must turn green on the SAME head, or his merge by matching head
   sees a stale red. The record step writes on the pull request's head, so it should; the whole-path test must SHOW
   it (step "label on: the status on that head turns green"), and it is not measured until then.
He is told when the variable goes on, not before the promote.
