# hooks-8451: a hook line's POSIX paths and package folders, as Git Bash reads them on Windows

**Posture:** production

## Finished looks like
1. On Windows, every script a hook or server line runs through a POSIX absolute path (/opt/x.sh, /tmp/x, /usr/bin/x, /c/x, in a script word, NAME=value, PATH= piece, cd target, wrapper =value or awk/sed text) is named where it really is: where Git Bash puts it, and the drive-qualified form a program started without Git Bash reads.
2. A program in a node_modules / venv / vendor folder is named on Windows, as on the Mac.
3. The variables Git Bash converts are the measured set (adds LD_LIBRARY_PATH, ORIGINAL_PATH, SHELL; the two lists split item by item), pinned by a table test; substr gone.
4. Mac and Linux unchanged.

## Measured on the Windows box (12-05)
cygpath -w and mount: / is Git's folder, /bin is its usr\bin, /tmp the usertemp mount (TMP, else TEMP, else USERPROFILE; posix=0, so /TMP too), /c/x is C:\x, `..` resolved first. Started from a Windows process, Git Bash converts HOME, TMP, TEMP, TMPDIR, SHELL, and LD_LIBRARY_PATH and ORIGINAL_PATH as lists. Claude Code's own Git Bash finder read from its binary.

## Shape (decided)
- gitBashPaths / gitBashRoot: Git's folder in Claude Code's order (an existing bash/sh in CLAUDE_CODE_GIT_BASH_PATH, Program Files, Program Files (x86), git.exe on PATH), from the board's env, the settings env, and every tier's values for CLAUDE_CODE_GIT_BASH_PATH/TMP/TEMP/PATH in any spelling (a NUL-named vars key no shell variable can reach). No Git found: reported, never guessed.
- absOf names both forms; code read by a Windows program (node -e, python -c) too. Relative paths after a POSIX cd are joined in POSIX terms (capped at 16 folders, then reported).
Rejected: mapping only Git Bash's form (round 3: MCP servers and exec-form hooks read the path unconverted); a driveless drive-relative form (round 5: a rule that covers nothing).

## Stated limits (in the code; on #8451)
- The finder reads git.exe only (Claude Code also git.cmd/git.bat and the start folder).
- `..` from a drive root into Git's folder is followed only after a POSIX cd (per-user Git only).
- /tmp is named from the TMP values Kosmos knows; the shared mount may come from another running Git Bash.
- The 12 POSIX-path tests in hookscripts-5774 stay skipped on Windows (their Windows arm owed on #8451).
- Moved out: the bash every hook runs in (CLAUDE_CODE_GIT_BASH_PATH) is #10020.

Weakest part: the line-folder model is still two parallel lists (Windows cwds and POSIX posixCwds); a runner's reported folder after a POSIX cd can be the drive form.

## Tests
engine/startcommands.gitbash-8451.test.js (20): the cygpath table, `..`, the /tmp order and case, Claude Code's finder order, settings tiers and case-blind keys, the converted set, list values; on Windows the parser for /opt, /usr/bin, PATH=, cd, relative paths after a POSIX cd, wrapper =values, node -e, no Git found, the cd cap, and package folders. Policy inventories updated for the two `;` splits. 193 related and policy tests pass.
