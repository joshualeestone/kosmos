# kosmos#10544 poolup slice c3: the pool run's manifest, its pool list, and the stat cache writes

Parent plan: `.claude/plans/poolup-10544.md` (VERSION 5.23) P1, P4, section 1 (STAT CACHE, NAME TABLE), section 3 (its
last paragraph, the manifest floor), section 5 (the manifest and its pool list). Stacked on c2c (`poolmode-10544`, PR
#12119), which is merged: this branch (`poolseal-10544`) is at origin/main 236b4ab93a, which contains c2c's head
(8cc16a7e44). Every kosmos citation below is at 236b4ab93a. The relay was READ ONLY, nothing fetched: the main
checkout `/Users/agent1/work/kosmos-relay` is at dce648b595 (2026-12-14) and has no /manifest-pool at all, so every relay citation
is at the ref already on disk, `origin/main` = ba024b3fe6 (2027-01-01), read with `git -C /Users/agent1/work/kosmos-relay show`.

## The split (decided)

c3 is too big for one reviewable PR. It has two halves that share nothing but the hash, and only one of them talks to
the relay:
- **c3a (this plan, in full):** the manifest phase of a pool run. The pool hash, the manifest built from `stored`, the
  manifest grant and PUT through uploadManifest (floor = the lowest PROVED lock), the PENDING MANIFEST, the pool list
  through askManifestPool with every outcome (complete, stale extend-and-retry, abandon, pool off, member, transient),
  and the table writes after a COMPLETE list. It replaces c2c's `noManifest` ending. `lastSealed` stays REFUSED in
  pool mode, exactly as c2c left it (backupsnapshot.js:205-206), so no pool run can reach an unchanged check.
- **c3b (sketched under "c3b" below, planned in full after c3a merges):** accept `lastSealed` in pool mode and give a
  pool run its UNCHANGED answer, with the stat cache alone written. Small, no relay request, and it can only be
  tested for real once c3a makes pool manifests (and so pool sealed hashes) exist.

Reason for this order: c3b's check compares against a pool hash only c3a can produce, and c3a keeps c2c's D7 premise
true by construction (no pool run passes a lastSealed, so the order question c2c raised never arises in c3a).

## What finished looks like (c3a)

With `input.pool` given (still only by tests; production passes none until slice d), a pool run whose walk stores every
name now seals a manifest that names ONLY pool keys, uploads it with the lowest PROVED lock as its floor, sends its
distinct pool names in batches of at most 900 until the relay counts the list complete, then writes the run's stat
entries and the manifest's names into the loaded table (in memory; slice d compacts it to disk before the state file
records the run) and answers `ok: true` with the pool hash as `sealedHash`, shaped like a weekly stored answer, so
backupstate.withRun records it as the period's last completed manifest. Every other ending still falls through
(`fallThrough: true`), now with the manifest phase's own ends. A restore (#12031) opens the manifest with its own
carried naming key and reads each chunk at its pool key.

## 1. Where the phase sits, and what it replaces

- c2c's terminal ending is at backupsnapshot.js:1573-1577 (`poolEnd('noManifest', ...)`), after the walk's last
  `poolFlush` (:1541-1545), the estimate backstop (:1549), the skipped chunks loop (:1551-1560), `nothing` (:1561,
  judged on `stored`) and the period check (:1566-1572). c3a replaces ONLY that ending. Everything before it keeps its
  order and its ends. `noManifest` is removed from the end list (c2c section 2) and from takeSnapshot's doc comment
  (:893-894).
- The pool manifest phase runs in this order (each step names its section below):
  1. release what the phase no longer needs (section 8: `prows`, `vrows`, `items`, `queued`);
  2. every chunk a file names is in `stored` (section 2);
  3. the distinct pool names fit MAX_POOL_PER_MANIFEST (section 2);
  4. the pending demotions re-gated (section 3);
  5. build the manifest and its pool hash (section 2);
  6. the manifest's bytes charged against the run (section 3);
  7. seal (sealOffThread, :1600-1602, unchanged), `deps.beforeManifest` (:1606-1608, unchanged);
  8. putManifest with the pool options (section 4), its outcomes (section 4), the key check (section 4);
  9. the pending manifest saved (section 5), the list sent (section 5), its outcomes (section 6);
  10. on COMPLETE, the table writes (section 7) and the ok answer (section 9).
- The weekly path from :1578 on is untouched. The two paths share sealOffThread, beforeManifest, putManifest and the
  key check by calling the same code, not by merging branches: the pool phase is a separate block ending in its own
  returns, so a weekly answer cannot pick up a pool field.

## 2. The manifest (P1) and its hash

- Chunks: for every `files[i].chunks` name (the walk builds `files` in pool mode too, :1533-1539), `name in stored`
  must hold; a miss ends `weekly` ('a chunk the manifest names has no stored key', mirroring :1557). It cannot miss
  today (every queued item is stored or the run already ended, :1423-1433), so this is a guard, as the weekly loop is.
