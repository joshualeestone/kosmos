# gitbash-11627: the hold reads Git Bash folders as Windows does (kosmos#11627)

## Finished looks like

On Windows, a `cd /c/Users/x/repo && git push` (or `git -C /c/...`, or a Git Bash starting folder) on main is held:
the hold asks git about `C:\Users\x\repo`, not `D:\c\Users\x\repo`. Any other leading `/` (one of Git Bash's own
mounts) is not guessed at. The PowerShell tool keeps Windows' own reading (a leading `/` is
the current drive's root). A drive-relative `C:` or `C:repo` is not guessed at in either shell. Mac and Linux
behaviour is unchanged.

## Why

Found by Mona Lisa's reviewer while fixing the nightly Windows run (#11708), reasoned from the code: `heldBecause`
resolved a `cd` folder with Node's `path.resolve`, which on Windows reads `/c/Users/x/repo` onto the current drive.
git then finds no checkout, the branch read returns nothing, and an unreadable branch is not held (by design), so a
bare push to main from there went through. Not measured on a Windows machine; the tests pass the platform in.

## Change

- `engine/kosmos-irreversible-hold.js`: `shellFolder(p, win, gitBash)`: on win32 a drive-relative folder is null; under
  Git Bash `/x/...` becomes `X:/...` and any other leading `/` is null. `heldBecause` uses `path.win32` on win32 and
  applies it to the starting folder, each `cd` target and `git -C`; `answer` passes `shell: 'powershell'` for the
  PowerShell tool, which skips the Git Bash reading. `deps.platform` and `deps.homedir` can be passed in for tests.
- `engine/irreversiblehold-gitbash-11627.test.js` (new file, so it does not touch #11708's test file): Windows cases
  with a fake git recording the folder it is asked about, and a Mac control.

## Known limits

- Existing tests in `engine/irreversiblehold-11627.test.js` pass `/tmp` and `/work/other` with no platform, so on the
  nightly Windows run they would go red under this rule. That file is being changed by #11711 (Mona Lisa, test-only,
  merging first by agreement). This branch does not change that file yet: once #11711 merges, it is rebased onto it
  and those arms are updated in this PR, before it goes to the pool, so main stays green.
- Older gaps this change does not touch: a quoted folder with a backslash or a space is split into words before it is
  read, so git is asked about the wrong folder; `--git-dir` and `--work-tree` are not used as the folder; only the
  last of several `-C` is kept (git joins them). In each case a bare push is not held; a push naming main still is.
- Under Git Bash a leading `/` other than a drive letter (`/tmp`, `/usr`) may be one of Git Bash's mounts; it is not
  guessed at, so a bare push from there is not held. A push naming main is still held whatever the folder.
- Not run on a real Windows machine; the nightly Windows run will exercise the new test file on win32 itself.
