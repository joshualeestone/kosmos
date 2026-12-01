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