- The list: `poolList = Object.keys(stored)` (distinct by construction: `stored` is keyed by name, :1387). More than
  MAX_POOL_PER_MANIFEST (1,000,000, backupupload.js:961) ends `weekly` before anything is sealed (uploadManifest would
  refuse it at :1244 only after the seal's seconds). Weakest premise: slice d's gate refuses such a tree before the
  walk; here it is only a guard against spending a seal.
- The manifest, the weekly one's shape (:1579-1589) with the pool's key and names:
  `{ format, takenAt, namingKeyId: namingKeyIdOf(poolNamingKey), namingKey: poolNamingKey.toString('base64'), files,
  objects, redacted, skipped, skippedNotListed }`, plus `memberProof` when a proofKey is given, as today. `objects` is
  a plain object `name -> stored[name].key` (the SAME key strings `stored` holds, so it adds slots, not strings).
  Nothing from `input.index` or the weekly naming key enters it (P1; c2c D14 already keeps index.get out of the pool
  walk). restore's manifestNamingKey (backuprestore.js:102-115) then takes the carried pool key, and restorefetch's
  keyProblem with `{ pool: true }` (restorefetch.js:65-70, :264) accepts each pool key.
- D1, the pool hash: `poolContentHash(ctx, memberPk, poolKeyId, m)` = sha256 of
  `JSON.stringify(['pool', String(ctx.epoch), pk, poolKeyId, m.files, m.redacted, m.skipped, m.skippedNotListed])`,
  beside contentHash (:939-945), which is NOT changed. It covers the pool naming key id and, through `files[].chunks`,
  the pool names (parent P4 "THE HASH SEPARATES THE TWO KINDS"). The leading `'pool'` makes the two hashes disjoint
  even if a caller ever passed the same key as both naming keys (the weekly array starts with the epoch, a digit
  string). Rejected: changing contentHash to take a kind, which would change every stored weekly hash once and make
  each Mac seal one extra weekly manifest after the upgrade for no gain. Weakest premise: that `objects` and the keys
  need no coverage: a pool key is a function of ctx (org, member, epoch, all in the hash or in ctx.epoch) and the name
  (poolKeyOf, :186), so equal names give equal keys; a different bucket is a rotation, which changes the key id.
- The ok answer carries `sealedHash: poolContentHash(...)`, so withRun (backupstate.js:570) keeps it as the period's
  `sealed`. In c3a nothing compares against it yet (lastSealed refused); c3b does.

## 3. Before any manifest request: the re-gate and the charge

- D2, the pending demotions: a file demotion still pending at the walk's end (c2c section 7, the list c2c answered as
  `pool.pendingDemoted`) is handed to the walk re-gate (`poolRegate('walk', pendingDem, 0)`, :1165-1174) BEFORE the
  manifest grant, exactly as poolFlush does before a storeBatch call (:1392-1396), and `roomLeft` is judged first when a
  full figure arrived since the last check (`roomDue`, :1390). c2c's D8 premise says any later relay request in the walk
  must re-gate before it; the manifest grant and the stale extends are such requests. So `pool.pendingDemoted` is
  consumed here and no longer answered. Weakest premise: that d's re-gate arithmetic prices a demoted file's weekly
  cost the same whether it arrives before a storeBatch or before the manifest; the view is the same shape, so d cannot
  tell them apart, which is the point.
- D3, the manifest bytes: parent section 3 says the running charge includes the manifest grant and the stale
  re-extends, which the gate's worstCase reserved. After sealing, with `size = sealed.length`:
  `run.charge.bytes + (MAX_REGRANTS + 1) * size > run.worstCase.bytes` ends `budget` with no grant asked (manifestAsks
  0); so does `!roomLeft(lastRem, lastAt, run.charge, run.worstCase, run.weeklyCost)` (backuppoolextend.js:102-109).
  Each grant request then adds `size` bytes to `run.charge` when it is counted: the pool phase passes putManifest a
  deps copy whose `onManifestAsk` calls takeSnapshot's counter (:913-917) and then charges. Charging all four up front
  would over-report the charge on the answer; charging per ask matches what the relay may have taken (it charges the
  size on each granted request, relay backup.rs:2066-2081, backup_grant_manifest). Weakest premise: the relay charges no OBJECT for a
  manifest (it has its own manifest allowance, MEMBER_MANIFESTS_PER_PERIOD), so only bytes are charged here.
- The seal happens before the charge check because the check needs the sealed size; the seal spends nothing.

## 4. The manifest grant and PUT, and their outcomes

