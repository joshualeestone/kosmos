# cutterm-10086: the cut's sign-in read stops cleanly, and four tests stop sharing ports

Addresses #10086 and #10730.

## Why now

The test "a TERM to the cut during the read stops the reader and removes its temp file" was red on main twice in one day
(runs 48442346660 and 48526927705, both on a Mac). A release cut runs the same suite, so it can stop a cut.

## 1. The cut's script (tools/lib/cut-signin-ends.sh)

The INT and TERM traps stop the reader's process group, then the reader, then remove the temp file. The cut runs under
`set -e`. When the first kill had already ended the reader, the second found nothing, and the trap ended there: exit 1
instead of 143 (130 for INT), with the temp file left behind.

Each of the three steps now ends in `|| true`.

**In a normal cut that nobody stops, nothing changes.** The changed lines are the bodies of the two traps.

Measured in the shape release.sh uses (`set -euo pipefail`, the step as `( ... ) || echo`), with the reader gone before
the second kill:

| | exit of the step after TERM | temp file |
|---|---|---|
| before | 1 | left |
| after | 143 | removed |

Two new tests force that order, one for TERM and one for INT. Both fail on the old script.

## 2. Four test files

They free a `listen(0)` port and expect nothing to listen there. The system can hand the same number to the next server.
Three of them went red that way or in the same pattern on 2026-12-10 (#10730); `win32relocate` has the same shape as
`win32handoff`. They now use `test-support/closed-port.js`, which picks from below each system's usual
hand-out range.

The other places with the pattern are on branch `randomreds-10052`, after the release freeze. Splinter (the PM) asked for this
split, so that little changes the night before a cut.

## Weakest premise

That the two CI reds came from this order of events. The log shows the same exit code (1), and no other path in the trap
gives 1. The order itself was forced here, not seen: 150 plain runs on this Mac never hit it.

## Checks run

- The cut script's test family on a79ce21832 (the cut script has not changed since): 18 shell tests, then 261 and 365
  Node tests, no failures.
- The two new tests, 20 at a time for 100 runs after review round 1: 100 passed.
- Review round 1 (Opus) found that the INT test itself could go red under load, because bash 3.2 sometimes drops a
  single INT. The test now repeats the signal until the trap
  has started. A real ^C can be lost the same way during this step, today and after
  this change.
- The first CI run (dd4f203c51) was red in two Linux jobs, both from the new tests. test-support.closed-port.test.js did
  not start with tmpscope. And both signal tests crashed bash 5.3.9 (exit 139): they used `set -m`, with which any signal
  to this step crashes that bash, old script or new (25 of 25 each). Without `set -m` the real step ends 143, 25 of 25.
  The cut uses no `set -m` and runs on a Mac. TERM now runs without it everywhere; INT needs it, so it runs on a Mac only.
- After that, on a hosted Linux runner (run 48721107336, 10 at a time): TERM passed 50 of 50, and failed 50 of 50 on the
  old script. On this Mac, both tests passed 100 of 100, 20 at a time.
- Review round 3 (Opus) found that the repeat never happened: the step's own `kill -0` already counted as "started". Now
  only a `-TERM` does. With the first signal dropped on purpose, both tests pass on the second.
