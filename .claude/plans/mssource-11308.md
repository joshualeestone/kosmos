# kosmos#11308: CI does not depend on Microsoft's package server

**Seen:** 2026-12-16, PR #11307: `packages.microsoft.com` answered 403, `apt-get update` failed, and the browser checks stopped before
any ran.

**Change:** `tools/ci-ubuntu-sources.sh`, which the workflows that use apt already run first, renames a source file that names only
`packages.microsoft.com` so apt does not read it. The runner lasts for one job, so nothing is put back.

**Checked:** the Linux workflows and their scripts install tmux, zsh, systemd, libpam-systemd and Playwright's system libraries, and
nothing from Microsoft's source.

**Left out:** `linux-family-install-7281.yml`, which is started by hand and runs the published installer on an untouched machine, as a
person would. `test-linux-setup-4920.yml` does get the change: it checks a pull request's own installer, and this script already repairs
its package sources (#10658).

**Rejected:** ignoring every error from `apt-get update`. A broken Ubuntu source would then show up later as a missing package, the
confusing red of #10658. Also rejected: trying again, which does not help while the server refuses.

**Weakest premise:** that the hosted image names the source in a file of its own under `sources.list.d`. A line in `sources.list` itself is
not looked for. A file that names another source too is left alone.

**Not tested here:** a real hosted runner. The pull request's own CI run is that test: its apt steps run with the source off.
