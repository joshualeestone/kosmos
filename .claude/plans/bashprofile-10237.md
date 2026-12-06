# bashprofile-10237: a person's own ~/.bash_profile no longer hides the kosmos command

**Card:** kosmos#10237. **Owner:** Ice Cream Kitty.

## Problem

On Linux the installer writes its PATH line to `~/.bashrc`, or to `~/.profile` when there is no `~/.bashrc`.

A login bash (ssh, a console login, `bash -l`) reads only the first of `~/.bash_profile`, `~/.bash_login` and `~/.profile`. So a person with their own `~/.bash_profile` gets `kosmos: command not found` in every login shell.

That file is often written by rvm, by nvm when there is no `~/.bashrc`, and by the GitHub ubuntu-24.04 image. Measured on that image, run 47682824539.

## Change

`install/setup.sh`, Linux only. Applies when the run is not sandboxed and has no `KOSMOS_PROFILE_FILE`:
- **Install:** the marker-guarded two lines are always also written to an existing `~/.bash_profile` (else `~/.bash_login`). This happens whether or not `~/.local/bin` is on the installer's PATH.
  - Always, not "only when it does not reach the profile": a file that sources `~/.bashrc` still misses the line in a non-interactive login shell, and the profile is skipped while `~/.local/bin` is on PATH.
  - A duplicate PATH entry is harmless.
- **Uninstall:** removes the lines from both login files, as well as from the main profile.
- **Refactor, unchanged in behaviour:** `wire_profile_file`, `profile_is_wired`, `bin_dir_safe_for_profile` and `_unwire_profile`.
- **The Mac is unchanged.**

## Test

`linux-setup` (`test-linux-setup-4920.yml`) runs on every PR. It:
- writes its own one-line `~/.bash_profile`;
- installs with `~/.local/bin` off PATH, then checks that `bash -lc` and `bash -ic` both find kosmos;
- runs a must-fail control: the original login file does not find it;
- runs a second install with `~/.local/bin` on PATH, on a login file that sources `~/.bashrc`;
- checks that uninstall leaves `~/.bashrc` and `~/.bash_profile` byte-identical.

## Evidence

- **Branch, final head:** green (run 47687326063).
- **Control, main's `setup.sh` with this test:** red (run 47685271345).
- **Mac:** the 58 test files that read `setup.sh`: 1433 pass, 0 fail, 15 not run.
