# relhold2-10628: promote-run.sh announces itself (kosmos#10628, slice 2)

## Why
Slice 1 (PR #10645) added `queued-heavy.sh --announce` / `--announce-end`, and `KOSMOS_ANNOUNCED_RUN` exempts the
announced run's own processes. Used by hand, it asks a person to remember three things at a promote: announce, write
the variable inline in the promote command (a run-shell or ssh launch does not inherit it), and end it. A promote is
the 12-09 case (an ordinary run started between the GO and the promote's own gate), so the promote wrapper should do it.

## What
In `tools/promote-run.sh`, only when the gates are about to run (not on a rerun that skips them):
1. `queued-heavy.sh --announce "promote <V>"` (its default 50 min) (this checkout's `tools/queued-heavy.sh`; test seam
   `KOSMOS_PROMOTE_RUN_QUEUE`, refused without `KOSMOS_PROMOTE_RUN_TEST=1` like the other seams).
2. On exit 0: `export KOSMOS_ANNOUNCED_RUN="promote <V>"`, so promote-channel.sh and the gates it queues
   (queued-heavy.sh for the experience gate) are not held by it.
3. Exit 6 (another label is live): go on only if this run carries that label in `KOSMOS_ANNOUNCED_RUN`; otherwise stop
   before the gates (they would wait behind it). Any other failure: print one line saying the queue is NOT held, and
   go on. The same label already announced by hand is extended and left for its owner to end.
4. End it (`--announce-end`) as soon as the gates return, and again from the EXIT trap as a backstop (a stop, an
   error, a signal). Each end runs at most once.

## Decisions
- **50 min (queued-heavy's default).** Under relay CI's 60-min job limit, so an announcement a SIGKILL leaves behind
  lapses before it cancels held relay runs. Once the agent-spawn gate takes the machine claim, the claim keeps other
  runs out whatever the announcement does, so gates longer than 50 min stay covered from then on.
- **The cut is not changed.** release.sh already holds the machine claim through its steps (`step()`, the renewer),
  and the claim holds ordinary runs and capped relay runs alike. An announcement would add a 2-hour hold on top.
- **A failed announce does not stop the promote.** The hold is a convenience for the fleet; the promote is the work.
  Another live label does stop it, because its own gates would then be held.

## Weakest premise
That every process the promote starts inherits the environment. promote-channel.sh starts its gates as children;
one launched through launchd or ssh would not inherit `KOSMOS_ANNOUNCED_RUN` and would be held by its own promote
until the announcement runs out. Read in promote-channel.sh: its queue is `tools/queued-heavy.sh` run directly.

## Test
`tools/test-promote-run-10350.sh` gains arms with the real queued-heavy.sh on a private marker dir: the channel
stand-in records `KOSMOS_ANNOUNCED_RUN` and whether the announcement file is live while it runs; after the run the
file is gone (pass, hold, refuse, stop paths); a rerun that skips the gates announces nothing; another label already
live is carried (gates run under it) or stops the run (not carried); the same label by hand is left for its owner;
a failed announce is said; a TERM during the gates ends it through the trap.

## Review changes (challenge loop)
- Iteration 1: another label already live and not carried by this run now STOPS the promote before the gates (they
  would wait behind it), naming the label and both ways on; one this run carries is used. The same label announced
  by hand first is extended and left for its owner to end. --for dropped to the default 50. Stated, not changed:
  /bin/bash 3.2 dies on a TERM at once, so the trap ends the hold while promote-channel.sh may run on. The header
  documents the hold; the slow stand-in sleeps through perl; a failed announce (exit 5) is tested via the seam.
- Iteration 2: the wrapper keeps a marker (~/.cache/kosmos-promote-run/announced-<V>) while it holds the queue, so a
  rerun after a kill -9 or a reboot recognises its own leftover and ends it (a person's same-label announcement has no
  marker and is still left alone). An end that finds the announcement already lapsed says so plainly. The kill arms
  run quietly. Accepted, as stated in Decisions: gates past 50 min before the claim is taken are not covered.
- Iteration 3: the marker holds the epoch it was made and counts only while its announcement could still be live
  (55 min); a stale one is dropped, so a person's same-label announcement made later is never ended by this script.
  The marker goes only when the end succeeded or found the announcement lapsed. A live "promote <X>" that this script
  left (fresh marker for X, another version) is ended first and the announce tried once more, so a kill -9 of one
  promote does not stop the next. Mutants for all three are red.
- Iteration 4: the marker holds "<epoch> <pid>". A leftover is a marker under 50 min old (the announcement's own life,
  so it cannot have lapsed and been made again by someone else) whose run is gone; a run still alive owns its hold, so
  neither a rerun of the same version nor a promote of another version ends it. A failed marker write is said.
  Accepted, as in Decisions: gates past 50 min before the machine claim are not covered.
