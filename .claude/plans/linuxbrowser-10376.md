# linuxbrowser-10376: agents on Linux (Kosmos Cloud, self-installed Linux) get the private browser

## The call
The Mac half's pattern on Linux. `SHELL.builds['linux-x64']` pins Chrome for Testing's linux64 `chrome-headless-shell`
154.0.8037.0. The sha256 and byte size were measured by downloading it on 2026-12-07. Builds are keyed by
`shellKey(platform, cpu)`: the CPU alone on a Mac (unchanged), `linux-<cpu>` on Linux, so a Mac x64 shell can never
stand in for a Linux one. `configFor` and `launchConfig` treat Linux like the Mac (`--browser chromium
--executable-path`). `kickInstall` installs the shell on both, and the board starts `installWithRetry` on Linux too.

- **Unpack:** `python3 -I` with a short zipfile program (LINUX_UNZIP). It keeps each member's mode bits, so the shell
  stays executable, and refuses any member outside the folder. Ubuntu's cloud image always has python3, but not
  always unzip. The zip holds 287 plain files and no symlinks.
- **Missing system libraries:** the shell's `--version` proof fails with "error while loading shared libraries". That
  will not fix itself, so the install returns terminal: it names the library and the apt-get line for the 15
  packages the shell's ELF NEEDED list adds to an Ubuntu server image. installWithRetry says it once and stops.
- **No arm64 Linux pin:** Chrome for Testing has none, and Kosmos ships Linux for x64 only. Such a machine is told
  "no pinned browser for this computer".
- **Orphan sweeping:** left as it is (live only on a Mac, `agent-browser-config.js`). On Linux it runs as a dry run
  until it is measured there.

Rejected:
- Installing the libraries from the board: that needs root, and a person's own Linux box is theirs to change.
- `unzip`: it is not on every image.

## Not done here (said on the card)
- The Cloud image (kosmos-relay cloud-init) should install LINUX_SHELL_PACKAGES. That is a relay change. Until it
  lands, a Cloud box logs the one-line reason and its agents run without a browser, exactly as today.
- Not seen on a real Linux machine: no Linux runner or VM on this Mac.

## Tests
`engine/agentbrowser.test.js`, five new tests: the pin, the config, an install then a launch (a Mac shell never
stands in), a missing library (terminal) against another failure (retried), and the real python3 unpack (mode kept,
a member outside the folder refused). Mutants on the key, the library rule and the folder check each turn it red.

## Weakest premise
That the pinned Playwright MCP drives this shell on Linux the same way it does on a Mac. It is the same version from
the same build family, but it has not been run on Linux here.

## Progress
- [x] build + tests + mutants
- [ ] challenge loop
