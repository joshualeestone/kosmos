# movemodel-9916: a move carries the running model into a job that names none

Card: kosmos#9916. Written 2026-12-04 12:45 CST.

## Problem (measured 12-04 on two throwaway agents, card comment 7420780923)
A Claude job whose plist names no model runs on its ACCOUNT's default: josh@stuff.io Haiku 5.5,
stonesyndicate Fable 5.2, the other three Opus 5.5. setAccount carried job.model (null) across, so a move
silently changed the model. A job that names a model kept it both ways (the control).

## Decision (Splinter's shape, taken)
setAccount, Claude path: model = job.model || carriedModel(name). carriedModel reads status.readModel (the
transcript reading register's repair already uses) and keeps it only when create.modelFor('anthropic', ...)
offers it. Null leaves the job as before.
Rejected: refusing the move when no model is named (a refused automatic move is the outage the mover exists to
prevent).

## Weakest premise
status.readModel reads the agent's newest transcript. A move happens after the handoff turn on the OLD account,
so the reading is the model it is running. A session that has never replied borrows an earlier session's model
(earlierSession), within two days. That is still the model it last ran, not a default.

## Out of scope
codex / gemini / grok / vendor / qwen account moves (their own setters; the card is the Claude default).
The CLI create naming no model (kosmos agent create): a separate question, noted on the card.

## Proof
- Unit: two tests in engine/create.test.js (#9916). Red when the fix is removed (perturbation 1) and when the
  catalogue guard is removed (perturbation 2); both restored.
- Live: a no-model throwaway on stuff.io, moved to main and back, with the named one as the control, after merge.
