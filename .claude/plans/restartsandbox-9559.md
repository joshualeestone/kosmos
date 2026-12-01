# restartsandbox-9559: a sandboxed board never restarts through the installed kosmos CLI

Card: kosmos#9559 (found reading #9557's Mac and Linux side). Splinter claimed it for me 22:33 CST 11-30.

## Finished looks like
- `engine/boardrestart.js`: the default installed-CLI lookup (`defaultInstalledCli`) finds nothing on a sandboxed board (any of engine/sandbox.js's four folders set), so `canSelfRestart` on Mac and Linux cannot fall back to `kosmos restart --force`. It answers canRestart:false and, on the real lookup, says the sandbox is why (`SANDBOX_NO_RESTART`).
- Both callers go through it: `/api/engine/restart` and the Kosmos switch (server.js:8782/8790 and 10202/10220).

## Decided
- Guard the default LOOKUP, not canSelfRestart's branching. The existing restart tests run sandboxed and inject a stand-in CLI through setInstalledCli to test the fallback on purpose; an injected CLI is a test asking for that CLI. Rejected: a sandbox check inside canSelfRestart, which would have needed every such test to fake an unsandboxed env.
- The board's own-job paths (launchctl on Mac, systemd on Linux) are left as they are: each acts only on a job or unit whose file is in the sandbox's own folder and whose process is this board (boardrestart.js:75-79, 181; linuxboard.js:388-399, and its runner refuses a sandbox), so they cannot reach the person's board. Splinter asked for "every path"; this is every path that can reach an installed board.
- Windows (`schtasks`) is #9557's, Homer's lane; not touched.
- "Sandboxed" means one of sandbox.js's four folders is set in the PRE-WORLD environment (worlds.preWorldEnv). Not process.env: a named world (Kosmos 2 and later) writes its data, projects and workers roots there at boot, and that is the person's own board. server.js's sandbox.audit reads the launch's own environment for the same reason (#2628). Challenge round 1 caught my first version reading process.env, which would have refused every world switch on Mac and Linux.
- A world marker that cannot be read (bad JSON, or no roots) is not trusted: the raw environment decides, which errs toward refusing. preWorldEnv alone would drop every root for it, and a board started with AGENT_WORKFORCE_HALF_SANDBOX_OK and no launch folder would then read as the person's (round 2). worlds.js now exports readWorldMarker for this, rather than a second copy of its parsing.
- The sandbox sentence is shown only when the lookup would otherwise have found an installed CLI beside the code. A sandboxed board run from source finds none either way and keeps its own reason.

## Weakest premise
That nothing else on a sandboxed board spawns the installed CLI. `update.installedRoot()` (update.js:833-846) would run setup.sh against the real install; noted on #9557 (my 22:3x comment there), not covered here and not carded; it is an update path, not a restart.

## Measured
- engine/boardrestart-sandbox-9559.test.js: 6/6. The module's real lookup is pointed at a stand-in installed layout (setInstallProbeRoot), and spawns are recorded (setSpawner), never run, so it is safe on Windows nightly too. Nothing real is read: HOME and the systemd unit folder are empty temp folders, and launchctl/systemctl are refusing stubs. Sandboxed (darwin and linux): refused with the sandbox sentence, nothing spawned. CONTROL, a person's board on a named world: canRestart via kosmos, and `<stand-in>/bin/kosmos restart --force` is spawned. A sandboxed board run from source keeps its own reason.
- Mutants, each red, restored after: the lookup ignores the sandbox (3 of 6 at the time); sandboxed is read from process.env instead of the pre-world env (3 of 6); an unreadable marker trusted to preWorldEnv (the marker case red).
- canSelfRestart-level cases: a sandbox on a named world, an unreadable marker, a marker with no roots: each refused with the sandbox sentence on darwin and linux, nothing spawned.
- Existing tests that touch the module (boardrestart-2238, linux-4918, win32-570, server.engine-restart-4408, server.switch-arms-2238, engine.reachable, windows-coupling-audit-1732, use-strict-first-5663): 61/61.
