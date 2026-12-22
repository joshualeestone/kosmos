# gitbash-11627: the hold reads Git Bash folders as Windows does (kosmos#11627)

## Finished looks like

On Windows, a `cd /c/Users/x/repo && git push` (or `git -C /c/...`, or a Git Bash starting folder) on main is held:
the hold asks git about `C:\Users\x\repo`, not `D:\c\Users\x\repo`. Any other leading `/` (inside Git's own install
folder) is not guessed at. Mac and Linux behaviour is unchanged.

## Why

Found by Mona Lisa's reviewer while fixing the nightly Windows run (#11708), reasoned from the code: `heldBecause`
resolved a `cd` folder with Node's `path.resolve`, which on Windows reads `/c/Users/x/repo` onto the current drive.
git then finds no checkout, the branch read returns nothing, and an unreadable branch is not held (by design), so a
bare push to main from there went through. Not measured on a Windows machine; the tests pass the platform in.

## Change

- `engine/kosmos-irreversible-hold.js`: `shellFolder(p, win)` turns `/x/...` into `X:/...` on win32 and returns null
  for any other leading `/`; `heldBecause` uses `path.win32` on win32 and applies `shellFolder` to the starting folder,
  each `cd` target and `git -C`. `deps.platform` and `deps.homedir` can be passed in for tests.
- `engine/irreversiblehold-gitbash-11627.test.js` (new file, so it does not touch #11708's test file): Windows cases
  with a fake git recording the folder it is asked about, and a Mac control.

## Known limits

- A leading `/` other than a drive letter (`/tmp`, `/usr`) maps to Git's install folder in Git Bash; it is not guessed
  at, so a bare push from there is not held. A push naming main is still held whatever the folder.
- Not run on a real Windows machine; the nightly Windows run will exercise the new test file on win32 itself.
