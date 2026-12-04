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
status.readModel reads the agent's OWN session (its launch key), and a reading borrowed from an earlier session is not
carried. setAccount runs BEFORE the move's handoff turn and restart (accountmove.js calls it first; the single-agent
route has no handoff at all), so the reading is the current session's last reply, which is the model it is running. A
session with no reply yet (restarted moments earlier) reads as borrowed, so nothing is carried: the old behaviour.

## Out of scope
codex / gemini / grok / vendor / qwen account moves (their own setters; the card is the Claude default).
The CLI create naming no model (kosmos agent create): a separate question, noted on the card.

## Proof
- Unit: two tests in engine/create.test.js (#9916). Red when the fix is removed (perturbation 1) and when the
  catalogue guard is removed (perturbation 2); both restored.
- Live: a no-model throwaway on stuff.io, moved to main and back, with the named one as the control, after merge.

## Review round 1 (Opus), decisions
- BLOCKER, setProvider calls setAccount after writing "no model" on purpose: fixed with `carryModel: false` from
  setProvider, as `carryImports: false` already is. Test in create.switch-claude-5091 (red without the option).
- WARNING, readModel with no session can read a `-discord` namesake: now passes the job's own launch key.
- WARNING, a borrowed (earlierSession) reading: no longer carried, per status.js splitModelReading. Cost, accepted: a
  move before the agent's first reply carries nothing, which is the old behaviour.
- WARNING, tests never ran the real reader: added a seeded-transcript test with three arms (own session, borrowed,
  namesake). Red when the session argument is dropped, and when the earlierSession check is dropped.
- NIT, duplicated default reader: one named function now.
- NIT, policy: the carried model is not checked against the destination's policyAllows. Weakest premise, kept: the
  agent was running that model a moment earlier, and the account default it replaces is not policy-checked either.

## Review round 2 (Sonnet), decisions
- WARNING, the new block split setAccount from its JSDoc: moved above it.
- WARNING, a "move" onto the account the agent is already on also writes the model it ran: accepted. It writes what
  the agent was running, and makes its next move keep it, which is the point of the card.
- WARNING, the clean-install path (no agent registry, transcript found by worker folder) was untested: third arm added.
- NIT, a context-variant id (a `[1m]` suffix) is not in the catalogue, so it is not carried: safe, left as is.
- NIT, the weakest premise above was stale after round 1: rewritten.

## Review round 3 (Opus), decisions
- WARNING, an agent an earlier move already put on a wrong default gets that model pinned by its next move: measured
  the fleet instead of changing code. On this Mac only three Kosmos Claude jobs name no model (career-coach, echo,
  josh), and all three last ran claude-opus-5-5, so none is on a wrong default today. The code cannot know an agent's
  "original" model, so the check is the card's, not the move's. Said on #9916.
- WARNING, the timing premise was false (setAccount runs before the handoff turn): rewritten above.
- WARNING, a put-back after a stopped bulk move keeps the carried model: accepted. It is the model the agent was
  running, so its behaviour on the old account does not change; only the job now names it.
- NIT, the transcript reading now decides a launch argument: left as is, the catalogue filter is what bounds it.
- NIT, a test comment claimed an ordering the arm does not depend on: removed.

## Review round 4 (Sonnet), decisions
- WARNING, carryModel is opt-out and undocumented at setAccount: one JSDoc line added beside the function.
- WARNING, a 64 KB transcript tail read per move of a job naming no model: accepted, bounded, and a throw is caught.
- NIT, other test files calling setAccount might read real data: measured. Every file calling the real setAccount sets
  AGENT_WORKFORCE_HOME to a sandbox; accountmove-6173 only stubs it.
