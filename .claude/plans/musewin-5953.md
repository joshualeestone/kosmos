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
