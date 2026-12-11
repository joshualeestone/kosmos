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
   run on (the supervisor names no socket), never the person's own tmux server they may be running this from. `_kt_owned` reads `show-options -t "=$1:" -v @kosmos_agent` and is true
   only when the value equals the session's own name. No mark (tmux answers rc 1, "invalid option") and any error both
   mean "not ours".
2. At the top of `uninstall()`, before anything is removed:
   - `_kt_kill=yes` only when the tmux binary is there and the run is not sandboxed (AGENT_WORKFORCE_LAUNCH,
     AGENT_WORKFORCE_SYSTEMD_DIR, KOSMOS_APP_DIR, KOSMOS_SYS_APP_DIR, KOSMOS_HOME_APP_DIR all unset), or when
     KOSMOS_UNINSTALL_TMUX_SOCKET names a private server (then every call is `tmux -S <socket>` with TMUX unset).
   - "Inside" means `${TMUX%%,*}` equals the socket path the agents' server reports (`list-sessions -F
     '#{socket_path}'`). Inside any other server, or with no agents' server, it runs as from Terminal.
   - Inside, its own session is `display-message -p -t "$TMUX_PANE" '#{pane_id} #{session_name}'`, accepted only
     when the pane id answered equals `$TMUX_PANE` (a stale pane id answers rc 0 and an empty line, measured on 3.5a).
     Otherwise `die` with "run it from Terminal", before anything is removed.
   - If its own session is owned, a copy of `$KOSMOS_HOME/tmux` (bin and lib: the bundled tmux loads `../lib`) is kept
     in a mktemp folder for the last call; a failed copy also dies before anything is removed.
   - It says "running Kosmos agents will be stopped".
3. The job loop: an owned session is stopped and counted; a session with the job's name but no mark is left and named.
4. The sweep runs for the default install only (KOSMOS_HOME is `$HOME/.local/share/kosmos`) or on a named private
   socket: the mark is only the agent's name, so it cannot tell a second install's agents from this one's. The job
   loop, which proves a session is this install's by its job's supervisor path, runs for any install.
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
- A second install's uninstall stops only its own jobs' sessions. Rejected: a per-install mark (it would need the
  supervisor to write a second option, a wider change than this card), and stopping every marked session (it would
  stop the default install's agents). Would change my mind: a ruling that a second install on one account is not
  supported.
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
- SANDBOX: without the socket variable, no tmux call at all.

The first four fail against origin/main's setup.sh (measured) and all pass on this branch.

## Review

A second reviewer reads the kill path before merge (ruling): a fresh blind reviewer, model named on the PR.
