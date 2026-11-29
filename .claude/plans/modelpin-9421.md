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
writes resolveBin('openai').bin only when the job's own Codex is not the managed one AND its version reads older
than the installed pin, and resolveBin answers the managed Codex present, not stale, an absolute path, with nothing
installing. Otherwise it keeps job.claude (another runner, Windows, an override, a person's Codex at or past the pin,
an unreadable version, no managed Codex, or a read that throws).

## Rejected
- Leaving it to #9374's sweep: that is a second restart, and the first turn after the switch is refused.
- Rewriting the runner in every setter (account moves): out of scope. An account move is not a runner choice, and
  #9374's sweep covers a refused model there.

## Weakest premise
That the version read off the person's Codex (legacyCodexVersion: npm package.json or the Homebrew cask folder) is
right. An unreadable one keeps the job where it is, so the failure is the old behaviour, never a wrong move.

## Tests
engine/create.modelpin-9421.test.js (see the file; counts here go stale), on a real launch job read back with create.readJob. Mutants, each red: keep
job.claude, no stale check, no installing check, no win32 guard, no managed check, no absolute check, no runner check.
Removed in flight: an `overridden !== true` check that could never fire (every override answer has managed: false).

## Review round 1 (opus)
- WARNING, real: as first written, a model switch moved a WORKING agent on a person's Codex newer than the pin onto
  the older pin (the card's symptom in reverse). Now it moves only a job whose Codex reads older than the pin; newer,
  equal and unreadable versions are controls.
- WARNING: the comment claimed parity with binPaths, which takes resolveBin unconditionally. Rewritten: this rule is
  stricter, on purpose.
- NITs taken: one clause says why Windows is excluded (the platform passed to resolveBin then was later dropped:
  round 3's shared pinnedState reads the host's, and the win32 guard runs first); the Claude-job test counts calls
  (0); the Windows test now uses the path that moves off Windows, so only the Windows rule holds it (that mutant was
  green before).
Mutants now red: keep job.claude, move regardless of version, unreadable moves, no stale, no installing, no win32,
no managed, no absolute, no runner check.

## Review round 2 (sonnet)
- WARNING, a call: it moves on ANY model switch once the job's Codex reads older than the pin, not only for a model
  that Codex refuses (codexCanRun). Kept: the switch restarts the agent anyway, so moving costs nothing, it is what a
  new agent gets, and gating on the model would leave agents on an outdated Codex until the next model that needs a
  newer one. Rejected: gating on codexCanRun.
- WARNING: a job naming the managed Codex by another spelling. Measured on this Mac: legacyCodexVersion on the real
  managed path (runners/openai/codex, through its pkg/vendor link) reads null, so such a job is kept, never moved.
  Homebrew's reads 0.149.1.
- NITs taken: an end-to-end row with the real version read on an npm layout (old, platform-suffixed, newer), with a
  control that the read sees the fixture; the test header says "only older than the pin"; the export is commented.

## Review round 3 (opus)
- WARNING, real: a second copy of "the pin is ready" (the sweep's pinnedState). Now one: codexRunnerForSwitch calls
  runnerrestart.pinnedState(runners); the absolute-path rule moved into pinnedState, so the sweep has it too.
- NITs taken: the comment says pin.version is the tree's version on disk (equal to the pin when not stale) and why
  this moves on any switch while legacyPassOnce moves only refused models.
- Deferred: a row for a job naming the managed Codex by another spelling; the real read was measured null there, and
  the unreadable-version control already holds that case.

## Review round 4 (sonnet)
- WARNING (coverage): the absolute-path rule now in pinnedState changes the sweep, and no sweep test pinned it. Added
  a row in engine/runnerrestart-9374.test.js: relative bin -> null, absolute -> answered (control).
- NITs taken: the long comment line wrapped; the lazy require is said to be deliberate; the "nopin" row renamed
  "no-installed-version" (it reaches pinnedState's null, not olderVersion).

## Review round 5 (opus): NITs only (converged)
- Taken: a comment of mine ("ready means not stale, so it is the pin's") was false (a newer managed tree also counts
  as ready); deleted rather than reworded. The long test-header line rewrapped; the stale round-1 plan line fixed.
  Re-reviewed (round 6) after these.

## Review round 6 (sonnet)
- WARNING, DEFERRED: a pin present but broken in a way pinnedState cannot see. Accepted residual: a new agent takes
  the same pin, and the install proves itself before the swap (#8593).
- WARNING, DEFERRED after measuring: the absolute rule makes a relative AGENT_WORKFORCE_RUNNERS_DIR (a test seam)
  turn the sweep off. Measured: managedRoot returns the env value as given, so the managed bin would be relative,
  and pointing a job at it would run the wrong program from the agent's folder. Refusing it is right.
- NITs taken: a long line wrapped; one clause on which platform each read uses; the override row renamed.

## Review round 7 (opus)
- WARNING, real: the version was read off a job's path even when relative (the sweep reads only absolute ones).
  Now an absolute-path guard; a relative job keeps its path and its version is never asked (tested).
- WARNING: the provider-switch route (setProvider writes resolveBin as it comes, then setModel) had no row. Added
  its state: a job just pointed at a STALE managed Codex keeps it. setProvider itself needs account fixtures; the
  row tests what it leaves behind.
- NITs not taken: the lazy-require wording, the mixed null return of the exported helper, test placement, a wrapped
  literal.

## Review round 8 (sonnet, whole branch): no new findings
- Both WARNINGs repeat recorded decisions (round 2: moves on any switch; round 6: the relative-root measurement).
- NIT taken: the "(review N)" tags left the code comments (they belong here). Comment-only.
- Review stopped by the fleet's 8-round rule after iteration 8, no BLOCKER open.
