# kosmos#10803 slice 1: a Windows test board hands its port to its agents, or refuses

## Finished looks like

On Windows, an agent made by a sandboxed board (its own data root) that serves a port other than 16180 starts with
`KOSMOS_PORT` set to that port, so its hooks report to the board that made it (not the real board on 16180, which
refuses them as "not your Kosmos"). A board on a non-default port whose agents cannot be told that port refuses to
register them and says why, instead of starting agents whose reporting is silently OFF.

## Why (seen)

Homer, 2026-12-11 08:01 on the Windows box: throwaway board on 16194, three Claude agents; every hook went to 16180
and was refused. Workaround that proved the path: `process.env.KOSMOS_PORT = "16194"` in the sandbox's
`runtime\supervisor-boot.js`. The Mac already does this (engine/create.js writes KOSMOS_PORT into the plist for a
non-default port, #577). The Windows task carries no environment; its folders reach the shim through
`sandbox-roots.json` (kosmos#9764), the port does not.

## Changes (as built, after review 1)

1. `engine/win32job.js` `taskExec`: when the line carries the board's own data root (field 8, kosmos#9764) and the
   board serves a port other than 16180, the port is field 9. Per agent, as the Mac's plist carries KOSMOS_PORT (#577).
   NOT in the anchor's shared `sandbox-roots.json` (review 1: a person whose real store is a chosen folder shares that
   anchor with any second board on the folder, so a port there would send their real agents to it).
2. The boot shim (`BOOT_JS`): reads field 9, refuses a value that is not 1 to 65535 in digits (fail closed, with a
   sentence), and sets `process.env.KOSMOS_PORT` before the supervisor loads. win32launch.childEnv passes it on, and
   the hooks read it (kosmos-report-hook.resolvePort). The shim carries the marker `BOOT_READS_PORT`.
3. `installPlan`: when a port would go on the line but the anchored shim on disk lacks the marker (ensureAnchored keeps
   an older shim on its updater-folder and downgrade paths), the agent is refused (`refused: 'port'`) with a sentence,
   never registered half-connected.
4. `win32anchor.ownBoardPort` reads PORT exactly as server.js does (`Number(PORT || 16180)`).
5. A board with NO data root of its own adds nothing: it shares the person's store, so its agents reporting to the
   default board is correct (review 1). A HOME-only sandbox registers no agent already (kosmos#9557).

## Known limit of this slice (review 2)

The port is written when an agent is registered (create, model or account change, repair, put-back). An agent
registered before this build, or by the same sandbox on a different port, keeps its old line until it is registered
again: re-create it, or change its model. Re-registering a sandbox's agents at board start when field 9 differs is
slice 2 material.

Also (review 3): every board with its own data folder counts as a sandbox here, a person's chosen real folder
included. If a second board runs on that same folder on another port and re-registers an agent (a model change), the
agent's line takes the second board's port, as its data root has since kosmos#9764. Both boards serve the same store,
so this is one Kosmos on two ports; when the second board closes, that agent's reports go nowhere until it is
registered again from the first. A board whose port the computer picks (PORT=0) registers no agent, with a sentence.

## Not in this slice (on the card, next slices)

- The real `~/.claude/settings.json` hooks rewritten by a test board that uses the real home (create and model
  change). Waits for Homer's answer on what else is written under the real home, and the shared rule with Scorpion
  (#10839).
- A removed agent's scheduled task left disabled instead of deleted.

## Tests (as built), engine/win32anchor.port-10803.test.js

- ownBoardPort agrees with server.js's reading of PORT on every form the server accepts (`+16194`, `1e4`, `0x2710`).
- taskExec: sandbox + non-default port puts the port as field 9 after the data root (and after a named world, with the
  padding); none on the default port; none for a board with no data root. specFromArgv and taskSpec read it back.
- The shim, run for real against a stand-in supervisor: field 9 reaches the supervisor's env; no field 9 leaves it
  unset; a bad value exits non-zero with the shim's own sentence. childEnv keeps KOSMOS_PORT for the agent.
- The anchor's shared roots file never carries a port.
- installPlan: an older shim (no marker) with a port is refused before any scheduler write; the same shim on the
  default port and this build's shim on any port register (ok: true). Also through the real ensureAnchored, kept
  shim on the updater-folder path.
- Each fix perturbed: its test goes red.

## Weakest premise

That `env.PORT` is the port the Windows board actually serves. server.js and win32board read PORT; checked in code,
not on the box. Homer's run after 0.8.59 is the measurement.
