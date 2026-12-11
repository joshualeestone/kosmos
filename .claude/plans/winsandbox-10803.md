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

## Changes

1. `engine/win32anchor.js` `writeRootsAt`: when the board has its own data root and serves a non-default port
   (`Number(env.PORT)`, as `create.boardPort`), the roots file also carries `KOSMOS_PORT` (a string of digits). Absent
   on the default port, the same "absent means default" rule as the plist.
2. The boot shim (`BOOT_JS`): reads `KOSMOS_PORT` from the roots file; a value that is not 1 to 65535 in digits stops
   the agent with a sentence (fail closed, as the roots do); a valid one is set in `process.env` before the
   supervisor loads. win32launch.childEnv copies process.env into the agent, so the hooks read it
   (kosmos-report-hook.resolvePort).
3. `refreshSandboxRoots`: a shim that knows the roots file but not the port (built before this change) is replaced
   when the roots carry a port, under the same rules as today (never from the updater's folder, never over a newer
   build's pointer), so tasks registered before the change get the port at their next logon.
4. `engine/win32job.js` `installPlan`: a board on a non-default port with NO own data root (its agents would use the
   person's shared anchor, which must not carry a test board's port) registers no agent and says: "This board runs on
   port <p>, and Kosmos cannot tell its agents that port without changing the person's own startup files, so it did
   not start <name>." (The agreed shared rule with #10839: refuse and say why.)

## Not in this slice (on the card, next slices)

- The real `~/.claude/settings.json` hooks rewritten by a test board that uses the real home (create and model
  change). Waits for Homer's answer on what else is written under the real home, and the shared rule with Scorpion
  (#10839).
- A removed agent's scheduled task left disabled instead of deleted.

## Tests

- writeRootsAt: sandbox + PORT 16194 writes KOSMOS_PORT "16194"; PORT 16180 or unset writes none; a product board
  (no data root) writes no file at all, whatever the port.
- The shim, run with node on this Mac against a temp anchor: roots with KOSMOS_PORT set it in the env handed to a
  stand-in supervisor; a bad value (0, 70000, "16x") exits 3 with a sentence; no key leaves KOSMOS_PORT unset.
- refreshSandboxRoots: an old shim (has ROOTS_NAME, no KOSMOS_PORT) is replaced when the roots carry a port, left
  alone when they do not; a current shim is never rewritten.
- installPlan: non-default port and no data root refuses with the sentence; sandbox + non-default port proceeds;
  default port unchanged.
- Perturb each fix and see its test go red.

## Weakest premise

That `env.PORT` is the port the Windows board actually serves. server.js and win32board read PORT; checked in code,
not on the box. Homer's run after 0.8.59 is the measurement.
