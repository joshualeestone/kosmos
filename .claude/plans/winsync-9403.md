# kosmos#9403: an account move's async restart on Windows makes its two reads off the board's thread

## What
Found in review of #6183. Outside its async steps, `remove.restartAsync` on Windows still read synchronously:
1. the job lookup: `restartSteps` -> `jobFor` -> `win32job.status` -> `schtasks /Query` (execFileSync, 20 s limit); its
   2 s memo is cleared by every step-driven stop and start, so each agent after the first in a move met a cold read;
   and a failed restart's `startableGone` asked it again;
2. the session close's live read: `win32stop.endSteps` -> `resolve` -> `win32live.byName` -> `win32roster.defaultRun`
   -> `claude agents --json` (execFileSync, 15 s limit), uncached, before every taskkill.

## Change
- `remove.js`'s drivers answer a new yield, `{ call: { sync, async } }`: driveSync calls `sync()`, driveAsync awaits
  `async()`. A module's read keeps its own seams, limits and refusals this way (remove.js's `run()` would have
  changed them: it answers through remove.js's own runner when one is injected, as a dry run under DRY_RUN, and throws
  LIVE_EXECUTION_REFUSED in a test with neither; and its async exec has a 1 MB buffer).
- `restartSteps`: on Windows the job lookup and the failure path's `startableGone` yield a call; sync = `jobFor` /
  `ops.startableGone` as before, async = `jobForWin32Async` / `win32job.statusAsync`. jobFor's win32 answer is one
  function (`win32JobFrom`) shared by both.
- `win32job`: `runAsync` (run()'s seam, test-process refusal, forget rule and answer shape, with execFile),
  `presenceAsync`/`statusAsync` (presence's memo; one parser `presenceFrom` shared with `presenceNow`).
- `win32live.byNameAsync`: `win32roster.defaultRunAsync` (the same command, limits and parse as defaultRun), joined by
  the same `joinLive` as `byName`.
- `win32stop.endSteps` yields the live read as a call (sync byName, async byNameAsync); the `setLive` test seam still
  answers directly. `resolveFrom` shares the map reading with `resolve`.

## Decisions
- A call yield, not routing these reads through remove.js's `{ exec }`: that would change their seams and their
  dry-run and test-process answers (win32job.run refuses schtasks in a test process; remove.js's run answers through its own
  runner, a dry run, or a refusal), so the sync and async restarts would have read the job differently.
- The sync restart is unchanged: the same functions are called, just through the yield.
- Weakest premise: measured only with faked process runners on a Mac. The Windows CI job runs the same tests with the
  same fakes. A real move with an event-loop probe needs the Windows PC with a second Claude account.

## Tests
engine/remove.win32-restart-3431.test.js, three new arms with the REAL win32live and win32job readers (only the process
runners faked: win32job's runner and win32roster.defaultRunAsync; in the async arms the sync win32roster.defaultRun
throws and is counted, so a fallback to it cannot pass), counting the sync readers (win32job.status,
win32live.byName): an async restart calls neither; a failed async restart (startableGone) calls neither; the sync
restart (control) calls both. Mutants, each failing: endSteps back to resolve() (since round 2 the close itself fails, as
the sync read throws in the async arms); the job lookup back to sync and startableGone back to sync (each on its own
assertion). Related files: 93 win32/remove/accountmove test files, 1781 pass, 0 fail (the
rest skipped as Windows-only on a Mac); engine.reachable, fixture-discipline, tools.every-test-runs pass.

## Not covered
- The pane roster: paneRosterAsync calls the board's injected win32roster source synchronously; it serves a cache and
  reads `agents --json` synchronously only when the cache is colder than 30 s (unchanged here).
- The real Windows measurement (above).

## Review round 1
- SHOULD-FIX taken: nothing tested the async test-process refusal or the async memo. engine/win32job.async-9403.test.js
  now does, mirroring create.win32-job-read's sync tests: no spawn from a test process or from a board a test spawns,
  an unknown answer asked again, a known one served (and shared with the sync side). Mutants (refusal removed, unknown
  memoized) each fail.
- NIT taken: an async /Query in flight across a forget stored its older answer after it. forgetReads now moves
  READS_GENERATION and presenceAsync stores only if it has not moved; tested, and the mutant without it fails.
- NIT taken: the driver doc lists { call }. And the async job lookup's #8177 capital-letter refusal is tested
  (remove.win32-case-8177); the mutant that skips win32JobFrom there fails.
- NIT left, stated: the two async reads (win32job.runAsync, win32roster.defaultRunAsync) have execFile's own timeout
  but not execAsync's extra SIGKILL timer, so a read whose grandchild holds the pipes could leave the restart's hold
  open. The sync reads they replace would have hung the whole board instead; not a regression.

## Review round 2
- SHOULD-FIX taken: the async arms stubbed the sync agents read to the same answer, so byNameAsync falling back to it,
  or presenceAsync reading through sync run(), passed (measured by the reviewer). Now the sync read throws and is
  counted in the async arms, and presenceAsync is shown not to call the runner before it returns. Both mutants fail.
- NITs taken: runAsync's comment says what differs (windowsHide, stdin, a later microtask); setRunner and
  setPresenceTtl move READS_GENERATION too, so a read across a seam reset is not stored after it.
- NITs left, stated: runAsync's real execFile branch is unreachable from a test (the in-test refusal), so its answer
  shape is reasoned from source; byNameAsync answers null where byName would throw on a broken join (both end as a
  failed close).

## Review round 3
- SHOULD-FIX taken: since round 2 setRunner moves READS_GENERATION, and the forget test swapped runners mid-flight, so
  it passed without forgetReads' own increment (measured). It now installs one runner and never swaps it; the mutant
  without forgetReads' increment fails. (Round 1's "the mutant without it fails" was true then, and is true again.)
- NIT taken: runAsync uses the runner installed when it is called, as run() does, so a reset between the call and the
  microtask cannot make it throw.
- NIT left: on a spawn error runAsync's code is e.code where run() has e.status; nothing on the /Query path reads it.

## Review round 4
- SHOULD-FIX taken: statusAsync reading through sync presence() passed every test (the spy wraps only the exported
  status). A statusAsync twin of the before-return test now fails that mutant.
- SHOULD-FIX taken: the plan's mutant sentence now says how the endSteps mutant fails.
- NIT taken: an async read never overwrites a newer answer a sync look stored while it was in flight (tested).
- NIT left: the { call } yield gets no ctl, so a read in flight when a restart is abandoned at its cap runs to its own
  limit (20 s or 15 s); bounded, and the hold rule waits for commands to end anyway.

## Review round 5 (NITs only), taken
- The newer-answer guard compares start with start (memo entries carry `started`): comparing the other answer's store
  time with this read's start dropped a later-started read when an earlier one answered first. Tested in both
  orders with a runner that answers late; the old guard fails the second order.
- setPresenceTtl moving the generation is tested (the mutant without it fails).
- The last test's message says what the fake does.

## Review round 6
- SHOULD-FIX taken (wording): how remove.js's run() answers in tests is stated as the code does it.
- NITs taken: the failed async restart asserts the task is still there (no cannotStart, the supervisor sentence), so a
  flipped async startableGone fails; setRunner moving the generation is tested.
- NIT left: the sync presence writing `started` is redundant (the guard falls back to `at`); kept for symmetry.
- Final, after the rebase (13:1x CST): 94 win32/remove/accountmove/create.win32 files plus engine.reachable and fixture-discipline, 1820 pass, 0 fail (the rest skipped as Windows-only on a Mac).
