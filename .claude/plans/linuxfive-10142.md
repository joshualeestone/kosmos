# linuxfive-10142: the last five test files that failed on hosted ubuntu for reasons of their own

Card: kosmos#10142. Stacked on nodelinux-10135 (pull request #10163); this branch's own change is the diff against
origin/nodelinux-10135.

## Finished looks like
Each of the five is green on hosted ubuntu and off tools/node-macos-only.txt, unless it still skips more there than
on a Mac (then it stays listed in the skips section).

## What was wrong, and the fix
- server.update-pause-6620: on Linux a press is taken only by a board whose service keeps the installer running; a
  test board is not one, so the press was refused before the pause was asked about. The test stands in for that check
  (update.setLinuxPress). Shown on a Mac by forcing the Linux arm, with a control that fails without the stand-in.
- engine/manipcheck-5683: the test backdated a file with utimes; Linux keeps the real birth time, which the code
  reads. The file is now made before the check turns on and listed after.
- engine/startplugins-5774 (4 tests): they run the guard's Mac arm, which reads a plist; the shared fixture wrote the
  host's job (a systemd unit on Linux). The job is written the way the arm under test reads it.
- engine/updating-988 (4 tests): an earlier fake install in the file left its marker; on Linux a fresh marker reads
  as another installer under way, and a catch hid the refusal. The marker is cleared as a real run's shell would,
  and the fixture fails loudly if no install was wired.
- tools.site-deploy-kick-6266: a fault in tools/site-deploy-kick.sh, not the test. GNU date -d reads free text, so a
  garbled time came back as a real one on Linux and the tick went quiet. The script checks the shape first, on both.

## Measured
- A Mac: the five files green (85, 22, 40, 23, 2 tests).
- Hosted ubuntu, run 47590747353 on da433dcb5f: the five green (85/0, 22/0, 40/0, 22/0 with 1 skipped, 2/0). 13 files
  fail in that run and all 13 are listed; no unlisted file fails.
- So four come off the list; the deploy kick stays, in the skips section (1 skip on ubuntu, 0 on a Mac).

## Weakest premise
Four of the causes were read from the code, not reproduced before the fix; the ubuntu run is their one real reading.

## Not here
Two things read on the way, written on the card: on Linux a failed installer start may leave its marker behind; and
on a disk that reports no birth time a resumed old session is read from its start.

## Review round 1 (sonnet): 0 BLOCKER, 1 WARNING, 3 NIT
- clearInstallMarker would throw on a null path if called before the installed root is set: FIXED (guarded).
- NITs not changed: the fixture's assert names the exit handler; the 20 ms gap is below a coarse disk's birth-time
  resolution (fine on ubuntu and on a Mac); the shape check changes nothing on a Mac.

## Review round 2 (opus): 0 BLOCKER, 1 WARNING, 5 NIT
- With the split on, server.update-pause-6620 runs on a pull request only on ubuntu, through the Linux arm, with the
  Linux service check stood in for; its Mac path is then covered only by main's full Mac run. NOT CHANGED in code: that
  is the split's design (kosmos#10135) and holds for every file off the list. Said here and in the pull request.
- Two stale comments in startplugins, the fixture's assert placed after its resets, the list's alphabetical order:
  FIXED. The manipcheck gap widened to 50 ms and its comment says what each platform relies on.

## Review round 3 (sonnet): 0 BLOCKER, 1 WARNING (a duplicate of round 2's, deferred), 4 NIT. Converged.
