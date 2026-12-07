# loginarm-10234: the #5358 login-shell check on the GitHub runner

**Card:** kosmos#10234. **Owner:** Ice Cream Kitty.

## Problem, measured

The #5358 step in `.github/workflows/linux-family-install-7281.yml` failed on the 0.8.50 promote. The card read that as "a build cut before #5358". It was not:
- **0.8.50 already writes the PATH line.** The installer's `PATH_MARKER` has been in `install/setup.sh` since 08-18, and 0.8.50 writes it to `~/.bashrc`.
- **The runner hides `~/.profile`.** The ubuntu-24.04 runner image has its own `~/.bash_profile` (an nvm loader). A login bash reads only that file, so it never reads `~/.profile` or `~/.bashrc` (probe run 47682824539).
- **So the step fails every build.** `bash -lc` cannot find kosmos on that runner, whatever was installed.

## Change

- **The login file is set aside for the login probe only.** This applies when the first login file (`~/.bash_profile`, else `~/.bash_login`) has no installer line and does not source `~/.profile` or `~/.bashrc`. It is moved aside for the `bash -lc` probe alone, which then sees stock Ubuntu's shape. It is restored before `bash -ic` runs, and by an EXIT trap.
- **Both shells stay hard checks.** A notice and a run-summary line record the set-aside.
- **The installer-line check reads only files bash reads.**
- **The header states the rule** for steps that check a product change against a served build. It decides from the build or from the runner's measured state, never from a dispatch flag.
- **The product gap is a separate card:** the installer does not wire a person's own `~/.bash_profile` (#10237).

## Validation

Every run below was dispatched against production 0.8.50:

| Run | Variant | Result |
|---|---|---|
| 47683820323 | the branch | green, both shells find kosmos |
| 47683528439 | control: `~/.profile` no longer adds `~/.local/bin` | red on `bash -lc` |
| 47683069084 | control: the installer line is removed from `~/.bashrc` | red |

The control branches were throwaway and are deleted.
