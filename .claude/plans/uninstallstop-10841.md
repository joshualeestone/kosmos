# uninstallstop-10841: the uninstall stops the agents Kosmos started

Addresses #10841. Ruling: Splinter on the card (2026-12-11 17:12Z). Found while doing kosmos#10819.

## Finished means

`install/setup.sh --uninstall` stops every tmux session that carries Kosmos's exact owner mark, stops the session it
runs in last (after everything else is removed), stops nothing in a sandbox unless a private socket is named, refuses
before removing anything when it cannot tell its own session, says up front that agents will be stopped, and says at
the end how many were and which sessions it left. Proven on a real tmux on a private socket only.

## The bug

Both kill loops read the mark with `show-options -t "=$_name"`. tmux refuses `=name` for show-options
("no such session: =name", measured by kosmos#10819 on 3.5a and 3.7c), so the read is always empty and no session was
ever stopped. Fixing only the read would switch on a kill nobody has seen run (why it was split out of #10819).

## Changes (install/setup.sh)

1. `_kt` and `_kt_owned` above `uninstall()`. `_kt` always runs with TMUX unset, so it asks the server the agents
   run on (the supervisor names no socket), never the person's own tmux server they may be running this from. `_kt_owned` reads the session id with `display-message -t "=$1:" '#{session_id}'`, then `show-options -t <that id> -v @kosmos_agent` (session scope, as the supervisor reads it), and is true
   only when the value equals the session's own name. No mark (tmux answers rc 1, "invalid option") and any error both
   mean "not ours".
2. At the top of `uninstall()`, before anything is removed:
   - `_kt_kill=yes` only when the tmux binary is there and the run is not sandboxed (AGENT_WORKFORCE_LAUNCH,
     AGENT_WORKFORCE_SYSTEMD_DIR, KOSMOS_APP_DIR, KOSMOS_SYS_APP_DIR, KOSMOS_HOME_APP_DIR all unset), or when
     KOSMOS_UNINSTALL_TMUX_SOCKET names a private server (then every call is `tmux -S <socket>` with TMUX unset).
   - Its own session is found first by process ancestry: the agents' server lists each pane's process
     (`list-panes -a -F '#{pane_pid} #{session_name}'`), and the run is inside a pane when that process is this shell
     or a parent of it. This needs no variable (it holds with TMUX and TMUX_PANE scrubbed) and cannot match another
     server's pane, whose id may repeat on this one.
   - Not found that way but `$TMUX` names the agents' server (its socket path, or its pid field, so a differently
     spelled path still counts): its own session is `display-message -p -t "$TMUX_PANE"`, accepted only when the pane
     id answered equals `$TMUX_PANE` (a stale pane id answers rc 0 and an empty line, measured on 3.5a).
     Otherwise `die` with "run it from Terminal", before anything is removed.
   - If its own session is owned, a copy of `$KOSMOS_HOME/tmux` (bin and lib: the bundled tmux loads `../lib`) is kept
     in a mktemp folder for the last call; a failed copy also dies before anything is removed. An EXIT trap removes
     the copy on any exit before the last stop takes it over, and HUP, INT and TERM end the run through it.
   - It says "running Kosmos agents will be stopped".
3. The job loop: an owned session is stopped and counted; a session with the job's name but no mark is left and named.
4. Nothing is stopped on Linux yet: each agent's systemd unit (Restart=always) is not removed by the uninstall and
   would start a stopped agent again in 10 seconds. Filed as kosmos#10846; the uninstall says so.
   Nothing is stopped unless KOSMOS_HOME is the default folder of the account's REAL home (from the user database,
   `dscl`, normalised as KOSMOS_HOME is) or a private socket is named. A run sandboxed by HOME alone still reaches
   the real tmux server, which is keyed on the user id, and its KOSMOS_HOME sits under the sandbox HOME, so it fails
   this comparison. No answer from the user database means no stop, and each refusal says its own reason. The mark is only the agent's name and every install on the account shares one tmux server, so it cannot
   tell this install's agent from another's of the same name, or from a real agent when a walk sandboxes KOSMOS_HOME
   alone. A job's supervisor path proves the job is this install's, not the session. Outside the default folder the
   uninstall says its agents were not stopped.
   The sweep: owned sessions are stopped and counted; a session without a mark is the person's own and is passed over
   silently. Both loops skip the run's own session.
