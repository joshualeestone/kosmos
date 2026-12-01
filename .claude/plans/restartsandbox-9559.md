# restartsandbox-9559: a sandboxed board never restarts through the installed kosmos CLI

Card: kosmos#9559 (found reading #9557's Mac and Linux side). Splinter claimed it for me 22:33 CST 11-30.

## Finished looks like
- `engine/boardrestart.js`: the default installed-CLI lookup (`defaultInstalledCli`) finds nothing on a sandboxed board (any of engine/sandbox.js's four folders set), so `canSelfRestart` on Mac and Linux cannot fall back to `kosmos restart --force`. It answers canRestart:false and, on the real lookup, says the sandbox is why (`SANDBOX_NO_RESTART`).
- Both callers go through it: `/api/engine/restart` and the Kosmos switch (server.js:8782/8790 and 10202/10220).

## Decided
- Guard the default LOOKUP, not canSelfRestart's branching. The existing restart tests run sandboxed and inject a stand-in CLI through setInstalledCli to test the fallback on purpose; an injected CLI is a test asking for that CLI. Rejected: a sandbox check inside canSelfRestart, which would have needed every such test to fake an unsandboxed env.
- The board's own-job paths (launchctl on Mac, systemd on Linux) are left as they are: each acts only on a job or unit whose file is in the sandbox's own folder and whose process is this board (boardrestart.js:75-79, 181; linuxboard.js:388-399, and its runner refuses a sandbox), so they cannot reach the person's board. Splinter asked for "every path"; this is every path that can reach an installed board.
- Windows (`schtasks`) is #9557's, Homer's lane; not touched.
- "Sandboxed" means one of the four folders is set, the same set sandbox.audit decides on. A half-sandbox is refused at boot unless AGENT_WORKFORCE_HALF_SANDBOX_OK=1, and such a board still counts as sandboxed here, which is the safe direction.

## Weakest premise
That nothing else on a sandboxed board spawns the installed CLI. `update.installedRoot()` (update.js:833-846) would run setup.sh against the real install; noted on #9557, not covered here.

## Measured
- engine/boardrestart-sandbox-9559.test.js: 6/6. A stand-in installed layout whose bin/kosmos writes a marker. Sandboxed (darwin and linux): refused, nothing spawned. CONTROL, the same unsandboxed: canRestart via kosmos, and the stand-in ran with "restart --force". The real lookup on a sandbox says SANDBOX_NO_RESTART.
- Mutant (the lookup ignores the sandbox): 3 of 6 red, both sandboxed arms among them; restored from git, tree clean.
- Existing tests that touch the module (boardrestart-2238, linux-4918, win32-570, server.engine-restart-4408, server.switch-arms-2238, engine.reachable, windows-coupling-audit-1732, use-strict-first-5663): 61/61.
