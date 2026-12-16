# winskip-11289 (kosmos#11289)

Goal: the cli.unknown-flag-4889 controls that claim "reaches the network" skip on Windows, as the file's other network arms do.

Why: on a hosted Windows runner /usr/bin/curl does not exist (curl is /ucrt64/bin/curl), so install/kosmos's health probe
exits 127 and the CLI prints "not running" without connecting; the arms pass on Windows while proving nothing. Each is a
chain of Git Bash forks and node starts, and a loaded runner slowed one past the 20 s harness timeout on main f59e4766a6.
Measured on a hosted windows-latest runner with the test's own run(): idle median 0.8 s; 4 busy loops 2.9 s; 8 busy loops
13.3 s with 2 of 30 killed at 20 s.

Change: { skip: SKIP_POSIX_SHELL } on the REACHES loop, review 4 CONTROL and review 6 CONTROL. Kept: the REFUSED arms
(refused before any network call, true under Git Bash too) and review 2's non-ASCII arm (its subject is the option
parser, which is the same on Windows).

Not done: raising the 20 s harness timeout (keeps vacuous arms, moves the flake). Fixing the CLI's /usr/bin/curl on
Windows is out of scope: Windows runs its own CLI (tools/windows/kosmos-cli.js), which is the file's existing skip reason.

Check: node --test cli.unknown-flag-4889.test.js on the Mac, 63 pass, 0 skipped; the Windows CI job shows these arms skipped.
