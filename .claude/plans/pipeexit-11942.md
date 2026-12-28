# kosmos#11942: task list printers past 64 KB through a pipe

## Problem
engine/tasklist.js run as a command (install/kosmos prints task list --all, the compact lists, task show and task
files that way) wrote its lines and then called process.exit(). On a Mac pipe, everything past 64 KB was dropped and
the exit code was 0. Measured: 2000 open tasks across projects, 353,025 bytes to a file, 65,536 through | wc -c.

## Change
- One finish(out) for every verb: write, then process.exitCode, then return. The usage refusal does the same.
- A stdout error handler: EPIPE (a reader that stopped early, | head -1) ends with exit 0 and nothing on stderr; any
  other error is thrown as before. Without it, the exitCode change made | head -1 crash with an unhandled EPIPE
  (found in #11937's review round 3 on the same shape).
- Test: engine/tasklist.pipeexit-11942.test.js runs across and compact through a real pipe with 2000 rows, and with a
  reader that stops after the first chunk; and a refusal still exits 1 on stderr.

## Decided
- **One shared exit, not a fix per verb**, so a verb added later cannot bring the old exit back by copying a sibling.
- **show and files are not given big-input tests:** they go through the same finish(); their output is one task or
  one row per delivered file, and building a 64 KB files fixture means real files on disk to fingerprint.
- **Weakest premise:** that nothing calling these verbs relied on process.exit() to stop a pending timer or handle.
  The verbs are synchronous after reading stdin, so the process ends when the write drains.

## Verified
- New test 5/5. Controls: finish() back to process.exit -> 2 fail; EPIPE handler removed -> 2 fail; both restored.

## Review
- Round 1 (sonnet): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 1 NIT -> converged at 1 round. The NIT, recorded and not
  fixed: a hand-run `node tasklist.js files` on Windows with a path on an unlearned drive letter now waits for
  windrives' background PowerShell (10 s cap) after printing, where process.exit() abandoned it. No shipped caller runs
  that verb on Windows (the Windows CLI requires the module), so the wait cannot reach a person.
