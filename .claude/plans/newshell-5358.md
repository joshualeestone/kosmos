# newshell-5358: the served Linux install checks a new shell finds kosmos (kosmos#5358, Linux half)

One step in .github/workflows/linux-family-install-7281.yml (hand-run, installs the SERVED Linux build on ubuntu-24.04).

## The call
- The installer's PATH line (install/setup.sh PATH_MARKER) must be in ~/.bashrc or ~/.profile: a hard check.
- From a bare environment, bash -lc and bash -ic must each find a path to kosmos; kosmos --version must exit 0 (its
  last line) and a line of its output must start with WANT_VERSION. Each check that stops the step says FAIL and why.
- Rejected: the login shell alone (stock Ubuntu's ~/.profile adds ~/.local/bin by itself, so it passes untested).

## Weakest premise
The runner's ~/.bashrc and ~/.profile are stock Ubuntu's, and it has no ~/.bash_profile or ~/.bash_login (either would stop a login shell reading ~/.profile); a runner image with other dotfiles changes which shell tests
the installer's line, though the marker check does not depend on it.

## Review 1 (opus): 0 BLOCKER, 2 WARNING, 2 NIT, all fixed
- The login-shell half passed on stock Ubuntu with nothing installed: the marker is now a hard check, and the comment
  names which shell tests the installer.
- The marker grep only printed: now `test -n`.
- bash -i's "no job control" noise is filtered (not stderr to /dev/null, which would hide "command not found").
- </dev/null on both calls.
- Self-found: the grep pipe needs pipefail (GitHub's default bash -e has none). Measured: a kosmos that fails passes
  without it and fails with it. Arms: line present pass, line absent fail, broken kosmos fail (macOS bash 3.2,
  Ubuntu-like dotfiles in a temp HOME).

## Review 2 (sonnet): 0 BLOCKER, 1 WARNING, 2 NIT, all fixed
- With pipefail, a missing kosmos ended the step before "not found" printed: each capture now ends `|| true`, and the
  gates are `test -n` and the version match. pipefail is dropped (nothing relies on it now).
- Comment names the PATH coupling (the hide-node step's PATH is why the installer writes its line) and that MARK copies
  the checkout's marker while the step installs the served build.
- kosmos --version must name WANT_VERSION (catches a stale kosmos earlier on PATH).
- Arms (temp HOMEs, Ubuntu-like dotfiles, bash -e): line present + right version pass; line absent fail; a kosmos that
  prints no version fail; stale version fail; no kosmos fail with "<not found>" printed. (Corrected in review 3: with
  pipefail gone, a kosmos that printed the version and then failed passed; see below.)

## Review 3 (opus): 0 BLOCKER, 1 WARNING, 3 NIT, all fixed
- kosmos --version's exit status was unchecked after pipefail went: it now echoes kosmos-rc=$? and the step requires 0.
  Arm: prints 0.8.48 then exits 3 -> fails (it passed before).
- Version anchored on the first word (WANT 0.8.4 vs 0.8.48 -> fails; it passed before).
- The log line names the wanted version.
- This plan's review 2 arm list corrected above.

## Review 4 (sonnet): 0 BLOCKER, 0 WARNING, 2 NIT, both fixed
- `command -v` must name a path ending /kosmos, not any last line (a dotfile's stray echo read as found).
- Weakest premise names ~/.bash_profile and ~/.bash_login.

## Review 5 (opus): 0 BLOCKER, 0 WARNING, 2 NIT, both fixed
- Both answers (and kosmos's own "command not found") print before any check stops the step.
- Comment: both shells are hard checks; a line in ~/.profile alone fails bash -ic on purpose; a ~/.bash_profile turns -lc red.
- The branch was 346 commits behind main: rebased (the workflow and PATH_MARKER are the same on main, per the reviewer).

## Review 6 (sonnet): 0 BLOCKER, 0 WARNING, 2 NIT, both fixed
- `test -n "$WANT_VERSION"` first (empty, the version pattern matched a blank line). Arm: empty -> fails.
- kosmos-rc=0 must be the captured output's last line, not any line.

## Review 7 (opus): 0 BLOCKER, 0 WARNING, 3 NIT, all fixed
- Both shells' answers print before any check (a red -lc no longer hides -ic).
- An answer that is not a path to kosmos prints as <not found>, not as the dotfile's text.
- Each check says FAIL and why, as the workflow's other steps do. "The call" above updated to the gates the step has.

## Review 8 (sonnet, the 8-round cap): 0 BLOCKER, 0 WARNING, 2 NIT, both fixed (comment wording only)
- "before any check runs" -> "before the per-shell checks" (the WANT_VERSION and marker checks come first).
- "first word" -> "a line that starts with the version" (the check reads every line; a dotfile line starting with the
  version would pass, judged not worth filtering).
Stopped at the cap (Splinter's 8-round rule): no BLOCKER or WARNING since round 3.
