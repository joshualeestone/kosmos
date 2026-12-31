# kosmos#10544 poolup slice b3: the manifest's pool list

Parent plan: `.claude/plans/poolup-10544.md` section 5. Stacked on slice b2 (`poolext-10544`, c335d47114), which is
stacked on b1 (#12045). Server: kosmos-relay `coordinator/src/backup.rs` (`ManifestReq.pool_count`,
`PATH_MANIFEST_POOL`, `ManifestPoolReq`, `ManifestPoolResp`, `MAX_POOL_PER_MANIFEST`).

## In this slice
- `uploadManifest` takes `opts.poolCount` (0 to 1,000,000; absent, null or 0 is today's form, no field sent) and sends
  it as `pool_count` on the manifest grant. A bad count, or a hand-over pack with one, is refused before any grant.
- `poolListsUsedUp(out)`: a manifest grant's 429 whose message says the period's pool lists are used up (the relay
  gives it the same code as a manifests or bytes 429, so plan section 5 tells them apart by message).
- `poolBatchesOf(names)`: batches of at most 900 names, in order; null for anything but an array of 1 to 1,000,000
  distinct pool names.
- `askManifestPool(macRequest, manifestKey, names, declared, recordedBefore)`: one batch, signed afresh (askSigned
  signs a `replayed` one again once). Refuses before sending: no owner-shaped key, a count outside 1 to 1,000,000, a
  complete list, names not 1 to 900 distinct pool names, more names than are left, a body past 64 KiB.
- `parseManifestPool(data, declared, recordedBefore, batchLen)`: `pool_count` equals the declared count, `recorded` exactly
  recordedBefore + batchLen (one batch in flight, batches share no name, the relay adds a batch all or nothing; a batch
  whose answer was lost and is sent again reads the same), `complete` when it reaches the count. No batchLen: refused.
  Refusals carry the relay's code for the walk; a batch spends no allowance, so no `grantSpent`.

## Not in this slice
- The pending manifest record, its resume after lastRecordedBatch, and every outcome (stale extend and retry, abandon,
  pool-off for a day, weekly-mode): slice c, the walk.
- The switch (backuprun): slice d.

## Decided
- 900 names a batch, not the relay's 5,000: the plan's 64 KiB signed-body cap. A test asserts the largest batch, with a
  long manifest key, fits, and a control shows the cap check refuses one that does not.
- The batch function checks the answer against the Mac's own count, not the relay's: `pool_count` must be the count the
  Mac declared, so a relay answering for another manifest is refused.

## For slice c
- parseManifestPool needs recorded EXACTLY recordedBefore + batchLen, which a correct relay always gives while the walk
  sends batches in order and resumes after lastRecordedBatch (plan section 5). Never restart a list from batch 0: the
  relay would answer its whole count, which reads as a wrong answer (review b3 r5).

## Weakest premise
- The pool-lists 429 is told apart by the words "pool lists are used up" in the relay's message. If the relay rewords
  it, the period is read as overAllowance (today's behaviour) rather than marked; nothing is lost but the mark. A test
  pins the relay's current wording.