- `putManifest(dPool, sealed, { bucket: state.pool.bucketPrefix, chunks: Object.values(stored), epoch: ctx.epoch,
  snapshot: ctx.snapshot, poolCount: poolList.length })`. `Object.values(stored)` hands over the `{ key,
  lockedUntilMs }` objects `stored` already holds (no copies). uploadManifest takes the EARLIEST lock itself
  (backupupload.js:1198-1220) and refuses a grant whose lock passes it (:1234, :1275): that is the parent's "lowest lock
  of its PROVED names as its floor" (section 3), with no new code. Every lock in `stored` is at least ctxManifestLock
  and at most the clock plus LOCK_MAX_MS and an hour (c2c, :1428-1429), the same bounds uploadManifest checks (:1216-1217).
- No bucket: `state.pool.bucketPrefix` null at this point (no pass, grant or HEAD answer named one and none was given)
  ends `weekly` before the seal. Weakest premise: unreachable in practice, since a run whose every name was PROVED past
  the floor had an earlier run that learned the bucket, and d passes the block's bucket. The bucket string has the
  weekly `bucket`'s shape (both come from checkOne's prefix, backupupload.js:284, via parsePoolGrant :660-662 and
  parseGrant), which the bucket test at :1190 needs.
- The manifest goes to the same bucket as the pool chunks: the relay presigns chunk, pool and manifest uploads through
  one `store` (relay backup.rs:1572-1593 and :2120-2127), so parseManifestGrant's otherBucket (:1083) fires only on a
  real move.
- Outcomes of `m` when not ok (the weekly mapping is at backupsnapshot.js:1611-1635; the pool one is new and ends
  through `poolEnd`, so every one falls through with reason failure):
  | m | end | carried |
  |---|---|---|
  | `poolListsUsedUp(m)` (backupupload.js:982-984; relay :2056-2060, :2104-2108) | `poolLists` (new end: d marks the period) | code |
  | code `backup_pool_off` (relay :2040-2045) | `poolOff` | code |
  | `otherBucket` | `moved`, moved: 'bucket' | |
  | `otherEpoch` | `moved`, moved: 'epoch' | |
  | a member code (own_lineage, org_consent_changed, backup_not_member, and the rest of STATE_CODES, backuppoolextend.js:77-78) | `member` | code |
  | `outlastsChunks` with a period boundary passed since `t` (the weekly test, :1616) | `newPeriod`, pool.newPeriod | |
  | anything else: backup_quota (manifests or bytes), retryLater, unsure, outlastsChunks otherwise, a refused PUT | `weekly` | code, unsure |
  The endOf classifier is NOT reused for the grant: it reads every other 4xx as an access fault (backuppoolextend.js
  :144-147), and a manifest grant refusal says nothing about bucket access.
- The key check (:1636-1642) with `poolOwner` for `owner` (the pool path never sets `owner`, :1071). A key in another
  period ends `newPeriod` with `pool.newPeriod`, `pool.grantSpent` and a TOP-LEVEL `chargedPeriod` (D5); any other bad
  key ends `weekly`. Nothing is listed for such a manifest: it stays in the bucket with a declared count and no list.

## 5. The pending manifest and the list

- D4, the pending record: the moment putManifest answers ok and the key check passes, `table.setPending({ manifestKey,
  period: ctx.period, epoch: ctx.epoch, memberKeyId: mkid, bucket, names: poolList, poolCount })` (memory only;
  backuppooltable.js:571-576). It DEPARTS from the parent's field list (section 5) in two ways:
  - no copy of the run's stat entries: the pending record exists only inside the run that saved it (every load
    discards it, backuppooltable.js:20-21), so the entries are already in memory (`state.statEntries`) and a second copy
    of 500,000 entries would only raise the heap the memory gate measures;
  - no `lastRecordedBatch` in the table: the resume point is a local counter of the list loop, since nothing ever reads
    the table's pending but eviction (namesOf, backuppooltable.js:179-184) and a compaction's `q` line, which the next
    load discards. Writing it per batch would re-copy the whole record about 1,100 times at 1,000,000 names.
  Weakest premise: that no later slice resumes a pending manifest from disk; the parent forbids it ("any pending
  manifest found at the start of a run is discarded"), so a slice that wanted it would have to change the parent.
- setPending today deep-copies through JSON (backuppooltable.js:575), which at 1,000,000 names makes about 90 MiB of
  new strings. c3a changes it to copy the record's fields and `names.slice()` (the array copied, the immutable strings
  shared), after the same validation (:572-574). Same result for every caller (the record's values are strings and
  integers), and a caller's later change to its array still cannot reach the table.
