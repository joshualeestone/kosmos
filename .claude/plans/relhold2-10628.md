# relhold2-10628: promote-run.sh announces itself (kosmos#10628, slice 2)

## Why
Slice 1 (PR #10645) added `queued-heavy.sh --announce` / `--announce-end`, and `KOSMOS_ANNOUNCED_RUN` exempts the
announced run's own processes. Used by hand, it asks a person to remember three things at a promote: announce, write
the variable inline in the promote command (a run-shell or ssh launch does not inherit it), and end it. A promote is
the 12-09 case (an ordinary run started between the GO and the promote's own gate), so the promote wrapper should do it.

## What
In `tools/promote-run.sh`, only when the gates are about to run (not on a rerun that skips them):
1. `queued-heavy.sh --announce "promote <V>"` (its default 50 min) through this checkout's `tools/queued-heavy.sh`
   (test seam `KOSMOS_PROMOTE_RUN_QUEUE`, refused without `KOSMOS_PROMOTE_RUN_TEST=1` like the other seams).
2. On exit 0: `export KOSMOS_ANNOUNCED_RUN="promote <V>"`, so promote-channel.sh and the gates it queues are not held
   by it. The gates run in the background so their pid is known; a renewer re-announces every 10 min while they run
   (seam `KOSMOS_PROMOTE_RUN_RENEW`), because only the agent-spawn gate holds the machine claim.
3. A marker `~/.cache/kosmos-promote-run/announced-<V>` ("<epoch> <wrapper pid> <gates pid>", rewritten on each
   renewal) says this script made the announcement. A later run treats a live "promote <X>" as its own LEFTOVER only
   when the marker was renewed under 50 min ago and neither pid is alive: it ends it (same version: takes it over and
   ends it after its gates; another version: ends it first and announces again once). A marker with a live pid means
   that run still owns its hold: it is never ended by another, and a second promote of the same version stops before
   its gates. A stale marker of the same version is dropped.
4. Exit 6 (another label live, not a leftover of ours): go on only if this run carries that label in
   `KOSMOS_ANNOUNCED_RUN`; otherwise stop before the gates. The same label announced by hand (no marker) is used and
   left for its owner to end. Any other failure: one line saying the queue is NOT held, and the gates run anyway.
5. End it (`--announce-end`) as soon as the gates return, and from the EXIT trap as a backstop (lines to stderr there,
   so the verdict stays last). The marker goes only when the end succeeded or found the announcement lapsed.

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
`tools/test-promote-run-10350.sh` section 10, with the real queued-heavy.sh on a private marker dir and HOME: the gates
see the label and the live announcement; it is gone after pass, hold, refuse, a stop, TERM; renewed while the gates run;
kill -9 of the wrapper with the gates dead (rerun ends it) and alive (their hold kept); stale, 51-minute and live-pid
markers; another version's leftover ended first; another live label carried or stopping the run; the same label by
hand left to its owner; a failed announce and a failed end. Mutants for each rule are red.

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
  (55 min; iteration 4 made it 50); a stale one is dropped, so a person's later same-label announcement is not claimed.
  The marker goes only when the end succeeded or found the announcement lapsed. A live "promote <X>" that this script
  left (fresh marker for X, another version) is ended first and the announce tried once more, so a kill -9 of one
  promote does not stop the next. Mutants for all three are red.
- Iteration 4: the marker holds "<epoch> <pid>". A leftover is a marker under 50 min old (the announcement's own life,
  so it cannot have lapsed and been made again by someone else) whose run is gone; a run still alive owns its hold, so
  neither a rerun of the same version nor a promote of another version ends it. A failed marker write is said.
  Accepted, as in Decisions: gates past 50 min before the machine claim are not covered.
- Iteration 5: renewal every 10 min while the gates run (the later gates hold no machine claim); the gates' own pid
  in the marker, so gates orphaned by a kill -9 of the wrapper keep their hold; no read error for a missing marker;
  a lapse found while ending another version's leftover counts as ended. Found while testing it: the renewer's sleep
  held the run's stdout open after it was killed (a caller reading to EOF waited 10 min per run), so it sleeps in 5 s
  steps with no inherited output. What and Test above rewritten to match the code.
- Iteration 6: BLOCKER fixed. Backgrounding the gates made bash start them with INT ignored, so promote-channel.sh
  could not trap a Ctrl-C. They now start through perl with INT and QUIT back to default, and the wrapper passes INT,
  TERM and HUP on to them and waits before ending the hold (this also closes iteration 1's stated TERM gap). The
  renewer renews only an announcement still carrying the label (one ended by hand stays ended). A TERM stops it at
  once while it sleeps but lets a renewal in progress finish, so nothing is renewed after the end. Added from
  Splinter's 22:16 report: queued-heavy.sh refuses an unknown --option as the first argument (exit 2) instead of
  queuing it as "<what>" and running the next argument.
- Iteration 7: a second promote of the same version while one runs stops before the gates (it would have run its
  gates beside the first's, and whichever ended first ended the hold under the other). The pass-on traps go in
  before the gates start; the EXIT trap ignores further INT/TERM/HUP while it ends the hold; the empty perl array is
  bash 3.2 safe under set -u; a failed exec exits 127 (REFUSED, not HELD). Stated, not changed: promote-channel.sh
  traps no TERM, so a passed-on TERM can leave its foreground gate running after the hold ends.
- Iteration 8 (the last under the 8-round rule): an INT is no longer passed on (a terminal Ctrl-C already reaches the
  process group; a second could cut promote-channel's cleanup short), only waited for; review-round labels dropped
  from code comments. Accepted and stated: TERM leaves promote-channel's foreground gate unheld; a person who
  re-announces the same label within 50 min of a dead run's marker has it taken over; the hold ends before the deploy.
