# kosmos#10544 poolup slice c2b: the pool-mode walk in backupsnapshot (prediction, extend pass, re-gate, storeBatch)

Parent plan: `.claude/plans/poolup-10544.md` sections 3 (EXTEND PASS, RE-GATE, WALK) and 1 (prediction). Stacked on c2a
(`poolwalk-10544`, PR #12068). Nothing passes `input.pool` until slice d (backuprun's section 2), and the coordinator's
`KOSMOS_BACKUP_POOL` switch is off, so no backup changes.

## In this slice
`takeSnapshot(input, deps)` gains POOL MODE, taken only when `input.pool` is given (with `input.poolNamingKey`):
`input.pool = { table, scanKey, owner, bucket, run, regate }`
- table: the loaded name table (the caller loads it, 2d).
- scanKey: the hex scan-rules key the caller computes (section 1); a stat entry under another key predicts nothing.
- owner, bucket: the member's `<org>/<account>` and the run's bucket (`{ prefix }` or null), as extendPass's ctx.
- run: `{ charge, worstCase, weeklyCost }`, storeBatch's running charge (changed in place).
- regate(r): the caller's re-gate (section 3), called once after the extend pass with `{ demoted, asked, remaining }`;
  true goes on, anything else ends the run.

In order, all before anything is uploaded except the extend pass's own spending:
1. Today's listing, unchanged, except that each listed file also keeps its `mtimeNs` and `ctimeNs` (bigint strings
   from the lstat the listing already takes).
2. PREDICTION: a listed file whose stat entry matches its size, mtimeNs, ctimeNs, ino and the run's scanKey predicts
   its entry's names (a SKIPPED entry predicts none). Everything else predicts nothing.
3. EXTEND PASS: extendPass (c1) on the predicted names, before any file is read. Its asked count is charged to
   run.charge.objects before the walk. Any ending ends the run.
4. RE-GATE: pool.regate({ demoted, asked, remaining }); not true ends the run before any upload.
5. WALK: today's reading, scanning and chunking, unchanged. Each chunk is named with the POOL naming key only (no weekly
   name, no weekly index: pool mode refuses an input.index). A name not yet in this run goes into the current batch as
   `{ name, seal }`, where seal() seals that piece under the pool naming key (sealNamedChunk), so a piece's bytes are
   held only until its batch is stored. A batch is sent to storeBatch when its plaintext reaches batchBytes, and at
   the end of the walk. Its ctx is `{ owner, bucket, epoch, floorMs: the manifest lock, period, demotedBefore }`, where
   demotedBefore is the extend pass's demoted names (c2a round 9 N1: a name the step-3 pass demoted and storeBatch's
   own extend demotes again is access at once). The bucket is fixed by the first answer naming one (storeBatch's
   bucketPrefix) and passed on to later batches.
6. Each proved name gives objects[name] = its key, its lock kept for the manifest's floor (the lowest lock).
7. THE MANIFEST IS SLICE c3. In this slice a pool-mode walk that finishes returns `{ ok: false, pool: { end:
   'noManifest' }, objects, lowestLockMs, files }` and asks for no manifest grant. c3 replaces that ending; it is
   unreachable from backuprun until d.

Every pool ending is `fail(because, { pool: { end, code? }, fallThrough: true })` with `end` one of storeBatch's or
extendPass's (`weekly`, `access`, `breaker`, `rotate`, `budget`, `poolOff`, `moved`, `member`, `newPeriod`) or
`regate`. fallThrough says the same tick runs today's weekly snapshot (P4). Mapping each `end` to the period's marks,
accessFaultSince and pool-off is slice d.

## storeBatch change (backuppoolwalk.js)
`ctx.demotedBefore` (an iterable of names, optional): seeds `demotedOnce`, so a name a caller's earlier extend pass
already demoted counts as demoted once.

## Not in this slice
- The manifest phase (pool naming key in the manifest, uploadManifest's floor, /manifest-pool, stale re-extends), the
  stat cache writes after a completed manifest, the pending manifest: c3.
- The probe, the gate, the run marks, the scanKey's computation, accessFaultSince, the 7-day pool-off, the fill: d.

## Decided
- D1: pool mode names chunks with the pool naming key only. Weekly names are not computed: nothing in a pool run uses
  them, and the fallback (a separate weekly snapshot in the same tick) names its own.
  Rejected: computing both, as slice (i) does, which seals nothing more but doubles the HMAC work for no reader.
- D2: the batch bound is the plaintext held by seal closures (batchBytes, 16 MiB today), not a count: storeBatch holds
  at most 16 sealed objects at a time itself (c2a), so plaintext is the only unbounded thing (c2a's Decided N5).
- D3: step 7's placeholder ending rather than a half-built manifest. Weakest premise: slice d could wire pool mode
  before c3 lands; a test asserts the noManifest ending, and c3's must change it.
- D4: the re-gate is a caller callback: the gate's arithmetic (2e) lives with the probe in d, and the snapshot only
  knows what the extend pass demoted.

## Checks to write
- Prediction: a matching stat entry predicts its names; size, mtimeNs, ctimeNs, ino or scanKey different predicts
  none; SKIPPED predicts none; a file not in the table predicts none.
- The extend pass runs before any file is read (a read counter at zero when it is asked), its asked count is charged.
- Re-gate false: no grant, no PUT, ending regate with fallThrough.
- Two weeks, same files (with a fake relay and bucket): week 2 PUTs no chunk bytes; every name extended once.
- A file read twice in one run (two paths, same content): one item per name.
- A name demoted by the extend pass and again by storeBatch: access, no third extend (the r9 N1 case, end to end).
- Batches: a walk past batchBytes sends more than one storeBatch call, and no call holds more than batchBytes of
  plaintext (seal closures counted).
- Every ending of storeBatch and extendPass reaches the caller as pool.end with fallThrough, nothing else changed.
- Pool mode with an index refuses before anything is spent; weekly mode (no input.pool) unchanged (the existing suites).
- noManifest: a finished walk asks no manifest grant.

## Review log
