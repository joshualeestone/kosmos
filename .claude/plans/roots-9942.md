# roots-9942: one read-only command that prints every folder a board would use

**Posture:** production

## Finished looks like
1. `node tools/print-roots.js` prints, for the environment it runs in, the data store, agents' folders, projects, the launch folder (Mac LaunchAgents / Linux units / on Windows the update anchor and where the board reads each agent's task file), and the default Claude account folder, each with what set it.
2. Run with a sandboxed board's environment, it flags every folder that is still the real install's, and exits 1 when any is; a fully redirected sandbox names no real folder and exits 0.

## Shape (decided)
- A tools/ script, not a CLI verb: testers run it beside a board; a `kosmos` verb would need the Mac bash CLI and the Windows CLI both, for a tester's tool.
- Built on the engine's own pure resolvers (store.dataRootFor, store.workersRootFor, win32anchor.anchorDir) so it cannot drift from what the board resolves; reads and writes nothing else (store.root() is never called: it swaps in a throwaway root in test processes).
- The real baseline is the account's own profile (os.userInfo().homedir) with every AGENT_WORKFORCE_* removed and HOME/USERPROFILE/LOCALAPPDATA/APPDATA/CLAUDE_CONFIG_DIR at the account's defaults, so a sandbox that moves HOME is compared against the real home, not its own.
- States two Windows facts rather than guessing them: agents' scheduled tasks are always the real Task Scheduler; with AGENT_WORKFORCE_LAUNCH the board reads task files from a folder nothing writes (#9891); and the anchor follows LOCALAPPDATA, with the Kosmos.exe hand-off trap (#9985).
Rejected: re-implementing each default by hand (drift), or extending engine/sandbox.js's refusal (a board-start guard, not a tester's read).

Weakest part: the Mac and Linux launch folders are written from the defaults create.js and linuxjob.js use today (LaunchAgents, ~/.config/systemd/user), not called through them, since agentsDir/systemdDir are not exported pure; a change there would drift here. Measured only on Windows (this box).

## Tests
tools.print-roots-9942.test.js (6): product env flags nothing; a fully redirected sandbox is isolated (every row under it); a DATA-only sandbox flags workers, projects and claude (control); a sandbox sharing the Claude account flags only claude; Windows: task-file folder moves with LAUNCH, notes name #9891/#9985, the real anchor; the CLI exits 1/0 and writes nothing. Policy tests green (81/81 with these).
