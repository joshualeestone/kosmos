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

## Slice 1 (this commit's work)
To be filled as it is built.
