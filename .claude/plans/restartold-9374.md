# restartold-9374: restart an agent stuck on a person's older Codex once the pin is in

Card: kosmos#9374 (follow-up to #8593; branched from legacycodex-8593, which must merge first).

## Problem
An agent switched to gpt-6-astra before Kosmos's pinned Codex was installed beside a person's own older Codex
(Homebrew/npm 0.149.1) runs the old Codex and every turn is refused. Nothing restarts it: the #8598 sweep acts only on
the managed Codex after an upgrade stamp, and a first install beside theirs writes none.

## Change
1. engine/runners.js: CODEX_MODEL_MIN (gpt-6 -> 0.169.0, the measured fact) and codexCanRun(version, model), false only
   when a listed model meets a version known too old. legacyCodexVersion exported.
2. engine/runnerrestart.js: legacyPassOnce, otherCodexUnderPane, codexProgram, pinnedState. Restarts an idle Codex card
   whose pane runs a non-managed Codex whose version (read off its files) cannot run the job's model, when the managed
   Codex is in place, not stale, not installing, and can run it. Same holds as passOnce (idle twice + fresh roster,
   fresh process table, no shell job, not held by a move, try budget, live execution).
3. engine/create.js setRunnerBin(name, bin): rewrites the launch job's runner program through rewriteAgentJob (model,
   account, tmux, runner kept). The sweep calls it before the restart and does not restart if it is refused.
4. makeTick runs both passes; one restart per tick across both; logs `old-codex restarted|refused`, hourly `unreadable`.
5. server.js passes modelOf = create.plannedModelOf and setRunnerBin = create.setRunnerBin.

## Decisions
- Key on the JOB's model, not the card's: it is what the agent runs and what it will start on after the restart.
- A table of model minimums, not reading the refusal off the pane: pane scraping is what this lane exists to retire, and
  the refusal is the server's, so it is only seen after a turn fails. Cost: the table must grow with the pin.
- Unreadable version, unlisted model, or no model on the job: left alone (a restart costs the conversation).
- isDefault filter removed in-flight: Codex has no pinned default (plannedModelOf returns null), so it could never fire,
  and a pinned default would be what the agent runs.

## Rejected
- Restarting every agent on a non-managed Codex once the pin lands: costs conversations for agents that work.
- Detecting "requires a newer version of Codex" in the pane or rollout: scraping, and only after a failure.

## Weakest premise
That the true minimum for gpt-6 is 0.169.0. Only 0.149.1 (refused) and 0.169.0 (runs) were measured; a person's Codex
between them is called too old, which costs at most one restart onto the pin.

## Tests
engine/runnerrestart-9374.test.js (see the file; counts here go stale). Mutants, each red: drop runs-model (4), drop pin-too-old (1), drop has-job (1),
drop shared budget (1), drop managed exclusion (1), idle once only (6), drop reread (1), canRun ignores version (10).
Survives: counting a shell under a non-Codex child as a job (widens the hold only, the safe direction).

## Review round 1 decisions (opus)
- BLOCKER, real: a restart alone would not move the agent. The supervisor runs its job's third argument (the runner
  path written at create time), and remove.restart reloads that same job. Fixed: create.setRunnerBin rewrites the
  job first; refused means no restart (the try is still spent). The tick test now asserts the real job names the pinned
  Codex at the moment of the restart.
- server.js comments corrected, including legacycodex-8593's "keep it until they restart" (a plain restart keeps it).
- The tries key is prefixed `old-codex`, so the two sweeps no longer share a budget (tested).
- The process check runs before the model read. Deferred: the per-minute tmux+ps read whenever a managed Codex and a
  Codex card exist. It is the same read #8598 makes while ready, and one list-panes plus one ps a minute is cheap
  next to the board's own pane polling.
- pin-too-old is now logged once an hour.
- Deferred NITs: a Homebrew formula (Cellar) Codex reads unreadable (no formula exists, measured in 8593 round 1);
  a provider-qualified model id is not matched (job model ids are bare ids today), which fails safe.

Mutants round 1: skip repoint check (1), never repoint (3), shared key (1), drop model on rewrite (1), no runner
check (1), no absolute-path check (1).

## Review round 2 decisions (sonnet)
- Cross-tick overlap of the two passes: DEFERRED. passOnce needs a managed Codex under the pane and legacyPassOnce
  needs one that is not managed, so no agent qualifies for both (the reviewer could not construct one either).
