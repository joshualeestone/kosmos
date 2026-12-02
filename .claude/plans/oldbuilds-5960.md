# oldbuilds-5960: old Windows builds pile up and the previous one can never be removed (kosmos#5960)

Claimed 12-01 17:39 CST with Homer's yes through Splinter. Base: main 8a9f76c7b9. Rules from Splinter: nothing on Homer's PC is deleted by a test; throwaway folders only; the hosted Windows runner for the real thing; Homer runs read-only lookups on request through Splinter.

## What it may NEVER delete (the rule every arm tests first)
1. Anything outside `ROOT\.kosmos-update`. Every removal goes through the update's own `writeGuard`, as today.
2. Anything reached through a link. A `previous-*` that is a junction or symlink is neither followed nor removed; it is logged and left. Arm: a junction to a folder holding a canary file leaves the canary untouched.
3. The rollback copy: the build `keptPreviousBuild` would offer, and the `previous-<from>` of the update that just finished.
4. A folder that something still runs from. Kosmos never kills a process to free a folder. It names what holds it in the log and tries again later.
5. A folder an unfinished update journal names, and `staged` while an update is in flight.
6. Any folder that fails the proof below. It is logged by name and left whole.

## How it proves a folder is an old build of ours (all must hold)
- It is a direct child of `ROOT\.kosmos-update` named exactly `previous-<x.y.z>`, not just any name starting with `previous-`.
- It is a real directory: `lstat` says so, and its realpath equals its path.
- Its `app\package.json` says `"name": "agent-workforce"`, with a version equal to the `<x.y.z>` in the folder name and strictly older than the build in ROOT.
- It holds nothing beyond the update's own entries (`win32update.ENTRIES`) and the node.exe safety copy. A folder with anything else in it was touched by someone, and it is left.

## The fix
1. **Never half-delete.** First rename the folder to `.kosmos-update\removing-<name>-<time>`. On Windows that rename fails while a program runs from inside it or holds a file open without share-delete, so a held build stays whole and stays a valid rollback. Only the renamed folder is then removed. A `removing-*` left half-empty is never offered as a rollback, since `keptPreviousBuild` reads only `previous-*`. This answers Homer's 10-12 question about a half-deleted previous build.
2. **Say what holds it.** When the rename fails: one bounded process lookup (processes whose executable or working folder is inside it), logged as name and pid only, never a command line, which can carry tokens.
3. **Try again at board start.** The same sweep runs once at each start, bounded, and also clears leftover `removing-*` folders. Everything still keeps exactly one previous build.
4. **Settings** (a second slice): the space old builds use, and a Remove button for what the sweep may remove. The rollback copy gets its own words ("removing it removes Roll back") and its own press.

