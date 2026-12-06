# sandboxfolder-10188: a throwaway Windows board's agents stay off the person's roster

Card: kosmos#10188 (reverse of #9549). Seen by Homer on the Windows PC 12-05: two agents from an isolated 0.8.48
board (zz9087a, zz9087b) appeared on the real board's roster for as long as their tasks existed.

## Finished looks like
On Windows, agents created by a sandboxed board (its own AGENT_WORKFORCE_DATA, or HOME moved) are registered where the
person's board does not list them; the person's board's names, query and roster are unchanged.

## Measured state (from code)
- The product lists `/Query /TN Kosmos\ /FO CSV /NH` (plain, no task line) and keeps every `Kosmos\agent-*` task of its
  world. #9549 filters only the SANDBOX's roster by the task line; the product never reads lines (kept fast on purpose).
- Every caller names an agent's task through win32job.taskName (create, remove, delete-leftover, install, acts).
- The supervisor never names its own task; win32uninstall classifies by the product's TASK_PREFIX.

## Decision
A sandbox names its agents' tasks `KosmosSandbox\agent-<key>` (taskPrefix(), on wherever guardBoot is not null, the
fail-closed '' included) and lists that folder. A sibling folder, not a subfolder, so no query of `Kosmos\` reaches it.

## Rejected
- The product reads the verbose listing and keeps only tasks running its own shim: changes the person's hot path, and
  its failure direction HIDES REAL AGENTS (an older line without the anchored shim, an 8.3 spelling).
- A subfolder `Kosmos\sandbox\`: whether `/Query /TN Kosmos\` lists subfolders is not measured here.
- A world suffix on sandbox names: overloads world semantics.

## Weakest premise
That nothing outside win32job spells a sandbox agent's task name by hand. Checked by grep: create/remove/delete-leftover
all go through taskName; uninstall is the product's. Not run on Windows.

## Accepted limits
- The product's uninstall removes `Kosmos\` tasks only, so a crashed test's leftover in `KosmosSandbox\` is not removed
  by it (before this it was, and it also sat on the roster). It still starts at sign-in, as before.
- A throwaway agent and a real agent of the same name still share the named-pipe name (win32channel); unchanged here.
- A sandbox started from a build before this keeps its tasks in `Kosmos\`; those still show until removed.
- The reverse: a sandbox upgraded in place to this build no longer lists or acts on its own older `Kosmos\` tasks;
  the person's uninstall still sees them, and they show on the person's roster as before until removed.

## Review notes
- Review 1: with its own folder, a sandbox's presence read no longer saw the person's agent of the same name, so
  create's duplicate-name refusal no longer stopped it, and a second supervisor would share that agent's pipe.
  installPlan now refuses it (sandboxSameNameRefusal, from the locale-free whole task list; unreadable refuses).
- Review 2: one rule (prefixFor) serves the names and the roster; a product test with HOME set to the account's own
  home pins the person's folder. A sandbox's install reads the whole task list once more (the same-name check).
- Review 1, deferred: taskName now asks guardBoot each call. For the product it is one test-run check and a
  null return (no data root, no HOME); a board with HOME set to the account's own home pays realpath reads, which
  production never sets. Would change my mind: a measured slowdown of the board's poll.

## Tests
- win32job.sandboxfolder-10188.test.js: names in both arms (fail-closed sandbox too), stand-in runner keeps product
  names, install names only KosmosSandbox\ tasks, the product roster keeps only Kosmos\ rows with its query unchanged.
  Perturbed: with the prefix forced back, the two naming tests fail (the roster arm pins a check that already existed).
- #9549 tests follow the folder (its refused arm is now another board's task in KosmosSandbox\).
- Review 3: a new sandbox's folder does not exist until its first agent; on a non-English Windows the folder query's
  error is now checked against the locale-free whole list (no task in the folder: an empty fleet). print-roots'
  printed note and create's "switched off" sentence name the folder taskName gives. The uninstall test now runs
  kosmosFolderTasks with both folders.
- Review 3 and 4: the fail-closed sandbox ('' from sandboxBootPath) keeps the person's folder (prefixFor). It registers,
  lists and acts on nothing there already (#9557), and a product ever misjudged as one still finds the person's agents
  by name, as before this branch.
- Review 4: tasks an older build's sandbox left in Kosmos\ (zz9087a, zz9087b on the Windows PC) stay on the person's
  roster, where the person's board can remove them as any agent; nothing migrates them.
- Review 3, scope: a board isolated only by PROJECTS, WORKERS or LAUNCH is not a sandbox to guardBoot (#9549's
  definition) and still names Kosmos\ tasks; this card covers the boards #9549 covers.
- Review 3, accepted: a crashed test's leftover KosmosSandbox\ task now shows on no roster and is not removed by
  uninstall, and it still starts at sign-in. Filed as kosmos#10190.
- Review 5: uninstall run in a sandboxed process found the person's Kosmos\ agents but would have acted by name on
  the sandbox's folder; it now leaves them and says why (agentsLeftBySandbox). print-roots names KosmosSandbox\ only
  for a board with its own data root and keeps the replace warning for every other isolation.
- Review 6: a sandbox starts or restores only tasks in its own folder, which passed sandboxSameNameRefusal when
  installed (same name and world as the pipe's key). Residual, accepted: the PERSON creating an agent later with
  the name of a live sandbox agent is not checked (the product does not read KosmosSandbox\); sandbox names are
  test fixtures (zz...), and #10190 tracks leftovers.
- Review 6, by design (#9549): with a stand-in runner and no setSandboxGuard(true), a test sees the product's names;
  the sandbox tests force the guard on.
