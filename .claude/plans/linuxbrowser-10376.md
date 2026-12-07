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
- W2 not changed, the limit stated: the proof is `--version`, as on the Mac. A real page load is only seen on a real
  Linux machine (said on the card). (Round 3 corrected this line: the sandbox is off on Linux only; see below.)
- N3 fixed: one decision (unzipperFor) and a test that runs it with a recording seam. N4 fixed: comments beside their code.
- N5 not changed: a musl (Alpine) board is not a supported Kosmos platform; fonts are a quality matter for a later card.
- N6: no change needed.

## Review round 3 (opus): 1 BLOCKER, 3 WARNING, 2 CONVENTION, 2 NIT
- BLOCKER fixed: the old "CPU default has one source" test compared against the bare CPU and would fail on a Linux
  runner; it now compares against shellKey(). The whole file run with process.platform faked as linux: 43 pass, 0 fail,
  5 skipped (Mac-only arms).
- W1 decided, recorded on the card: on Linux the pinned Playwright runs the shell with Chromium's sandbox OFF (its
  default for this channel on Linux); on a Mac it is on. Kept for this slice: `--sandbox` on Ubuntu 24.04 needs
  unprivileged user namespaces that AppArmor restricts, so it would likely stop the browser altogether. A follow-up
  measures it on a Cloud computer. Weakest premise of the whole card.
- W2 fixed in words: the launchConfig comment says Linux's orphan sweep is a dry run until measured.
- W3: as round 2's W2 (the proof is --version; a real launch is seen only on a real machine).
- C1 fixed: stale test title and skip text. C2 fixed: the arm64 reason now says Chrome for Testing has no Linux
  arm64 shell and Playwright's own would be a separate pin.
- N1 fixed: the stray " . " in the message. N2: no change (both small Mac changes are deliberate and now named here:
  an unpinned Mac CPU stops before fetching the server tree; a missing ditto is said once).

## Review round 4 (sonnet): 0 BLOCKER, 2 WARNING (both repeats), 1 CONVENTION, 4 NIT
- W1 (sandbox off on Linux) is round 3's W1, already decided; the reviewer asks it be visible to the person, which it is
  on the card and the PR. No code change.
- W2 (--version is a weak proof) is round 2's W2; no change.
- C1 fixed: tools/test-supervisor-agentbrowser-3633.sh now runs on Linux/x86_64 too, picking this computer's build
  by shellKey(). Passes on this Mac; its Linux run is the CI's Linux job.
- N1 fixed: header, ensureShell doc and server.js comments name Linux.
- N2 not changed: keeping the zip after a missing-library stop means a second 120 MB on disk for every computer that
  never needs it; a restart re-downloading once is the cheaper cost.
- N3 fixed: a shell this Linux cannot start at all (ENOENT at the proof: no glibc loader) is terminal; on a Mac it is
  still retried (tested both).
- N4 not changed: the NEEDED list was read with llvm-objdump on the downloaded shell; the commit message names it.

## Review round 5 (opus): 0 BLOCKER, 4 WARNING (2 repeats), 1 CONVENTION, 4 NIT
- W1 fixed: tools/shell-macos-only.txt now lists the supervisor test as `both:`, so the Linux shards run it too.
- W2 fixed in part: a Linux computer missing the shell's libraries is now told BEFORE the 120 MB download (its
  `ldconfig -p` list against the shell's NEEDED sonames), so it no longer fetches and throws away the browser at every
  start. An unreadable list goes ahead and the proof still decides. Installing the packages on a Cloud computer is the
  relay's cloud-init (card follow-up), and showing the reason to the person (not only the board log) is a later card.
- W3 (sandbox) and W4 (orphan sweep on Linux) repeat round 3; decided there.
- C1 fixed: a test runs ensureShell with no unzip seam on a Linux key and sees python3 run.
- N1 fixed: ENOENT at the proof is "a wrong Linux" only when the shell file is there. N2: deliberate (named in
  round 3). N3 fixed: wording (100 to 120 MB, ensureShell doc, the shell test header). N4: python3 from PATH, kept
  (same user; the zip is pinned by sha256 before it is unpacked).

## Review round 6 (sonnet): 0 BLOCKER, 3 WARNING, 6 NIT/CONVENTION
- W1 fixed: an installed shell is never re-judged by the library cache (the check moved after shellInstalled), and
  with LD_LIBRARY_PATH set the cache is not consulted (the proof decides). Both tested; a mutant turns it red.
- W2 fixed: the apt line also names libglib2.0-0t64, libdbus-1-3, libexpat1 and libudev1, so it covers every library
  the check can name.
- W3 fixed: the supervisor shell test's fake install passes an ldconfig seam, so on a Linux runner it never depends on
  the runner's own libraries.
- NITs fixed: CLAUDE.md's browser row and the shell test's wording name Linux; "dry run" is "does nothing".
- NIT not changed: a caller passing a bare CPU on Linux gets the Mac key. The helpers take a key (shellKey), every
  caller passes one, and with no key they now default to this computer's own.
- NIT not changed: the pin's sha256 was taken from the downloaded zip with shasum -a 256 (120531469 bytes).

## Review round 7 (opus): 0 BLOCKER, 2 WARNING, 6 NIT
- W1 fixed: on Linux the browser's output folder in temp carries the account's uid (`kosmos-agent-browser-<uid>`), so
  another account on a shared /tmp cannot block it; Mac and Windows keep the old name. Tested both ways, mutant red.
- W2 fixed: the apt line adds libfontconfig1 and fonts-liberation, so a page draws readable text.
- N3 fixed: ENOENT at the unpack is terminal only on Linux; a Mac keeps the old retry.
- N4, N5, N6, N7, N8 not changed: the #8929 and shim node arms stay Mac-run (the bash test now covers Linux); the
  python3 skip probe is the round-1 N3 (test Macs have the developer tools); a 32-bit-only library costs one download,
  then the proof says it once; the pin's values were measured from the real download.

## Review round 8 (sonnet): 0 BLOCKER, 1 WARNING, 3 NIT
- W1 fixed: the per-account folder uses process.getuid() (os.userInfo() throws for a uid with no passwd entry, as in
  a container started with --user).
- N1 fixed: the shell-macos-only.txt header counts the second `both:` line.
- N2 fixed: the unpack refuses a link member (tested; mutant red).
- N3 fixed: a table test maps every library the check can name to a package in the apt line (or the C library's own).

## Tests
`engine/agentbrowser.test.js`, five new tests: the pin, the config, an install then a launch (a Mac shell never
stands in), a missing library (terminal) against another failure (retried), and the real python3 unpack (mode kept,
a member outside the folder refused). Mutants on the key, the library rule and the folder check each turn it red.

## Weakest premise
That the pinned Playwright MCP drives this shell on Linux the same way it does on a Mac. It is the same version from
the same build family, but it has not been run on Linux here.

## Progress
- [x] build + tests + mutants
- [x] challenge loop: 8 rounds, stopped at the 8-round cap (no BLOCKER open)
