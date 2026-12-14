# kosmos#11057: exact file ids in filenotices.fingerprint (and the card's sweep)

**Posture:** production

## Problem
engine/filenotices.js fingerprint() checks that the name is still the file it opened by comparing dev/ino from
number stats. An NTFS file id is 64 bits; a number keeps 53, so two files made one after the other can share a number
id and a swapped-in file passes (PR #11049 windows shard 4: ino 18295873486506800 > 2^53). Same class as #7229/#9435.

## Done when
1. fingerprint() compares exact (bigint) ids of the open fd and the name; the kept ids are exact decimal strings
   (the notice is saved as JSON, which cannot hold a bigint).
2. A test that INJECTS a colliding pair (the #9435 pattern) fails on the old code on every platform and passes now.
3. The card's sweep list is read file by file; any comparison in the same class with a real consequence is fixed with
   a test; the rest are named in the PR with why they are left.

## Sweep result
- Already exact: diagnostics, store, installroot, securewrite, restoreworld, replyfile (callers pass bigint stats).
- FIXED: fileline.lineOf. Its own look and open compared number ids; the server caller passed sameOpenedFile, whose
  exact path needs inoExact on BOTH sides, but the opened stat had none, so it fell back to number ids. lineOf now
  looks with a bigint lstat, and takes deps.opened (server passes projects.exactOpenedStat).
- Left, with reason: logstamp (a collision only picks the wrong log path for a last-byte check or shares line-start
  state: a missing/extra blank line, cosmetic); pdfpreview sameFile (a collision makes it REFUSE "--out names the PDF
  itself", the safe direction); agyversion (a change detector that also needs equal size, mtime and real path).

## Validation
Targeted, through kosmos-scripts/no-schtasks-preload.cjs (the full suite makes thousands of real schtasks calls on
the Windows box): the new test, every existing test naming filenotices/fileline, and the policy suites
(engine.reachable, fixture-discipline, no-name-refs, tmpscope-first, separator-guard, windows-tests-1777,
coupling-audit). CI runs the full suite.
