# musewin-5953: Meta Muse on Windows, rebuilt on main in slices (kosmos#5953)

**Posture:** production
**Issue:** kosmos#5953 (priority). Builder: Renet Tilley, from Splinter 12-01 13:01. Homer does the live Windows runs
and re-measures Muse Code's current version (asked through Splinter).

## Source
Homer's 10-12 build (about 1,800 lines with tests, never reviewed), saved as a format-patch on `muse-win-5953-wip`
(495e8873d0, `.claude/plans/muse-win-5953-wip.patch`). It applies exactly at main 0f5cec4624 (10-12 09:50): the
pre-image blobs of engine/muserun.js, musestatus.js, runners.js and web/index.html all match that commit. It is read
there, in a detached worktree; nothing of it is merged as is. Its plan (muse-win-5953.md) and its measurements
(Muse Code 1.4.6, 10-12) are the design source; every measurement is re-taken by Homer before the switch.

Main since that base: muserun 1 commit, musesignin 1, musestatus 12, runners 16 (among them #9389, the signature check
gets no PSModulePath, and #9390, a check that could not run says so), win32codexsup 9, win32launch 6, win32supervisor 30.

## Slices (each its own review loop; each inert on its own; the switch LAST, Splinter's order)
1. **Install** (`engine/runners.js`): `installMuseWin32` (channel, manifest, this CPU's exe, size and sha256, Meta's
   Authenticode signature through main's `authenticodeOf` with #9390's could-not-check arm, swap, `--version`, verified
   marker) and the win32 `muse` rung of `resolveBin` (managed and marked only). Nothing calls the install until slice 4,
   and every Muse surface stays gated by `musestatus.enabled('win32')`, false until slice 5.
2. **Runner**: `muserun` runs on Windows (a tree kill, the turn env passed in); `engine/win32muse.js` plugs it into the
   per-turn supervisor; the lists in win32codexsup, win32supervisor, win32codexlive and win32launch.
3. **Status**: `musestatus` configHome, the Windows env every Muse child gets (`XDG_CONFIG_HOME`,
   `TBH_CREDENTIAL_BACKEND=file`), the LocalLow sweep, `installable`; `/api/muse` reports it.
4. **Sign-in**: `engine/win32musesignin.js` (start, status, retry, stop; install on the person's press, size first),
   the server routes, the web UI.
4b. **The answer reaches the DM** (added 12-01 after slice 2's review 1): on a Mac, musefront carries a Muse agent's
   plain-text answer to a DM on its idle report (#4612, cut with a marker at 4000 characters, #6319), so an agent that
   never ran `kosmos reply` still answers; and a failed turn's words (quota, not signed in, busy) reach the pane. The
   Windows per-turn supervisor carries neither (win32codexsup never reads `response`). Required before the switch, since
   the card's done line is "replies in Kosmos". Whether Codex, Gemini, Grok and Antigravity on Windows lose plain-text
   answers the same way is not measured here; if they do, that is a card of its own.
5. **The switch**: `musestatus.enabled('win32')` needs the Windows switch and the preview switch; default OFF; the tests
   that pin Mac-only keep pinning it by default. On only after Homer's live run on a served build (the card's done line).

## Slice 1: the install (built 12-01, committed about 13:05 CST)
- Homer's `installMuseWin32` and its pure checks (`museCheckChannel`, `museCheckManifest`, `museSignedByMeta`), as
  written, after `installAntigravityWin32` in `engine/runners.js`. Changed for main: **#9390's arm** before the Meta
  check (a signature check that could not run is said as that, and the file is discarded either way); `authenticodeOf`
  is main's, so #9389's no-PSModulePath environment comes with it.
- `resolveBin('muse')` on win32: the managed copy, present only with the verified marker naming it. Changed from
  Homer's: **a missing copy keeps the reason "Muse Code is not wired up on this computer yet"** until slice 4 offers the
  install; otherwise `musestatus.installed()` would tell a Windows person to install it in Settings, where nothing
  installs it yet. That keeps musestatus.test.js's "not wired up" pin true.
- Test: Homer's `engine/runners.muse-win32-5953.test.js`, plus two #9390 arms (a check that could not run; a
  could-not-run answer that names Meta anyway) and the kept reason. Three mutants, each red (the #9390 arm removed; the
  kept reason removed; the Meta host allow-list removed).
- Measured: the 18 runner, Muse and Windows-selection test files, 235 tests, 0 failed (36 skipped, Windows-only).
- Still Homer's measurements of 10-12 (Muse Code 1.4.6): the channel and manifest shapes, the host, the signer
  subject, the version line, the User-Agent redirect. Re-measurement asked through Splinter (12-01 about 13:04 CST).

### Slice 1, review 1 (sonnet): 4 WARNING, 5 NIT
- WARNING, fixed: a failed reinstall lost the working copy (marker removed before the swap was known to work, no way
  back after a failed move or a failed `--version`). Now the old marker is read first and removed only once the old
  copy has moved aside; a failed move into place or a new copy that does not start puts the old copy and its marker
  back, and the result says so. The `.old` copy is removed only after the new marker is written.
- WARNING, fixed: `.old-<pid>` and stopped downloads were never swept although a comment said so. Each install now
  sweeps `muse.exe.old-<pid>` and `.tmp/muse-<pid>-<ms>.exe`, only when over an hour old (another board sharing the
  runners folder may be downloading).
- WARNING, fixed: no byte cap. The shared `download()` takes an optional `job.maxBytes` (stops at once past it) and
  `job.allowRedirect(url)` (never redirected off the named hosts; Meta's "unsupportedbrowser" page is now said as that,
  not as a checksum mismatch); unset for every other caller, so they are unchanged. The Muse install sets both. A
  `Location` header that cannot be parsed now rejects instead of throwing inside the callback (the NIT).
- WARNING, fixed: the tests did not pin the invariant. Each discard arm now asserts no file at `museWin32Bin()` and no
  `--version` run; a reinstall arm covers a failed move and a failed start (copy and marker kept, no `.old` left) with a
  working reinstall as control; the sweep arm keeps a young staging file and another runner's file; the shared download
  arm covers the cap, an off-host redirect, an unreadable Location, and two controls.
- NITs taken: the marker arms assert `museWin32Verified` directly (off Windows the mode bit hid them); the job slot is
  released (a later install runs). NIT declined: a non-default port or userinfo on Meta's host (`museHostedUrl`); the
  bytes are still gated by Meta's sha256 and signature, and Meta's own URLs carry neither.
- Nine mutants, each red. The 18 runner, Muse and Windows-selection files: 238 tests, 0 failed.

### Slice 1, review 2 (opus): 2 WARNING, 4 NIT
- WARNING, fixed: the one-hour sweep could delete a working copy, because a rename keeps a file's last-write time (the
  reviewer measured it). A copy set aside is now touched on the move, and `.old` copies are swept only while a verified
  `muse.exe` is in place; with none, an `.old` copy IS the working copy (a put-back that failed) and is kept.
- WARNING, fixed: the rollback said "kept" when the put-back had failed, deleted the new copy before moving the old one
  back (a rename replaces anyway), and was skipped by any throw after the move aside (a full disk on the marker write).
  `putBack` now returns whether the old copy and marker are back, never deletes first, and runs from the outer catch for
  anything after the move aside; the message names where the old copy is when it could not be put back.
- NIT taken: an arm where the move aside itself fails (copy and marker untouched).
- NIT taken: a first install whose copy does not start removes it, so nothing unproven sits at `muse.exe` for create.js's
  `isRunnable` preflight to find once slice 5 is on (Antigravity's install has the same shape; noted for slice 5).
- NIT declined: the marker names a path, not a copy (two boards installing at once). Comparing the sha256 on every
  resolveBin would hash about 400 MB per read; Antigravity's install has the same gap; it needs two concurrent installs
  on one runners folder. Revisit if Homer ever sees two boards share one.
- NIT for Homer's live run: record the redirect chain of the exe download with Kosmos's User-Agent (it must stay on
  lookaside.facebook.com, or every install is refused as sent elsewhere).
- Homer's 12-01 measurement (Muse Code 1.4.25-R9361.1): the signer subject now ends with three OID fields; the check tests
  CN and O separately, so it passes; an arm pins his exact subject and version line.
- Six mutants of round 2's fixes, each red. The test file: 13 tests, 0 failed.

### Slice 1, review 3 (sonnet): 2 WARNING, 1 NIT; all taken
- WARNING, fixed: `putBack` reported "could not be put back (it is at .old-<pid>)" when the copy WAS back and only its
  marker failed to rewrite (the reviewer reproduced it), so the message named a file that did not exist. It now says
  exactly where the old copy is: `back`, `unmarked` (back at muse.exe, marker not written: install again to use it) or
  `aside` (still at .old-<pid>); both the failed-start path and the outer catch use one wording (`backWords`).
- WARNING, fixed: removing the `asideDone` guard left every test green. The failed-move-aside arm and the marker-write
  arm now assert the message: no put-back claim when nothing moved, no `.old` path when the copy is back.
- NIT, fixed: an lstat that fails for any reason but ENOENT is taken as "a copy may be there".
- Four mutants, each red (the asideDone guard; 'unmarked' read as 'aside'; the ENOENT test; the outer catch's check).

### Slice 1, review 4 (opus): 1 WARNING, 3 NIT; all taken
- WARNING, fixed (the reviewer reproduced it): every install in one board set the old copy aside under the same name
  (`.old-<pid>`), so a retry after a failed put-back renamed the unproven copy onto the only working one, then called
  it kept. The aside name is now `.old-<pid>-<ms>` (the sweep matches both forms), and "the copy that was there is kept"
  is said only when its marker vouched for it; otherwise "nothing was changed".
- NIT, fixed: the ENOENT-only lstat rule had no arm (a seam `o.lstat` now throws EPERM: the copy is set aside, not lost).
- NIT, fixed: a full path (it holds the Windows user name) in words a person reads; now the file's own name only.
- NIT, fixed: the swap's fallback words spoke of unpacking (Muse Code is one exe): `museFailure` keeps plainFailure's
  log and words except that one; the "unmarked" advice now says the copy is not used until Muse Code installs and starts.
- Six mutants, each red. The test file: 14 tests, 0 failed.

### Slice 1, review 5 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT)
The reviewer traced every throw and return as a state machine, including sequences of installs in one board, and found
each message true of its end state. Five mutants: four red; the fifth was a dead clause in `museFailure` (NIT 1), now
removed.
- NIT declined: after a double fault (failed move into place and failed put-back), later failures do not name the aside
  copy again. The first message names it; no data is lost (it is swept only after a later install succeeds).
- NIT declined: a failed rm of the old marker plus a crash between the move into place and `--version` would leave an
  unproven copy behind the old marker. Same class as the declined "marker names a path"; needs two faults.
**Slice 1 converged after 5 rounds.**

## Slice 2: the runner (built 12-01, committed about 14:57 CST)
From Homer's 10-12 build, on main's current files:
- `engine/muserun.js`: on Windows the turn is an ordinary hidden child in the supervisor's env (`input.env`), stopped by a
  tree kill (`win32agy.killTree`, a seam `treeKill`); the platform gate lets win32 through; `NOT_SIGNED_IN` exported.
  The signed-out match `/missing meta credential/` still reads Muse Code 1.4.25's new wording (Homer, 12-01).
- `engine/musestatus.js`: `configHome()` (XDG_CONFIG_HOME, else ~/.config), and `authFile()` built from it.
- `engine/win32muse.js` (new): `museEnv` (XDG_CONFIG_HOME = configHome, TBH_CREDENTIAL_BACKEND=file, no auto-update,
  no PATH edit, MUSE_LOGIN 0 for a turn), `turnEnv`, `runMuseTurn` (the session kept in the agent's folder through
  musefront.loadSession, the model through keepModel, signed-out said in words). **Changed from Homer's: no LocalLow
  sweep** (decided on the card: a live folder cannot be told from a leftover); a test pins that the module deletes nothing.
- Lists: win32codexsup (runner, turn, turn env), win32codexlive PER_TURN, win32supervisor perTurn (and live execution
  allowed at the Windows Muse agent's real start, never in a test process), win32launch (the PowerShell policy for
  `kosmos reply`, and BARE).
- Inert: nothing makes a Muse agent on Windows until slice 5 (create refuses Muse off darwin while enabled('win32') is false).
- Measured: the 21 files of the Windows supervisor, launch, agy, keyed, Muse and shell tests: 386 tests, 0 failed (18 skipped).
- A mutant run was stopped by hand: removing 'muse' from win32codexsup's runner choice made a test HANG (the turn never
  came) rather than fail; the runner was paused, the mutant undone by hand, and the 21 files rerun green on the restored
  tree. Mutants are rerun with a per-mutant time limit.
- Mutants, rerun with a time limit (12-01 ~15:00): 5 of 11 red or caught as a hang; **6 green**, a real gap: the muserun
  platform gate, the tree kill, the Windows spawn's env and the env pass-through, and the supervisor's two Muse lines.
  Added: a muserun arm running a real Windows-shaped turn on any computer through the platform seam (the env the
  supervisor gave it reaches the turn; a stop goes through the tree kill; a Mac control never calls it), and source
  pins for the supervisor's real start (it cannot run in a test process). All six now red.

### Slice 2, review 1 (sonnet): 2 WARNING, 4 NIT
- WARNING, made slice 4b (above): a Windows Muse agent's plain-text DM answer, and a failed turn's words, never reach
  the board; the Mac front carries both. Not fixed in slice 2: it needs the supervisor to know which messages are DMs
  and to send the answer as the Mac reporter does, a design of its own. Required before the switch.
- WARNING, fixed: `windowsHide` and "never detached" could not fail any test. Pinned in the source (the two arms of one
  spawn choice; the Mac arm keeps `detached: true` as the control). Two mutants (drop windowsHide; add detached), red.
- NIT, fixed: stale comments (muserun's "POSIX; runTurn refuses anything but a Mac", win32launch's PowerShell runner list).
- NIT recorded, not fixed: no per-turn stop on Windows, so a stop-then-message can meet BUSY with no retry (the siblings
  are the same, and nothing can stop only the turn there today).
- NIT recorded for 4b: the #5636 turn log, forgetModel at start, the operator-first ordering and loadSession's note are
  Mac-front behaviours the Windows path lacks; nothing is lost (a backlog arrives as one turn), but slice 4b reads them.

### Slice 2, review 2 (opus): 2 BLOCKER, 1 WARNING, 2 NIT
Both blockers would only show on Windows CI, which my Mac-only measurement could not reach (the lesson: a Windows-side
test that skips on a Mac has not been run at all until a Windows host runs it).
- BLOCKER, fixed: `win32muse.test.js`'s Windows arms load `test-support/fake-muse.js`, which the port had dropped (it is
  Homer's, from the patch). Added. Still unrun on a Windows host: Homer or Windows CI must run the three arms.
- BLOCKER, fixed: the new muserun arm had no platform skip and runs a #!/bin/sh stand-in; muserun.test.js runs on Windows
  CI. It now skips on win32 (on Windows the real-host arms in win32muse.test.js cover the same ground).
- WARNING, fixed: that arm's `sleep 30` survived the stand-in's kill (no group on the Windows branch) and held the pipe,
  adding 30 s per run and a stray process; it is now `exec sleep 30` (the arm takes under a second).
- NIT, fixed: the no-sweep pin now refuses any removal (`rmdir`, `.rm(`, `rmSync`, `unlink`, `promises`).
- NIT recorded: live execution opens on `inTestProcess()`, as musefront.main() does; `inTestRun()` would be stricter.
  Kept for one rule on both platforms. NIT recorded: a relative cwd gives the session's refusal, not the folder's (the
  supervisor always passes an absolute cwd).

### Slice 2, review 3 (sonnet): 1 WARNING, 3 NIT; all taken
- WARNING, fixed: `engine.reachable.test.js` went red on `installMuseWin32` (slice 1's export, with no caller until slice 4).
  An EXCUSED entry says why and says to remove it when the sign-in slice calls it. (A guard I had not run; slice 1's
  measurement listed runner and Windows-selection files, not this one.)
- NIT, fixed: the tree-kill arm read the pids file as soon as it existed (a plain write can be read half done); it now
  waits until the file holds both pids.
- NIT, fixed: `NODE_OPTIONS --require` is quoted (a checkout path with a space; node accepts it, checked).
- NIT, fixed: `fake-muse.js`'s header names 1.4.25 and says its `login` half belongs to the sign-in slice.
- The reviewer replayed the Windows-gated arms of win32muse.test.js on a Mac through the seams: the real-turn and
  signed-out arms pass against fake-muse.js; the tree-kill arm depends on taskkill and is not provable off Windows. All
  three still need a Windows host run (Homer, asked through Splinter, or Windows CI on the PR).

### Slice 2, review 4 (opus): 2 BLOCKER, 1 WARNING, 1 NIT
The reviewer ran 229 guard and neighbour test files against the branch; one was red.
- BLOCKER, fixed: `rawwrites-8718` red (engine/runners.js 8 -> 10): slice 1's two marker writes. Raised with the reason (a
  torn marker fails JSON.parse in museWin32Verified, which reads as not installed). I had fixed this same guard on #8439
  an hour earlier and not run it here.
- BLOCKER, fixed (my review-3 fix caused it): quoting the fake's path in NODE_OPTIONS broke every Windows arm, because
  node's parser treats a backslash inside double quotes as an escape. Now `JSON.stringify(path)`. A new arm runs on any
  computer with a real folder named with a backslash and a space (a Mac allows a backslash in a name): the fake loads,
  and plain quotes, as a control, do not. Mutant (plain quotes back): red.
- WARNING, for slice 4: a Muse turn has no swap wait. While slice 1's install proves a new copy (up to 60 s, marker
  absent), a turn fails "not wired up" and is consumed (Codex waits on the swap lock, #8593). Inert until slice 4 offers the
  install; slice 4 gives Muse the same swap wait, or the install refuses while a Muse turn runs.
- NIT, for slice 4: "not wired up" also covers "being installed"; slice 4 splits them.
- **Homer, Windows box, at f7972b1fcc (12-01 ~15:52 CST): engine/win32muse.test.js 12/12, 0 skipped, all three
  real-Windows arms ran** (a real turn against fake-muse.js, a signed-out turn, the tree kill: verified by the child's own
  pid lineage, no process left; the real runtime unchanged).

### Slice 2, review 5 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 2 NIT)
258 guard and neighbour files run against the branch, all green; nothing found that would fail on windows-latest.
- NIT, fixed: a pin that fakeMuseEnv builds its --require with requireOption (the review-4 arm tested only the helper).
- NIT declined: the arm's control depends on node's NODE_OPTIONS parsing; low risk, and a change there would red loudly.
- Noted: the reviewer's own first selection started an unintended full-suite run on the shared Mac; it stopped the
  parent xargs by pid within a minute. Reviewer prompts should say how to pick files, not only "never run full suites".
**Slice 2 converged after 5 rounds. Homer's Windows run: 12/12, 0 skipped (above).**

## Slice 3: the install press on Windows, and its words (built 12-01, about 16:10 CST)
**Changed from Homer's design, on purpose:** main has its own Confirm-press install since October (#6004:
`/api/muse/install` -> `engine/museinstall.js`, Mac only; the page offers it whenever `/api/muse` says installed:false).
Homer's build put the install inside the sign-in start. Rebuilt on main's shape instead: the same press, the same route,
the same shared run, so the page needs no change.
- `museinstall.install()` on win32 runs `runners.installMuseWin32` (slice 1): refused while Muse is off on Windows
  (until slice 5), refused when AGENT_WORKFORCE_MUSE_BIN pins another copy, gated by live execution like the Mac's, and
  "installed" only when musestatus then finds a verified copy. A different home is NOT a refusal on Windows (the install
  writes only into Kosmos's own runners folder, which follows the board).
- `resolveBin('muse')` on win32 no longer says "not wired up" for a missing copy: musestatus gives the Mac's words
  ("install it in Settings"), now true on Windows. musestatus.test.js's and the slice-1 arm's pins updated.
- engine.reachable: the slice-2 excuse for installMuseWin32 is removed (museinstall calls it now; the guard passes).
- Tests: a museinstall arm (off until Muse is; two presses share one install; installed already runs nothing; a refusal
  keeps the installer's words; a throw or an ok with no verified copy is not an install; a pinned copy refuses; the
  real installer never runs from a test). #6004's own arm now expects "switched off" on win32. Five mutants, each red.
- For slice 4 (the page): say the size (about 400 MB, Homer 12-01) before the press on Windows; split "being installed"
  from "not installed"; give a Muse turn the swap wait (review 4 of slice 2).

### Slice 3, review 1 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT)
- NIT, fixed: museinstall.js's header said "Mac only".
- NIT, fixed: the Windows arm now asserts it runs with a different home set (the file's AGENT_WORKFORCE_HOME), so a
  Mac-style "different home" refusal on Windows would red it.
- NIT, fixed: a plain-node arm for the Windows live-execution refusal ("only from a running board").
- NIT for slice 4: the page's no-retry regex lacks the Windows pinned-copy words.
- **A mistake of mine while proving the new arm:** I mutated the live-execution gate away with the REAL installer
  behind it, and museinstall.test.js did not sandbox the runners folder. That one mutant run started the real Windows
  install path on this Mac: it reached Meta's channel and manifest and wrote (then removed, through the install's own
  cleanup) a staging file in the real ~/.local/share/kosmos/runners/.tmp (mtime 16:02). Nothing is left there and no muse
  folder was made. Fixed: museinstall.test.js sets AGENT_WORKFORCE_RUNNERS_DIR inside its sandbox. Rule kept: a mutant of
  a safety gate runs only with the side effect behind it stubbed or sandboxed.
**Slice 3 converged at round 1.**

## Slice 4: the sign-in on Windows, the swap wait, and the install step's words (built 12-01, 16:05 to 16:50 CST)
Three commits: b5038bdc79 (4a), 4bfb84fc89 (swap), 0eec42bb05 (4c).
- **4a, the sign-in.** engine/win32musesignin.js is Homer's 10-12 driver (`muse login` read off a pipe; no tmux on
  Windows) ported onto main. **Changed from Homer, on purpose:** his install phase (state 'installing', install inside
  start) is dropped. Installing is its own press since slice 3, so a start with no Muse Code refuses with musestatus's
  words and runs nothing, as the Mac's does. Checked against main's tmuxsignin refactor (#4195): NOT_MINE, NOT_ON,
  COULD_NOT_START, SCREENS and GIVE_UP_MS are still exported with the same meaning; tryOf was not exported and now is.
  win32signin.openInDefaultBrowser, UNSAFE_ON_COMMAND_LINE, win32agy.killTree, musestatus.signinFolder /
  markKosmosSignedIn / markSaveFailed and win32muse.museEnv(forLogin) all exist on main. An `enabled` seam stands in
  for Windows's switch until slice 5. server.js picks the Windows driver on win32.
  Tests: Homer's seven real-login arms (Windows only; replayed on a Mac through the seams, 10/10: NOT a Windows run), a
  not-installed arm, and a route arm telling the drivers apart by which spawn seam a start reaches (mutant: red).
- **The swap wait (slice 2 review 4's warning).** installMuseWin32 writes Codex's kind of swap lock (#8593) beside
  muse.exe from the swap until the job ends; swapLockFor finds `<...>\muse\muse.exe`'s; win32codexsup waits on it
  before each Muse turn. rawwrites-8718: runners.js 10 -> 11. Six mutants red.
- **4c, the page.** /api/muse (not installed) adds `installing: true` while museinstall has a run under way, and on
  Windows `downloadAbout: "about 400 MB"`. The install step says the size before the press, or "Kosmos is installing
  Meta's Muse Code on this computer now". install()'s no-retry regex covers "another Muse Code". Browser-check trailer
  (no browser check asserts these sentences; surface gate rc 0). Seven mutants red.
- Declined: refusing the install while a Muse turn runs (the swap wait is the sibling's proven shape, and a refusal
  would need the board to know about turns in supervisor processes).
- **A mistake of mine:** an unguarded `node --test "$f"` with `$f` empty (a failed git grep) ran the whole suite on
  the shared Mac for about 16 minutes before I stopped it (16:17 to 16:34). Nothing of mine reddened because of it.
- Still to do in slice 4: Windows host run of win32musesignin.test.js (Windows CI on the PR, or Homer). Then 4b (the
  DM answer and a failed turn's words reaching the board) and slice 5 (the switch).

### Slice 4, review 1 (opus): 0 BLOCKER, 1 WARNING, 4 NIT
- WARNING, fixed: museinstall's tracker cleared `running` on success only. A run that rejected (a throw inside
  installOnce's executor) left "installing" up for good and was an unhandled rejection, which ends the board. Now
  cleared on both (inflight.collapse's own rule). Test: a planted throw; installing() false after, no unhandled
  rejection. Mutant (success-only clear): red.
- NIT, fixed: a lock write that failed part way left a torn lock holding every Muse turn to the wait's cap; now removed
  at once. Test patches fs.writeFileSync for the lock only. Mutant: red. (Codex's lock has the same shape; not touched
  here.)
- NIT, fixed: downloadAbout only where the press can install (no pinned AGENT_WORKFORCE_MUSE_BIN), and only on x64
  (the arm64 size was never measured). The pinned arm discriminates on Windows CI only.
- NIT declined: museCreateAsk has no generation check against museAsk, so a late answer from one reader can replace the
  newer hint from the other. Each reader keeps one read in flight, the window is one request, and the next read puts it
  right; a cross-reader generation would couple two readers that are otherwise independent.
- NIT noted: after a failed launch the Windows driver keeps the failed sign-in as current (GET says failed); the Mac
  leaves idle. The page reads the start's own error, so nothing differs on screen.

### Slice 4, review 2 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT, none taken)
- NIT recorded: a board that exits mid sign-in leaves `muse login` running until Muse's own expiry (the Mac's tmux
  session has the same exposure).
- NIT recorded: two boards installing at once can overwrite each other's lock; the survivor's is kept (rare; the
  same-process job already collapses).
- NIT recorded: a refused "not installed" start ends a running sign-in as stopped; the Mac's start does the same
  (end before the installed check), so the two stay alike.
**Slice 4 converged after 2 rounds.** Still owed: a real Windows run of engine/win32musesignin.test.js.

### Slice 4: the first real Windows run (hosted runner, throwaway branch musewin-5953-wdiag)
Run 46763178785: every arm of engine/win32musesignin.test.js passed on windows-latest (all seven real-login arms), and
the file failed in its after hook (rmSync EPERM: a login child ended through asynchronous taskkill still held its
folder). Fixed with Node's own rmSync retries (d9fb3b291d on the diag branch). Run 46763475441: 105 tests, 92 pass,
0 fail, 13 skipped (Mac-only arms), across win32musesignin, win32muse, runners.muse-win32-5953,
win32codexsup.swapwait-8593, museinstall, musestatus and server.runners.

## Slice 4b: a Windows Muse agent's DM answer reaches the DM (#4612 on Windows; built 12-01, 16:50 to 17:15 CST)
- The Mac's Muse front sends a DM turn's answer as `kosmosFinal` through the agy bridge; on Windows the supervisor
  (win32codexsup, runner muse only) now records when each DM arrived and, after a DM turn that ended ok with words,
  carries { text (musefront.finalCopy), startedAt (the newest answered DM's arrival) } on its idle report.
  kosmos-report-hook.main takes `final` from its caller, only on a Stop, and puts it on the wire; the board side
  (/api/report, selfreport.finalOf, the DM's "unsent" line) is #4612's, unchanged.
- The Mac front's rules kept: a later DM turn replaces the answer; a failed or empty one leaves none; with a newer DM
  already waiting, none is carried (it matters on Windows only when that DM's own turn throws: an arm for it).
- Decided: an owed answer is sent even when the agent already said idle itself (losing it is the defect; a Muse agent
  has no turn-end hook, so the case is rare). Without an answer, the agent's own idle stands as before (control arm).
- A failed turn's words: already on the board through onEvent turn-failed (#5948), so 4b adds nothing there.
- Two source pins (#1765, #8230) read the supervisor's main() call as text; each now allows exactly `, final`
  (their intent, no fetch of its own, is unchanged).
- Tests (engine/win32codexsup.dmanswer-5953.test.js, 9 arms, one through the REAL default sender in a child process
  against a fake board). Ten mutants, each red (two were green at first and got arms of their own).
- Weakest premise: a batched turn (several messages) answering one DM among room posts carries its whole answer as the
  DM's; the Mac front runs the person's messages first and alone, so it never batches them.

### Slice 4b, review 1 (opus): 0 BLOCKER, 2 WARNING, 2 NIT
- WARNING, fixed: an answer held behind a queued turn was lost when that turn failed or threw (the idle needed an ok
  last turn; the throw path sent none). Now a held answer goes out once the queue is empty, after any turn, as the
  Mac front's idle does. Arms for a failed and a thrown follower; mutants on both paths, red.
- WARNING, fixed (this was my named weakest premise): takeBatch can put a room post and the DM in one turn, and its
  whole answer was carried as the DM's. Now only a turn that answered DMs alone carries its words; a mixed batch carries
  none and drops any older answer. Arms: a mixed batch (none) and a batch of DMs alone (carried). Mutant: red.
- NIT 2, fixed: a DM turn that throws now drops an older held answer (it would have gone out dated before the newer DM;
  the board's date check would not have shown it, but it is not that DM's). Arm and mutant, red.
- The Mac front's "a newer DM waiting drops it" rule is REMOVED here: every later DM turn now sets or clears the answer
  itself (ok, failed, thrown or mixed), so it could never change what is sent; its mutant stayed green for that reason.
- NIT 1 declined: a held answer waits for the queued turn to end instead of riding the next turn's working report (the
  Windows supervisor sends no working reports of its own; adding one is a design of its own). A delay, not a loss.

### Slice 4b, review 2 (sonnet): CONVERGED (0 BLOCKER, 0 WARNING, 3 NIT)
- NIT, fixed: the "dated by arrival" arm allowed only 60 ms, a flake risk on a loaded runner; the DM now waits 400 ms
  and the bound is 200 ms (its mutant, dating by the turn's start, still red).
- NIT recorded: startedAt is the arrival at the supervisor, not the board's message time (the Mac front's property too).
- NIT recorded: the answer-bearing idle goes out once (noRetry); a lost send leaves "Nothing back yet" (the Mac bridge
  also posts once).
**Slice 4b converged after 2 rounds.** Next: slice 5, the Windows switch.

## Slice 5: the Windows switch (built 12-01, 17:05 CST)
- musestatus.enabled('win32') is true only with the Windows switch (Homer's design, as Antigravity's #3568):
  AGENT_WORKFORCE_MUSE_WINDOWS=1/true/on/yes, or a file named muse-windows-on in the data folder (a folder by that name
  is not the switch); the variable's 0/false/off/no wins over the file. OFF by default. The Mac's ways off
  (AGENT_WORKFORCE_MUSE=0, the muse-off file) apply on Windows too. The Mac never reads the Windows switch.
- Changed from Homer's on purpose: his "AND the preview switch" is gone, because main has no preview switch any more
  (Muse is on by default on a Mac since 10-12; the preview marker is not read). The ways off take its place.
- Everything else was already gated on musestatus.enabled(platform): agent creation (create.js museEnabled),
  /api/muse, the install (museinstall), the sign-in (win32musesignin's default). Comments that said "until slice 5"
  now say what the switch is.
- Tests: the switch's every arm in musestatus.test.js; the default-off pins elsewhere (win32musesignin, museinstall)
  unchanged and green. Four mutants (no Windows branch; the ways off skipped on Windows; a folder taken as the file; the
  file winning over the variable's 0), each red.
- Next: one review round, then the PR. After merge and a served build: Homer turns the switch on and runs a real
  sign-in and a turn on Windows. Switching it on by default is a separate later call (on the card).

### Slice 5, review 1 (opus): CONVERGED (0 BLOCKER, 0 WARNING, 4 NIT)
The reviewer traced every reader of Muse's availability (server routes, create's provider gate and install job,
museinstall, discover, runners, the page) to musestatus.enabled(platform), and the Windows create-to-turn path
(win32StartViaJob, win32launch, win32supervisor, win32codexsup) by reading: nothing still says Mac only. Nothing on CI
sets the switch, and the switch file is read under the sandboxed store.ROOT.
- NIT, fixed: connectionsguide told agents Meta Muse is "On a Mac" only; it now names Windows with its switch.
- NIT, fixed: two stale "Mac only" comments in create.js.
- NIT, fixed: a create arm proving the provider gate follows the Windows switch (platform win32, off: refused as
  unknown; on: not). Mutant (no Windows branch in enabled): red.
- NIT recorded: switching Muse off does not stop a Muse agent that already exists (the supervisor never re-checks
  enabled() before a turn); the Mac's front behaves the same.
**Slice 5 converged at round 1. All slices converged.** Next: yarn test:pre-pr, the proof, then the PR when Baron lifts
"push nothing" (his m8221, 17:04).
