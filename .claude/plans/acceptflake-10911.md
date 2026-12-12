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

## Weakest premise
A busy wait in a test. It ends after at most a millisecond on any clock that moves; on a frozen clock it would hang
rather than pass, which is the right failure.
