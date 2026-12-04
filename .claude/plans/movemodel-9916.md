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
- Unit: four #9916 tests in engine/create.test.js (carry with a named control, the readings table, company policy, the
  real reader with three arms) and one in engine/create.switch-claude-5091.test.js. Each was
  perturbed red and restored: the carry removed; the catalogue filter removed; the session argument dropped; the
  earlierSession check dropped; carryModel: false removed from setProvider; the policy check removed.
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
- NIT, policy: superseded in round 6, where a policy check was added.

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
- WARNING, transcript reading per move of a job naming no model: accepted. It is a 64 KB tail, plus a whole-file
  scan for a first reply when the tail names no model, plus up to five sibling tails; a throw is caught.
- NIT, other test files calling setAccount might read real data: measured. Every file calling the real setAccount sets
  AGENT_WORKFORCE_HOME to a sandbox; accountmove-6173 only stubs it.

## Review round 5 (Opus), decisions
- BLOCKER, team.newrole-4474.test.js scans create.js for every opts field and failed on carryModel (run and seen red):
  added to its NOT_FROM_AN_AGENT list beside carryImports. Green after.
- WARNING, with no registry entry the folder fallback takes the newest transcript in the worker folder, so a namesake
  session running in the SAME folder could be read: the comments now claim only what the code asks for. Two live
  sessions in one folder is the launcher-plus-job collision the #9535 switch steps end by booting the launcher out first.
- NITs, the Proof section and the I/O wording above: corrected.

## Review round 6 (Sonnet), decisions
- WARNING, the carried model is pinned and the move says nothing: by design (Splinter's shape: written into the job
  so the next move has it). The agent's card shows the job's model, which is where a person sees it.
- WARNING, a session whose last reply was on the PREVIOUS account (an agent moved by an older build, not replied
  since) carries the model it ran before that move: accepted, it is the model this card exists to restore.
- WARNING, a carried model was not checked against company policy: now it is. A model the policy in force refuses is
  not carried (the job keeps naming none). Test with an allowed-model control; red when the check is removed.
- NITs (dry run still reads; test arms share one root): no change.

## Review round 7 (Opus), decisions
- WARNING, the destination account may not serve the carried model: measured, not a risk today. The fleet usage
  reading (latest.json) shows Fable use on all six accounts, and recent transcripts show Opus, Sonnet, Haiku and
  Fable running across them. Weakest premise, kept: every account here is on a plan that serves the whole range; an
  account that cannot serve a model would fail the agent's start, the same as a named model does today.
- WARNING, the real reader might read the operator's CLAUDE_CONFIG_DIR from a test: measured, refuted. With the data
  folder sandboxed (every file calling the real setAccount does; accountmove-6173 uses only stubs) status.configRoots
  returns an empty sandbox root; a control without that sandbox lists the real folders, so the probe can see a leak.
- WARNING, a [1m] context suffix would be lost: measured, not reachable today. 0 of the model rows in 400 recent
  transcripts carry a suffix, and no account's settings.json names a model, so no account defaults to one. Premise
  kept: if an account ever defaults to a suffixed model, a carry pins the base id.
- CONVENTION, Proof count: corrected. NITs (unused ageMs, missing reader reset): fixed.

## Review round 8 (Sonnet, whole branch, no plan file), decisions
- WARNING, destination account may not serve the carried model: decided in round 7 on measurement (all six accounts
  run the full range today). Kept as the named weakest premise.
- WARNING, the pin is permanent and looks like a person's choice: by design; the reader's comment now says so.
- WARNING, a synchronous transcript read per move in the bulk loop: decided in round 4/5 (bounded tail plus a
  first-reply scan, only for jobs naming no model, which are three on this fleet). Not measured on Windows: no
  Windows machine here.
- NIT, re-implemented earlierSession rule: now calls status.splitModelReading. Red (arm 2) when replaced by r.model.
- NIT, arm 3 folder encoding: a PRECONDITION now asserts the reader finds the folder transcript.
- NIT, the switch test comment: kept; the test uses the seam.
