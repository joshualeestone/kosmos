# sandbox-tasks-9549: a sandboxed Windows board acts on, and lists, only the scheduled tasks it created (kosmos#9549)

**Posture:** production

**Done means:** on Windows, a board started with its own `AGENT_WORKFORCE_DATA` (a test's or a check's throwaway store) refuses Remove, Restart, stop, start, restore and delete on any `Kosmos\agent-*` task it did not create, and says why; and its roster does not list those tasks. A normal install, in any world, behaves and queries exactly as before.

**Cause (item 1, read in code at 0.8.39, comment 7299276694):** Task Scheduler is the computer's, not the store's. `taskName()` keys only by world, so a default-world sandbox names `Kosmos\agent-<name>` as the real install does. `win32job.list()` filters only by world. So the 82 real agents appeared as strays, and Remove (`/Change /DISABLE` + `/End`) and Restart (`/End` + `/Run`) on their rows reached the real tasks. Nothing was tried on a real agent.

**Changes (engine/win32job.js)**
- "Created here" is read from the task itself. Every agent task runs the supervisor shim anchored under the store that registered it (`<anchor>\runtime\supervisor-boot.js`, quoted on its line). `win32anchor.anchorDir` already takes a named WORLD's data root back out (every world shares the install's anchor, #1704) and keeps a sandbox's own. So `sandboxBootPath()` is null for the product in any world, and for a sandbox names its own shim.
- `sandboxRefusal(name)`: when sandboxed, read the task's XML; a registered task whose line does not run this anchor's shim is refused (`{ok:false, refused:'sandbox', because}`); an unreadable one too (fail closed); a missing one is left to the act. Applied at the top of `disable`, `enable`, `end`, `endSteps`, `start`, `startSteps` and `remove`, the one place every route's act lands (remove.js, restart, restore, delete-leftover).
- Roster: a sandboxed `folderRowsNow` reads the verbose listing (`/V`) and keeps only rows whose Task To Run names this anchor's shim (so `list()` and `switchedOffNames()` follow). The product's query is unchanged.
- `verboseCsvFields`: schtasks does not escape quotes inside a field, and Task To Run is full of them, so the plain `csvFields` (which stops there by design) returned 9 of 28 fields. Verbose rows are split on `","` and must be exactly 28 fields. Measured: 89 of 89 real rows on the box read whole.
- `installPlan` (shared by `install` and `installSteps`) asks the same guard: `/Create /F` over a registered task this board did not create would OVERWRITE the real agent's task with the sandbox's shim (every model/account/put-back setter goes through `rewriteAgentJob`). A new task, or the board's own, still installs. (Review 1, the blocker.)
- The person is told why: remove.js (`removeInner`, `restartSteps`) and delete-leftover (`delSteps`) ask `sandboxRefusal` up front and return `REFUSED` with its sentence and `refusedBy: 'sandbox'`, before anything is touched. Without that, a refused act read as "we could not", and delete-leftover told the person to delete the task by hand in Task Scheduler.
- Per-name READS (`presence`, `status`, `taskSpec`, `configDirFor`) are deliberately not filtered: create's duplicate-name refusal reads `presence`, and that is what stops a sandbox registering over a real task; a read changes nothing.
- The guard runs only where a command could reach Task Scheduler: a live board (server.js turns live execution on) with no stand-in runner. So the 249 test files that set their own data root keep the commands they pin (one, remove.win32-restart-3431, drives the acts through remove.js's runner with no stand-in, which is why "not live" is part of the rule). `setSandboxGuard(true)` turns it on for this card's tests. A test process cannot run the real schtasks anyway (REFUSED_IN_TEST).

**Verified by LISTING only on the Windows box (2026-11-30):** product 83 agents listed (homer, josh, reh-a, winstream-1 among them); `AGENT_WORKFORCE_DATA` sandbox 0; `KOSMOS_WORLD=zz9549listonly` 0. So the KOSMOS_WORLD lead holds too, but it is opt-in; this guard is not.

**Tests:** engine/win32job.sandbox-9549.test.js (11): the refused arm with the real name `agent-homer` and the real install's line, all five acts and both async steps; the own-task control (and case-blind); unreadable (fail closed); absent; the product with no extra read; sandbox roster vs product roster query; a real-shape verbose row. All against a stand-in schtasks.

**Weakest premise:** that every task a sandbox registers runs its anchored `supervisor-boot.js`. That is true for every agent task taskExec writes today. A future task shape that ran something else would read as not-this-board's and be refused (fail closed), never wrongly allowed.

**Not covered here:**
- The board's OWN machine-wide tasks (`Kosmos\board`, the watchdog) are reached by a sandboxed board through engine/win32board.js (disable/enable/end/run/delete, Settings' "Start Kosmos when I sign in"). Same class of bug, different module and different task; out of this card's scope (agent tasks), raised for its own card.
- delete-leftover's refusal is pinned by code, not by its own test (restart's route test pins the shape; the delete's plan needs a fuller fixture).
- Item 3's live Windows test with a task from another store present. The stand-in covers the logic; a live one would register a real task, which Splinter's call keeps off this box until this is served.
