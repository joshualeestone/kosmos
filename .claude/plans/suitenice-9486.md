# suitenice-9486: a full suite runs below the live board (kosmos#9486, item 1)

## Why
Josh was locked out of this Mac's board at 10:37 on 2026-11-30: its loop was starved up to 58 s at a time, and nothing here is
prioritised.

## Plan
- [x] tools/lib/suite-nice.sh: nice 10 for a suite that took a queue turn; run-tests.sh calls it and says so.
- [x] Tests.
- [ ] Measure it (a load test in the queue), full validation, PR.

## Decisions
- Not a run holding the machine claim: a release cut's suite must not lose the CPU to anything else. A suite run inside a
  queued-heavy turn holds that claim too, so it is not lowered either (a limit, not a choice).
- Not the relay CI runner's jobs (its plist) or hand-run work: outside run-tests.sh. The load that tipped both stalls was
  hand-run, so this alone would not have prevented them.
- Weakest premise: that priority helps a starved board at all; measured before merging.