- Batches: `poolBatchesOf(poolList)` (backupupload.js:968-974); null (it cannot be, the names are distinct pool names)
  ends `weekly`. One batch in flight, `recordedBefore` starting at 0, each `askManifestPool(deps.macRequest, m.key,
  batch, poolList.length, recordedBefore)` (:1013-1026); `replayed` is re-signed once inside askSigned (:1053). An ok
  answer sets `recordedBefore = r.recorded`. parseManifestPool's exact rule (:994-1005) refuses any answer but
  `recordedBefore + batch.length`, so a list is never restarted from batch 0 (the b3 plan's "For slice c" note).
- COMPLETE is `r.complete === true` on the LAST batch. A last batch answered ok and not complete cannot happen under
  the exact rule; if it did, the run ends `abandon`.
- The list loop lives in a new module `engine/backuppoollist.js`, `sendPoolList(deps, table, list, ctx, run)`, as c2a
  and c1 put storeBatch and extendPass in their own modules, with a test seam `deps.poolSendList` in takeSnapshot's
  contract beside c2c's (:902-903). It answers `{ ok: true, complete: true, recorded }` or `{ ok: false, end, because,
  code?, remaining?, chargeAtRemaining?, demoted }`; like storeBatch it never rejects.

## 6. The list's outcomes (parent section 5)

- D6, one classifier for a /manifest-pool refusal, `listEnd(out)` in backuppoollist.js, by code (relay
  manifest_pool, backup.rs:2174-2293):
  | refusal | handling |
  |---|---|
  | `backup_pool_stale` (:2268-2279) | the stale rule below |
  | `backup_pool_budget` (:2240-2248), `backup_bad_size` (:2218-2222, :2262-2265, :2289-2292), `backup_bad_hash` (:2200-2209, :2228-2236) | ABANDON, end `abandon` (new end) |
  | `backup_pool_off` (:2192-2196), or a because with `does not sign POST "/v1/org/backup/manifest-pool"` (relay crates/tunnel/src/coordinator.rs:886) | ABANDON, end `poolOff` |
  | a member code (STATE_CODES) | ABANDON, end `member`, code |
  | retryLater, no status, a 5xx or 408, `replayed` after the re-sign | ABANDON, end `weekly` (transient) |
  | anything else (another 4xx, a 3xx, an answer parseManifestPool refused) | ABANDON, end `abandon` |
  Not an access fault, unlike the extend's other 4xx: parent section 5 names none for the list, and the list route
  touches no bucket. Weakest premise: the tunnel text. Extend and manifest-pool were added to the connector's signed
  list together (coordinator.rs:802-803), and slice d's probe already treats a connector that does not sign /extend as
  pool off, so this arm is defensive.
- The STALE rule (parent section 5): on the first `backup_pool_stale` for a batch, that batch's names are EXTENDED
  whatever their lock (two /extend calls for 900 names, EXTEND_BATCH 500), every retention request sent, then the SAME
  batch is sent again with the same `recordedBefore` (once). It goes through extendPass with a new option:
  - D7, `ctx.force === true` makes extendPass send every PROVED name of `predicted` whatever its lock: its one filter
    call (backuppoolextend.js:178, `shortNamesOf(table, predicted, ctx.floorMs)`) passes `Infinity` as the filter floor
    when forced. Answers are still checked against `ctx.floorMs` (askExtend, parseExtend :760), so a forced extension
    must still reach the manifest lock. Reason: a stale name is by definition one the Mac holds PROVED past the floor
    (or it would have been extended in the walk), so the unforced filter would send nothing and the retry would be
    stale again. Rejected: a second extend function, which would duplicate the 403 rules (c1). Weakest premise: that a
    name the relay calls stale but the Mac holds PROVED past the floor exists at all (a row whose retain_until is
    below what the Mac recorded); if it never does, the arm only costs its test.
  - Charged as the pass is (backupsnapshot.js:1216-1221): `run.charge.objects + batch.length > run.worstCase.objects`
    ends `budget` before any /extend is sent, and `roomLeft` is judged first; the names extendPass did not ask are
    given back. The parent's worst case reserves one object per listed name for this (2e). Its `demoted` join
    `state.pool.demotedNames` (c2c section 2: every extend answer counts), and its full `remaining` replaces the last
    figure at the charge after it, as the pass's does (:1231).
  - Any name of the forced pass demoted (`unknown` or NoSuchKey): ABANDON, end `abandon`; extendPass has already made
    it a CANDIDATE with its proved seal (table.demote). Any failing end of the forced pass keeps its own end
    (`calleeEnd(xr, POOL_PASS_ENDS)`, :156-158), so an access fault there is still `access`.
  - A SECOND stale on the same batch: ABANDON, end `abandon`, and every name of that batch is demoted
    (`table.demote`, journaled), so the next run HEADs them. A demote that fails is ignored (the name stays PROVED; the
    next run's stale answer finds it again).
- Every ABANDON and every end after the pending record was saved clears it (`table.setPending(null)`), in a `finally`
  around the list, so a throw in the list clears it too. An ABANDON writes no stat entry and no manifest names
  (section 7). By P4 the period then goes weekly; that mark is d's.

## 7. The table writes after a COMPLETE list (parent section 1, STAT CACHE; section 5 "recorded")

- ONLY after the last batch answered complete, in this order, all in memory (backuppooltable.js:558-576):
  1. `table.setPending(null)`;
  2. `table.setManifestNames(poolList)` (the last completed manifest's distinct names, kept from eviction);
  3. unless `state.statEntriesDropped`, `table.setStat(e)` for every `e` of `state.statEntries` (each written whole);
  4. for each listed file that got NO entry this run, a table entry for its path whose size, mtimeNs, ctimeNs or ino
     differs from the listing is dropped (`dropStat`; parent section 1 "A file listed again with a different stat
     drops its entry"). A file whose stat is unchanged keeps its entry (a run with no known-secrets tag writes no
     entries at all, and must not wipe a cache that is still right).
- D8, memory in c3a, the file and the state file in d: slice d owns the table's compaction (c2c "Not in this slice")
  and the state write (withRun through backuprun), so d compacts (which writes the `s` and `m` lines,
  backuppooltable.js:635-640) BEFORE it writes the state file that records this manifest: that is the parent's "in the
  table, then the state file". c3a cannot order the two itself, because it writes neither file. Weakest premise: that d
  compacts before withRun; if d wrote the state first and crashed, the state would name a manifest whose names the
  table does not protect from eviction for one run, which costs at most re-proving those names by HEAD, never a backup.
- Any throw in steps 2 to 4 is caught: the answer stays `ok: true`, with `pool.statsWritten: false`. The manifest and
  its list are complete on the relay; failing the run there would make its weekly fallback store a second, redundant
  backup. On success `pool.statsWritten: true`.

## 8. Memory (the slice d gate)

- The gate (parent "Order of work" d, Baron 01-01): d may not turn pool mode on until the three-names-per-file heap at
  500,000 files is under 1 GiB; c2c measured 1601.8 MiB there (1085.2 at the gate), and 967.8 MiB at ONE name per file
  at its noManifest end (poolmode-10544.md, review round W2 M1).
- c3a ADDS a new peak after the walk, the same one the weekly run already pays at its manifest, while the pool run
  still holds its table and stat entries: the manifest JSON string (up to the JSON budget, 153.6 MiB for a plan,
  backupsnapshot.js:106), the seal and uploadManifest's copy of it (external memory, :1178), uploadManifest's key sets
  (`avoid`, `chunkKeys` and the `owners` array of one owner string per chunk, backupupload.js:1197-1229: all linear in
  names), the `objects` map, `poolList`, `poolBatchesOf`'s distinct-check Set, setManifestNames' Set, and the pending
  record (after D4's slice change, an array of shared strings).
- What c3a does about it: before step 2 of section 1 it drops its references to the prediction rows and their frozen
  views (`prows = vrows = null`), the batch queue and the queued Set: c2c counted rows and views inside the pool's 320 MiB
  extra at 500,000 files, and nothing after the walk reads them (the names test and the re-gates are done). It changes
  nothing in uploadManifest (that is the weekly path too).
- M2, how c3a measures it (a measurement recorded in the PR and in this plan's review log, not a test): c2c's M1
  harness (node --expose-gc, process.memoryUsage after two gc calls, trees in the session scratch folder, deleted
  after), extended past noManifest with an in-memory relay answering the manifest grant, the PUT and the list. Heap and
  heap plus external at four points: the walk's end (c2c's noManifest point), after the seal, after putManifest, after
  the list completes. Trees: (a) 500,000 files x 1 name (c2c's row, so the delta is read against 967.8 MiB); (b)
  333,334 files x 3 names (about 1,000,000 names, the largest list a manifest may declare); (c) 500,000 files x 3
  names, recording WHERE it ends (it passes MAX_POOL_PER_MANIFEST, and likely the JSON budget before that, so section
  2's guard or today's tooManyPieces should end it before any seal). The PR states each peak and its delta over the
  walk's end, in MiB.
- STOP-FOR-REVIEW: c3a does not turn anything on, so a figure over 1 GiB does not block c3a's merge; it is stated, and
  the gate line in the parent's "Order of work" d is rewritten in the same PR to say the gate is judged at the
  MANIFEST PHASE PEAK (the new highest point), not at the walk's end. If (a)'s peak exceeds c2c's figure by more than
  128 MiB, the PR also carries the one change measured to cut it most (candidates: uploadManifest computing owners in
  its first loop instead of `[...avoid].map(ownerOf)`; passing the pool list to poolBatchesOf without its Set), each
  with a check that the weekly path's answers are unchanged.

## 9. The answers, and the allowlist c2c asked c3 to revisit

- D9, an ok pool answer is a stored snapshot: `{ ok: true, manifestKey, sealedHash, files, skipped, skippedList,
  uploaded, reused, added (empty), bucket (state.bucket, the index's), sealedInProcess?, manifestAsks, askedAt?,
  statEntries | statEntriesDropped, pool: { end: 'complete', fallThrough: false, reason: null, poolCount,
  statsWritten, bucketPrefix, charge, demoted, because: undefined } }`, the weekly ok answer's keys (:1645) minus
  poolNames. poolAnswer (:228-241) does NOT apply the allowlist or the fixed sentence to it: `moveAll` (:232) becomes
  `sp.past && pool.end !== 'precheck' && pool.end !== 'complete'`. Reason: backuprun reads `ok === true` as a stored
  snapshot (backuprun.js:290), withRun keeps `sealedHash` only from `ok && !unchanged` (backupstate.js:570), and
  personalbackup reads skipped and skippedList on an ok run (personalbackup.js:629); under `pool.*` none of them would
  see it. withRun over it changes no index (added empty, bucket the index's) and sets `sealed` to the pool hash.
  Weakest premise (c2c's, section 2): that nothing c3 adds needs a key the allowlist moves; checked for the ok answer
  here, and for the fall-through answers in D5.
- D5, `chargedPeriod` joins POOL_TOP_KEYS (:152). It moves the run's manifest request count to the week the relay
  charged (backuprun.js:297-310), which is bookkeeping that must hold for any run that sent requests, pool or weekly,
  not a weekly behaviour of the kind D17 of c2c keeps off the top (newPeriod and grantedPeriod still go under
  `pool.*`). `grantSpent` and `unsure` stay moved: no reader of a snapshot answer takes them (grep of backuprun,
  backupstate, backupjob, backuptick, personalbackup at 236b4ab93a). Weakest premise: that slice d runs its
  fall-through through the same chargedPeriod handling before the fallback re-reads the period record (parent P4).
- The new ends: `poolLists`, `abandon`, `complete`; every fall-through end keeps c2c's shape (`fallThrough: true`,
  reason failure, the fixed sentence, the callee's sentence in `pool.because`). `pool.stored` and
  `pool.pendingDemoted` are no longer answered (D2; `stored` is consumed by the manifest).
- `pool.demoted` still counts extend demotions only (c2c D15), now including the stale rule's forced pass and the
  second-stale demotions, so d's P4 "drop sealed when a name was demoted" sees them on a fall-through.

## 10. Reachability, sourcehash, and production

- engine.reachable.test.js: the excuses for poolListsUsedUp, poolBatchesOf and askManifestPool (:29-31) come off (c3a
  calls all three). storedMatches' excuse (:28) says c3 "either calls it there or removes it": c3a adds no pool PUT
  path (the manifest PUT is uploadManifest's), so the excuse is rewritten to say so and to name slice d's fill, which
  reuses storeBatch, as the slice that removes it or calls it. sendPoolList is called from backupsnapshot, so it needs
  no excuse.
- sourcehash-10544.test.js: `backuppoollist` is a new direct require of backupsnapshot (a SCAN_RULES_MODULES module),
  so it goes in EXEMPT with its reason (it sends names already decided and reads no file bytes), as c2c did for
  backuppoolwalk and backuppoolextend; the fresh-process load test (backupsnapshot-statentries2-10544.test.js) also
  requires it in the child and keeps asserting none of the pool modules loads the table or the state.
- backuprun is unchanged; pool mode stays reachable only through `input.pool`. stripState (backuprun.js:175-180)
  already removes statEntries; no production answer carries `pool`.

## Decided (index)
D1 the pool hash, tagged, contentHash untouched (section 2). D2 pending demotions re-gated before the manifest grant
(section 3). D3 manifest bytes charged per ask, four reserved before the first (section 3). D4 the pending record
without stat entries or a persisted batch counter; setPending copies by slice (section 5). D5 chargedPeriod top-level
(section 9). D6 one list classifier, no access faults (section 6). D7 extendPass `force` for the stale rule (section 6).
D8 table writes in memory, compaction and state in d (section 7). D9 the ok pool answer shaped as a weekly stored one,
outside the allowlist (section 9). D10 the split (top): c3a keeps lastSealed refused.

## Where the parent and the code disagree, and the call
- Parent section 5's pending record holds "the run's stat entries" and "lastRecordedBatch": D4 keeps neither in the
  table (memory and no reader).
- Parent section 5 names no re-gate before the manifest; c2c's D8 premise requires one (D2).
- Parent section 1 has every stat step of a pool run in the pool run; the table FILE steps are d's (D8).

## Not in this slice
- c3b: lastSealed accepted in pool mode; the pool UNCHANGED answer; the stat cache alone written on it.
- d: compaction of the table (every 5 minutes and at the end) and its order before the state write; the state write
  itself; the period marks for `poolLists`, `abandon`, `poolOff` (a day) and P4's weekly mode; accessFaultSince from an
  `access` end; rotation on `moved: 'bucket'`; dropping `sealed` on a fall-through with demotions; the gate and re-gate
  arithmetic (including the stale reserve and four manifest grants' bytes); the fall-through run; the probe; the fill;
  the table load; any production caller. And the memory gate itself (section 8), now judged at the manifest peak.
- The drill (parent e).

## Checks to write (c3a)
Every check runs through takeSnapshot with c2c's fake relay extended by three routes (the manifest grant, the manifest
PUT on the fake fetch, /manifest-pool) unless it names a module. Each CONTROL can give the dangerous answer.
- C1 Hash: poolContentHash differs from contentHash over the same manifest content, including when the pool key id is
  given equal to the weekly one; contentHash over a fixed manifest equals a pinned hex vector (weekly unchanged); the
  pool hash is stable over two calls. CONTROL: the mutant without the `'pool'` tag: the equal-key arm collides, red.
- C2 End to end: two files, three distinct names, one repeated piece. The manifest grant body carries `pool_count: 3`;
  the sealed manifest (opened in the test with backupformat.js openSealedBody, :306) has `namingKeyId` the pool key's id,
  `namingKey` the pool key, `objects` naming exactly the three pool keys (`/pool/[0-9a-f]{64}$`), no weekly key, files'
  chunks the pool names; the list arrives as one batch of 3; the answer is ok, end complete, fallThrough false,
  `sealedHash` the pool hash, top-level keys equal to a weekly ok answer's minus poolNames; restore's
  manifestNamingKey on the opened manifest returns the pool key. CONTROLS: an input.index holding a weekly entry for the
  repeated piece leaves objects unchanged (mutant: fill objects from index.get, red); a mutant writing the weekly
  namingKeyId makes manifestNamingKey answer null, red.
- C3 Floor: one stored name PROVED at a lock equal to ctxManifestLock, the rest later: uploadManifest is reached (spy
  on deps.uploadManifest: chunks are exactly Object.values(stored), same objects). A fake manifest grant locking one
  ms past that lowest lock ends `weekly` with outlastsChunks under pool, manifestAsks 1. CONTROL: the same grant at the
  lowest lock completes.
- C4 Batches: 1,801 names give three batches (900, 900, 1) with recordedBefore 0, 900, 1800; a `replayed` on batch 2 is
  re-signed (a new nonce) and batch 3 still starts at 1800. CONTROL: a fake answering recorded 1800 after batch 1 ends
  `abandon` (parseManifestPool refuses it); a mutant restarting the list at batch 0 after the replay is red.
- C5 Pending: setPending (spied) gets a record exactly once, after the fake PUT answered 200 and before the first
  batch, with names equal to the list and no stat entries, then null on complete, on abandon, on a transient and when
  sendPoolList throws (seam). CONTROL: a run whose manifest PUT is refused never calls setPending with a record;
  mutant: setPending before putManifest, red.
- C6 Stale: batch 2 of a 1,800-name list (every name PROVED past the floor) answers backup_pool_stale once: two
  /extend calls (500 and 400 names) carry exactly batch 2's names, every retention PUT is sent, batch 2 is sent again
  with recordedBefore 900, the run completes, `pool.charge.objects` rose by 900. Arms: (a) one name answered `unknown`
  in the forced pass: end abandon, that name a CANDIDATE, `pool.demoted` 1, no setStat; (b) a second stale: end
  abandon, all 900 names demoted (table.demote called for each); (c) worstCase.objects one short of charge plus 900:
  end budget with ZERO /extend calls. CONTROL: a mutant dropping `force` sends no /extend in the main arm and the retry
  is stale again, red.
- C7 extendPass force (engine/backuppoolextend tests): with force, PROVED names locked past floorMs are sent;
  CANDIDATE and unknown names never are; an answer locking before floorMs is still refused. CONTROL: the same call
  without force sends nothing.
- C8 List outcomes: each row of D6's table, one arm each (budget, bad_size, bad_hash, pool_off, the tunnel text, three
  member codes, no status, 503, 429, an unparseable answer): the stated end, fallThrough true, reason failure, the
  fixed sentence at the top, pending cleared, setStat and setManifestNames never called. CONTROL: the clean relay
  completes and calls both.
- C9 Grant and PUT outcomes: each row of section 4's table (pool lists 429 with the relay's wording, a manifests 429,
  backup_pool_off, otherBucket, otherEpoch, outlastsChunks after a boundary, a refused PUT, a key under the next
  period, a key under another member): the stated end; overAllowance never top-level; the next-period key carries
  `chargedPeriod` TOP-LEVEL and pool.newPeriod. CONTROL: mutant without chargedPeriod in POOL_TOP_KEYS, red; a manifests
  429 must NOT read as poolLists (mutant reading every 429 as pool lists, red).
- C10 Re-gate before the grant (c2c C36's tree: the last file's names differ after everything is queued): the
  re-gate is called once with that row before any manifest request; a re-gate answering no ends `regate` with
  manifestAsks 0. CONTROL: re-gate go completes; mutant skipping the re-gate, red.
- C11 Manifest bytes: worstCase.bytes exactly charge + 4 x sealed size asks the grant; one byte less ends budget with
  manifestAsks 0; after a complete run with one grant, `pool.charge.bytes` rose by exactly one sealed size. CONTROL:
  mutant charging nothing, red on the one-byte-less arm.
- C12 Table writes: after complete, setManifestNames got the exact list and setStat every statEntries entry in order,
  both after the last batch's answer (call order recorded against the fake's log); the test then compacts and
  reloads the table (loadTable) and a second identical run's predictFiles predicts every file. Arms: statEntriesDropped
  writes names and no stats, ok; a throwing setStat answers ok with statsWritten false; a listed file with a changed
  stat and no new entry loses its old entry while an unchanged one keeps it. CONTROL: the abandon arm of C8 leaves the
  table's stats and manifest names byte for byte as loaded.
- C13 withRun: over the ok pool answer, `sealed` is the pool hash, the index and bucket unchanged; over a fall-through
  with manifestAsks 1, `sealed` is dropped (existing rule, :565-569). CONTROL: a mutant answer putting sealedHash under
  pool leaves `sealed` unset, red.
- C14 lastSealed still refused in pool mode (c2c C1's arm kept green unchanged).
- C15 setPending (backuppooltable tests): the stored record's names are a copy (a push to the caller's array after
  the call does not reach the table), and a compaction's `q` line equals the old JSON-copy form's for the same record.
  CONTROL: mutant keeping the caller's array, red.
- C16 Guards: more than MAX_POOL_PER_MANIFEST distinct names (seam: a stubbed storeBatch proving 1,000,001 names)
  ends `weekly` with no seal (sealWorkerFile spy never called); a null bucketPrefix ends `weekly` before the seal.
  CONTROL: 1,000,000 names reaches the seal.
- Migration: the 61 `noManifest` assertions in backupsnapshot-poolmode-10544.test.js and -poolmode2-10544.test.js
  move to `complete` through their shared helpers, which gain the three fake routes; C20's `pool.stored` arm asserts
  the chunks the uploadManifest spy received instead, and C36's pendingDemoted arm becomes C10.
- M2 (section 8), recorded, not a test.

## Order of work (c3a)
1. backuppooltable setPending by slice (C15); backuppoolextend `force` (C7).
2. backuppoollist.js: sendPoolList, listEnd, the stale rule (unit tests of C4, C6, C8 against a fake macRequest).
3. backupsnapshot: poolContentHash (C1), the phase of section 1 in its order, the outcomes (C2, C3, C5, C9, C10, C11,
   C16), the table writes (C12), poolAnswer and POOL_TOP_KEYS (C9, C13), the doc comment; migrate the c2c tests.
4. Reachability and sourcehash (section 10); M2 (section 8) and the parent's gate line; yarn test:pre-pr; review loop.

## c3b, sketched (planned in full after c3a merges)
- poolInputProblem stops refusing a string `lastSealed` (the hand-over refusal stays, :205-206).
- After section 2's manifest and hash and BEFORE section 3 (nothing spent on the manifest yet), in the weekly order
  (:1590-1595): `input.lastSealed === poolHash` AND `state.pool.demotedNames.size === 0` answers the weekly unchanged
  shape (`{ ok: true, unchanged: true, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket }`) with
  `pool: { end: 'unchanged', fallThrough: false, reason: null, ... }`, outside the allowlist as `complete` is (D9).
  A demotion makes the run seal anew: the earlier manifest named an object the relay did not keep.
- On it, section 7's steps 3 and 4 only (the stat cache alone; the last completed manifest's names stay the earlier
  one's), with statsWritten.
- Checks: two pool runs over one tree, the second unchanged, nothing asked, stats written; a pool run after a weekly
  manifest (weekly hash as lastSealed) seals, and a weekly run given a pool hash seals (c2c's D7 premise discharged);
  a demoted name seals; withRun over unchanged keeps `sealed`. CONTROL: mutant comparing against contentHash, red.

## Weakest premises (the three I am least sure of)
1. D3: that a pool manifest grant is charged bytes and no object against the period allowance d's worst case is in,
   and that charging four sizes up front is what the parent's 2e reserved. If the relay charges the manifest grant to
   the chunk allowance in objects too, the charge under-counts by up to four objects.
2. That an abandoned pool manifest (stored, list incomplete) is never chosen over the fallback's by a reader: the relay
   reads only recorded names (content.rs:1137) and the purge counts only complete lists (backuppurge.rs:255), but
   restore's choice of "the period's manifest" when the fallback ALSO fails is #12031's and relay#1174's, not checked
   here.
3. Section 8: that releasing the rows and views offsets enough of the manifest peak for d's gate to stay reachable at
   all; at 500,000 files the manifest JSON alone is of the order of c2c's 56 MiB margin, so the gate may need d's
   streaming work before any pool run completes in production.