**Proof, in addition to Mac seams:** a hosted Windows runner (the throwaway-branch pattern used for #8439 and #5953). There, a real node.exe runs from inside a `previous-*`: the rename is refused, the folder stays whole, and the holder is logged by name. After the process ends, the next start removes the folder. Plus the junction arm and an arm for a folder holding files that are not ours.

**Weakest premise:** that the rename fails whenever the delete would fail. A handle opened with share-delete lets the rename succeed and can still stop the delete. That case leaves a `removing-*` folder, which the next start clears and which is never offered as a rollback, so the worst result is space, never a broken rollback.

**What would change it:** Homer's process check on Josh's machine (his 10-12 comment). The fix does not depend on its answer, but if the answer is old code still running from 0.7.04, that is a bigger problem with a card of its own.

## Slices
1. The sweep (engine/win32apply.js H9 and a board-start call): the ownership proof, rename-then-remove, the holder lookup, the retry at start. Tests on a Mac through seams, then a hosted Windows runner.
2. Settings: the space old builds use and a Remove button (separate slice).

## Record

### Slice 1 built (12-01, 17:40 to 18:20 CST)
- engine/win32oldbuilds.js: oldBuildOf (the proof), removeOldBuild (rename aside, then remove; the guard asked first,
  outside the tries, so a refusal propagates and is never read as "in use"), holdersOf (one bounded PowerShell CIM query
  for processes whose EXECUTABLE is inside the folder; a working folder or open handle cannot be seen that way, and is
  then said as "in use by something that is not a running program"), sweep (also clears removing-* leftovers).
  Nothing is required lazily: H9 runs it inside the update helper, where no require may run after H1 (the H1 test
  caught my first version). The entry list comes from the caller.
- H9 (win32apply.finishUpdated): its older-build loop is one tidy removal running the sweep with keep = previous-<from>,
  the update's guard and log. A rollback's H9 now leaves newer previous-* folders (not older than the build in use)
  where the old code removed them: conservative, and the rollback offer never reads a newer one anyway.
- update.sweepOldBuilds: the board-start retry, gated as rollbackOffer plus no update in flight and no unfinished or
  unreadable journal; server.js calls it once, a minute after a Windows board starts.
- realDir compares the folder's real path with its PARENT's real path plus its name: my first version compared it with
  its own path and refused every folder under a linked parent (/var on a Mac; an 8.3 name on Windows).
- An arm first created the Windows anchor path on a Mac (a backslash-named folder in the working folder): caught by its
  own sandbox assertion before the mkdir; sweepOldBuilds takes an `anchor` seam now.
- Tests: engine/win32oldbuilds-5960.test.js, 9 arms (two Windows-only: a real node.exe running from the build; a
  junction). win32apply's happy-path fixture is now a real old build. Mutants: nine, all red except the link layer
  flipped alone (the realpath layer still catches it, and with both removed the arm is red: two layers, by design).

### Slice 1, review 1 (sonnet): 0 BLOCKER, 3 WARNING, 4 NIT; and the first hosted Windows run
- WARNING, fixed: a removing-* folder was removed with no proof. Now it must be a plain folder holding only a build's
  entries (it may be part-emptied). Arm: one holding a person's file is left. Mutant: red.
- WARNING, fixed: a link among a build's entries (a junction for runtime) was not refused. contentsRefusal lstat's
  each top-level entry. Arms: a symlink on a Mac, a junction on a Windows host. Mutant: red.
- WARNING, fixed: H9 asked ownership once for the whole sweep; each removal asked it before. sweep takes `before(name)`,
  run before each removal; H9 passes an H9-older-build hook and assertStillOwner. Arm in win32apply.test.js: the lock
  lost between two older builds leaves the second whole. Mutant (no ownership check): red. My first placement ran
  `before` for every entry in the folder (logs, the lock), which the arm caught.
- NIT, fixed: ENOENT on the rename (another clean-up took it) is "already gone", not "in use".
- NIT, fixed: an update folder that is itself a link is never swept. Arm and mutant.
- NITs recorded: the start sweep reads the journal once (an update that begins mid-sweep is refused by the proof anyway:
  its previous-<from> is not older than the build in use); holdersOf sees executables only (said in words).
- **The first hosted Windows run (46773920182) DISPROVED my weakest premise.** With a node.exe running from inside an old
  build, Windows let the folder's RENAME succeed, and the removal then failed EPERM part way: the files of a running
  program were being emptied out from under it. The rename is not the check. Now what runs from the folder is asked
  FIRST (holdersOf, one CIM query), and the folder is left whole when anything does, or when that cannot be told on
  Windows (the lookup failed). The rename stays, for the open handles the lookup cannot see. Arms: a running holder
  (nothing moved), no answer from the lookup (left whole), a refused rename (left whole). Mutants: red.
- Residual, recorded: a program that starts from an old build between the lookup and the rename is not seen (a window of
  milliseconds; that build is older than two updates, and nothing Kosmos starts runs from previous-*).

### Slice 1, review 2 (opus): 1 BLOCKER, 3 WARNING, 1 NIT
- BLOCKER, fixed (the card's own case): the CIM lookup matched a process by the path it was LAUNCHED from. A program
  started from ROOT\runtime keeps running while an update moves that folder into previous-*, so its path never named the
  build and the lookup said nothing runs from it: the rename succeeds (measured) and the removal empties its files.
  Replaced by a lock probe (heldFile): every .exe, .dll and .node under the folder is opened for writing and closed;
  Windows refuses that for a mapped image whatever path it was started from and whoever runs it. A refusal, a read-only
  image or a link inside leaves the folder whole; the held file is named in the log (runtime\node.exe says an old
  program still runs). New Windows-host arm: node.exe started from a folder that is then MOVED into previous-*: held.
- WARNING, fixed by the same change: the PowerShell query spliced the path into the script (a curly apostrophe broke it
  or injected a command, measured with pwsh). There is no PowerShell any more.
- WARNING, fixed: a removing-* folder was removed with no in-use check; the same probe now runs first (a seam arm and a
  Windows-host arm with a running node.exe).
- WARNING, fixed by the same change: synchronous PowerShell per build at board start could freeze the board for tens of
  seconds; the probe is file opens only.
- Decided, and what is given up: the log names the held FILE, not the process. For a moved folder the process could not
  be named by path anyway; the file says which part of Kosmos is still running.
- NIT recorded: H9's older builds are one tidy removal, so an unexpected throw skips the rest (retried at the next start).
- Mutants on the probe (no held check; no removing-* check; no recursion; a read-only open instead of r+; links followed;
  every file probed): all red.
- Hosted Windows run 46779333957 (the lock probe): 270 tests, 0 fail. All five Windows-host arms pass: a running node.exe
  keeps its build whole and the build goes once it ends; a junction named previous-* and a junction inside a build are
  never followed; a build MOVED while its node.exe runs is held (the BLOCKER's case); a removing-* in use is left whole.

### Slice 1, review 3 (sonnet): 0 BLOCKER, 1 WARNING, 3 NIT
- WARNING, fixed: the board-start sweep probed and removed on the board's own thread (a build is thousands of files,
  Defender scans each delete): seconds of a frozen board. The gates stay in the board (only it knows an update is in
  flight); the walk and removal run in a child node process (win32oldbuilds.js --sweep, parameters on stdin, lines back
  to the board's log). Never started from a test. Arms: the child mode end to end on a sandbox folder; bad input sweeps
  nothing; from a test no child starts. Mutants red.
- NIT, fixed: the rollback copy is also matched by real path (a short name or \\?\ spelling of it is still it). Arm
  through a linked parent; mutant red.
- NIT recorded: images are .exe/.dll/.node only (.mui, .ocx, .pyd are mapped too, but Kosmos ships none; an open file
  of any kind is still caught by the rename).
- NIT recorded: a read-only image keeps its build forever (safe; its log line says "in use, or Kosmos could not tell").
- Hosted Windows run for the child-process sweep: 273 tests, 0 fail.

### Slice 1, review 4 (opus): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT)
The reviewer traced an update or rollback that begins while the child sweep runs, the update helper's H9 overlapping it,
a timeout kill, the board exiting, two children across a restart: none reaches anything it must not delete.
- NIT, fixed: rule 5 said the start sweep "refuses" during an update, but it only refuses to START; the real reasons a
  running sweep is safe (one folder list read at its start, only builds older than the version installed then, one
  rename wins) are now written down in rule 5, so a change that breaks them is visible.
- NIT, fixed: the owner and in-flight gates of sweepOldBuilds had no test. An arm for each (a sandboxed board, through
  the real owner lookup; an update in flight, through a new setInFlightForTests seam, excused in engine.reachable).
  Mutants on both: red.
- NIT recorded: the child's lines reach the board log only when it exits (a board restarted first loses the list of
  what it removed; the folders say it anyway); an H9 overlapping the child logs a build the child took as "not a plain
  folder (a link, or gone)".
**Slice 1 converged at round 4.** Next: slice 2 (Settings).

### Slice 2, design (12-01 19:15 CST)
**The call:** Settings, under Updates, says what old builds use and offers two presses, both through the same proof,
lock probe and rename-first removal as slice 1, run in the same child process (never on the board's thread).
- engine/win32oldbuilds.js: `measure(work, o)` -> `{ old: { count, bytes }, rollback: { name, version, bytes } | null }`.
  `old` is every proved old build except the rollback copy, plus removing-* leftovers that pass the same checks; sizes
  by lstat, links never followed. `rollback` is the kept copy only when IT passes the proof (after a rollback the kept
  build can be newer than the one in use; then it is not offered for removal). Child mode `--measure` prints one JSON
  line. `sweep` takes `only` (folder names to consider), so the rollback press removes exactly the kept copy.
- engine/update.js: `oldBuildsState()` (poll-cheap: cached answer, starts a measure when stale or never read) and
  `removeOldBuilds(which, expect)`: which = 'old' (the start sweep, now) or 'rollback' (only the kept copy, and only if
  it is still the version the person saw: `expect`). The gates of sweepOldBuilds. While a rollback-copy removal runs,
  rollbackOffer answers null, so the Roll back press is refused rather than racing it.
- server.js: `GET /api/update/old-builds`, `POST /api/update/old-builds/remove` (in REMOTE_STEP_UP_EXACT: it deletes).
- web/index.html: a row under Updates, shown only when the state says there is something: "Older versions of Kosmos
  use 1.2 GB on this computer. [Remove them]" (one press: it removes nothing the next start would not) and "The copy
  kept for Roll back uses 310 MB. [Remove it]" with a second press reading "Remove it? Roll back to 0.8.40 goes too."
  The page polls the state while it is measuring or removing, then repaints the update card.
**Rejected:** reusing the update confirm dialog for the rollback copy (it switches the update press's endpoint, and a
third mode there touches the update path for a cleanup); a synchronous measure in the status poll (a build is
thousands of files); one button for both (removing the rollback copy must be its own decision).
**Weakest premise:** that a cached size is good enough. It can be up to the cache age stale; after any removal the
cache is dropped and re-measured, and the press acts on the folders as they are then, not on the number shown.

### Slice 2 built (12-01, 19:05 to 19:15 CST)
engine/win32oldbuilds.js measure/sizeOf/`only`/--measure and --sweep's result line; engine/update.js oldBuildsParams (the
start sweep's gates, shared), oldBuildsState, removeOldBuilds, rollbackOffer null while the kept copy is being removed;
server.js the two routes (the POST in REMOTE_STEP_UP_EXACT); web/index.html the row. One web test pinned the number of
paintUpdateCard callers: rather than a fourth caller, the Roll back button is hidden directly after its copy goes (the
status poll agrees, since the server reads the folders). Browser gates: the coarse one by trailer; the surface one by
per-check trailers (two are the token `msg` from upd-oldbuilds-msg; the win32 check's board answers {"state":null}, so
its Roll back paint is unchanged). Running that check for real stopped at the first-run dialog, on main too (measured),
and a cut may be running, so it was not pursued. Mutants: five engine, four page, all red.

### Slice 2, review 1 (sonnet): 0 BLOCKER, 2 WARNING, 3 NIT
- WARNING, fixed: the cached answer outlived an update or rollback (a row about the old kept copy, and a refused press,
  for up to ten minutes). The answer is keyed to the installed version and the kept copy's version and dropped when
  either changes; a refused press drops it too. Arm and two mutants: red.
- WARNING, fixed: a copy renamed aside but not wholly removed read as "not removed" and kept the Roll back button,
  though it is no longer a previous-*. sweep marks it `aside`; the state counts it; the page says it was set aside and
  hides Roll back. Arms (engine and page) and mutants: red.
- NIT, fixed: the armed press never lapsed. It lasts ten seconds, names the version ("Remove it? Roll back to X goes
  too"), and each arming has its own number, so an earlier timer never ends a later arming (my first version used the
  clock, and two armings in one millisecond would have shared it). Arm and two mutants: red.
- NIT, fixed: a single old build's press read "Remove it", like the rollback copy's. Now "Remove the older version".
- NIT recorded: a measure can run beside the board-start sweep and show a number that is gone moments later; it
  corrects at the next measure.

### Slice 2, review 2 (opus): 0 BLOCKER, 2 WARNING, 5 NIT. Removal safety traced and held (incl. a press racing a Roll back across a board restart: one rename wins).
- WARNING, fixed: after "Remove them" the row showed the pre-removal count, with a live button, for as long as the new
  measure took (my engine arm used a child that answers at once, so it could not see it). The answer is dropped when a
  removal ends, and a running measure counts as busy. Arm with a child that answers LATER; mutants red.
- WARNING, fixed: "Roll back comes back after the next update" was false when an older kept build took the removed
  copy's place (keptPreviousBuild offers the newest older one). The state carries `offer` (rollbackOffer); the page says
  "Roll back now goes to Y" and relabels the button to Y, so a press never confirms one version and restores another.
- NITs fixed: the status line stays in the tree (never hidden) so it is announced; the arming is announced there; a
  press made with the keyboard hands focus to the outcome; a failed read after a press keeps its outcome for the next
  read; "2 were set aside" when nothing was removed. maxBuffer raised to 8 MB.
- Ten mutants on the fixes: all red.

### Slice 2, review 3 (sonnet): 0 BLOCKER, 3 WARNING, 3 NIT. The cache key, the Roll back relabel and the routes traced clean.
- WARNING, fixed: the arming's ten-second lapse cleared the status line, wiping an outcome written since (Remove them
  pressed while the copy's press was armed). The lapse clears only its own sentence, and the other press disarms it.
- WARNING, fixed: sentences about the rollback copy promised "tries again when it next starts", which the start sweep
  never does for that copy (it is its `keep`). Unfinished or held, they now say the person can press Remove it again.
- WARNING, fixed: the keyboard hand-off fired minutes later even if the person had moved to a field elsewhere. It now
  happens only while the keyboard is still on the pressed button, or nowhere.
- NITs fixed: an arming sentence is cleared when a changed version or a vanished row disarms it; a refused press
  re-enables its button and drops its hand-off (it would otherwise fire at a removal another tab started).
- Mutants on the fixes: nine; two stayed green at first (the lapse arm let the other press disarm first, so the timer
  never ran; the refusal arm never saw a later removal). Two arms added that can see them; both red now.

### Slice 2, review 4 (opus): 0 BLOCKER, 2 WARNING, 4 NIT. Removal safety and the page's overlapping loops traced clean.
- WARNING, fixed: one failed read during a removal ended the poll (my round 2 fix kept the outcome but nothing read it
  again) and hid the rows. A failed read while busy or after a press now keeps the rows and keeps polling.
- WARNING, fixed: "still in use by a part of Kosmos that has not restarted" claimed a cause the probe cannot know (a
  read-only image, a refused rename from any program's working folder). Now "still in use (perhaps by a part of Kosmos
  that has not restarted), or Kosmos could not tell", as the board log says; the rollback copy's sentence no longer
  promises a restart will help.
- NITs fixed: an unfinished rollback-copy removal no longer offers a press that may not exist ("If it is still listed");
  a press during a removal says "already removing", not "still looking"; the board-start sweep runs through the same
  child seam and is marked running (`removing: 'start'`), so a press in the minute after a start is refused rather than
  racing it, and the page never treats its end as its own press; the rollback-version filter on a measure has an arm;
  the poll writes text only when it changes.
- Mutants: nine, then two more after two stayed green (the busy arm was also covered by the remembered press; nothing
  showed the start sweep's end). Arms sharpened; all red.

### Slice 2, review 5 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT)
The reviewer traced the start sweep's new marking (it cannot be blocked or left marked: execFile always calls back,
a synchronous throw resets it, the default log cannot throw), and probed the PRODUCTION path outside the test harness:
a real --sweep child removed previous-0.8.30, kept the rollback copy, logged its result line, and the flag cleared; a
real --measure then answered. Three mutants of its own on the start sweep: red.
- NIT recorded: a measure that is running when the start sweep ends can cache a pre-sweep count for up to ten minutes
  (a page poll in the first minute after a board start; a press then says "Nothing could be removed", and the next
  measure corrects it). Not changed after convergence.
- NIT recorded: no test runs the production execFile branch of oldBuildsChild (the reviewer's probe did, and the hosted
  Windows run exercises it through the start sweep).
- NIT recorded: if an update starts right after a removal ends, the outcome is said at the next Settings paint, not in
  the same poll (not lost: the engine keeps `last`).
**Slice 2 converged at round 5.** Next: yarn test:pre-pr (queued-heavy), the hosted Windows run, the proof, the PR.

### After the PR (#9668): Homer's reading of a real machine (12-01 19:59 CST, through Splinter)
Homer's .kosmos-update held previous-0.8.33 with NO app\package.json (89 MB, last written 11-30, still there two
updates later: the old H9's rmSync had emptied part of it), a whole previous-0.8.39 (the rollback copy), and the
update's prepare-status.json and update-apply.log. Nothing ran from it.
**What #9668 did with that, before this change:** safe but useless. The proof needs app\package.json, so the sweep
left previous-0.8.33 forever and Settings never counted it. That is the card's own case, so it is fixed here:
- oldBuildOf: a build whose app\package.json is GONE (lstat ENOENT) is a partly removed build, proved by everything
  else (exact name, older than the build in use, a real folder, nothing but an update's entries, no links). A
  package.json that is there and names anything else is refused, as before; one that cannot be looked at (EACCES and
  the like) or read is refused too. keptPreviousBuild reads the same file, so such a folder is never offered for Roll
  back; it is still lock-probed and renamed aside first.
- measure counts it (`old.partial`), and Settings says "(1 partly removed by an earlier update)".
- Arms in Homer's exact shape (sweep removes 0.8.33, keeps 0.8.39 and both files; Roll back never offers it, even with
  no whole build left), and the refusals (a person's file, newer, wrong name, a package.json that is a folder, one that
  cannot be looked at, one naming another program). Mutants: six, all red (one needed the EACCES arm first).
**Weakest premise:** a folder of someone else's, named exactly previous-<older version> inside .kosmos-update, holding
only entries named like a build's and no app\package.json, would now be removed. Nothing but an update writes there.
- Review of this change (opus): CONVERGED, 0 BLOCKER, 0 WARNING, 4 NIT. Its probe showed the first version also took an
  empty previous-*, one with no app, one holding only the node.exe copy, and (on Windows, where a path through a file
  answers ENOENT) one whose app is a file. Narrowed: a partly removed build must still have `app` as a real folder, as
  Homer's did. Those shapes are now pinned as LEFT by one arm (with Homer's shape as its control); mutants red. The
  module's proof contract now states the exception and that only the top level is checked by name. NIT recorded: a
  leftover removing-* is part-removed too but is not counted in "partly removed" (cosmetic).

### CI on #9668 (12-01 22:1x): #6214's count of board-hold refusals found 5, not 4
The remove route refused while an account move held the board, copied from the update routes beside it, without the
stop offer (#6214 checks each refusal offers it). Call: REMOVED the refusal, not given the offer and the count raised. The
four refusals guard presses that restart the board (install, rollback and two others); removing old builds restarts
nothing (a child process, only .kosmos-update, which a move never touches). Rejected: keep it with ...moveStoppableNote()
and pin 5 (the page would offer to stop a move for a press the move does not block). Weakest premise: an account move
never needs .kosmos-update still. #6214 now pins the absence (adding it back reds); 6173, 6620, 7835 and the 5960 files
pass (177 tests, 0 fail). Why test:pre-pr missed it: that test reads server.js and was among the files it leaves to CI.
