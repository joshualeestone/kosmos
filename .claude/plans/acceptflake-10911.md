# acceptflake-10911: the #10704 accept tests wait for the clock to pass the accept (kosmos#10911)

Addresses #10911 (filed by Baron; the same finding from Angel). engine/acceptbuild-10704.test.js:138 failed on #10806's CI
("a report made after the accept counts", false !== true, in 11 ms).

## The cause
`beforeAcceptOf` (engine/tasks.js) counts a check report as fresh only when `Date.parse(r.at) > buildAcceptedAt`. Two
tests write a report right after `acceptBuilt`; when both land in the same millisecond the fresh report reads as the
accepted build's. Two sites: line 138 (the one CI caught) and line 151 (same pattern, its count expects the report fresh).

## Decided
- **The engine stays as it is.** A report in the same millisecond as the accept reads as the accepted build's, so the
  agent is asked for a note: the safe side. Rejected: `>=`, which would let a report made just before the accept through.
  Rejected: a sequence counter on the task, which orders writes but changes the stored shape for a case no person can hit.
- **The tests wait** (`afterAccept`): read the stored `buildAcceptedAt` and spin until `Date.now()` is past it, at most a
  millisecond. Rejected: a fixed `setTimeout` (slower, and still a guess) and rewriting the stamp (it would test a
  hand-made state, not the accept).

## Proof
A probe clock (1 ms per 50 reads, then per 500) forces the writes into one millisecond. The old file fails at both sites,
the new one passes 8 of 8 each time. On the real clock the file and engine.reachable pass 16 of 16.

## Review 1 (Sonnet): converged, no BLOCKER or MAJOR
- Confirmed: both stamps come from `new Date().toISOString()`, so after the wait the report is at least a millisecond later.
- Confirmed: keeping the strict `>` is the safe side.
- Taken (NIT): the wait is capped and fails by name ("the clock did not move past the accept") instead of hanging. Measured
  under a frozen probe clock.
- Checked by me: server.acceptbuild-10704.test.js stubs acceptBuilt and writes no report, and web.acceptbuild-10704.test.js
  calls neither, so the two engine sites are the only ones.

## Weakest premise
A busy wait in a test. It ends within a millisecond on any clock that moves forward. A wall clock stepped backwards inside
that millisecond could still race, which a test can live with.
