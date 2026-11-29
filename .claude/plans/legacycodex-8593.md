# legacycodex-8593: install the pinned Codex beside an older Codex the person installed

Card: kosmos#8593 (reopened 2026-11-29 00:4x CST).

## What was measured
On this Mac's board (0.8.33; engine/runners.js identical to main), a throwaway OpenAI agent switched to
gpt-6-astra ran /opt/homebrew/lib/node_modules/@openai/codex (v0.149.1) and every turn was refused
("requires a newer version of Codex"). The same agent on gpt-5.6-sol answered. There is no managed
Codex on this Mac (~/.local/share/kosmos/runners holds only playwright-mcp).

## Cause
resolveBin's openai arm (Mac/Linux): candidates are the managed tree, then /opt/homebrew/bin/codex.
The stale check (which drives the #8606 upgrade sweep) only runs for the managed candidate, so a
legacy Codex is never stale and the pin is never installed on a Mac that already had Codex.

## Change
1. legacyCodexVersion(bin): read, never run. npm package (package.json named @openai/codex, one or
   two folders above the realpath) or Homebrew cask (/Caskroom/codex/<version>/). Anything else null.
2. resolveBin: a non-managed candidate (not win32) older than the pin returns
   { present: true, managed: false, stale: true, installedVersion }.
3. install(): `upgrading` (the swap/restore/upgrade-stamp machinery) now requires managed === true.
   A stale legacy is a first install beside it (`besideTheirs`), which still sets job.upgrade so
   installing() reads false while it downloads (their Codex stays usable).

## Rejected
- Upgrading the person's Homebrew/npm Codex: not ours.
- Hiding gpt-6-astra from the picker: hides a model the person asked for when installing fixes it.
- Restarting agents running the legacy Codex (runnerrestart): their tree is untouched, so they keep
  working on the models they run; they get the pin at their next start.
  NOT COVERED (review 2): an agent switched to gpt-6-astra BEFORE the pin lands restarted onto the old
  Codex, and nothing restarts it once the pin is in, so its turns stay refused until a person restarts
  or switches it again. Left for a follow-up card because a restart costs the conversation, and only
  agents on a model the old Codex refuses should get one. Filed as kosmos#9374.

## Weakest premise
That a first install beside a legacy Codex meets nothing the managed-only path never met. Tested:
fresh install, download-time installing(), failed install leaves theirs, controls, Windows.

## Tests
engine/runners.legacy-codex-8593.test.js, plus two in engine/runnerupgrade-8593.test.js. Mutants: drop the resolveBin arm -> 5 red; drop the
managed condition on `upgrading` -> 1 red.

## Review round 1 decisions
- The sweep now downloads the pin without a confirm on a Mac whose own Codex is older. Decided: yes,
  the same as the managed upgrade (#8606, Josh wanted it invisible), gated by live execution and the
  AGENT_WORKFORCE_RUNNER_UPGRADE_OFF brake. Said in runnerupgrade.js's header.
- Homebrew formula layout (Cellar/codex): not added. Measured `brew info --json=v2 codex`: formulae
  is empty, only the cask exists, and the cask installs under Caskroom/codex/<version>/.
- Agents already on gpt-6-astra with the old Codex: a switch made AFTER the pin lands restarts the
  agent onto it (measured tonight: "closed its window", "asked it to start again"). One made before
  does not; see NOT COVERED above.
- Version shape aligned with installedVersion (a platform suffix or none; a prerelease reads null).

## Review round 2 decisions
- The sweep replaces a Codex the person installed only when the board has a Codex agent of ours
  (runnerupgrade d.codexAgents, server.js reads safeRoster with the restart sweep's test). A Mac that
  uses Codex only outside Kosmos gets no download. No hook, or an answer that throws, is no.
- A Codex the person installed that is NEWER than ours: added in round 2, REMOVED in round 3. Once
  ours is installed it runs, as it always has on a Mac with a managed tree, even if they later
  upgrade theirs past our pin. Preferring theirs would run versions Kosmos never proved and would
  make resolveBin answer managed: false after a managed upgrade, which turns off the restart sweep
  (runnerrestart managedState needs managed: true). Trade-off accepted: they run our pin until the
  next pin bump.
- Hot-path reads (realpath plus up to two package.json reads per resolveBin when theirs answers):
  kept uncached. The managed rung already reads its package.json per call the same way.

## Review round 3 decisions
- codexAgents shares one helper with the restart sweep (runnerrestart.hasCodexAgent); a source test
  asserts server.js wires it, so a wrong field name cannot make the fix inert with every test green.
- The prove window (the managed link is up while it proves, so a launch then gets the unproven copy)
  is the same window every install has; not changed here.

## Review round 4 decisions
- Connect's Install on a Mac whose own Codex is older than the pin now downloads the pin instead of
  answering "installed" at once. Intended (it is the fix), and the same as a stale managed runner,
  whose screen reads present while it downloads (runners.stale-codex-8593 review 3 test). Said at
  the resolveBin comment.
- #8593 closes when this ships and, on a release build, a gpt-6-astra agent started AFTER the pin
  lands answers. The order that reproduced the bug (agent first on the old Codex, then the pin)
  is NOT fixed here: that agent stays refused until restarted, which is kosmos#9374.

## Review round 5 decisions
- A Codex the person installed is stale only where the pinned build can run (manifest arch equals
  this process's arch). Measured: manifestFor('openai','darwin','x64') answers the arm64 build, so on
  an x64 node (Rosetta) install() would refuse and the sweep would fail three times a run.
- The 50 ms wait in the download-time test is the pattern the managed-upgrade test already uses; it
  fails loudly (null is not false), never falsely green. Kept.

## Review round 6 decisions
- Round 5 wrote that a stopped Codex agent counts for the sweep gate. False: safeRoster() is the
  live snapshot, which lists no stopped agents, and a paneless card has runner null. Claim deleted
  (header and plan). Behaviour kept: a Mac whose Codex agents are all stopped gets the pin at the
  first tick after one runs.
- On a fresh Mac the gate makes "agent first, pin later" the normal order (the first Codex agent
  starts on their old Codex; the pin lands within 30 minutes). Added to kosmos#9374, whose restart
  closes both this and the switched-before-install case.

## Review round 8 decisions (last round: the fleet's 8-round rule)
- From the swap until the managed link is up, installing() is true, so a key paste or sign-in in
  those seconds is told to install a runner although their Codex works. Kept: it is the same window
  a managed upgrade has, a few seconds, and it clears itself.
- The controls loop resets the install jobs per case (runners.resetForTests), so no case can be
  answered by an earlier test's receipt.
