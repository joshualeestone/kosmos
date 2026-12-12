# tbjobs-10839: a throwaway board's launchd jobs outlive it

Card: kosmos#10839 (claimed:scorpion). Addresses #10839.

## Finished means

- `tb_stop` unloads, by exact label, every launchd job its own board registered (`$WORK/launch/<label>.plist`,
  label `com.kosmos.agent.<name>+launch-<8 hex>`), after the board is stopped and before the process sweep.
- A run that was KILLED (no EXIT trap, so no `tb_stop`) leaves jobs; the next `tb_init` unloads them. A job is
  unloaded only when its job file is gone, or its work folder's `tb.owner` names a run that is no longer alive
  (pid AND start time). That run's supervisors and tmux server are stopped too, matched on its work folder.
- Never touched: a bare `com.kosmos.agent.<name>`, a named world's `+<world>`, `com.kosmos.board`, a live run's
  jobs, a scoped job whose folder has no owner record (named, left).
- The lib's header no longer says the board cannot arm launchd.

## Decided

- **Clean up, not prevent.** Rejected: keeping the board from arming launchd. The engine has no switch that stops
  launchctl but keeps tmux (AGENT_WORKFORCE_DRY_RUN stops both), so agents made on the board would never start and
  a walk that creates one would test nothing; adding such a switch is an engine change shipped to every user for a
  test harness. Would change my mind: an engine-side "no launchd" mode wanted for other reasons.
- **The sweep runs in tb_init**, the first thing every later gate does, plus `tb_sweep_orphans` on its own.
- **Owner record with start time** so a reused pid does not keep a dead run's jobs alive. `ps` gives the start
  time to the second, so a pid reused within the same second reads as alive: the safe direction (jobs left for a
  later sweep, nothing stopped).

## Weakest part

A board killed and never followed by another throwaway run on that Mac keeps its jobs until one runs. Boards from
before this change (no `tb.owner`) whose folder still exists are only named, not unloaded; the ones whose folder is
gone (the 6,031-start case) are unloaded.

A killed gate kept with KEEP=1 has no `tb.swept` (tb_stop never ran), so if a person restarts that board by hand to
look at the failure, the next throwaway run's sweep stops it. Only a cleanly stopped kept folder is protected.

A dead run's tmux socket is named after its pid; when that pid is alive again (possibly a newer run with the same
socket name), the sweep leaves the server and says so, rather than risk stopping a live run's.

Bare labels are out of reach by design. The engine gives a throwaway board bare `com.kosmos.agent.<name>`
labels when it cannot read the account record (create.js launchScopeFor, `!o.account`), or when its job folder
already holds a bare job. A fresh `$WORK/launch` holds none, so in practice only the first case applies. Such a job
cannot be told from a real agent's, so this change never unloads one: tb_stop names its job file and leaves it.

Also left: the engine runs `launchctl enable` on each agent's label before loading it, and launchd keeps that
enable record after the job is gone. Each run's labels are new, so the records grow by a line per agent per run.
They are harmless (an enable for a label nothing loads) and launchctl has no command that deletes one, so this
change does not try; a `disable` would only swap one record for another.

The "job file gone" rule reaches only a job whose folder was a mktemp-shaped run folder directly in this TMPDIR,
where this lib makes them. A `+launch-<hash>` job from another harness's removed folder elsewhere is named and
left (it restarts into nothing, but it is not this lib's to remove). The one exception to "a folder with no owner
record is left": a TMPDIR run folder that still exists, has no `tb.owner`, and whose job file is gone. That job
can only restart into nothing, so it is unloaded.

A folder marked `tb.swept` (tb_stop finished, or a kept folder) is never stopped by a sweep, even with a dead
owner and a loaded job: an operator may have started its board again by hand. Its job is named and left.

A killed run's folder is stopped once: the first sweep after the kill stops every process whose command line
names that folder, which would include a person's `tail` on its log started before that sweep. Narrowing it to the
board's own command shapes was rejected: a supervisor named some other way would survive, which is the leak itself.

## Tests

`tools/test-throwaway-board-launchd-10839.sh`: fake launchctl arms, plus an opt-in real launchd arm
(`KOSMOS_TB_LIVE_10839=1`, one exact test label, owner killed with -9, next tb_init unloads it).
