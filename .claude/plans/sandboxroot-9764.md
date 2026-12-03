# kosmos#9764: a sandboxed Windows board's agents must never use the real data root

## Cause (confirmed on Windows by Homer, 21:10 CST 12-02)
A Task Scheduler exec action carries no environment. A board run in a sandbox (its own AGENT_WORKFORCE_DATA)
anchors its boot shim in the sandbox, but the supervisor the task starts froze store.ROOT from an empty
environment, so it used the REAL data root. Homer found 10 files from two sandbox agents there (logs, liveness,
self-reports, sender tokens, channel keys), plus three stale entries in two live stores the real board writes.

## Change
1. **Argument eight** on the task line (win32argv, win32job.taskExec): a sandboxed board's own
   AGENT_WORKFORCE_DATA (preWorldEnv, so a world's root is never taken for it), written only where Task Scheduler
   is reachable (the sandbox guard's predicate) and only when absolute. A real install with no AGENT_WORKFORCE_DATA
   has an unchanged line; a person's own chosen data folder now rides too (weakest premises).
2. **A sandbox-roots.json file beside the anchored shim** (DATA, PROJECTS, WORKERS, HOME; reviews 2 and 4) (win32anchor.ensureAnchored): written when the anchoring board
   has its own AGENT_WORKFORCE_DATA, removed when it has not. A task line without argument eight (registered
   before it, or by any path that lost it) still reaches the sandbox, because the anchor it runs is the sandbox's.
3. **The boot shim** sets AGENT_WORKFORCE_DATA from argument eight, else the file, before anything loads and
   before a world is entered. A relative root, or a file that exists but cannot be read, stops the agent
   (exit 3, a sentence) rather than running it on the real store.
4. **Pruning** (Splinter's addition): win32sessions.pruneMissing drops record rows older than an hour whose agent
   does not exist (boardExists: no profile and no folder of its own under a visible workers root). The
   board runs it a minute after start and hourly. win32-laststate.json needs no change: win32capture already
   drops a name a good read no longer lists once its state is 10 minutes old (#5949, tested in
   win32capture.hold-5949), so the zz9750a key goes on the next good read that writes.

## Review 1 (sonnet): 0 BLOCKERs, 3 WARNINGs, 4 NITs
- W1 FIXED: the prune's existence test was existsSync, which reads an offline drive or a refused read as "gone" and
  could drop every live agent's row. Now win32sessions.existsByFolder: only ENOENT under a workers root that is
  there counts as gone; anything else throws, which pruneMissing keeps.
- W2 FIXED: a trailing backslash escaped the line's closing quote. lineDataRoot strips trailing separators, keeps a
  drive root as `D:\.`, and refuses a quote or a drive-relative `C:x`; the same check covers an explicit spec.dataRoot (N6).
- W3 NAMED: a person's own AGENT_WORKFORCE_DATA now reaches their agents too (already a weakest premise; on the card).
- N4 FIXED: a FOLDER named data-root in the product's anchor is removed too.
- N5, N7 NOT CHANGED: the downgrade and updater-folder early returns leave the file as they leave the pointer and
  shim; a moved sandbox folder keeps naming the old path until its board anchors again.

## Review 2 (opus): 1 BLOCKER, 3 WARNINGs, 1 CONVENTION, 4 NITs
- B1 FIXED: the prune asked create.workerDir, which stats a connected agent's recorded folder (a share) and falls
  back to `<workers>\<name>` when it cannot, so a share's hiccup read as "gone". Now win32sessions.existsForPrune:
  a PROFILE is enough to exist (no folder of a connected agent is ever stat'ed, C1 / #7232); otherwise only ENOENT
  on the default folder under a visible root, or a removal, is gone.
- W1 FIXED: exists() ran under the record's lock. Now judged outside it; under the lock only a row still exactly as
  judged (same name and at) is dropped. Test: a start that re-records the row meanwhile wins.
- W2 FIXED: the sandbox's PROJECTS and WORKERS folders now ride too: the file beside the shim is
  sandbox-roots.json with the three roots (LAUNCH is the board's only). Argument eight still carries DATA and wins.
- W3 FIXED: the wiring is win32sessions.boardExists, tested against a real sandboxed store (a profile, a folder,
  and a sandbox agent's row dropped); the board logs a prune that dropped rows or failed.
- N3 FIXED: a drive-less `\data` is refused on the line and in the shim.
- N1: the test comment now says no production caller passes dataRoot. N2 (two environments, latent, no caller
  passes s.env) and N4 (a briefly unreadable file stops the agent, as the pointer read already does) NOT CHANGED.

## Review 3 (sonnet): 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- W1 FIXED: the shim's Windows-only path rule ran in no test (a Mac short-circuits it). Now one exported
  win32anchor.WIN_FULL_PATH, emitted into BOOT_JS and used by lineDataRoot; a test checks the shim emits it and
  runs it on drive, share, drive-less and drive-relative paths.
- W2 FIXED: a roots file reading `null` (or empty) ran the agent on the real store; a file that exists now must
  parse to an object, or the agent stops.
- W3 FIXED: a missing profile counts only when the profiles folder itself is there.
- NITs: the "production never sets it" comment corrected; a name that could build its own path is not judged
  (row kept). NOT CHANGED: the shim-then-roots write order (milliseconds, no task registered yet in a sandbox);
  the hourly timer wiring stays untested (boardExists is).

## Review 4 (opus, whole branch): 0 BLOCKERs, 4 WARNINGs, 1 CONVENTION, 6 NITs
- W1 FIXED: AGENT_WORKFORCE_HOME rides in sandbox-roots.json too (accounts, known secrets and the default workers
  root derive from it).
- W2 FIXED: argument eight's world exclusion is pinned: a product board in a named world writes none, a sandbox in
  one writes the sandbox's. Perturbation (preWorldEnv removed from sandboxDataRoot) KILLED by that test.
- W3 FIXED: a product board serving a named world anchors with no roots file (tested).
- W4 FIXED: the workers and profiles folders are stat'ed once per prune, a failure remembered (tested).
- CONVENTION FIXED: the sandboxDataRoot comment moved onto its function.
- NITs FIXED: argument eight now reads the same env the anchor is made with (taskXml passes it); the shim's
  comment escaping; a duplicate path require; the server comment and its log call. NOT CHANGED: `\\srv` with no
  share passes the rule (the store then fails loudly); a sandbox whose DATA equals the product's own root is the
  #9557 design's case.

## Rejected
- Refusing to register a task from a sandbox: it keeps the real root safe but leaves Windows create untestable
  from source, which is what blocks #9743's board arm.
- Passing the whole environment through a wrapper script per agent: a second anchored file per agent to keep in
  step, for one variable.
- Pruning by age alone: a stopped real agent's row would go, and isOurs is fail-closed on that row.

## Weakest premises
- Read, not run on Windows: that AGENT_WORKFORCE_DATA set by the shim is the only root the supervisor needs. A
  HOME-only sandbox is not covered, but that board already registers no task (#9557 fails closed).
- The person's own chosen data folder (AGENT_WORKFORCE_DATA in production) now also gets the file beside its
  anchor. That makes its agents use that folder, which they previously did not; I believe that is the fix for
  them too, not a change in intent.
- The prune's existence test: an agent with no profile and no folder of its own under the workers root reads as
  gone. If such an agent's session were live, dropping its row takes it off the board and lets its supervisor start
  a second session. Every agent Kosmos creates has one or the other; a folder moved by hand with no profile is the case.

## Review 5 (sonnet, whole branch): 0 BLOCKERs, 3 WARNINGs, 0 CONVENTIONs, 4 NITs
- W1 FIXED: the roots file is now written BEFORE the shim, so a new shim never runs in a sandbox anchor without it.
- W2 NAMED: AGENT_WORKFORCE_HOME now reaches a sandbox's agents, so a default-account sandbox agent looks for its
  login under the sandbox home, as its board already does (same as the Mac sandbox seam). Added to Not tested.
- W3 NAMED: argument eight alone carries only DATA; the roots file is the complete path. Argument eight is the
  backstop for the store, which is what wrote into the real install.
- NITs: the win32argv comment corrected (any board with its own data root). NOT CHANGED: the updater-folder and
  downgrade early returns leave the file as they leave the shim; the shim's Windows arm is tested through the shared
  WIN_FULL_PATH and the emitted text, not by running it on win32.

## Review 6 (opus, whole branch): 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 5 NITs
- W1 FIXED: the prune's "removed" arm could only reach rows a FAILED stop left (removed agents keep profile and
  folder, and a confirmed stop forgets the row), i.e. sessions that may still run; dropping one would let the
  supervisor start a second. The arm is gone; a removed agent's row is the stop's to forget.
- W2 FIXED: the cost of a false "gone" for a live session is stated in pruneMissing's doc and weakest premise 3.
- W3 FIXED: a sandbox board now refreshes its own anchor's roots file at start (refreshSandboxRoots, only when its
  anchor already has a shim), so tasks registered before this ships reach the sandbox at their next logon.
- CONVENTION FIXED: the two wrong comments.
- NITs FIXED: a write-order test (roots before shim); the product path's removal fails a create only if the file is
  still there; the "once per prune" comment narrowed. NOT CHANGED: a shim reading the roots file during its atomic
  replace can stop that agent (same class as the pointer read); DATA equal to the product's own LOCALAPPDATA root.

## Review 7 (sonnet, whole branch): 0 BLOCKERs, 3 WARNINGs, 1 CONVENTION, 3 NITs
- W1 FIXED: the start-time refresh wrote the file beside an OLD shim that never reads it. It now also replaces a
  shim that predates the file (one that does not name it); a shim that already knows it is left alone, so an older
  build never replaces a newer build's shim.
- W2 FIXED: a board without its own data folder removes a roots file left beside its shim at start.
- W3 FIXED: the refresh returns what it did, and the board logs a failure.
- CONVENTION FIXED: comments now say a person's own AGENT_WORKFORCE_DATA gets the file too.
- NITs NOT CHANGED: a live agent with neither profile nor own folder (no normal route found, named in premise 3);
  the timer wiring untested (named); a root lineDataRoot refuses is carried by the file alone.

## Review 8 (opus, final whole-branch read): 0 BLOCKERs, 2 WARNINGs, 0 CONVENTIONs, 5 NITs
- W1 FIXED: a HOME-only sandbox shares the person's anchor; its start-time refresh no longer removes a file there.
- W2 FIXED: the refresh replaces a pre-file shim only under ensureAnchored's rules: not from the updater's folder,
  and not over an anchor whose pointer names a newer build (#3016). Tested with real version folders, with a
  control where the newer build does replace it.
- NITs FIXED: boardExists comment, a test title, a test message and the plan's Change 1 and 4 wording. NOT
  CHANGED: a later build adding roots keys would see an older build's refresh drop them (none planned).
- Fixes after this read were not reviewed again: round 8 is the last under Splinter's rule (at most 8 rounds
  unless a BLOCKER is open; none is).

## Not tested here
- On Windows: a sandbox started with AGENT_WORKFORCE_HOME gives its agents that home too, so a default-account agent
  needs its login under the sandbox home (as the board already assumes).
- The server.js wiring of the hourly prune (a timer in the board's Windows branch); pruneMissing itself is
  unit-tested with controls. Done-when on Windows: a source sandbox creates an agent that starts, logs and writes
  presence under the sandbox root; nothing appears under the real root; the board reports it started.

## Tests
- win32job.world-1704: argument eight on a sandboxed line (world kept with "-"), a named world then the root,
  an explicit dataRoot wins; controls: no sandbox root, a relative root, and the guard off write nothing past seven.
- win32anchor.world-1704: the real shim run with a bare task environment: argument eight reaches the store
  (control: the same line without it resolves elsewhere); a named world under the sandbox; the file beside the
  shim when argument eight is absent, and argument eight winning over it; an unreadable file and a relative root stop.
- win32anchor: ensureAnchored names the sandbox's folder, and removes a stale name from the product's anchor.
- win32sessions.prune-9764: drops an old row of a missing agent; keeps one inside the grace, one that exists,
  one exists() cannot answer for, and one with no time; nothing to drop writes nothing.
