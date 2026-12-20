# pageredpost-10327: say a red page layer in Fleet Releases while the cut still runs

Card: kosmos#10327 (claimed: renettilley). Third slice after pageword-10327 (the watch prints and records) and
serverpage-10327.

## Why

The watch (tools/lib/page-failed-list.sh, kosmos_page_red_watch) prints each final page failure to the cut's output
and the record of cuts. The cut's output is read by whoever cut it, and only if their own watcher looks for that line.
Baron proposed (12-19) that each one is also posted to Fleet Releases, so the release owner hears of it within a
minute whatever their watch looks for.

## What

- `kosmos_page_red_watch` posts each final failure once, through `_kosmos_page_red_notice`, when
  `KOSMOS_PAGE_RED_NOTICE` names a command. Unset or empty: nothing is posted. Its first word must be an absolute
  path to an executable; anything else posts nothing (a bare name could be found on PATH, including the real kosmos).
- The post runs detached with stdin, stdout and stderr redirected, so a slow or broken poster cannot hold the cut or
  its output open, and the cut's own line and record are unchanged beside it.
- release.sh sets `KOSMOS_PAGE_RED_NOTICE` (when the caller has not set it, even empty) to
  `$HOME/.local/share/kosmos/bin/kosmos notice --from page-red-watch --stdin fleetreleases`. `kosmos notice` writes
  in Kosmos's own voice as "page-red-watch (automated notice)", which agents read as information, not instruction.

## Test mode, fail closed

The card asked for a launch-cut-style test mode and a test that a test run never posts. release.sh has no test mode;
its only harness (tools/test-cut-parallel-region.sh) runs the region under a temporary HOME. So:

- The library posts only when asked, so any test or monitor that sources it posts nothing unless it sets the
  variable (test-page-red-watch-10327.sh: unset, relative and missing posters post nothing; p2 runs under a HOME that
  holds a fake kosmos where this computer's would be, so a fallback to it is seen).
- release.sh's default is a path under HOME, never a PATH lookup, so the region test's temporary HOME decides what
  is reached. The region test puts a recording kosmos there and asserts two final failures make two posts, as a
  notice from page-red-watch to Fleet Releases; the serial path and an empty variable make none.

Mutations, each red: no post call; a relative poster allowed; an unset variable falling back to HOME's kosmos;
release.sh not setting the poster.

## Decided

- Posting is opt-in in the library and on in release.sh. Rejected: on by default in the library (any test sourcing
  it would post into the real room, as launch-cut's first test did, m6370).
- Wording names the version and the entry and no card number, and says no time estimate (the suite's length varies).

## Agent identity (review round 1)

Cuts are run from agent sessions, and `kosmos notice` refuses any caller carrying an agent's identity (its token, its
session, or a pane tmux marks as an agent's): a tripwire so an agent speaks with `kosmos post`, not in Kosmos's voice.
The cut is a job, so the detached poster alone runs with `KOSMOS_AGENT_TOKEN`, `KOSMOS_AGENT_SESSION` and `TMUX_PANE`
unset; the cut keeps them. Rejected: posting with `kosmos post` as the cutting agent (the line would read as that
agent's own words, and Baron asked for the room to hear it whoever cut). The region test's recording kosmos refuses
the same way and every region run carries an identity, so keeping it turns the test red.

## Weakest part

The premise that release.sh may write in Kosmos's voice from an agent's session. The CLI calls its check a tripwire
for agents reading the help, not a lock, and the board token is what the route checks; if the CLI's owners mean it as
a rule for every process an agent starts, this should move to `kosmos post`. Second: the recording kosmos copies the
CLI's refusal by hand, so a new refusal in the CLI would not reach it.

## Not done

The posting is measured against stubs only. The first real red cut is the measurement: its notice should appear in
Fleet Releases within one interval (20 s) of the runner's FAILED-NOW line.
