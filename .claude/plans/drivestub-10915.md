# drivestub-10915: stub the drive-kind seam in cli.deliveredfiles-10880.test.js (kosmos#10915)

## Problem
The Windows arm of "#10880 Windows: a file mark on a closed task is recorded and said so" gives the Windows CLI no
`driveInfo`, so it asks engine/windrives.js (one PowerShell call) what kind of drive C: is. On a busy runner the call can
fail; the CLI then sends no path, and the test's doesNotMatch(/was not sent/) fails (#10907's Windows shard 1, 11:18Z).

## Call
Pass `driveInfo: () => ({ kind: 'local', share: null })` in the test's win(), the seam cli.task-files-8214 and
cli.task-files-win32-8227 already use. The drive-kind rules keep their own tests in 8227. Test-only; no product change.

## Rejected
- Retrying the PowerShell call in the CLI: a product change for a test's environment.
- Skipping the path assertions on Windows: it would stop checking that a closed task's mark sends its path.

## Weakest premise
That the probe failing is the whole cause. The CLI said so in its own words ("could not read what kind of drive C:
is"), so the stub removes exactly that branch. Proof only comes from the Windows PR job; this Mac never reaches the
drive check (its paths do not start with a drive letter).