5. At the very end (after `sealed_icon_unmark`): the count of stops that happened (the last one is said as about to
   happen, not counted), the left sessions, then a `nohup` call from the copy stops
   the run's own session and removes the copy.

## Decisions

- Sandbox gate is wider than launchctl's (any sandbox signal, not only AGENT_WORKFORCE_LAUNCH). Rejected: launchctl's
  gate alone, because a run sandboxed by an app-dir variable alone would reach the real server. Would change my mind:
  a real install that sets one of those variables.
- The sweep does not name unmarked sessions. Rejected: naming every session without a mark, which lists the person's
  own `notes` session as if it were Kosmos's. The ruling's "name it at the end" is applied where a session has an
  agent's name (a job) but no mark.
- A second install's uninstall (KOSMOS_HOME not the default) stops nothing and says so. Rejected: stopping its jobs'
  sessions by name (a same-named session can be the default install's, or real while a walk sandboxes KOSMOS_HOME
  alone, review 2), and a per-install mark (the supervisor would have to write a second option, a wider change than
  this card). Would change my mind: a per-install mark landing, which would let the gate be the mark instead.
- The default install's uninstall stops every session on the agents' server that carries a self-naming mark,
  including a second install's or a dev checkout's. Accepted: the person is removing Kosmos from this Mac, and the
  mark cannot tell installs apart (a per-install mark is the fix: kosmos#10850). The message says "any running Kosmos
  agents", and when it finds none it says so and how to stop one by hand (a different TMUX_TMPDIR reaches another
  server, which fails safe: nothing is stopped, and the person is told).
- Linux is left as it is today (no stop) until kosmos#10846 removes the agent units. Rejected: stopping sessions
  that systemd restarts 10 seconds later while the closing line says they were stopped.
- The private socket variable is the one way a sandboxed run may stop a session; that is how the proof runs without
  ever touching a real server.
- Weakest point: the last stop relies on `nohup` surviving the hang-up of the session it ends. The FROM INSIDE test
  proves it on macOS and Linux CI; a red there changes my mind.

## Test: install.uninstall-stopagents-10841.test.js

The whole shipped uninstall, sandboxed, against a real tmux on a private socket (-S, TMUX unset). The sandbox's tmux
wrapper refuses any call without -S, so a run that lost the socket fails instead of reaching a real server.

