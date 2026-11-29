# modelpin-9421: a model switch writes the pinned Codex once it is installed

Card: kosmos#9421 (follow-up to #8593 and #9374).

## What was measured (2026-11-29, this Mac's 0.8.35 board, agent zz-livecheck-pin8593)
- 13:33: the upgrade sweep installed the pinned Codex 0.169.0 beside Homebrew's 0.149.1 (#8593 works).
- 13:35: a MODEL switch to gpt-6-astra (POST /api/agent/<n>/model) restarted the agent on /opt/homebrew/bin/codex
  0.149.1, and its turn was refused: "requires a newer version of Codex".
- Cause: create.setModel rewrites the job with `runnerBin: job.claude` (the path the job already names). A provider
  switch and a new agent resolve it fresh (binPaths -> resolveBin), so they land on the pin.

## Change
engine/create.js: `codexRunnerForSwitch(job, platform)`, used by setModel's rewrite. For a Codex job off Windows, it
writes resolveBin('openai').bin when that is the managed Codex, present, not stale, an absolute path, and not
installing. Otherwise it keeps job.claude (another runner, Windows, an override, which resolveBin answers as not
managed, no managed Codex, or a read that throws).

## Rejected
- Leaving it to #9374's sweep: that is a second restart, and the first turn after the switch is refused.
- Rewriting the runner in every setter (account moves): out of scope. An account move is not a runner choice, and
  #9374's sweep covers a refused model there.

## Weakest premise
That a model switch should move the agent onto Kosmos's Codex even when the person's own Codex is newer than the
pin. That is the same rule a new agent and a provider switch already follow (8593 round 3: once ours is installed,
it runs).

## Tests
engine/create.modelpin-9421.test.js (4), on a real launch job read back with create.readJob. Mutants, each red: keep
job.claude, no stale check, no installing check, no win32 guard, no managed check, no absolute check, no runner check.
Removed in flight: an `overridden !== true` check that could never fire (every override answer has managed: false).
