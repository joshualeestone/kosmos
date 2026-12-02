# hjsetup-9718: heavyjobs-9217 setup records are checked (kosmos#9718)

## Finding
`engine/heavyjobs-9217.test.js` failed once in CI ("a record judged without a read was deleted", length 9 not 10) while its ps-count control (8) and the hidden assertion passed.

Under `withProcesses` (pidAlive true, processStart 'A' for every pid), `live()` can drop a record only if it has no recorded start and is aged, or a read returns null or a different start. Every record in that test has pidStart 'A', so no product drop is reachable. The reading that fits all three assertions: one of the nine setup `hj.start()` calls returned { ok: false } and was never checked, leaving 9 records. 8 are read, 1 is hidden, and the length is 9.

## Change (test only)
- `setupStart(opts)`: asserts a setup start succeeded, naming the agent and its `because`. Used by the four nine-record setup loops of the kosmos#9222 tests.
- The failing test asserts 10 records are in the file before the read (a control).

## Not changed
No product code. Why a setup start could fail on a loaded runner (a lock or an atomic write) is not proven. The next red names it instead of reading as a product drop.

## Proof
- green: 44/44.
- mutant (one setup label made invalid): fails as "setup: the record for a3 was not written: ...".