- FROM TERMINAL: owned `sam` (job) and `zed` (no job) stop; `samantha` (prefix), `annabel`, `samwise` (marked as
  another) and `notes` (a job's name, no mark) stay; "stopped 2 running agents"; "left notes running".
- FROM INSIDE: run in owned session `inside`: it finishes (Kosmos folder gone), stops `zed`, then `inside`; the tmux
  copy is removed.
- CANNOT TELL: a stale TMUX_PANE dies before removing anything.
- ANOTHER SERVER: TMUX names a different server: no refusal, the agent on the agents' server is stopped.
- A SECOND INSTALL (source pin): `_kt_kill=yes` is set in exactly two places, the private-socket arm and the
  default-folder arm. Not run end to end, because a run with no sandbox variable acts on the real launchd domain.
- TMUX SCRUBBED: run inside its own session with TMUX and TMUX_PANE removed: found by ancestry, stopped last.
- A FAILED STOP (a tmux wrapper fails two stops): one still there is named as left, once, and the sweep does not try it again (A FAILED STOP IS NOT TRIED TWICE);
  one gone anyway counts as stopped. THE ONLY ONE: with none stopped, it does not also say it found none.
- A PANE ID FROM ANOTHER SERVER: TMUX_PANE naming a pane the agents' server also has does not make that session
  "this run"; it is stopped by the job loop like any other.
- A NAME WITH A SPACE: a left session is named whole, once (the list is newline separated).
- THE GATE, RUN: the gate block run with a stub uname and dscl: on only for a Mac, no sandbox, the default folder of
  the real home; off for a HOME-only sandbox and when the real home cannot be read.
- SANDBOX: without the socket variable, no tmux call at all.

The first four fail against origin/main's setup.sh (measured) and all pass on this branch.

## Not tested end to end, and why

- The last stop's no-socket branch: reaching it needs a run with no sandbox variable, which acts on the real launchd
  domain. It is the same call as the socket branch with `-S` left out, and both unset TMUX as `_kt` does.

## Decided, not changed

- A Ctrl-C or TERM during the removal ends the run part way, after the other agents were stopped, as the installer
  does elsewhere; the person sees the run end without its closing lines and can run the uninstall again.
- The last stop cannot report a failure (its window closes with it). The line says "if this window stays open, close
  it to finish". The copied tmux runs without KOSMOS_HOME because tools/build-tmux-bundle.sh refuses any library
  load path that is not the system's or relative to the bundle (checked with otool on the installed 0.8.x bundle:
  @executable_path/../lib, then @loader_path); THE COPY RUNS ALONE pins that refusal.

