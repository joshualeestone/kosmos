# gitbash-11627: the hold reads Git Bash folders as Windows does (kosmos#11627)

## Finished looks like

On Windows, a `cd /c/Users/x/repo && git push` (or `git -C /c/...`, or a Git Bash starting folder) on main is held:
the hold asks git about `C:\Users\x\repo`, not `D:\c\Users\x\repo`. Any other leading `/` (one of Git Bash's own
mounts) is not guessed at. The PowerShell tool keeps Windows' own reading (a leading `/` is
the current drive's root). A drive-relative `C:` or `C:repo` is known only when the current folder is on that drive. Mac and Linux
behaviour is unchanged.

## Why

Found by Mona Lisa's reviewer while fixing the nightly Windows run (#11708), reasoned from the code: `heldBecause`
resolved a `cd` folder with Node's `path.resolve`, which on Windows reads `/c/Users/x/repo` onto the current drive.
git then finds no checkout, the branch read returns nothing, and an unreadable branch is not held (by design), so a
bare push to main from there went through. Not measured on a Windows machine; the tests pass the platform in.

## Change

- `engine/kosmos-irreversible-hold.js`: on win32 every folder a command moves to (the starting folder, each `cd`, and
  `git -C`) goes through `windowsFolder(here, to, gitBash, home)`, which uses `path.win32`. Under Git Bash `/x/...` is
  drive X and any other leading `/` is null. Under PowerShell a leading `/` or `\` is the root of the current folder's
  drive or share (null when that is unknown). A network share (`\\server\share`, `//server/share`) is used as written. `C:` or `C:repo` resolves only when the current folder is on that drive. `~` and
  `~\` are the home folder; `~user` and a variable (`$X`, `${X}`, `$(...)`) are null, while a `$` that is part of a name (`\\srv\c$`) is kept; the starting
  folder skips the variable check (a `$` in it is part of a name) but is read the same way as any other folder. Elsewhere the code is main's, with `path.posix`
  named explicitly and the home folder injectable. `answer` passes `shell: 'powershell'` for the PowerShell tool.
- `engine/irreversiblehold-gitbash-11627.test.js` (new): Windows cases for both shells with a fake git recording the
  folder it is asked about, network shares included, and a Mac control.
- `engine/irreversiblehold-11627.test.js`: its bare-push test reads folders as a Mac on every machine (platform
  `darwin`, a fixed home), so the nightly Windows run (#11708) keeps testing what it was written for and stays green;
  the Windows readings are in the new file.

## Known limits

- Older gaps this change does not touch: a quoted folder with a backslash or a space is split into words before it is
  read, so git is asked about the wrong folder; `--git-dir` and `--work-tree` are not used as the folder; only the
  last of several `-C` is kept (git joins them). On Windows: `Set-Location`, `sl`, `chdir`, `pushd` do not move the
  folder; `CD` and `Git` in capitals and `git.exe` are not matched; and in PowerShell a trailing `\` before `;` is read
  as an escape. In each case a bare push is not held; a push naming main still is, except for the capitalised `Git`, the
  `git.exe` and the `\;` spellings, which are not seen at all.
- A starting folder that is not a full path (relative, or a Git Bash `/x` that is not a drive letter) is unknown
  on Windows; main used it as written. Claude Code sends a full Windows folder, so this is not expected in use, and
  using a relative one as written would read it against the hook's own folder, the misreading this change removes.
- Shapes origin/main held, mostly by reading some folder rather than the right one, that this branch deliberately
  does not guess at: a drive-relative folder on another drive (`cd C:repo` from `D:\work`; only that drive's shell
  knows its current folder), and a rooted path with no starting folder given (PowerShell `cd /Users/x/repo` with no
  cwd). In both a bare push is not held; a push naming main still is.
- Under Git Bash a leading `/` other than a drive letter (`/tmp`, `/usr`) may be one of Git Bash's mounts; it is not
  guessed at, so a bare push from there is not held. A push naming main is still held whatever the folder.
- Under Git Bash a leading backslash (`cd \tmp`) is read as the root of the current drive, though Bash would read
  `\t` as an escape. git is then asked about a folder that likely does not exist, so a bare push stays unheld, as
  before; a push naming main is still held.
- Not run on a real Windows machine; the nightly Windows run will exercise the new test file on win32 itself.
