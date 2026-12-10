# relhold2-10628: promote-run.sh announces itself (kosmos#10628, slice 2)

## Why
Slice 1 (PR #10645) added `queued-heavy.sh --announce` / `--announce-end`, and `KOSMOS_ANNOUNCED_RUN` exempts the
announced run's own processes. Used by hand, it asks a person to remember three things at a promote: announce, write
the variable inline in the promote command (a run-shell or ssh launch does not inherit it), and end it. A promote is
the 12-09 case (an ordinary run started between the GO and the promote's own gate), so the promote wrapper should do it.

## What
In `tools/promote-run.sh`, only when the gates are about to run (not on a rerun that skips them):
1. `queued-heavy.sh --announce "promote <V>" --for 90` (this checkout's `tools/queued-heavy.sh`; test seam
   `KOSMOS_PROMOTE_RUN_QUEUE`, refused without `KOSMOS_PROMOTE_RUN_TEST=1` like the other seams).
2. On exit 0: `export KOSMOS_ANNOUNCED_RUN="promote <V>"`, so promote-channel.sh and the gates it queues
   (queued-heavy.sh for the experience gate) are not held by it.
3. On any other exit: print one line saying the queue is NOT held, and go on. A promote is never stopped by this.
   An inherited `KOSMOS_ANNOUNCED_RUN` (a person announced first under another label) is left as it is.
4. End it (`--announce-end`) as soon as the gates return, and again from the EXIT trap as a backstop (a stop, an
   error, a signal). Each end runs at most once.

## Decisions
- **90 min.** The gates "can take 30 minutes or more"; 0.8.55's run took about 16 min. Longer than relay CI's 60-min
  job limit, but the trap ends it on every exit bash sees; only a SIGKILL or a reboot leaves it to expire.
- **The cut is not changed.** release.sh already holds the machine claim through its steps (`step()`, the renewer),
  and the claim holds ordinary runs and capped relay runs alike. An announcement would add a 2-hour hold on top.
- **A failed announce does not stop the promote.** The hold is a convenience for the fleet; the promote is the work.

## Weakest premise
That every process the promote starts inherits the environment. promote-channel.sh starts its gates as children;
one launched through launchd or ssh would not inherit `KOSMOS_ANNOUNCED_RUN` and would be held by its own promote
until the 90 minutes run out. Read in promote-channel.sh: its queue is `tools/queued-heavy.sh` run directly.

## Test
`tools/test-promote-run-10350.sh` gains arms with the real queued-heavy.sh on a private marker dir: the channel
stand-in records `KOSMOS_ANNOUNCED_RUN` and whether the announcement file is live while it runs; after the run the
file is gone (pass, hold, refuse, stop paths); a rerun that skips the gates announces nothing; another label already
live leaves the promote going with the inherited variable untouched.