- A window the person started by hand and then linked to an agent (engine/linkwindow.js sets the same mark) is an
  agent by Kosmos's own record, so the default uninstall stops it too. Rejected: a second mark for linked windows
  (that is #10850's per-install mark, not this card). Would change my mind: a person who keeps work in a linked
  window they expect to outlive Kosmos.
- When the agents' server will not answer the bundled tmux (another tmux started it: "protocol version mismatch",
  #2955), nothing is stopped and the run says the server did not answer, never that it found none. Only the
  no-server words engine/status.js accepts read as "none" (NOT ANSWERED).
- KOSMOS_UNINSTALL_TMUX_SOCKET naming this account's default server (compared as files) is refused before anything
  is removed (THE REAL SERVER, NAMED). Matching the socket in $TMUX is not refused: a run inside a private test
  server legitimately names it.
- The "will be stopped" line is printed after the last refusal that can end the run, just before the stops.
- The ancestry walk skips dead panes (remain-on-exit), whose pid may since be another process's.

- A session whose job belongs to another install (its plist names another supervisor) is left with its job: launchd
  would start it again at once, so the sweep skips it rather than stop and count it (ANOTHER INSTALL'S JOB).
- This run's own session is stopped last by its session id, read when ownership is proven, so a rename or a new
  session taking the name in between cannot redirect the stop.
- Not changed: _kt keeps TMUX_TMPDIR. engine/create.js passes the board's TMUX_TMPDIR into each agent's job, so
  the agents' server follows it; dropping it here would look in the wrong place for a board started with one. A
  shell whose TMUX_TMPDIR differs from the board's finds none, and nothing wrong is stopped.
- Not covered: a grouped session a person makes onto an agent (`tmux new -t angel`) keeps the agent's windows after
  the agent's session is stopped. Kosmos makes no grouped sessions.

- Ownership is read BY SESSION ID: the id from `display-message -t "=name:" '#{session_id}'`, then the mark with
  `show-options -t <id>` at session scope. Every stop targets that id, which tmux never reuses, so a session replaced
  by an unmarked one of the same name between the read and the stop cannot be hit. Not one `#{@kosmos_agent}` format
  read: a format answers a window's option before the session's (measured on 3.5a, both arms). Measured too: a
  missing `=sam:` answers rc 0 and an empty line, not its prefix neighbour `samantha`.
- This run's own session is never stopped inside the job loop or the sweep, whatever a later read says: it is stopped
  last only if proven an agent before anything was removed, and otherwise named as left.
- A run inside an UNMARKED session with an agent's name is not an agent: that session is named as left, like any
  other unmarked one (INSIDE AN UNMARKED SESSION WITH AN AGENT'S NAME).

## Known uncovered shape

- A run that is both cut off from its pane's process tree (daemonised, reparented to launchd) AND has TMUX scrubbed
  cannot tell its own session, so it is read as a run from Terminal and its own session is stopped with the others,
  before the closing lines. Nothing that is not Kosmos's is stopped. Would change my mind: a real way to start the
  uninstall that way.
- KOSMOS_UNINSTALL_TMUX_SOCKET lifts every guard; it is announced when set, and the owner mark is still required.

## Review

A second reviewer reads the kill path before merge (ruling): a fresh blind reviewer, model named on the PR.

### The second reader (claude-fable-5-2, blind, at 35a32f8635, after the rebase on main)

No BLOCKER. One WARNING, six NITs.

- FIXED (WARNING): with Kosmos's tmux already gone (a re-run after a run cut mid-removal, the recovery this plan names), the
  gate was skipped with no word. It now says agents are not stopped and to end them by hand. Test TMUX GONE (red on 35a32f8635).
- FIXED (NIT): "found no running Kosmos agents" was printed when the only agent was another install's, just named as left
  to it. Test ONLY ANOTHER INSTALL'S AGENT (red on 35a32f8635).
- FIXED (NIT, defensive): `_kt_owned` refuses an empty name or one starting with `$` before asking tmux, and the job loop's
  "left" check skips an empty name. No behaviour change measured: a test with a job named "" passed on the old code too
  (tmux's `has-session -t "="` fails), so it was dropped rather than kept as a guard that cannot fail.
- DECIDED (NIT): a failed `kill-session` followed by a failed `has-session` counts as stopped. A server that stops answering
  in the middle of the run would count too; it was answering at the probe moments before, and the alternative (counting a
  session that is gone as left) is the wrong-direction error this plan chose against. Would change: a measured case of a
  server going away mid-uninstall.
- DECIDED (NIT): the run's own session is stopped last even when its job is another install's. That install's launchd
  would restart it; the person ran this uninstall from that session, and #10850 (a per-install mark) is where this is
  settled for good.
- DECIDED (NIT): a home folder with a space reads as unknown from dscl, which fails safe (nothing stopped, reason printed).
- DECIDED (NIT): the "will be stopped" line prints after the board stops, as recorded under Decisions (after the last die).

The review loop ran 16 rounds, past the 8-round cap (Splinter's rule), before this second reader.

### PR CI (run 48896128098, head 71154c0730): two reds, both this branch's, fixed with no further review round
- The "tmux is gone" line from the second reader's WARNING sat on the wrong `if`: it was the else of the `_kt_kill = yes`
  check, so every run that stops nothing (Linux, a sandbox, a second install) also said Kosmos's tmux was gone. It is now
  the else of the tmux gate itself. The SANDBOX test now also asserts that line is absent; red on 71154c0730, green now.
- The SANDBOX test expected the sandbox line on Linux too, where the Linux line comes first; it now expects each
  platform's own line (Linux CI read the output).
- #5913's pin (install.sharedicon-5913.test.js, a file outside the validation subset) wants the shared-icon marker
  removed last, just before `exit 0`; the #10841 count and left lines sat between them. They now print before the
  marker goes, and the only thing after it is this run's own session stop, which ends the shell. The pin allows
  exactly that one if-block, directly after the marker line. Controls: red on 71154c0730; red with one extra line
  put after the marker; green on the fix.
- Second PR CI run (48910078537, head 090a8536d6): the per-platform line above made this test file ask whether it runs
  on a Mac, which tools.node-platform-10135.test.js requires to be listed or named with why. Every test in it runs on
  both, so it is named in that test's READ list. Red there without the entry, green with it.
