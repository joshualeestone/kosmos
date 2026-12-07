# caselesswin-9689: caseless-10141 "review 7" runs on Windows

Card: kosmos#9689 (the nightly Windows run; this file's test was red on both tries).

## Cause

The test wrote a plist and a systemd unit by hand to stand for a leftover start job. On Windows the job is a
Scheduled Task, so no job existed, and create rightly answered with the removed-list words. The product was right.

## Fix

The job is written through test-support/jobfixture.js (`jobPath`, `jobFor`): a plist, a unit, or a task definition in
the sandbox behind the stand-in Task Scheduler. The test first asserts `nameHeld('leo').job`, so wrong words can
never again mean "no job was written". The stray-file check is a test of its own.

## What I got wrong first

Version 1 skipped the job half on Windows, claiming a test cannot write a task file. False: win32job.taskFilePath
keeps tasks under AGENT_WORKFORCE_LAUNCH in a sandbox, and the fixture writes them. Review round 1 found it. The skip
would have removed the only Windows run of this ordering check.

## Review

- Round 1 (Sonnet, blind): NOT CONVERGED, one blocker (the false diagnosis above). Fixed.
- Round 2 (Opus, blind, whole branch, head 4ff2590a20): CONVERGED. By reading: Windows WILL PASS. Nits not taken:
  the stand-in scheduler stays installed for the rest of the file (one later test, which reads only the workers
  folder); a live session named leo on the machine would give the "is running" words.

## Evidence

- Mac: 9 of 9, none skipped. Mutant (the job not written): the nameHeld guard is red.
- fixture-discipline.test.js: 20 of 20.
- Windows: a hosted Windows run on this head was started by a colleague (run 47794877639); its result goes on the
  card. Until it is read, Windows is reasoned, not measured.