- A job pointed at the pin whose restart is then refused keeps naming the pin: DEFERRED, intended. The pane still runs
  the old Codex, so the sweep retries up to MAX_TRIES, and any later restart lands on the pin. A "refused" line does
  not say the job was already changed; that is the cost.
- A relative launcher path (`node codex`) reads unreadable and is left alone, logged hourly: DEFERRED (fails safe).
- Table upkeep: a test now asserts every CODEX_MODEL_MIN entry runs on every platform's pin, with a control. It cannot
  remind anyone to ADD a model; that stays the weakest premise.
- The original sweep's hourly-log key is restored to its old shape.

## Review round 3 decisions (opus)
- WARNING, real: the repoint ran before remove.restartAsync's own checks (deleting, already restarting), so an agent
  being deleted could be given a rewritten job. Fixed: restartAsync takes restart()'s beforeSteps (kosmos#8724) and runs
  it synchronously right after its checks; the sweep repoints there. setModel and the account move are synchronous, so
  nothing interleaves between the checks and the write. A restart that never ran beforeSteps is not counted as moving
  the agent. Tested on the real restartAsync (refusal answered, control, busy agent never rewritten).
- Pre-filtering on the job's runner path: DEFERRED. The job is not the process: after a refused restart the job names
  the pin while the pane still runs the old Codex, and a job filter would skip exactly those retries.
- A model chosen outside the job (config.toml, /model in the pane) and a flagged launcher: named in NOT COVERED.
- The hourly log for the new acts is tested; the test name that claimed more than it proved is renamed; the stale
  tick comment and the server.js "Running agents are not restarted" sentence are corrected.

## Review round 4 decisions (sonnet)
- A refusal after the job was pointed at the pin now says so in the board line (tested).
- A Codex started inside the agent's tree mistaken for its own: DEFERRED. The search is breadth-first from the pane's
  process, which is the Codex itself (or `node <codex>` for npm; the supervisor hands the runner to tmux new-session),
  so the agent's own Codex is the root of the walk and anything it starts sits deeper. (Round 7 corrected the reason
  first written here, "the supervisor's shell".)
- CODEX_MODEL_MIN coverage: the named weakest premise, unchanged.

## Review round 5 decisions (opus)
- WARNING, real: an account move's hold was checked before the reread (seconds), and restartAsync does not refuse a held
  agent. beforeSteps now asks heldByMove again at the write (tested: held at the write -> no rewrite, no restart).
- A shell job appearing between the reads is now tested (expect 'changed').
- pinnedState checks the bin before touching the filesystem.
- Deferred: setRunnerBin not passing accountChosen (read only by the win32 arm, where this sweep never runs).

## Review round 6 decisions (sonnet)
- A bare relative `codex` is never read for a version (tested); it reads unreadable.
- restartAsync vs restart parity: DEFERRED, not an issue. restart's quiet-hours and usage-cap checks run only for
  `quiet: true` (a restart a person asked for); a board restart has the same busy and deleting checks in both.
- Caskroom native binary name: DEFERRED. The supervisor runs the job's path (/opt/homebrew/bin/codex), so the process
  shows as codex.
- The retry's `unchanged` shortcut: tested at create.setRunnerBin; the tick treats 'created' as ok.

## Review round 7 decisions (opus): no BLOCKER, WARNING or CONVENTION
- NITs taken: a model no version is too old for answers runs-model before any version read (no unreadable noise for
  agents that cannot be stuck); the pin check runs only once the running version is known too old; the hourly-log
  comment now describes its condition; the round-4 reason above is corrected.
- For the PR body: the tick now reads tmux list-panes and ps every minute whenever a managed Codex is in place and the
  board has a Codex card (before, only after a proved upgrade).

## Review round 8 decisions (sonnet, whole branch): no BLOCKER
- A restart refused before beforeSteps ran (busy, being deleted) no longer spends a try (tested; mutant red).
- Deferred to its own card if it shows up: resolveBin('openai') reading a person's Codex version off disk (8593's code).
  It is a realpath plus at most two small file reads beside the existence checks resolveBin already makes, and it ends
  once the pin is installed. Not measured as slow.
- Deferred NITs: a Codex path with a space reads null (fails safe); the Linux wording in runners.js.
- Review stopped by the fleet 8-round rule after iteration 8, with no BLOCKER open.
