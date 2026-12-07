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

## Review round 1 (opus): 0 BLOCKER, 4 WARNING, 2 CONVENTION, 4 NIT
- W1 fixed: no python3 to unpack (ENOENT) is terminal, said once ("Install it, then restart Kosmos").
- W2 fixed: the apt line is named for Ubuntu 24.04 (a Cloud computer); elsewhere it names the library's package; it says restart.
- W3 fixed: a kickInstall test on platform linux (the Linux key reaches ensureShell; a Mac key would fail the size check),
  and unzipperFor.tool for each key.
- W4 deferred to the card: Linux orphan sweeping stays a dry run; when it goes live, a subreaper parent (systemd --user)
  must count as gone.
- C1 fixed: `mac` is `byPath`; comments say Mac and Linux.
- C2 fixed: Linux arm64 is told why at once and fetches nothing.
- N1 fixed: chmod targets the path extract returned. N2 fixed: shellKey keeps a key passed back in.
- N3 not changed: the test Macs have the developer tools, so python3 is real there; the skip covers a missing one.
- N4 not changed: the list is read from the shell's own NEEDED entries, so it covers every library it loads directly.

## Review round 2 (sonnet): 0 BLOCKER, 2 WARNING, 4 NIT
- W1 fixed: a shell helper given no key uses shellKey() (this computer's own key), never the bare CPU; tested. On a Mac
  the two are equal, so only the Linux test job can tell them apart.
- W2 not changed, the limit stated: the proof is `--version`, as on the Mac. Playwright launches Chromium with its
  sandbox off by default (chromiumSandbox false), so a root agent or an AppArmor user-namespace limit does not stop a
  page load. A real page load is only seen on a real Linux machine (said on the card).
- N3 fixed: one decision (unzipperFor) and a test that runs it with a recording seam. N4 fixed: comments beside their code.
- N5 not changed: a musl (Alpine) board is not a supported Kosmos platform; fonts are a quality matter for a later card.
- N6: no change needed.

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
