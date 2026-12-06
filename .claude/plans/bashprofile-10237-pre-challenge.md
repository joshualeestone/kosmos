---
pre_challenge: true
method: challenge-loop
branch: bashprofile-10237
diff_hash: 980201cd43d5a70834baf76f99b8fbd88ae6ae3119d56c903bf48c9af723f3ac
validation: passed
subdir_audit: passed
timestamp: 2026-12-06T18:56:10Z
iterations: 6
converged: true
---

## [CHALLENGE-LOOP] Summary

**Iterations:** 6
**Converged:** Yes. Round 6 found no blockers, warnings or conventions, only four nits. One nit was fixed after it: comment placement, with no code change.
**Fixed:** every warning and convention from rounds 1 to 5.
**Validation:**
- `linux-setup` was dispatched after each round. The final code head is green (run 47687326063).
- Control: main's `setup.sh` under the same test is red (run 47685271345).
- The Mac test files that read `setup.sh` (58 files) were run twice: 1433 pass, 0 fail.
- Reviewers alternated models: opus, sonnet, opus, sonnet, opus, sonnet.

### Per-Iteration Breakdown

#### Iteration 1

- [WARNING]: login-file wiring was skipped while `~/.local/bin` was on the installer's PATH. Fixed: it moved out of that gate, and a workflow case covers it.
- [WARNING]: the sources test accepted any `.profile` or `.bashrc`, including `/etc/bash.bashrc`. Fixed by anchoring it to the home folder; superseded in round 4.
- [WARNING]: a failed login-file write printed a false "will not work in Terminal" note. Fixed: it now has its own note.
- [NIT]: a login file with no trailing newline gains one after install plus uninstall. Accepted: the main profile has the same pre-existing behaviour.
- [NIT]: an uninstall with `KOSMOS_PROFILE_FILE` set skips the login files. Kept: a harness that names a file must not touch a real `~/.bash_profile`.

#### Iteration 2

- [CONVENTION]: the second full install in the workflow costs time. Kept, because the full run is the honest test.
- [NIT]: the failure note claimed Terminal still works. Fixed.
- [NIT]: missed source shapes, a symlinked dotfile, and the guard's looser regex. Accepted as harmless, or as already documented.

#### Iteration 3

- [WARNING]: a login file that sources `~/.bashrc` counted as reached even when `~/.bashrc` was never wired. Fixed in round 3; replaced in round 4.
- [WARNING]: a login file that sources `~/.profile` was accepted without checking that `~/.profile` sources `~/.bashrc`. Fixed in round 3; replaced in round 4.
- [WARNING]: the shell checks had no must-fail arm. Fixed: a control with the original login file must not find kosmos (`<not found>` in CI).
- [NIT]: uninstall with `KOSMOS_PROFILE_FILE` set. Kept, for the reason in round 1.

#### Iteration 4

- [WARNING]: a file that reaches `~/.bashrc` still misses the line in a non-interactive login shell. Fixed: an existing login file is always wired.
- [WARNING]: no CI arm covered the skip branch. Resolved: the skip branch is gone.
- [WARNING]: the workflow hard-failed on the image's own file. Fixed: the workflow writes its own fixture.
- [NIT]: an early `exec` or `return`, a home with no login file, and newline cases. Out of scope or accepted.

#### Iteration 5

- [CONVENTION]: the unsafe-character list was duplicated. Fixed: one helper, `bin_dir_safe_for_profile`.
- [NIT]: a stale comment, a misleading "too", the nvm wording, and a workflow comment line. All fixed.
- [NIT]: a 7281 workflow comment. Left alone: PR #10241 rewrites it.

#### Iteration 6

- [NIT]: comment placement. Fixed after this round, comments only.
- [NIT]: the unsafe-folder note when the folder is already on PATH. Accepted: the note is still true for a login shell.
- [NIT]: no control for the `bash -ic` arm. Accepted: the marker grep in `~/.bashrc` covers that write.
- [NIT]: function body indentation. Accepted: it matches the file's existing style.
