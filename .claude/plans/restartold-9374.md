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
3. makeTick runs both passes; one restart per tick across both; logs `old-codex restarted|refused`, hourly `unreadable`.
4. server.js passes modelOf = create.plannedModelOf.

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
engine/runnerrestart-9374.test.js (16). Mutants, each red: drop runs-model (4), drop pin-too-old (1), drop has-job (1),
drop shared budget (1), drop managed exclusion (1), idle once only (6), drop reread (1), canRun ignores version (10).
Survives: counting a shell under a non-Codex child as a job (widens the hold only, the safe direction).
