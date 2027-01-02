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
  tested for real once c3a makes pool manifests (and so pool sealed hashes) exist. Planned in full in
  poolunch-10544.md.

Reason for this order: c3b's check compares against a pool hash only c3a can produce, and c3a keeps c2c's order
premise (poolmode-10544.md section 1, the review 8 C3 note: no pool run reaches the unchanged check before c3) true by
construction: no pool run passes a lastSealed, so the order question c2c raised never arises in c3a.

**d after c3b.** Until c3b merges, a second pool run in a period that already completed one is refused at input
(`lastSealed` is a string, backupsnapshot.js:206; the line was already :217 at c3a2's merge, and c3b removes that
refusal, poolunch-10544.md section 3) and falls through, sealing one extra weekly manifest a period. So
slice d's switch-on waits for c3b, and the parent's order of work says so (poolup-10544.md, Order of work d).

Weakest premise of the split (D10): that c3b needs nothing from c3a beyond the hash and the manifest build, so c3a's
review does not have to see c3b's shape to judge it. If c3b's unchanged check needed a field c3a's answer does not
carry (the sketch below needs only the pool hash, section 2, and `state.pool.demotedNames`, c2c's), c3a would be
reopened for it. Found in c3b (poolunch-10544.md): it held in its letter (c3b reads no field c3a's answer lacks: the
hash inputs and `demotedNames`) but not in spirit: c3b MOVES c3a's hash computation earlier (step 3b), a change inside
c3a's block, reviewed in c3b.

## PRs (c3a is three PRs, review round 5 W5, owner's call)

c3a is still too big for one reviewable PR, so it lands as three, in this order, each with its own code review rounds.
Each PR's checks are self-contained: no check of a PR needs code a later PR adds.
Weakest premise of the three-PR split (review round 6 C): that c3a1's unit fakes (its test-local /manifest-pool
answerer, the stubbed extend passes, a fake macRequest through the real askManifestPool and askSigned) behave closely
enough to the relay and to poolfake's c3a2 routes that c3a2's through-takeSnapshot checks (C6b, C8b) do not reopen
sendPoolList or listEnd. If one of them goes red in c3a2 on a sendPoolList behaviour, the fix lands in c3a2 with a
c3a1 unit arm added beside it, and the split has cost a second review of that module.
- **c3a1, the module changes (no caller yet).**
  - Sections: section 4's STATE_CODES export (backuppoolextend.js); section 5's setPending paragraph (D4's slice copy)
    and its Batches, COMPLETE and list-loop paragraphs (sendPoolList); section 3's replay changes (askSigned's
    `replayed` on a success and `reached` on a parse-refused answer, uploadManifest's `onManifestReplay` call; the
    phase's charge through it is c3a2's; review round 14 N3); section 6 (D6 listEnd and the `badAnswer`
    marker, D7 `force`, extendPass's `replayed` and the forced pass's second charge, the stale rule and the forced
    pass's read order) but its last paragraph, the pending record
    cleared in a `finally` around the list, which is the caller's and c3a2's; section 10's c3a1 lines; the MOVE of
    `calleeEnd` and `POOL_PASS_ENDS` (backupsnapshot.js:156, :158) into backuppoolextend.js (section 6, read order step
    1; review round 6 W2, owner's call), and the new `POOL_LIST_ENDS` defined and exported beside them (section 6,
    "The caller's read"; review round 7 W1, owner's call).
  - Files: engine/backuppooltable.js (setPending), engine/backuppoolextend.js (`force`, `replayed`, STATE_CODES exported,
    `calleeEnd` and `POOL_PASS_ENDS` defined and exported there, `POOL_LIST_ENDS` new beside them, exported and read by
    nothing until c3a2's caller; no c3a1 test names it, so the orphan search, which looks only at names a test
    mentions (engine.reachable.test.js:711), needs no excuse for it), engine/backupsnapshot.js (IMPORT CHANGE ONLY: its two
    definitions at :156 and :158 are deleted and both names are taken from backuppoolextend, which it already requires;
    no behaviour change, and no second copy anywhere), engine/backupupload.js (askManifestPool's `badAnswer`;
    askSigned's `replayed` on a success answer, its `reached` on a parse-refused answer (review round 10 W1), and
    uploadManifest's `onManifestReplay` call, section 3 D3, review round 9 W5), NEW
    engine/backuppoollist.js (sendPoolList, listEnd);
    tests engine/backuppooltable-10544.test.js, engine/backuppoolextend-10544.test.js,
    engine/backupupload-manifestpool-10544.test.js, engine/backupupload.test.js (CR's uploadManifest arms), NEW
    engine/backuppoollist-10544.test.js; engine.reachable.test.js.
  - Checks: C4, C6 (a sendPoolList unit test), C7, C8 (the listEnd rows through sendPoolList, and the marker arms),
    C15, CR (the replay fact). The unit tests' macRequest answers /manifest-pool itself (a test-local fake with the stale rule of C6) and
    hands /extend to test-support/poolfake-10544.js's coordinator, which already answers /extend over its bucket:
    poolfake's manifest routes are c3a2's.
  - Reachability: sendPoolList is exported and called by nothing but its tests until c3a2, so it gets a TEMPORARY
    EXCUSED entry naming c3a2 as the slice that calls it (from backupsnapshot) and removes the excuse. askManifestPool's
    and poolBatchesOf's excuses come off here (backuppoollist.js calls both; the orphan search counts any non-test
    caller, engine.reachable.test.js:712).
- **c3a2, the manifest phase (the caller).**
  - Sections: 1, 2, 3 (but askSigned's and uploadManifest's replay changes; the phase's `onManifestReplay` charge is
    c3a2's), 4 (but the STATE_CODES export), 5's pending record (D4) and sendPoolList's call, 6's caller's
    read of sendPoolList's answer (the join of `demoted`, then `calleeEnd(r, POOL_LIST_ENDS)` and `poolStopFields`;
    review round 7 W1) and its last paragraph (the `finally` that clears the pending record), 7, 8's cut
    list (the releases; NOT M2 and not the memoryAt seams), 9, 10's c3a2 lines; the migration.
  - Files: engine/backupsnapshot.js (poolContentHash, the phase, poolAnswer, POOL_TOP_KEYS, POOL_TABLE_METHODS' four
    new names (section 7), poolContentHash and contentHash exported for C1, the doc comment: noManifest removed, and its
    "worstCase bounds everything this run may charge" sentence, :880, qualified: a replayed /extend of the forced stale
    pass is charged again after the pass, so pool.charge.objects may pass worstCase.objects by at most one batch;
    review round 15 W2),
    test-support/poolfake-10544.js (MANIFEST_ROUTE, MANIFEST_POOL_ROUTE, `manifestLockMs`, the bucket's manifest
    counter, `manifestBucket` and `manifestEpoch` on MANIFEST_ROUTE only, `staleOnce` on MANIFEST_POOL_ROUTE; review
    round 7 W2), engine/backupsnapshot-poolmode-10544.test.js, engine/backupsnapshot-poolmode2-10544.test.js,
    engine.reachable.test.js (sendPoolList's and poolListsUsedUp's excuses off, storedMatches' rewritten),
    engine/sourcehash-10544.test.js, engine/backupsnapshot-statentries2-10544.test.js.
  - Checks: C1, C2, C3 (in poolmode2), C5, C6b, C8b, C9, C10, C11, C12, C13, C14, C16, the migration.
- **c3a3, the memory measurement (measurement only).**
  - Sections: 8's `deps.memoryAt` seams and M2.
  - Files: engine/backupsnapshot.js (the after-stringify, after-post and after-manifest-names sites, and memoryAt
    passed in sealOffThread's opts), engine/backupupload.js (the upload-before-ask site inside uploadManifest),
    engine/backuppoollist.js (the after-batches site, memoryAt read from sendPoolList's deps);
    engine/backupsnapshot-poolmode2-10544.test.js (M2a, M2b, M2c); M2's harness in the session scratch folder.
  - Checks: M2a, M2b, M2c (section 8), and M2's recorded figures.
  - It gates nothing in c3a: c3a1 and c3a2 merge without it. Its result feeds slice d's memory gate (section 8).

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
  (:893-894), and that comment's "worstCase bounds everything this run may charge, what it has already charged
  included" (:880) gains: a replayed /extend of the forced stale pass is charged again after the pass, so
  pool.charge.objects may pass worstCase.objects by at most one batch (section 6, "Charged as the pass is"; review
  round 15 W2).
- The pool manifest phase runs in this order (each step names its section below; this list is the order, and the
  sections only explain each step):
  1. release what the phase no longer needs (section 8: `prows` and `vrows`; `items` and `queued` are already empty
     after the walk's last poolFlush, :1398, :1401, so dropping them frees nothing);
  2. every chunk a file names is in `stored` (section 2);
  3. the distinct pool names fit MAX_POOL_PER_MANIFEST (section 2);
  4. a bucket prefix is known (section 4, the no-bucket check);
  5. the pending demotions re-gated (section 3), then `pendingDem` released; `roomLeft` is judged here whenever
     `roomDue` is set, EVEN WITH NOTHING PENDING (as poolFlush judges it before looking at pendingDem, :1390-1391),
     since C11's roomLeft arm and D3's "no roomLeft check at step 8" both rest on step 5 running it;
  6. build the manifest and its pool hash (section 2);
  7. seal (sealOffThread, :1600-1602, unchanged in c3a2; c3a3 only passes `memoryAt` in its opts, section 8), then `manifest`, `objects` and `files` released, the file count kept
     (section 8);
  8. the manifest's bytes checked against the run (D3, section 3), with the sealed size;
  9. `deps.beforeManifest` (:1606-1608, the same call); in the pool phase a refusal ends through
     `poolEnd('weekly', ...)` with the same sentence, not :1607's `fail` (which poolAnswer's default would read as end
     `failed`, :229); C11's beforeManifest arm checks it (review round 5 W4);
  10. putManifest with the pool options (section 4), its outcomes (section 4), the key check (section 4), then `stored`
      and `sealed` released (section 8);
  11. the pending manifest saved (section 5), the list sent (section 5), its outcomes (section 6);
  12. on COMPLETE, the table writes (section 7) and the ok answer (section 9).
  D3's check comes BEFORE beforeManifest on purpose: beforeManifest writes the run's manifest request reservation to
  disk (backuprun.js:250-257), so a `budget` end at step 8 leaves no reservation written and asks nothing. Steps 2 to 5
  end before the seal, so none of them spends a seal's seconds.
- The weekly path from :1578 on is untouched. The two paths share sealOffThread, beforeManifest, putManifest and the
  key check by calling the same code, not by merging branches: the pool phase is a separate block ending in its own
  returns, so a weekly answer cannot pick up a pool field.

## 2. The manifest (P1) and its hash

- Chunks: for every `files[i].chunks` name (the walk builds `files` in pool mode too, :1533-1539), `name in stored`
  must hold; a miss ends `weekly` ('a chunk the manifest names has no stored key', mirroring :1557). It cannot miss
  today (every queued item is stored or the run already ended, :1423-1433), so this is a guard, as the weekly loop is.
- The list: `poolList = Object.keys(stored)` (distinct by construction: `stored` is keyed by name, :1387). More than
  MAX_POOL_PER_MANIFEST (1,000,000, backupupload.js:961) ends `weekly` before anything is sealed (uploadManifest would
  refuse it at :1244 only after the seal's seconds), with the fixed callee sentence `TOO_MANY_POOL_WHY` = 'the
  manifest would name more pool chunks than one manifest may' in `pool.because` (review round 9, the rule "Reaching
  the phase": a pre-phase end is asserted by its end and its sentence). The cap is read through a tests-only seam,
  `deps.maxPoolPerManifest` (C16), default MAX_POOL_PER_MANIFEST. Weakest premise: slice d's gate refuses such a tree before the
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
  need no coverage. A pool key is a function of ctx (org, member, epoch) and the name (poolKeyOf, :186); of those, the
  hash covers only `String(ctx.epoch)` and `pk` (the member key), not org or member by id: the same coverage as the
  weekly contentHash (:942-945), which has never needed them, with the member key standing for the member. A different
  bucket is a rotation, which changes the key id.
- The ok answer carries `sealedHash: poolContentHash(...)`, so withRun (backupstate.js:570) keeps it as the period's
  `sealed`. In c3a nothing compares against it yet (lastSealed refused); c3b does (step 3b, poolunch-10544.md).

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
  `run.charge.bytes + 2 * (MAX_REGRANTS + 1) * size > run.worstCase.bytes` (MAX_REGRANTS is 3, backupupload.js:91,
  exported :1327, so the reserve is 8 x size: four asks, each of which a replay can charge twice; review round 10 W4,
  owner's call, below) ends `budget` with no grant asked (manifestAsks
  0), with the fixed callee sentence `MANIFEST_BYTES_WHY` = 'the manifest grants would pass the running charge' in
  `pool.because` (review round 9 W4: C11's one-byte-less arm and C29's two migrated controls assert it, so a `budget`
  from the walk or a re-gate cannot stand in for this one). There is NO second roomLeft check here (owner's call after review round 3 W7, decided on the fold's
  measurement): for every field where the charge is at most the worst case, roomLeft's test
  `R - (charge - A) < weeklyCost + max(0, worstCase - charge)` reduces to `R + A < weeklyCost + worstCase`, which does
  not read the charge at all. The first check makes the charge plus twice the four grants' bytes at most worstCase.bytes, storeBatch keeps the objects charge
  within the worst case, and nothing between step 5 and step 8 changes lastRem, lastAt, worstCase or weeklyCost (the
  seal asks nothing; a step 5 re-gate checks roomLeft itself, :1172). So a roomLeft check at step 8
  could never fail where step 5's passed: the manifest's bytes reach roomLeft only through the worst case, which the
  first check already holds them to. A check that no test can turn red on correct code is left out rather than kept
  as an untested backstop. Weakest premise: that nothing between step 5 and step 8 ever adopts a new relay figure;
  a later slice adding a relay request there (a probe, a fill) must re-run roomLeft before the grant, as D8 requires
  for any new request.
  Each grant request then adds `size` bytes to `run.charge` when it is counted: the pool phase passes putManifest a
  deps copy whose `onManifestAsk` calls takeSnapshot's counter (:913-917) and then charges. Charging all four up front
  would over-report the charge on the answer; charging per ask matches what the relay may have taken (it charges the
  size on each granted request, relay backup.rs:2066-2081, backup_grant_manifest). The relay charges no chunk OBJECT
  for a manifest, measured at ba024b3fe6: backup_grant_manifest (coordinator/src/db.rs:18064-18110) counts the
  manifest on its own `m:<period>` counter (backup.rs:2073, MEMBER_MANIFESTS_PER_PERIOD) and adds the bytes to the
  period's row with `objects` 0 on insert and unchanged on conflict. So only bytes are charged here (review round 2
  N12; this was weakest premise 1, now closed). Measured at ba024b3fe6 (review round 7 N4), a refused grant does not always charge
  nothing: the byte refusal charges nothing (it returns before commit and rolls the manifest count back with it,
  db.rs:18098-18099), but the second pool-lists check runs AFTER backup_grant_manifest committed the manifest count and
  bytes (backup.rs:2094-2108: "the manifest's own allowance stays spent, as for any refused upload"), so that 429
  charges both. The Mac charges every counted ask, so the per-ask charge over-states on the byte refusal and matches
  exactly on the SECOND pool-lists check's 429. The FIRST pool-lists check (backup.rs:2049-2063) runs before
  backup_grant_manifest, "before anything is spent", and answers the same message, so there the Mac over-states as
  well: from the Mac the two 429s cannot be told apart, and either reading is charged (review round 8 N1).
  The replayed case (review round 9 W5, owner's call: the exact fix). On a first attempt refused `replayed`, askSigned
  sends a second request under the one onManifestAsk count (backupupload.js:1053 and :1253), and the delivery the
  relay called a replay may already have been charged, so one counted ask can cost the relay TWO sizes. Today the
  Mac cannot see it: askSigned sets `reached` only on a refusal (:1040-1057) and answers a success as the parser's
  object alone. c3a1 makes the fact visible, in backupupload.js:
  - askSigned's SUCCESS answer carries `replayed: true` when its first attempt was refused as replayed (the answer
    `p` copied with the one field added; a success with no replay is `p` unchanged, with no `replayed` key at all);
    its refusal keeps `reached: true` as today, and its PARSE-REFUSED answer gains it too (review round 10 W1, the
    reviewer's fix): today the answer a parser refuses returns `{ ok: false, out: { because, grantSpent: true,
    otherBucket?, otherEpoch? } }` (:1048-1049) with no `reached`, since only the request-refusal path adds it
    (:1057), so a first attempt refused `replayed` whose retry the parser refused (otherBucket, otherEpoch or a bad
    grant) set neither `g.replayed` nor `g.out.reached` and was charged once. c3a1 adds `reached ? { reached: true } :
    {}` to that out as :1057 does. Its readers are unchanged by it: storeBatch's `reached` (backuppoolwalk.js:147) and
    extendPass's asked test (backuppoolextend.js:186) both already read `grantSpent` first, which that out carries, and
    askManifestPool's `badAnswer` rewrite (section 6) keys on `grantSpent`, not `reached`; two readers SPREAD the out
    into their own refusal (review round 11 N2): uploadChunks (`Object.assign({ ok: false, keys }, g.out)`,
    backupupload.js:508) and uploadManifest (`Object.assign({ ok: false }, g.out, ...)`, :1262), so a `reached` key can
    now ride on their answers; that is harmless, since their readers take named fields only (refusalFields,
    backupsnapshot.js:299-301: `code` and `status`; handoversend.js:598-607: `ok`, `httpStatus`, `retryLater`,
    `code`); no test asserts that out whole (grep of `grantSpent: true` under deepEqual in engine tests: none);
  - uploadManifest, right after each manifest grant's askSigned returns, calls `deps.onManifestReplay()` once (a
    function only, in a try as onManifestAsk is, :1253) when `g.replayed === true` or `g.out && g.out.reached ===
    true`. It does not call onManifestAsk a second time, so the weekly run's manifest ask count (kosmos#12032) is
    unchanged; no weekly or hand-over caller passes onManifestReplay, so the weekly path does nothing new.
  The pool phase (c3a2) passes, in the same deps copy as its onManifestAsk, an `onManifestReplay` that adds `size`
  to `run.charge.bytes` again. So every ask the relay may have charged twice is charged twice on the Mac, and the
  Mac's charge never under-states the relay's. Every existing caller of askSigned was read at 236b4ab93a for the new
  field: askPoolGrant (its callers backuppoolwalk.js:296 and :336), askExtend (backuppoolextend.js:181),
  askPoolHead (backuppoolwalk.js:224), askGrant (backupupload.js:506), uploadManifest's grant (:1256) and
  askManifestPool (its one caller is sendPoolList, new in c3a1). Each reads named fields of a success answer
  (uploads, extensions, heads, expiresAtMs, lifetimeMs, upload, recorded, complete, remaining, bucketPrefix and the
  like) and none spreads, copies whole or compares the answer, so a `replayed` key changes nothing for them; and the
  tests that drive a replayed success (backupupload.test.js:891 and :1183, backupupload-extend-10544.test.js:204,
  backupupload-manifestpool-10544.test.js:104) assert `ok` and the request bodies, never the answer whole. The list
  ignores the field: /manifest-pool spends nothing (:1009-1010), so sendPoolList charges nothing for a replayed
  /manifest-pool batch (its forced pass's replayed /extend is another matter, section 6). Checked by CR (c3a1) and C11's replay arm (c3a2).
  The reserve is DOUBLED for replays (review round 10 W4, owner's call; round 9 had kept it single). The reason the
  single reserve was accepted, "every later relay request judges roomLeft on the honest charge, and a replay with no
  later request spends no more", held only when a forced pass followed. On the usual ends after a grant (a list
  abandon, poolOff, member or transient end, or complete) there is no later pool check at all, and the relay may have
  charged up to `worstCase.bytes + (MAX_REGRANTS + 1) * size`, so the weekly fallback could be short by that much and
  get a 429: the parent's "the pool's own spend can never cost a period its backup" would not hold under replays. The
  bound, written out: at most MAX_REGRANTS + 1 = 4 manifest asks (uploadManifest's loop, backupupload.js:1249), each
  charged `size` by the relay when granted (backup.rs:2066-2081) and, when its first delivery was refused `replayed`,
  at most twice (one counted ask, two deliveries, section 3 above), so the relay's manifest spend is at most `2 x 4 x
  size = 8 x size`, and the Mac's charge (one `size` per ask plus one per replay) is never below it. The check makes
  `charge.bytes + 8 x size <= worstCase.bytes` before the first ask, so after every end the charge the relay may hold is
  at most worstCase.bytes (given the walk's charge, fourth premise below), and the gate's roomLeft (R + A >= weeklyCost + worstCase, nothing spent past the worst
  case) leaves the weekly fallback its room on EVERY end, with or without a later pool check. The manifest's objects
  are unaffected (a manifest charges no object, above); the OBJECTS of the list's forced stale pass are another
  matter, and a replayed /extend there is charged twice in the same way (section 6, "Charged as the pass is"; review
  round 14 W1). Rejected: keeping the single reserve and recording the departure for d (the
  reviewer's other option), since it leaves a real 429 on the fallback in the meantime and d would make this change
  anyway.
  Weakest premise of D3 now: that the pool run's worstCase.bytes carries 8 manifest bounds, not the parent's 4. The
  parent's worst case (poolup-10544.md section 2e, :288) reserves "MAX_REGRANTS + 1 = 4 times the MANIFEST BOUND", so
  against a worst case built that way the doubled check ends `budget` on a run whose charge plus 8 x size passes a
  reserve sized for 4, where the single check went on. c3a has no production caller (the gate is a test seam), so
  nothing real ends early now; slice d's gate arithmetic must reserve `2 * (MAX_REGRANTS + 1)` = 8 manifest bounds in
  the POOL run's worst case, and that change is listed under "Not in this slice". The weekly fallback's own cost is a
  separate matter (review round 11 W1, restated): onManifestReplay changes only what the Mac RECORDS, not what the
  relay charges, and the relay charges the fallback's own replayed asks twice in the same way (backup.rs:2066-2081,
  through askSigned's one retry, backupupload.js:1053), so the fallback can cost up to 8 sizes against a weeklyCost
  priced at 4. That is today's exposure, the same for any weekly run, and unchanged by the pool; "EVERY end" above
  is about the pool's manifest bytes. The parent text is not edited here; d edits it with the gate. Second premise: that
  a replayed delivery costs the relay at most one extra `size`; askSigned retries once (i < 2, backupupload.js:1040; a second
  `replayed` falls to the ordinary refusal with `reached: true`, :1053-1058, so the "refused as replayed twice" return
  at :1059 is unreachable; review round 12 N2), so one counted ask is at most two deliveries. Third premise (review round
  11 W1): that the weekly fallback's priced cost of 4 manifest bounds (the weeklyCost d's gate hands in) is room
  enough for the fallback. Its own replays can charge it up to 8, so on a period whose relay figure is within 4
  bounds of the gate's arithmetic a replayed fallback can still meet a 429. c3a changes nothing here (the weekly path
  is untouched); slice d decides whether weeklyCost reserves 8 ("Not in this slice"). Also for d, beside
  MANIFEST_RESERVE (review round 11 N4): replays also undercount the relay's manifest COUNTER, since the relay counts
  `m:<period>` on every granted delivery (backup.rs:2066-2081) while the Mac counts one ask (kosmos#12032's count;
  MANIFEST_RESERVE = MAX_REGRANTS + 1, backuprun.js:325), so a replayed ask can cost the period's 50 manifests two
  where the Mac recorded one. Fourth premise (review round 14 W1): that the walk's replayed chunk requests fit the
  pool worst case. The relay charges /extend `known.len()` objects per delivery behind a once-only nonce
  (backup.rs:1725-1800 at ba024b3fe6, `verify_mac_request_once` at :1733, then `take_quota(..., known.len(), ...)` at :1791), and
  the pool grant the same way but in objects AND bytes (`grant`, :1464, once-only at :1471-1474, `take_quota(&state, &org, &account,
  &period, n as i64, sizes().sum::<i64>(), end - now)` at :1538-1545; review round 15 W1), while askSigned re-signs once on `replayed` under one count; so a replayed
  /extend or pool grant in the WALK (the walk's pass, backupsnapshot.js:1216-1221, charges `short.length` once;
  storeBatch charges each grant's objects and bytes once, refunded at backuppoolwalk.js:155) can cost the relay two where the Mac charged one,
  a replayed grant twice its BYTES as well as its objects, and on an end with no later
  pool check the weekly fallback can be short by that much. That exposure is the walk's as merged in c1 and c2, the
  same before and after c3a, which does not change it: c3a charges twice only what it ADDS (the manifest bytes, D3,
  and the forced stale pass, section 6). Slice d's worst case reserves for replayed extend objects, and replayed grant objects and bytes ("Not
  in this slice").
- The seal happens before the charge check because the check needs the sealed size; the seal spends nothing. The
  check then comes before beforeManifest (section 1 step 8 before step 9), so a budget end writes no reservation.

## 4. The manifest grant and PUT, and their outcomes

- `putManifest(dPool, sealed, { bucket: state.pool.bucketPrefix, chunks: Object.values(stored), epoch: ctx.epoch,
  snapshot: ctx.snapshot, poolCount: poolList.length })`. `Object.values(stored)` hands over the `{ key,
  lockedUntilMs }` objects `stored` already holds (no copies). uploadManifest takes the EARLIEST lock itself
  (backupupload.js:1198-1220) and refuses a grant whose lock passes it (:1234, :1275): that is the parent's "lowest lock
  of its PROVED names as its floor" (section 3), with no new code. Every lock in `stored` is at least ctxManifestLock
  and at most the clock plus LOCK_MAX_MS and an hour (c2c, :1428-1429), the same bounds uploadManifest checks (:1216-1217).
- No bucket (section 1 step 4): `state.pool.bucketPrefix` null at this point (no pass, grant or HEAD answer named one
  and none was given) ends `weekly` before the seal, with the fixed callee sentence `NO_BUCKET_WHY` = 'no bucket is
  known for the pool manifest' in `pool.because`. `weekly` is also the end of many in-walk failures (such as :1430), so
  every check whose premise is this ending asserts `pool.because === NO_BUCKET_WHY` as well as the end (review round 3
  W6, owner's call: no new end). Weakest premise: unreachable in practice, since a run whose every name was PROVED past
  the floor had an earlier run that learned the bucket, and d passes the block's bucket. In the TESTS it is reachable,
  and easily: a run over a primed table whose every name is PROVED past the floor sends no grant, extend or HEAD, so
  nothing names a bucket, and the test must give one (Migration, "Runs that send no request"; review round 8 B1). The bucket string has the
  weekly `bucket`'s shape (both come from checkOne's prefix, backupupload.js:284, via parsePoolGrant :663 and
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
  | a member code (own_lineage, org_consent_changed, backup_not_member, and the rest of STATE_CODES, backuppoolextend.js:77-78; STATE_CODES is not exported today, :265, so c3a adds it to that module's exports and both classifiers read the one set) | `member` | code |
  | `outlastsChunks` with a period boundary passed since `t` (the weekly test, :1616) | `newPeriod`, pool.newPeriod | |
  | anything else: backup_quota (manifests or bytes), retryLater, unsure, outlastsChunks otherwise, a refused PUT | `weekly` | code, unsure |
  The endOf classifier is NOT reused for the grant: it reads every other 4xx as an access fault (backuppoolextend.js
  :144-147), and a manifest grant refusal says nothing about bucket access.
- The key check (:1636-1642) with `poolOwner` for `owner`. (`owner` is taken from the index's keys at :1071 when an
  index is passed, which pool mode accepts, c2c D14; it can differ from `poolOwner`: the unit file's index is under
  o1/acct1 (indexOf, :107-111) with the context o1/m1 (keys(), :43), as in C1's `rc` (:178) and C28 (:690-695), so
  the pool check names `poolOwner`, which is what lets those runs complete; review round 13 N1.) A key in another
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
  integers), and a caller's later change to its array still cannot reach the table. Weakest premise (review round 5
  C1): that every caller's record holds only strings, integers and a `names` array of strings. Measured at
  236b4ab93a, the callers are c3a2's and tests only: backuppooltable-10544.test.js:171 and :334, backuppoolcap-10544.test.js
  :64, :180 and :228-230, each strings, integers and a string array. A field holding an object, a Date or `undefined`
  would now read differently (the object shared with the caller, a Date kept as a Date, an `undefined` key kept)
  where the JSON copy separated, stringified or dropped it; a compaction's `q` line is JSON either way, so only the
  in-memory record could differ, and C15 pins the `q` line.
- Batches: `poolBatchesOf(poolList)` (backupupload.js:968-974); null (it cannot be, the names are distinct pool names)
  ends `weekly`. One batch in flight, `recordedBefore` starting at 0, each `askManifestPool(deps.macRequest, m.key,
  batch, poolList.length, recordedBefore)` (:1013-1026); `replayed` is re-signed once inside askSigned (:1053). An ok
  answer sets `recordedBefore = r.recorded`. parseManifestPool's exact rule (:994-1005) refuses any answer but
  `recordedBefore + batch.length`, so a list is never restarted from batch 0 (the b3 plan's "For slice c" note).
- COMPLETE is `r.complete === true` on the LAST batch. A last batch answered ok and not complete cannot happen under
  the exact rule; if it did, the run ends `abandon`.
- The list loop lives in a new module `engine/backuppoollist.js`, `sendPoolList(deps, table, list, ctx, run, fig)`, as
  c2a and c1 put storeBatch and extendPass in their own modules, with a test seam `deps.poolSendList` in takeSnapshot's
  contract beside c2c's (:902-903). Its parameters, each value's source at 236b4ab93a (review round 4 W6):
  - `deps`: takeSnapshot's own deps (`macRequest`, `fetch`, `now`, the tests-only `poolExtendPass`, section 6, and,
    from c3a3, the tests-only `memoryAt` for the after-batches site, section 8; review round 5 N3).
  - `ctx` = `{ owner, epoch, floorMs }`: `owner` is `poolOwner` (backupsnapshot.js:1158, a local of snapshotInner,
    :947, `${ctx.org}/${ctx.member}`), `epoch` is `input.ctx.epoch` (the ctx destructured from input at :948), `floorMs`
    is `ctxManifestLock` (:1022, a local of snapshotInner computed from `tCtx`, so it cannot be rebuilt from input.ctx).
    Named `ctx` because the forced pass hands these straight to extendPass's ctx (section 6); it is not input.ctx.
  - `list` = `{ manifestKey, names }`: `manifestKey` is `m.key` of the pool phase's putManifest answer (section 4; the
    weekly analogue is :1610 and :1645), after the key check passed; `names` is `poolList` (section 2,
    `Object.keys(stored)`, taken before step 10 releases `stored`).
  - `table` is `pin.table` (`const table = pin.table` at :1176; the walk's poolFlush passes `pin.table` at :1399);
    `run` is snapshotInner's `run` (assigned at :1211).
  `fig` is `{ lastRem, lastAt, bucketPrefix }`, copies of snapshotInner's closure figures (:1162) and
  `state.pool.bucketPrefix`: the forced pass's roomLeft needs lastRem and lastAt, which are not fields of `run`
  (`{ charge, worstCase, weeklyCost }`, :1211). sendPoolList keeps its own copy and, when a forced pass adopts a full
  figure (section 6, read order step 5), replaces it there, so a LATER batch's forced pass judges roomLeft on the
  figure an earlier one adopted. It answers `{ ok: true, complete: true, recorded }` or `{ ok: false, end, because,
  code?, moved?, demoted }`; like storeBatch it never rejects. It takes no `state`, so it cannot join `demoted` into
  `state.pool.demotedNames` itself: the caller does, and reads the end (section 6, "The caller's read"; review round 7
  W1). It does NOT answer the figures back (review round 5 W3,
  owner's call): after sendPoolList returns, nothing in snapshotInner reads lastRem or lastAt (section 7 writes the
  table and section 9 answers, and no answer field carries either), so a returned figure would have no reader and
  no test that could go red on it; the round 3 W4 return is withdrawn.
  Weakest premise of the module and its `fig` parameter (review round 5 C1): that no relay request follows the list
  in snapshotInner. A later slice adding one after the list (a fill, a probe) must re-run roomLeft before it on the
  figure the list's forced passes adopted, and sendPoolList would have to answer that figure again; the split into its
  own module with the figure passed in holds only while the list is the run's last relay request.

## 6. The list's outcomes (parent section 5)

- D6, one classifier for a /manifest-pool refusal, `listEnd(out)` in backuppoollist.js, by code (relay
  manifest_pool, backup.rs:2174-2293). listEnd tests the rows TOP TO BOTTOM and the first that matches wins: two rows
  can both match one refusal, because the connector's refusal to sign (remote.js:1684-1688, `{ ok: false, because }`
  with no status and no notSent) comes out of askSigned with `retryLater: true` and no status (backupupload.js
  :1056-1057), which also fits the transient row. The tunnel text row therefore sits ABOVE the transient row, and C8
  has a mutant that swaps them:
  | refusal | handling |
  |---|---|
  | `backup_pool_stale` (:2268-2279) | the stale rule below |
  | `backup_pool_budget` (:2240-2248), `backup_bad_size` (:2218-2222, :2262-2265, :2289-2292), `backup_bad_hash` (:2200-2209, :2228-2236) | ABANDON, end `abandon` (new end) |
  | `backup_pool_off` (:2192-2196), or NO status and NO `badAnswer` with a because containing `does not sign POST "/v1/org/backup/manifest-pool"` (relay crates/tunnel/src/coordinator.rs:886) | ABANDON, end `poolOff` |
  | a member code (STATE_CODES) | ABANDON, end `member`, code |
  | `badAnswer: true` (an answer parseManifestPool refused, below) | ABANDON, end `abandon` |
  | retryLater, a 5xx or 408, a 401 with no code, `replayed` after the re-sign, or no status without `badAnswer` (a network loss; the board refusing before sending, notSent; askManifestPool's own input refusals, :1014-1020) | ABANDON, end `weekly` (transient, or nothing reached the relay) |
  | anything else (another 4xx, a 3xx) | ABANDON, end `abandon` |
  - The `badAnswer` marker (an engine change in c3a, backupupload.js askManifestPool :1024): today a refused parse and a
    request that never left the Mac reach the caller in the same shape. askSigned turns a refused parse into
    `{ because, grantSpent: true }` (:1048-1049) and askManifestPool then deletes `grantSpent` (:1024), leaving
    `{ because }`, which is also what a notSent refusal (askSigned drops notSent, :1056) and askManifestPool's input
    refusals give. c3a keeps the fact: where askManifestPool deletes `grantSpent`, it sets `out.badAnswer = true` if
    `grantSpent` was there (the relay answered and the answer was refused). Nothing else reads askManifestPool's out
    (its one caller is c3a's), so no other path changes. The name is the one the pool-head route already uses for the same fact (askPoolHead, :904-907, read by backuppoolwalk.js:143). Rejected: keying on `because` text, which a relay message can
    imitate.
  - The tunnel text arm requires NO status and no `badAnswer` as well, so a relay answer whose message happens to
    carry that text cannot turn the pool off: a refused relay answer has no status either (askSigned's refused parse,
    :1048-1049), and its because can embed relay values, so only `badAnswer` tells it apart (review round 3 N6; not a
    safety gap, since the relay can send backup_pool_off directly, but the row must not rest on a parser's wording).
    The connector's own refusal never has a status or the marker.
  - A 401 with no code reads `weekly`, as the extend's classifier does (backuppoolextend.js:141-143): the relay refused
    this Mac's signature or identity, which a later run may not meet, and which says nothing about this list.
  Not an access fault, unlike the extend's other 4xx: parent section 5 names none for the list, and the list route
  touches no bucket. Weakest premise: the tunnel text. Extend and manifest-pool were added to the connector's signed
  list together (coordinator.rs:802-803), and slice d's probe already treats a connector that does not sign /extend as
  pool off, so this arm is defensive.
- The STALE rule (parent section 5): on the first `backup_pool_stale` for a batch, that batch's names are EXTENDED
  whatever their lock (two /extend calls for 900 names, EXTEND_BATCH 500), every retention request sent, then the SAME
  batch is sent again with the same `recordedBefore` (once). It goes through extendPass with a new option:
  - D7, `ctx.force === true` makes extendPass send every PROVED name of `predicted` whatever its lock: its one filter
    call (backuppoolextend.js:177, `shortNamesOf(table, predicted, ctx.floorMs)`) passes `Infinity` as the filter floor
    when forced. Answers are still checked against `ctx.floorMs` (askExtend, parseExtend :760), so a forced extension
    must still reach the manifest lock. Reason: a stale name is by definition one the Mac holds PROVED past the floor
    (or it would have been extended in the walk), so the unforced filter would send nothing and the retry would be
    stale again. Rejected: a second extend function, which would duplicate the 403 rules (c1). Weakest premise: that a
    name the relay calls stale but the Mac holds PROVED past the floor exists at all (a row whose retain_until is
    below what the Mac recorded); if it never does, the arm only costs its test.
  - The forced pass is called as the walk's pass is (backupsnapshot.js:1218-1219), through the same seam:
    `(typeof deps.poolExtendPass === 'function' ? deps.poolExtendPass : extendPass)` (the walk's pass honours it at
    :1218, so sendPoolList does too; review round 4 W2), with the extendPass ctx `{ owner: ctx.owner, bucket: { prefix:
    fig.bucketPrefix }, epoch: ctx.epoch, floorMs: ctx.floorMs, weeklyCost: run.weeklyCost, force: true }` (the
    walk's `poolBucket()`, :1160, built from the same prefix).
  - Charged as the pass is (backupsnapshot.js:1216-1221): `run.charge.objects + batch.length > run.worstCase.objects`
    ends `budget` before any /extend is sent, with the fixed sentence `STALE_CHARGE_WHY` = 'the stale extend would pass
    the running charge' (so C6 (c) and C8b's budget arm can tell it from the walk's budget ends; review round 9, the
    rule "Reaching the phase"), and `roomLeft` (`roomLeft(fig.lastRem, fig.lastAt, run.charge, run.worstCase,
    run.weeklyCost)`) is judged first, its failure ending `budget` before any /extend with its own fixed sentence
    `STALE_ROOM_WHY` = 'the relay has too little left for the stale extend and a weekly backup' (review round 10 B1:
    distinct from the walk's roomLeft sentence at :1390, from STALE_CHARGE_WHY and from extendPass's batchFits
    sentence, backuppoolextend.js:250, so C6 (f) can tell this stop from all three); the names extendPass did not ask are
    given back. The parent's worst case reserves one object per listed name for this (2e).
    A REPLAYED /extend of the forced pass is charged twice (review round 14 W1, owner's call), as the manifest's
    replayed asks are (section 3, D3): the relay charges /extend `known.len()` objects per delivery behind a once-only
    nonce (backup.rs:1725-1800 at ba024b3fe6), and askSigned re-signs once on `replayed` (backupupload.js:1053), so one
    request the Mac counts once can cost the relay twice its names. c3a1 makes extendPass report it: its `done`
    (backuppoolextend.js:152) gains `replayed: []`, and every /extend request whose success answer carries `replayed:
    true` (askSigned's new field, section 3), or whose refusal's out carries `reached: true`, pushes its names there
    (beside `done.asked`, :186 and :190; a refusal with `reached` is already pushed to `asked` by the `o.reached` test).
    The give-back reads `const asked = xr && Array.isArray(xr.asked) ? Math.min(xr.asked.length, batch.length) :
    batch.length` (as backupsnapshot.js:1220; the forced pass sends only PROVED names, so asked can be below
    batch.length; review round 15 N1) and gives back `batch.length - asked`.
    sendPoolList, after the give-back and before the read order below, from every answer ok or not, when
    `xr && Array.isArray(xr.replayed)`, adds `Math.min(xr.replayed.length, asked)` to `run.charge.objects` (nothing
    otherwise, as from a stub `poolExtendPass` that names none), so a full `remaining` adopted at read order step 5 has its lastAt taken
    AFTER that charge. The charge and roomLeft tests before the pass are unchanged (`+ batch.length`, one object a
    name): a replay is known only after the pass, and it is charged then, so the Mac's charge never under-states the
    relay's for anything c3a adds. The charge may then pass `run.worstCase.objects`; a later batch's pass ends
    `budget` before any /extend (roomLeft is judged first, and where it passes the charge test `charge + batch >
    worstCase` fails), and on an end with no later check the fallback's room rests on slice d's worst
    case reserving for replays (D3's fourth premise). When no /extend is replayed, `replayed` is empty and every
    arithmetic is as before: C6's shared numbers, C6b's and C8b's (poolfake answers no `replayed`), unchanged. The walk's
    pass (backupsnapshot.js:1218) ignores the new field (D3's fourth premise). No test compares an extendPass answer
    whole (grep of deepEqual in backuppoolextend-10544.test.js: each names a field), so the new key reddens none.
    Rejected: doubling the pre-pass charge test to `+ 2 * batch.length`, which would change the arithmetic of every
    existing forced-pass arm and end runs that no replay touches. D3 rejected "record it for d" because it left a
    real 429 on the fallback; here that argument is met only in part, and this is D7's weakest premise (review round
    15 N4): the excess past the worst case is at most one batch in all (after any overshoot no later pass can start),
    it matters only on a fall-through end at or after the overshooting pass (that pass's own failing end, a later list refusal or second stale, or a later pass's `budget` before any /extend; review round 17 N2), and on such an end the fallback's room rests on
    slice d's worst case reserving for replays. Its `demoted` names go
    into sendPoolList's failing answer's `demoted` whatever branch decides (c2c section 2: every extend answer counts;
    the walk joins them at :1224-1226, ahead of its end tests). sendPoolList has no `state` (its parameters, section
    5), so the join into `state.pool.demotedNames` is the caller's, before it reads the end (below, "The caller's
    read"; review round 7 W1).
  - Its answer `xr` is then read in THIS order, the first that holds decides (review round 4 W1, owner's call; steps 1,
    2, 4 and 5 are the walk pass's own order at :1227-1231, step 3 is the stale rule's):
    1. a FAILING end (`!xr || xr.ok !== true`) keeps its own end, `calleeEnd(xr, POOL_PASS_ENDS)` (as :1227), so an
       access fault there is still `access` and is never reported as a move. The callee's fields are COPIED into
       sendPoolList's answer: `end` (as calleeEnd read it), `moved` (when that end is `moved`, as poolStopFields
       carries it), `code` and `because` (review round 8 N2), so the caller's read (below) finds `r.moved` and
       `r.code` where C8b's moved arm needs `pool.moved === 'bucket'`; C6's arms (d'') and (d''') test the copy in c3a1 (`moved` and `because` on a move, `code` on an access end, since a
       real move carries code null). Neither name is exported today
       (backupsnapshot.js defines them at :156 and :158 and its module.exports, :1736-1740, names neither), and
       backuppoollist.js cannot require backupsnapshot (c3a2 makes backupsnapshot require backuppoollist, a cycle), so
       c3a1 MOVES both into backuppoolextend.js, which exports them; backupsnapshot.js (already requiring that module,
       :61) and backuppoollist.js both import them from there, so the walk pass and the forced pass read one set. The
       move changes no behaviour: :1227 and :1413 (which passes its own POOL_WALK_ENDS, :157, staying in backupsnapshot)
       call the same function. Rejected: a copy with an agreement test (two definitions of one rule, review round 6 W2,
       owner's call). Weakest premise of the move (review round 7 C): that no later slice needs a different end set
       for the forced pass than for the walk pass. If one did, the forced pass would need its own set beside
       POOL_PASS_ENDS in backuppoolextend.js, and the "one set" argument for the move would no longer hold for it;
       the move itself would still stand, since calleeEnd takes its set as an argument;
    2. another bucket (`xr.bucketPrefix` a non-empty string different from `fig.bucketPrefix`, as :1223 tests it and
       :1228 ends on it)
       ends `moved`, moved: 'bucket' (the run always has a prefix here, section 1 step 4, so nothing is adopted);
    3. any name of the forced pass demoted (`xr.demoted` not empty, whatever the reason: `unknown`, NoSuchKey, or a
       lone 403 that extendPass demotes when its pass still ends ok) ABANDONS, end `abandon`; extendPass has already
       made it a CANDIDATE with its proved seal (table.demote);
    4. a `remaining` that is not null and not a full figure ends `budget` (as :1230);
    5. otherwise a full `remaining` with at least one name asked replaces sendPoolList's own lastRem, with lastAt the
       charge after it (as :1231), for every later batch's forced pass (not answered back, section 5); the batch is
       then sent again.
    Weakest premise of this order (review round 5 C1): that the walk pass's order is right for the forced pass too,
    so a failing pass that also names another bucket is reported as its failure, not as a move. If the relay ever
    answered a moved bucket with a refusal code on /extend (rather than an ok answer under the new prefix), the run
    would end with that code's end and d would not rotate until a later grant or pass named the new bucket; that
    costs one run, never a backup, and it is the walk's behaviour today.
  - A SECOND stale on the same batch: ABANDON, end `abandon`, and every name of that batch is demoted
    (`table.demote`, journaled), so the next run HEADs them. A demote that fails is ignored (the name stays PROVED; the
    next run's stale answer finds it again), in both of its forms (review round 9 N1): table.demote resolving false
    (demoteCheck refused) and table.demote REJECTING (appendLine could not write the `d` line,
    backuppooltable.js:494-501). sendPoolList wraps each call in a catch that answers null, as storeBatch's `journal`
    does (backuppoolwalk.js:132), so a rejection never escapes and sendPoolList still never rejects (section 5). EVERY name of the batch goes into the answer's `demoted`, including a name
    whose demote call failed (review round 8 W1, owner's call): the answer's `demoted` is what reaches `pool.demoted`
    (the caller's join, below), and slice d must re-price the batch either way, since the relay called every one of
    them stale twice; the table write is best-effort and is not what the answer reports. Without this the caller's
    join finds only the forced pass's names and a second stale answers `pool.demoted` 0, so d keeps `sealed`.
    Weakest premise of this call (review round 9 CONVENTION): that slice d reads `pool.demoted` only as "re-price the
    fallback and drop `sealed`", never as "the table demoted this many names". After a second stale whose demote
    calls partly failed, `pool.demoted` counts names the table still holds PROVED; a d that took it as a count of
    table demotions (to size a HEAD round, say) would over-count by exactly those, and would have to read the table
    instead.
- The caller's read of sendPoolList's answer (c3a2; review round 7 W1, owner's call, the reviewer's fix). The walk
  reads every callee through `calleeEnd(x, <set>)` and `poolStopFields(x, e)` (backupsnapshot.js:1227, :1413,
  :219-225): an end outside the set reads `weekly`, and `moved` is carried only when the end read is `moved`.
  sendPoolList ends `abandon`, `poolOff`, `member` and `weekly` (listEnd) and `access`, `moved` and `budget` (the
  forced pass, read order steps 1, 2 and 4), so c3a1 defines `POOL_LIST_ENDS` = { weekly, access, moved, poolOff,
  budget, member, abandon } in backuppoolextend.js, exported beside calleeEnd and POOL_PASS_ENDS. In snapshotInner,
  after sendPoolList returns `r`:
  1. join `demoted` from EVERY answer into `state.pool.demotedNames` (`Array.isArray(r && r.demoted) ? r.demoted :
     []`; empty on complete, since any demotion abandons, read order step 3), before any branch, as :1224-1226 does
     for the walk pass;
  2. on `!r || r.ok !== true`: `const e = calleeEnd(r, POOL_LIST_ENDS)`, then `poolEnd(e, (r && r.because) || 'the
     pool list gave no answer', poolStopFields(r, e))`, so `pool.code` and `pool.moved` reach the answer as the walk's
     do;
  3. otherwise the COMPLETE path (section 7).
  A set that omitted `moved` would read a list-time bucket move as `weekly` and d would never rotate on it; one that
  omitted `access` or `budget` would hide those ends the same way; a dropped join would lose the forced pass's
  demotions from `pool.demoted`. C6b and C8b test each through takeSnapshot (Checks). Weakest premise (review round 8
  C): that POOL_LIST_ENDS names every end sendPoolList can answer. A new end left out of it (by a later change to
  listEnd or to the forced pass) reads `weekly`, and only an arm for that end would show it; C8b has one arm per end
  listed here and none for an end not yet written.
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
- The input check knows these calls (c3a2; review round 6 W3, owner's call): POOL_TABLE_METHODS
  (backupsnapshot.js:187, read by poolInputProblem at :209) lists only peek, statOf, entry, prove, demote, drop,
  addSeal and setAside, and the phase also calls `setPending` (section 5), `setManifestNames`, `setStat` and
  `dropStat` (above). c3a2 adds those four names to POOL_TABLE_METHODS, so a table lacking one ends `input` before
  anything is sent, instead of spending a manifest grant and then throwing at setPending. The real table
  (backuppooltable.js:558-576) has all four. The migration updates the tests that build a table from that list
  (Checks, Migration). Weakest premise (review round 7 C): that every table a later slice hands in (d's table load)
  has all twelve methods. If d's loaded table lacked one, or a wrapper around it forwarded only the old eight (as the
  frozen-views test's `shared` did, :807-808), every pool run would end `input` before anything is sent: safe, since
  it falls through, but pool mode would never run and only a test that reaches `complete` with d's table would show
  it.
- D8, memory in c3a, the file and the state file in d: slice d owns the table's compaction (c2c "Not in this slice")
  and the state write (withRun through backuprun), so d compacts (which writes the `s` and `m` lines,
  backuppooltable.js:635-640) BEFORE it writes the state file that records this manifest: that is the parent's "in the
  table, then the state file". c3a cannot order the two itself, because it writes no compaction and no state file (it
  does journal to the table file: each `table.demote`, the forced pass's and the second-stale rule's, appends a `d`
  line flushed to disk, backuppooltable.js:497; review round 3 N3). Weakest premise: that d
  compacts before withRun; if d wrote the state first and crashed, the state would name a manifest whose names the
  table does not protect from eviction for one run, which costs at most re-proving those names by HEAD, never a backup.
- Any throw in steps 2 to 4 is caught: the answer stays `ok: true`, with `pool.statsWritten: false`. The manifest and
  its list are complete on the relay; failing the run there would make its weekly fallback store a second, redundant
  backup. On success `pool.statsWritten: true`. Weakest premise: that a half-written table is harmless (the manifest
  names set and the stats partial, or the names set and a drop not made). A missing stat entry costs the next run a
  read and a HEAD, never a wrong backup. A stale entry that step 4 failed to drop cannot hit either: predictFiles
  takes an entry only when size, mtimeNs, ctimeNs, ino and the scan key all equal the listing (backuppoolpredict.js:40),
  and a changed file's listing differs in at least one. If a later change let an entry hit on less than all five, a
  half-written table would become a wrong-backup risk and this call would have to become an end `weekly`.

## 8. Memory (the slice d gate)

- The gate (parent "Order of work" d, Baron 01-01, restated in the parent by this slice): d may not turn pool mode on
  until the heap is under 1 GiB at BOTH (i) the walk's end on 500,000 files x 3 names (c2c measured 1601.8 MiB there,
  1085.2 at the gate) and (ii) the manifest phase peak at the just-fits tree of each shape (1 name a file and 3 names
  a file, found under the real plan JSON budget, M2 below), the higher of the two peaks. The gate figure is heap used
  plus external (both are this process's memory; a Buffer lands in external), and M2 reports each separately as well
  (review round 3 W3, owner's call). (i) alone cannot be the gate any more: 500,000 x 3 is 1,500,000 names, past MAX_POOL_PER_MANIFEST,
  so that tree never reaches a manifest and its peak is the walk's. The one-name baseline is c2c's figure AFTER its
  round 2: 982.0 MiB (984.4 with external) at 500,000 files (poolmode-10544.md, review round 2 table), so the margin
  under 1 GiB is about 42 MiB, not the 56 MiB the earlier 967.8 figure gave.
  Part (ii) is not established by M2: its seams do not read memory while the manifest PUT is in flight, when the
  real fetch's copies are live beside the caller's (reasoned from the c3a3 record's Fold 3 retainers and a stand-alone check at
  100 MiB, not measured by M2; see "M2, measured" below; code round 4 W1, code round 5 W1 and W2). So slice d must
  measure the manifest phase peak WHILE the PUT is in flight, at the just-fits trees, before it relies on part (ii).
  M2's result beside the expectation above: 902.4 MiB at the seams (j3), under 1 GiB there, and an ESTIMATE of
  1,096.9 to 1,370.4 MiB while the PUT is in flight, entirely over 1,024 (code round 5 N3). The 42 MiB margin is c2c's
  500,000-file figure; at the just-fits trees M2 measured walk-ends of 620.2 (j1) and 532.3 MiB (j3).
- c3a ADDS a new peak after the walk, the same one the weekly run already pays at its manifest, while the pool run
  still holds its table and stat entries: the manifest JSON string (made by JSON.stringify at sealOffThread :1698 and
  dropped right after the post at :1724-1725, `json = null`, in ONE synchronous stretch, so it is never held across
  the worker's wait; up to the JSON budget,
  PLAN_MANIFEST_JSON_BUDGET 153.6 MiB, backupsnapshot.js:106), the sealed
  bytes and uploadManifest's copy of them (external memory, backupupload.js:1178), uploadManifest's key sets (`avoid`,
  `chunkKeys` and the `owners` array of one owner string per chunk, backupupload.js:1197-1229: all linear in names),
  the `objects` map, `poolList`, poolBatchesOf's batches and distinct-check Set, setManifestNames' Set, and the pending
  record (after D4's slice change, an array of shared strings). The post's serialized message is NOT a transient of
  that stretch: it sits in the worker port's queue, outside the V8 heap, until the worker reads it, so it lives across
  the wait, and only maxRSS sees it (review round 3 N2).
- The cut c3a makes (planned now, not conditional on M2): it releases everything the rest of the phase does not read,
  at the first step where nothing reads it:
  - step 1, before the names test: `prows = vrows = null` (the prediction rows and their frozen views; c2c counted them
    inside the pool's 320 MiB extra at 500,000 files). `items` and `queued` are already empty after the last poolFlush
    (:1398, :1401), so they are not a cut;
  - step 5, after the re-gate: `pendingDem = null`;
  - step 7, after the seal: `manifest = objects = null`, and `const fileCount = files.length` then `files.length = 0`
    (`files` is a const, :1248, so it is emptied, not reassigned). Nothing later reads `files`: the hash and step 2's
    chunk guard come before the seal, putManifest takes `Object.values(stored)`, not `objects`, section 7 step 4 reads
    `listed.files`, and the answer's `files` is `fileCount` (review round 3 W1; the earlier "files stays" was
    backwards);
  - step 10, after the key check: `stored = sealed = null` (`stored` becomes a `let`, :1387; the pool phase's `sealed`
    is its own `let`). Nothing later reads either: section 7 and setPending use `poolList`, D3's per-ask charge uses the
    number `size`, and the pool phase has no resend (that is the hand-over path, :1634).
  The cut (c3a2) changes nothing in uploadManifest (that is the weekly path too) and does not stream anything; the
  only change inside uploadManifest in c3a is c3a3's tests-only `upload-before-ask` memoryAt site (below; review
  round 5 N2).
- The honest figure: at 500,000 files x 1 name the manifest JSON alone is about 136 MiB or more (286 bytes a chunk
  measured for weekly keys, :103-104; pool keys are not shorter), over three times the 42 MiB margin, and the seal and
  uploadManifest's copy add their own. What step 1 frees is bounded by c2c's rows and views, a part of 320 MiB, and
  not all of that is held at the seal. The just-fits trees have a manifest JSON near the 153.6 MiB budget by
  construction, larger still. So c3a does NOT expect the manifest phase peak to come under 1 GiB at the just-fits
  trees, and does not try to. Slice d's switch-on therefore needs the manifest build streamed (the JSON written and
  sealed in pieces, so the whole string and its copies are never held at once), or a cut of the same size, as a named
  prerequisite ("Not in this slice"). c3a does not design it.
  M2's result beside this pre-M2 expectation (code round 5 N3): the seam peak was LOWER than expected, 902.4 MiB
  (j3), not over 1 GiB at the seams, because the just-fits trees stop at 315,000 and 169,000 files with less walk
  state under the manifest (reasoned from the walk-end figures, not measured; code round 6 W3); the PUT in flight, which no seam reads, is ESTIMATED at 1,096.9 to 1,370.4 MiB for j3
  (see "M2, measured"). Streaming stays the named prerequisite until slice d measures that window and it is under 1 GiB (code round 6 N2).
- M2, how c3a measures it (PR c3a3; a measurement recorded in the PR and in this plan's review log, not a test): c2c's M1
  harness (trees in the session scratch folder, deleted after), extended past noManifest with an in-memory relay
  answering the manifest grant, the PUT and the list, and changed to catch a TRANSIENT peak:
  - readings after two gc calls (c2c's method) see only what is retained, at five points: the walk's end, after the
    seal, after putManifest, after the list completes, after the table writes;
  - the phase's peak is read WITHOUT gc, SYNCHRONOUSLY, at the points where it is made. The phase's big transients
    live inside synchronous stretches (the JSON string from stringify to the post, above; uploadManifest's copy and key
    sets before its first await; poolBatchesOf's distinct-check Set; setManifestNames' Set), so a timer would never
    fire while they live (review round 2 B1: the earlier 10 ms timer could not see them). c3a adds a tests-only seam,
    `deps.memoryAt(point)`, called at: `after-stringify` (sealOffThread, right after :1698; takeSnapshot passes it in
    sealOffThread's opts as it passes workerFile, :1601-1602), `after-post` (right after :1724-1725), `upload-before-ask`
    (inside uploadManifest, after its copy and its key sets and before its first await, the grant request at :1256),
    `after-batches` (sendPoolList, right after poolBatchesOf returns) and `after-manifest-names` (right after
    setManifestNames). In PRODUCTION it is a no-op: `deps.memoryAt` defaults to undefined and each site is
    `if (typeof deps.memoryAt === 'function') { try { deps.memoryAt(point); } catch { } }` (a throw from the hook is
    ignored, code round 1 C1), so no production caller passes it, nothing is
    read and nothing is allocated. The sites live in three files (review round 5 N2): backupsnapshot.js
    (after-stringify and after-post inside sealOffThread, after-manifest-names), backupupload.js (upload-before-ask
    inside uploadManifest) and backuppoollist.js (after-batches inside sendPoolList). Three engine checks (c3a3, code round 6 N4), all
    in backupsnapshot-poolmode2-10544.test.js because the
    `upload-before-ask` site is inside the REAL uploadManifest, which only that file runs (the unit file stands in for
    uploadManifest whole): M2a, a complete run WITH a recording memoryAt records exactly the five point names in the
    order above, so removing a site or moving it across another goes red (review round 3 N5), and its hook checks the
    state each position implies (no manifest grant asked and uploadManifest's copy taken at upload-before-ask, no
    /manifest-pool call at after-batches, the names in the table and no stat entry yet at after-manifest-names);
    M2c, reading the three files' source, requires each site to be, once, a line that is exactly its one canonical
    synchronous call (code round 3 W1) and pins it to its neighbours (after-stringify straight after the
    stringify, after-post straight after `json = null;` and the post, upload-before-ask straight after the snapshot
    id check (code round 4 N3), after the owners Set and straight before the grant loop, after-batches straight after
    poolBatchesOf, after-manifest-names straight after setManifestNames, each neighbour as its whole code line, so
    code appended to one goes red (code round 6 W2); comments are taken out of each line first, a blank or wholly
    comment line is skipped, code after a block comment's close is code, and the catch comment's words are not
    pinned, code round 4 N2, code round 5 N1, code round 6 W1 and N5), because the key sets, the batches and sealOffThread's string
    are locals no runtime state in the test can see (code round 2 W1, W2, W3); and M2a's hook requires each reading
    to run synchronously inside its site's own function (the stack names sealOffThread, uploadManifestInner,
    sendPoolList or snapshotInner; code round 4 W2). So a removal, a move that leaves its pinned line behind (even by one line) or a deferral of a site, or
    of the hand-over that passes memoryAt to sealOffThread, sendPoolList or uploadManifest, goes red, and M2a's "once
    each" reds a second call placed anywhere else. Because every site is pinned to the code line straight above it, a
    line put straight above a site, an unbraced `if` among them, goes red too (code round 4 N3). M2c pins the
    hand-overs as it pins the sites (code round 5 W3): sealOffThread's opts line and sendPoolList's deps line are each
    their canonical text, the pool manifest goes up with dPool built from deps whole, and in each of the three files
    the only code lines naming memoryAt are the sites and those two lines, so a synchronous wrapper at a hand-over
    (one that builds a second manifest string or copies poolList before the reading) goes red, and so does a harmless
    plain wrapper (the safe direction). M2c is a tripwire against ACCIDENTAL edits (a move, a reformat that changes
    meaning, a wrapper added by someone who did not know the seams), not a guard against deliberate evasion, which a
    regex over source cannot be; the real guarantee is this site list and M2a's runtime checks (decision D13 in the
    c3a3 decisions notes, in the PR). Not seen by any check, and each a review question (the list covers accidental
    shapes, not every deliberate one): code added further up that leaves the pinned neighbours in place (an await, a
    release, anything that changes what is held at the reading; code round 3 W2), a wrapper that never writes the
    name memoryAt (a computed key, a Proxy over deps; code round 5 W3), a string holding `/*` anywhere in the three files (it hides code up to the next `*/`) or ` //` on a pinned
    line (code round 6 W1, round 7 N1), and a `//` comment written straight after code with no space, which is read
    as code (the safe direction; round 7 N2). A site moved together with its pinned line stays green, harmlessly
    (round 7 N3); and M2b, the same tree run with memoryAt
    undefined answers deep-equal to that recording run (end `complete`, the same keys and values, `askedAt` and
    `manifestKey` left out: `askedAt` is a clock reading, and `manifestKey` differs because poolfake numbers each
    manifest key from a counter the bucket keeps, section "Checks to write", Migration; `sealedHash` covers no time,
    section 2 D1), so a site that changes the answer goes red (review round 4 N9: "the same as today" compared against
    a noManifest ending that c3a removes). M2b's recipe, stated because a second run on the same bucket would
    otherwise not complete the same way (review round 5 W2, owner's call: the simpler arm): both runs use one bucket,
    `keepOf(b)` is taken before the first run and called between the two (so the second run's pool PUTs do not 412
    on the first run's objects and rotate, and `pool.bucketPrefix` keeps the same port), and each run gets a fresh
    coordinator and a fresh table.
    M2's hook reads `process.memoryUsage()` (heapUsed and external, each kept, and their sum, the gate figure) in the
    same synchronous call and records it. A
    reading taken after a function returns sees that function's garbage only if no collection ran in between, so a
    figure at `after-batches` is a lower bound for the Set and is labelled so. A worker's own heap is not in the main
    process's figures, so peak RSS (`process.resourceUsage().maxRSS`) is read too, once before the phase and once after.
    maxRSS is the process's HIGH-WATER mark, so the delta across the phase shows only how far the phase's peak rose
    ABOVE the highest point before it (the walk's own peak): a phase peak between seams that stays below the walk's
    peak leaves the delta at 0 and is invisible to it (review round 4 N11). The delta is therefore evidence of a
    between-seams peak only when it is positive, never evidence of its absence, and M2 says so beside the figure;
  - CONTROL arm (review round 3 W2): the same run with the M2 hook, and inside the ONE hook call at `after-stringify`:
    read `process.memoryUsage()` (before), allocate a 100 MiB transient, drop it, read again (after), all synchronous,
    and take the delta between those two readings, not against a separate plain run (the control's allocation can
    start a collection that frees garbage the plain run still counted). Two transients, each judged ALONE, each by
    the figure it lands in: a string made the way the real one is, `JSON.stringify` over an array of about 100 MiB of
    short strings (a flat string in the V8 heap; `'x'.repeat(n)` is a rope and a Buffer's `toString('latin1')` over
    about 1 MB is an external string, and neither is shaped like stringify's), must raise heapUsed by at least
    100 MiB; a 100 MiB Buffer must raise external by at least 100 MiB. Summing the two would let one arm pass alone.
    The stringify INPUT array is built BEFORE the `before` reading and kept alive (referenced) until after the `after`
    reading, so the delta measures the stringify OUTPUT alone: built between the readings, the array by itself would
    raise heapUsed past 100 MiB, and a collection of older garbage during its allocation could pull the delta below
    100 MiB, so the arm would pass or fail blind to the string (review round 4 W5, owner's call). In the CONTROL arm
    only, `gc()` is called just before the `before` reading, so garbage from the build is not collected between the
    two readings and counted against the delta; the measured runs call no gc inside the hook. M2 therefore runs node
    with `--expose-gc` (c2c's two-gc readings need it already; the control's call is the third use). M2 is valid only
    if both deltas hold; if not, the readings miss synchronous transients and M2 reports that instead of a figure.
  - the budget and the ids: M2 sets `deps.planGb` (without it the budget is MANIFEST_JSON_BUDGET, 51.2 MiB, not the plan
    budget, :970-971), large enough that neither the plan's bytes nor its chunk cap ends the run (:1124; the value
    recorded), so the budget is the real PLAN_MANIFEST_JSON_BUDGET, and states the ctx id lengths it used (org, member,
    epoch, snapshot) and the pool key length `keyLen` they give. Each pool name is charged `CHUNK_NAME_LEN + 6 +
    keyLen` in the walk (:1508; with 32-hex ids `keyLen` is about 137, so about 207 bytes) plus its file's entryBytes
    (about 175), and with planGb set the walk ends `tooManyPieces` between files once the estimate passes the budget
    (:1536), and the pre-walk expectation (:1124) may refuse first; M2 records which one fires. That is the WALK'S
    estimate, not the manifest JSON's size: (a)'s 286 bytes a chunk (:103-104) is measured weekly manifest JSON, so it
    does not say where the walk stops.
  - Trees: the gate's figure comes from the JUST-FITS trees of TWO shapes (review round 3 W3, owner's call), because
    per-file and per-name state favour different shapes: (j1) files of one name each, the file shape of (a), about
    420,000 files expected; (j3) files of three names each, the file shape of (c), about 173,000 files but about
    520,000 names expected. Each file count is found by a search under the real budget. Search rule, per shape:
    bisect the file count N, between 1 and 500,000 (MAX_FILES) for j1 and between 1 and 333,333 (the most whole
    three-name files under MAX_POOL_PER_MANIFEST) for j3; each probe is a full run with planGb set. A probe PASSES
    when the walk reaches the seal and the list completes; it FAILS when it ends `tooManyPieces` (:1536) or at the
    pre-walk expectation's refusal (:1124); any other end ABORTS the search, and M2 reports that end for that shape
    instead of a figure. Endpoints: the upper bound is probed first, and if it passes it is the just-fits N (no
    bisection); N = 1 is probed next, and if it fails the search aborts (no figure). Monotonic assumption, stated: for
    one shape, a larger N never reaches further than a smaller one, since the walk's estimate and the expectation only
    grow with files; the search does not prove it, and a passing probe above a failing one is reported as a broken
    assumption and aborts. The bisection runs until the interval between the largest passing N and the smallest
    failing N is at most 1,000 files; each shape's largest passing N is recorded in the PR and in this plan's review
    log, with its run's manifest JSON size and its distance under the budget. The gate's part (ii) is the HIGHER of
    the two shapes' manifest phase peaks, in heapUsed plus external, with heapUsed and external also stated apart. (a) 500,000 files x
    1 name, (b) 333,333 files x 3 names (999,999 names, the largest whole-file tree under MAX_POOL_PER_MANIFEST) and (c)
    500,000 files x 3 names are REACHED-WHERE measurements: at about 382 bytes a file for (a), about 190 MB against
    the 161 MB (153.6 MiB) budget, all three are expected to end before the seal, and M2 records WHERE each ends
    (expectation, walk budget, or section 2's guard). A tree that ends before the seal is run a second time with
    maxManifestJson raised, and that figure is labelled as past the real budget, never used for the gate. The PR
    states each peak and its delta over the walk's end, in MiB.
- STOP-FOR-REVIEW: c3a does not turn anything on, so a figure over 1 GiB does not block c3a's merge; it is stated, and
  the parent's gate line is rewritten in this slice (done in this plan's commit) to judge both points. Weakest
  premise: that landing c3a with a known over-gate peak costs nothing, because pool mode stays reachable only through
  `input.pool` (tests) until d. If d were split so that a part of it turned pool mode on before the streaming work, the
  over-gate peak would reach a person's Mac; the parent's gate line is what stops that, so it must not be weakened
  without a new M2.

## 9. The answers, and the allowlist c2c asked c3 to revisit

- D9, an ok pool answer is a stored snapshot: `{ ok: true, manifestKey, sealedHash, files, skipped, skippedList,
  uploaded, reused, added (empty), bucket (state.bucket, the index's), sealedInProcess?, manifestAsks, askedAt?,
  statEntries | statEntriesDropped, pool: { end: 'complete', fallThrough: false, reason: null, poolCount,
  statsWritten, bucketPrefix, charge, demoted, because: undefined } }`: the weekly ok answer's keys (:1645) minus
  poolNames, plus `pool`. poolAnswer (:228-241) does NOT apply the allowlist or the fixed sentence to it: `moveAll` (:232) becomes
  `sp.past && pool.end !== 'precheck' && pool.end !== 'complete'`. Reason: backuprun reads `ok === true` as a stored
  snapshot (backuprun.js:290), withRun keeps `sealedHash` only from `ok && !unchanged` (backupstate.js:570), and
  personalbackup reads skipped and skippedList on an ok run (personalbackup.js:629); under `pool.*` none of them would
  see it. withRun over it changes no index (added empty, bucket the index's) and sets `sealed` to the pool hash.
  `uploaded` and `reused` answer 0 on a pool run: the pool walk increments neither (they are counted only on the
  weekly path, :1319 and :1526), and no reader of a snapshot answer takes them (grep of backuprun, backupstate,
  backupjob, backuptick, personalbackup at 236b4ab93a: no hit). Filling them is left to d, which owns what a
  person is shown.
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
  `pool.pendingDemoted` are no longer answered (D2; `stored` is consumed by the manifest). The tests that read
  `pool.stored` read the chunks given to uploadManifest instead (Checks, Migration).
- C17 of c2c (backupsnapshot-poolmode-10544.test.js:495) checks a fall-through answer's top-level keys against the
  nine of POOL_TOP_KEYS; with D5 there are ten, and C17's list gains `chargedPeriod`.
- `pool.demoted` counts names demoted or called stale twice (c2c D15's extend demotions, now including the stale
  rule's forced pass, plus every name of a batch the relay called stale twice, whether or not its demote call
  succeeded; section 6, with its weakest premise; review round 9 CONVENTION), so d's P4 "drop sealed when a name was demoted" sees them on a fall-through. Both reach it
  by one route: sendPoolList's answer's `demoted` (the forced pass's names, and on a second stale every name of the
  batch, section 6), joined by the caller (section 6, "The caller's read", step 1; review round 8 W1).

## 10. Reachability, sourcehash, and production

- engine.reachable.test.js, c3a1: the excuses for poolBatchesOf and askManifestPool (:30-31) come off
  (backuppoollist.js calls both, a non-test caller, :712). sendPoolList gains a TEMPORARY excuse: exported and called
  by nothing but backuppoollist-10544.test.js until c3a2, which calls it from backupsnapshot and removes the excuse.
  listEnd needs none (sendPoolList calls it in its own module, which the orphan search counts, :713-718).
- engine.reachable.test.js, c3a2: poolListsUsedUp's excuse (:29) comes off (the grant outcomes call it) and
  sendPoolList's temporary one with it. storedMatches' excuse (:28) says c3 "either calls it there or removes it":
  c3a adds no pool PUT path (the manifest PUT is uploadManifest's), so the excuse is rewritten to say so and to name
  slice d's fill, which reuses storeBatch, as the slice that removes it or calls it.
- sourcehash-10544.test.js (c3a2, when backupsnapshot first requires it): `backuppoollist` is a new direct require of backupsnapshot (a SCAN_RULES_MODULES module),
  so it goes in EXEMPT with its reason (it sends names already decided and reads no file bytes), as c2c did for
  backuppoolwalk and backuppoolextend; the fresh-process load test (backupsnapshot-statentries2-10544.test.js) also
  requires it in the child and keeps asserting none of the pool modules loads the table or the state.
- backuprun is unchanged; pool mode stays reachable only through `input.pool`. stripState (backuprun.js:175-180)
  already removes statEntries; no production answer carries `pool`.

## Decided (index)
D1 the pool hash, tagged, contentHash untouched (section 2). D2 pending demotions re-gated before the manifest grant
(section 3). D3 manifest bytes charged per ask, 2 x (MAX_REGRANTS + 1) = 8 sizes reserved before the first (round 10 W4), a replayed ask charged twice through askSigned's
`replayed` and uploadManifest's `onManifestReplay` (section 3). D4 the pending record
without stat entries or a persisted batch counter; setPending copies by slice (section 5). D5 chargedPeriod top-level
(section 9). D6 one list classifier, no access faults, with a `badAnswer` marker from askManifestPool so a refused answer is told
from one that never left the Mac (section 6). D7 extendPass `force` for the stale rule, and its `replayed` names charged a second time (section 6, round 14 W1).
D8 table writes in memory, compaction and state in d (section 7). D9 the ok pool answer shaped as a weekly stored one,
outside the allowlist (section 9). D10 the split (top): c3a keeps lastSealed refused; d after c3b.

## Where the parent and the code disagree, and the call
- Parent section 5's pending record holds "the run's stat entries" and "lastRecordedBatch": D4 keeps neither in the
  table (memory and no reader).
- Parent section 5 names no re-gate before the manifest; c2c's D8 premise requires one (D2).
- Parent section 1 has every stat step of a pool run in the pool run; the table FILE steps are d's (D8).
- Parent section 2e's worst case reserves "MAX_REGRANTS + 1 = 4 times the MANIFEST BOUND" (poolup-10544.md:288);
  D3's check reserves 8 (2 x (MAX_REGRANTS + 1), replays charged twice; section 3, review round 10 W4). The call:
  c3a keeps 8 (it has no production caller, so nothing real ends early), and slice d reserves 8 in the POOL run's
  worst case and edits the parent's text with the gate ("Not in this slice"; the parent's order of work d points
  here; review round 11 CONVENTION).
- Parent section 2e's worst case reserves "one object per short-lock name" for the walk's pass and "one object per
  listed name for the stale re-extend" (poolup-10544.md:287-288), and each file's upload objects once (its upper bound). A replayed /extend or
  pool grant can cost the relay two (D3's fourth premise, review round 14 W1). The call: c3a charges a replayed
  FORCED pass twice (section 6), so the Mac's charge records it, but leaves the parent's reserve as written, since c3a
  has no production caller; slice d's worst case reserves for replayed extend objects, and replayed grant objects and bytes, and edits 2e with the
  gate ("Not in this slice"; the parent's order of work d points here).

## Not in this slice
- c3b: lastSealed accepted in pool mode; the pool UNCHANGED answer; the stat cache alone written on it. d comes
  after c3b (top, "d after c3b").
- d: compaction of the table (every 5 minutes and at the end) and its order before the state write; the state write
  itself; the period marks for `poolLists`, `abandon`, `poolOff` (a day) and P4's weekly mode; accessFaultSince from an
  `access` end; rotation on `moved: 'bucket'`; dropping `sealed` on a fall-through with demotions; the gate and re-gate
  arithmetic (including the stale reserve and the manifest grants' bytes: the POOL run's worst case reserves `2 *
  (MAX_REGRANTS + 1)` = 8 manifest bounds, not the parent's 4 (poolup-10544.md :288), to match D3's doubled check,
  section 3, review round 10 W4; d edits the parent's text with the gate); whether the weekly fallback's
  weeklyCost reserves 8 manifest bounds rather than 4, since the relay charges the fallback's own replayed asks twice
  as well (today's exposure, unchanged by the pool; section 3, D3's third premise, review round 11 W1); the manifest
  COUNTER's undercount under replays, beside MANIFEST_RESERVE (backuprun.js:325; the same premise, review round 11
  N4); the pool worst case reserves for replayed extend objects, and replayed grant objects and bytes (a replayed /extend or pool grant can cost
  the relay twice its objects, a grant twice its bytes too, backup.rs:1538-1545, review round 15 W1: the walk's, merged before c3a and unchanged by it, and the forced stale pass's, which
  c3a charges twice; D3's fourth premise, section 6, review round 14 W1); the fall-through run; the probe; the fill;
  the table load; any production caller. And the memory gate itself (section 8), judged at the walk's end on
  500,000 x 3 and at the manifest phase peak at the just-fits tree of each shape (the higher peak, heap used plus
  external).
- d: the stat cache writes of WEEKLY runs with the switch on. The parent (section 1, STAT CACHE, poolup-10544.md:152-153)
  has every completed run with the switch on, weekly runs included, write each listed file's entry whole, or the fill
  never starts; c2b handed those writes to c3 (poolwire-10544.md:173), but c3a writes only on a complete pool list and
  c3b only on a pool unchanged, and stripState drops statEntries from every answer (backuprun.js:178). d loads the
  table, so d writes them (parent "Order of work" d says so).
- d's switch-on PREREQUISITE, memory: the manifest build streamed (or a cut of the same size), since c3a's section 8
  expects the manifest phase peak over 1 GiB at the just-fits trees. Not designed here. M2's result (code round 5 N3):
  902.4 MiB at the seams, not over 1 GiB there; the PUT in flight ESTIMATED at 1,096.9 to 1,370.4 MiB (j3), not
  measured; the prerequisite stands until d measures that window and it is under 1 GiB ("M2, measured"; code round 6 N2).
- Restore and an incomplete pool manifest: NOT a prerequisite of d (kosmos#12129, closed 2027-01-02). The card was
  filed from the fields of the relay's manifest listing (content.rs `listed`) without reading the query that feeds
  it: the relay already skips a part-recorded pool manifest (`pool_count > recorded`, db.rs `pool_partial_sql`, used by
  `backup_manifests_ordered` for every restore list, relay commit bce96a58b, deployed), so an abandoned pool manifest,
  or one sealed with no list, is never offered for restore. What stays on the Mac side is c3a's: the declared
  `pool_count` equals the manifest's distinct pool names (section 4), and a run counts as done only on `complete`.
  d is not blocked by #12129 (review round 3 W8 named it; closed since).
- The drill (parent e).

## Checks to write (c3a)
Every check runs through takeSnapshot with c2c's fake relay extended by three routes (the manifest grant, the manifest
PUT on the fake fetch, /manifest-pool) unless it names a module. Each CONTROL can give the dangerous answer. Each check
is tagged with its PR (section "PRs"); a c3a1 check names a module and runs without backupsnapshot's phase or
poolfake's manifest routes.

### Reaching the phase (the rule for every check below; review round 9, owner's call)
Rounds 8 and 9 each found runs that never reach the phase their check is about: an all-PROVED run ending `weekly`
at step 4 for want of a bucket (round 8 B1), forced-pass arms ending `budget` at the pass's charge on the default
gate, a priming run storing nothing past the default worst case or the fake's default remaining, controls ending
`budget` at step 8, a shallow `pool` input ending `input` (round 9 B1, W3, W4). Each was silent because its subject
assertion could also pass on the earlier end. So the rule is stated once here, for the class, and every check cites
it as "(Reaching the phase)":
- Every arm that tests the MANIFEST phase, and every migrated run expected to reach it, asserts BEFORE its subject
  assertions that it got there: `r.manifestAsks >= 1` (through takeSnapshot), or in the unit file fakeManifest's
  `calls.length >= 1`, with the message `premise: reached the manifest phase (<r.pool.end>: <r.pool.because>)`.
- Every arm that tests the LIST phase, and every migrated run expected to reach it, asserts first that the list was
  asked: MANIFEST_POOL_ROUTE is in `routes(c)` (poolmode2), the fake poolSendList was called (the unit file), or the
  test's own macRequest saw at least one /manifest-pool request (c3a1). An arm about the forced pass also asserts
  its own exact /extend count and its /manifest-pool count, as C6's head states (review round 17 N1).
- An arm whose subject is an end BEFORE the phase or step it tests (step 4's no-bucket, step 3's MAX guard, step
  5's re-gate or roomLeft, step 8's budget, step 9's beforeManifest, the forced pass's charge or roomLeft) asserts the exact end AND the exact
  sentence in `pool.because` (NO_BUCKET_WHY, TOO_MANY_POOL_WHY, MANIFEST_BYTES_WHY, the roomLeft sentence at
  backupsnapshot.js:1172, STALE_CHARGE_WHY, STALE_ROOM_WHY, the :1607 sentence), and `manifestAsks` 0 where nothing may be asked. An end alone is not
  enough: `weekly` and `budget` each have several sources.
- Every PRIMING run (a run whose answer feeds `storedOf`, `primedFrom` or `relayK`) asserts `r1.pool.end ===
  'complete'` (with `r1.pool.because` as the message) and the exact number of names `storedOf(r1)` holds, since a
  priming run that ends early hands later runs an empty or short table and relay, and they end somewhere else.
- A run given `pool` in its input passes the WHOLE pool form, never `{ pool: { bucket } }`: poolmode2's `take`
  merges input with a shallow Object.assign (:70-71), so a partial `pool` replaces the default and loses `table` and
  `deadlineMs`, and the run ends `input`. The form, used at every site below (review round 9 W3):
  `{ pool: { table: <the run's table>, bucket: { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs: Date.now()
  + 10 * 60 * 1000 } }`, the shape of C10's `withX` (poolmode2 :289), with `take`'s table argument `null` as :296
  passes it.
- A run that sets a worst case or a weekly cost sets it ONLY through the file's `budget` helper, never through
  `poolGate` alone (review round 11 B1, owner's call). Rounds 8, 9 and 11 each found runs whose figure never reached
  the phase, and round 11's were one class: the pass re-gate ALWAYS runs after the gate (backupsnapshot.js:1245,
  `poolRegate('pass', passRows, asked)`, even with nothing demoted) and REPLACES the run's limits with its answer
  (:1171, `run.worstCase = a.worstCase; run.weeklyCost = a.weeklyCost`), and both files' `take` default that hook to
  the file's own figure (poolmode2 :72 `poolRegate: ECHO`, ECHO answering WC = { objects: 100, bytes: 2 ** 30 },
  :38-40; the unit file :89, WC = { objects: 1000, bytes: 2 ** 40 }, :35). So a figure set at the gate alone lives
  only until the pass re-gate, and everything after it (the walk's storeBatch charge, D3's check, the forced pass)
  judges the DEFAULT. The helper, one per test file, defined in c3a2 in backupsnapshot-poolmode2-10544.test.js and
  in backupsnapshot-poolmode-10544.test.js beside GO:
  `budget(wc, weeklyCost = WK, remaining = REM)` answers `{ poolGate, poolRegate }`. `poolGate(v)` answers
  `GO({ worstCase, weeklyCost, remaining })` with `worstCase` the pair `wc` or, when `wc` is a function, `wc(v)` (for
  a figure read off the gate's view, such as poolmode2 :141's `v.extendNames.length + 1`), and keeps a copy of what
  it answered; `poolRegate()` answers `{ go: true, worstCase, weeklyCost }`, fresh copies of that SAME pair (so both
  hooks answer one worstCase and one weeklyCost by construction, for every phase). A run spreads it into its deps:
  `take(k, w, t, c, input, Object.assign(budget({ objects: 2000, bytes: 2 ** 30 }), { ...other deps }))`. A run
  that means the re-gate to answer DIFFERENTLY from the gate (its subject is the re-gate: C10's refusal, C14 (e) to
  (l), C29's null arm, C12 the re-gate answers, C6 the gate answers) names both hooks itself and says so in the test
  in one line; a run that ends at the gate or inside the pass, before the pass re-gate runs, reads no re-gate answer
  and may keep its gate alone (the sweep in Migration lists each); a run that sets neither figure takes the file's defaults, which already agree (GO() and ECHO in
  poolmode2 both answer WC and WK; the unit file's GO() and its default re-gate both answer its WC and WK). No
  c3a1 check needs the helper: sendPoolList takes `run` and `fig` as values and calls no gate or re-gate (section 5),
  so C4, C6 and C8 hand their figures in directly. Every arithmetic written beside a check that reaches the pass
  re-gate states that re-gate's roomLeft as well as the gate's (on the gate's `remaining` when the pass asked
  nothing, `asked` 0, so nothing was adopted, :1231).
C7 and C15 test a module with no phase, and C1 a pure function; the rule does not apply to them.
- C1 (c3a2, in backupsnapshot-poolmode-10544.test.js, over poolContentHash and contentHash exported for this check as poolAnswer is, :1739) Hash: poolContentHash differs from contentHash over the same manifest content, including when the pool key id is
  given equal to the weekly one; contentHash over a fixed manifest equals a pinned hex vector (weekly unchanged); the
  pool hash is stable over two calls. CONTROL: the mutant without the `'pool'` tag: the equal-key arm collides, red.
- C2 (c3a2, in backupsnapshot-poolmode2-10544.test.js: the grant body, the PUT bytes and the opened manifest need the real uploadManifest and the fake
  bucket) End to end: two files, three distinct names, one repeated piece. The manifest grant body carries `pool_count: 3`;
  the sealed manifest (opened in the test with backupformat.js openSealedBody, :306) has `namingKeyId` the pool key's id,
  `namingKey` the pool key, `objects` naming exactly the three pool keys (`/pool/[0-9a-f]{64}$`), no weekly key, files'
  chunks the pool names (premises first, Reaching the phase: manifestAsks 1 and MANIFEST_POOL_ROUTE in the routes);
  the list arrives as one batch of 3; the answer is ok, end complete, fallThrough false,
  `sealedHash` the pool hash, top-level keys equal to a weekly ok answer's minus poolNames plus `pool`; restore's
  manifestNamingKey on the opened manifest returns the pool key. CONTROLS: an input.index holding an entry for the
  repeated piece KEYED BY ITS POOL NAME (chunkName(poolNamingKey, piece), :1484; an entry under the weekly name could
  never be looked up by a pool walk, so that control could not go red) with a weekly-shaped key leaves objects
  unchanged (mutant: fill objects from index.get, red); a mutant writing the weekly namingKeyId makes
  manifestNamingKey answer null, red.
- C3 (c3a2, in backupsnapshot-poolmode2-10544.test.js: it needs the REAL uploadManifest, whose after-grant test
  `up.retainMs > floor`, backupupload.js:1275, is the floor; the unit file stands uploadManifest in whole; review
  round 5 W1) Floor: one stored name PROVED at a lock equal to ctxManifestLock (primedFrom's lockOf), the rest later:
  every name is PROVED at or past the floor, so the run sends no grant, extend or HEAD and learns no bucket; every run
  of C3, its control and C13's C3 arm passes the whole pool form, `{ pool: { table: <its primedFrom table>, bucket:
  { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs: Date.now() + 10 * 60 * 1000 } }` (Reaching the phase;
  Migration, "Runs that send no request"; review round 8 B1, round 9 W3), or it ends `weekly` at step 4 with
  NO_BUCKET_WHY and uploadManifest is never reached. Its priming run asserts `complete` and its name count, and each
  run asserts `manifestAsks >= 1` before its subject (Reaching the phase). uploadManifest is reached (a spy wrapping the real deps.uploadManifest: chunks are exactly Object.values(stored),
  same objects). poolfake's `manifestLockMs` set to ONE SECOND past that lowest lock (grant locks are ISO whole
  seconds, poolfake's iso(), so one ms past cannot be written) ends `weekly` with `pool.because` matching
  /past the earliest chunk it names/ (the after-grant outlastsChunks sentence, backupupload.js:1275; this refusal
  carries no code, refusalFields backupsnapshot.js:299-301, and section 4's outcome row is NOT widened to carry
  `outlastsChunks`; review round 6 W6, owner's call), manifestAsks 1. CONTROL: `manifestLockMs` at the lowest lock
  completes.
- C4 (c3a1, sendPoolList unit test) Batches: 1,801 names give three batches (900, 900, 1) with recordedBefore 0, 900, 1800; a `replayed` on batch 2 is
  re-signed (a new nonce, inside askSigned, :1053) and batch 3 still starts at 1800. CONTROL: a fake answering
  recorded 1800 after batch 1 ends `abandon` (parseManifestPool refuses it, `badAnswer` set). No restart mutant: the
  replay is re-signed inside askSigned and sendPoolList never sees it, so there is no restart path to mutate; the
  exact-count rule above is what keeps a list from restarting, and the recorded-1800 control tests it. Batch 2's
  answer now carries `replayed: true` (CR); sendPoolList ignores it (the list spends nothing, section 3 D3), and the
  complete answer is the same as a clean list's. Premise first (Reaching the phase): the test's macRequest saw
  exactly four /manifest-pool requests (three batches and one re-sign).
- C5 (c3a2, in backupsnapshot-poolmode2-10544.test.js: "the fake PUT answered 200" is the fake bucket's) Pending: setPending (spied) gets a record exactly once, after the fake PUT answered 200 and before the first
  batch, with names equal to the list and no stat entries, then null on complete, on abandon, on a transient and when
  sendPoolList throws (seam); each arm first asserts MANIFEST_POOL_ROUTE was asked, the seam arm that the seam was
  called (Reaching the phase). The expected call sequence is stated whole, so a strict order assertion does not red on
  correct code (review round 3 N4): on complete `[record, null, null]` (section 7 step 1, then the `finally`); on every
  other end after the record `[record, null]` (the `finally` alone). CONTROL: a run whose manifest PUT is refused never calls setPending with a record
  (the fake bucket's script answers that PUT poolmode2's DENIED, a 403 AccessDenied that is not expiry, which putOne
  reads as `refused`, backupupload.js:403, and uploadManifest returns at once, :1301; review round 11 N5: a 5xx, 409,
  429 or 400 RequestTimeout is `retry`, :400-402, and uploadManifest retries those, :1303-1304, until the grant runs
  out, so such a control would send more PUTs and possibly more grants than the arm states);
  that run never asks MANIFEST_POOL_ROUTE, so it cannot meet the arms' premise, and without one it would pass on any
  earlier end (review round 10 W3, the reviewer's fix): its premise is instead `manifestAsks >= 1` and that the fake
  bucket saw the manifest PUT (`manifestPuts(b)` rose by one; `b.seen` records a PUT before answering it, poolfake
  :53, so a refused PUT is counted), asserted before "never called with a record";
  mutant: setPending before putManifest, red.
- C6 (c3a1, a sendPoolList unit test in backuppoollist-10544.test.js; review round 5 N6) Stale: batch 2 of a
  1,800-name list (every name PROVED past the floor in a real table) answers backup_pool_stale once: two
  /extend calls (500 and 400 names) carry exactly batch 2's names, every retention PUT is sent, batch 2 is sent again
  with recordedBefore 900, and sendPoolList answers `{ ok: true, complete: true }`. (Through takeSnapshot, "the run
  completes and `pool.charge.objects` rose by 900" is C6b, c3a2.) The macRequest is the test's: it answers
  /manifest-pool by the fake's rule below and hands /extend to poolfake's coordinator (section "PRs", c3a1). The
  counts (review round 16 W, owner's call): the "after" premise below is the MAIN ARM's only (arm (g) and arm (c)'s 900
  control share it); EVERY arm states its own /manifest-pool count and its own /extend count (at the coordinator, and
  at the test's macRequest where the two differ), derived from extendPass (backuppoolextend.js:177-259), the read
  order (section 6) and poolfake (:91, :136-141). An arm that stated none would inherit the main arm's, which reds
  correct code on every arm that ends before the resend. What
  that coordinator and bucket must hold, or the forced pass cannot extend and the main arm cannot complete (review
  round 9 W1, the reviewer's fix): poolfake's /extend answers `unknown` for a name not in its `rows`
  (poolfake :136), and its bucket answers a RETENTION PUT on a key it does not store 404 NoSuchKey (:58); either way
  extendPass demotes the name and read order step 3 ABANDONS. So the test builds the coordinator as
  `fake.coordinator(b, { owner: OWNER, epoch: 1, rows: <the 1,800 names>, extendRemaining: { objects: 100000, bytes:
  2 ** 45 } })` and stores an object for every name, `b.stored.set(keyOf(n), <bytes>)` (keyOf(n) = `${OWNER}/1/pool/${n}`,
  the coordinator's own key shape), and hands sendPoolList `fig.bucketPrefix = `${new URL(b.base).host}/bucket/``
  (the prefix checkOne reads off the fake's /extend URLs, backupupload.js:313 and :321, so no extension is
  otherBucket), `fig.lastRem = { objects: 100000, bytes: 2 ** 50 }`, `fig.lastAt = { objects: 0, bytes: 0 }`, and `run =
  { charge: { objects: 0, bytes: 0 }, worstCase: { objects: 1000, bytes: 2 ** 30 }, weeklyCost: { objects: 10, bytes:
  1000 } }`. The numbers, so the arms can be checked by hand: the forced pass's charge test is `0 + 900 <= 1000`;
  its roomLeft is `100000 - (0 - 0) >= 10 + max(0, 1000 - 0)` for objects and `2 ** 50 >= 1000 + 2 ** 30` for bytes;
  between its two /extend calls batchFits reads the first answer's figure, `100000 - 400 >= 10`. Premise assertion
  before the run (Reaching the phase): every name of batch 2 is in `c.rows` and `b.stored`; premise after it, the
  main arm's (and (g)'s and (c)'s 900 control's): the test's macRequest saw /manifest-pool exactly three times
  (batch 1, batch 2, its resend; the resend is the last batch and answers `complete`, section 5, so there is no
  fourth; it read "at least three" until round 16) and the coordinator saw exactly two /extend calls in all (500 and
  400 names) with zero `unknown` names. Arm (e) rewrites its second /extend answer's figure in the
  test's macRequest, and arm (f) replaces `extendRemaining` and `run.worstCase.objects` with its own figures (below;
  review round 10 B1 and N1); every other arm keeps these. Arms: (a)
  one name answered `unknown` in the forced pass: end abandon, that name a CANDIDATE in the table, the answer's
  `demoted` that one name. The name N (a batch 2 name) is put in the coordinator's `gone` set, `coordinator(b, {
  ..., gone: new Set([N]) })` (poolfake :87; /extend answers a gone name `unknown`, :136; a row stays in `rows`, and
  `gone` is emptied only by a grant, :106, which the forced pass never asks), so the shared premise becomes, for
  (a): every batch 2 name in `c.rows` and `b.stored` and N alone in `gone`, and after the run exactly two /extend
  calls at the coordinator (500 and 400 names: an `unknown` name is demoted and the pass goes on,
  backuppoolextend.js:209, and batchFits between the calls reads `100000 - 400 >= 10`, :246-247; it read "at least
  one" until round 16), exactly one `unknown` name in all, N, and /manifest-pool seen exactly twice (batch 1 and batch 2, no resend:
  read order step 3 abandons before it; the shared "at least three" would red correct code, review round 13 N2)
  (review round 12 B1: on the shared premise, every name in rows and
  zero unknowns, the arm had no way to answer one name unknown); (b) a second stale: end
  abandon, all 900 names demoted (table.demote called for each), and the answer's `demoted` is exactly those 900
  names (review round 8 W1; an arm whose table.demote throws for one name still answers all 900, mutant: `demoted`
  filled only from demote calls that succeeded, red; mutant: the second stale adding nothing to `demoted`, red; an
  arm whose table.demote REJECTS for one name, review round 9 N1, still answers all 900 and sendPoolList resolves,
  mutant: the demote call without its catch, which rejects, red). Arm (b) and its sub-arms do NOT use the fake's
  rule below (review round 12 B1: under that rule the forced pass extends all of batch 2, so the resend is recorded,
  the list completes, and no second stale ever happens): the test's macRequest answers batch 2 backup_pool_stale on
  EVERY /manifest-pool call whatever /extend saw. Its premise replaces the shared one after the run: the test's
  macRequest saw /manifest-pool for batch 2 exactly twice (the first send and the resend), exactly three times in all
  (batch 1 once, recorded), and the coordinator saw exactly two /extend calls in all (the forced pass), zero
  `unknown`; its demote sub-arms (throwing, rejecting) state the same counts, since table.demote runs only after the
  second stale; (c) `run.worstCase.objects` 899, one short of the
  charge (0) plus 900: end budget with `because === STALE_CHARGE_WHY` and ZERO /extend calls, /manifest-pool
  exactly twice (batch 1, batch 2; roomLeft `100000 >= 10 + 899` passes first, the charge test `0 + 900 > 899`
  ends it before the pass, so no resend) (CONTROL: 900 sends the two /extend calls and completes, on the main arm's
  premise: /manifest-pool exactly three times, two /extend calls, zero `unknown`); (d) `deps.poolExtendPass` stubbed to answer `{ ok: true, asked: <batch 2>,
  demoted: [], remaining: <a full figure>, bucketPrefix: <another prefix> }`: end `moved`, moved: 'bucket', batch 2
  not sent again; its counts: /manifest-pool exactly twice, the stub called exactly once, zero /extend calls at the
  coordinator (the stub sends none), and arms (d'), (d'') and (d''') below state the same three counts (it is a stub because through the fake relay this arm could not go red: the real askExtend already refuses another
  bucket, backupupload.js:786, `otherBucket: true`, and extendPass ends on that itself, so sendPoolList's own test
  would never be reached; review round 4 W2); (e) the partial `remaining` (a count null) on the LAST of the two
  /extend answers (the 400-name one): end `budget`, with /manifest-pool exactly twice (no resend: read order step
  4 ends it) and exactly two /extend calls at the coordinator (the pass is over after the second, so batchFits,
  backuppoolextend.js:246-247, never reads the partial figure, and extendPass answers ok). poolfake's `extendRemaining` is ONE value for every /extend answer
  (poolfake :141), so it cannot give the two calls different figures: the test's own macRequest (which hands /extend
  to the coordinator, above) counts the /extend calls and on the second rewrites the coordinator's answer's
  `data.remaining` to `{ objects: null, bytes: 2 ** 45 }` before returning it, the first passing through unchanged
  (review round 10 N1). (On the FIRST answer extendPass ends `budget` itself, since
  batchFits fails closed on a null count before the next batch, backuppoolextend.js:247, so that arm would never reach
  sendPoolList's test); (f) TWO batches each stale once (review round 5 W3, replacing round 3 W4's returned
  figure): the `fig` handed in is ample (batch 1's roomLeft passes on it), batch 1's forced pass answers a full
  `remaining` too small for the run's weekly cost and worst case (the relay's figure after that pass), batch 1 is then
  recorded, and batch 2's forced pass ends
  `budget` with `because === STALE_ROOM_WHY` and ZERO /extend calls for batch 2; its roomLeft fails only on the figure
  batch 1's pass adopted (with lastAt the charge after it). The numbers (review round 10 B1, the reviewer's fix: on
  the main arm's worstCase.objects 1000, batch 2's charge test `900 + 900 > 1000` ended the arm `budget` first, with
  zero /extend whatever `fig` held, so M-f stayed green): (f) sets `run.worstCase.objects` 2000 and
  `extendRemaining: { objects: 500, bytes: 2 ** 45 }`, so every /extend answer of batch 1's pass names 500 objects
  left (one value serves both calls). Batch 1: roomLeft on the ample fig is `100000 - (0 - 0) >= 10 + max(0, 2000 -
  0)`, 100000 >= 2010, and `2 ** 50 >= 1000 + 2 ** 30` for bytes, pass; its charge test `0 + 900 <= 2000`, pass;
  between its two /extend calls batchFits reads the first answer, `500 - 400 >= 10` and `2 ** 45 >= 1000`, pass; the
  pass adopts `fig.lastRem = { objects: 500, bytes: 2 ** 45 }` with `fig.lastAt = { objects: 900, bytes: 0 }` (the
  charge after it; the forced pass charges objects only). Batch 2: its charge test `900 + 900 <= 2000`, pass, so the
  charge test is no longer what stops it; roomLeft on the adopted figure is `500 - (900 - 900) >= 10 + max(0, 2000 -
  900)`, 500 < 1110, FAIL: end `budget`, STALE_ROOM_WHY, zero /extend for batch 2. Under M-f (`fig` left ample)
  batch 2's roomLeft is `100000 - (900 - 0) >= 10 + 1100`, 99100 >= 1110, pass (bytes `2 ** 50 - 0 >= 1000 + 2 **
  30`, pass), its /extend answers 500 again, batchFits `500 - 400 >= 10` passes, batch 2 is resent and recorded and
  the list completes: red. Premises (Reaching the phase): the test's macRequest saw /manifest-pool exactly three
  times (batch 1, its resend, batch 2; batch 2's pass ends before any resend); the coordinator saw exactly two
  /extend calls in all (batch 1's), zero naming a batch 2 name. Mutants, one per arm:
  M-d, sendPoolList without its other-bucket test (step 2 of the read order), red on (d): the stub pass sends no
  /extend to the fake, so by the fake's rule the resent batch 2 is stale again and the list ends `abandon` with 900
  demotions, not `moved` (review round 5 N1; the earlier "which completes" was wrong); M-e,
  without its partial-figure test (step 4), red on (e), which completes on the older figure; M-f, the adopted figure
  not kept (`fig` left unchanged after a forced pass), red on (f), which completes on the ample figure; M-order, step
  2 before step 1, red on an extra arm (d') whose stub answers `ok: false` with
  an access end AND another bucketPrefix, which must end `access`, not `moved` (review round 4 W1); its counts are
  (d)'s: /manifest-pool exactly twice, the stub once, zero /extend at the coordinator. Arm (d'') (review
  round 8 N2; the code moved to its own stub, review round 9 N2, since the real extendPass answers a move with code
  null, backuppoolextend.js:128-129): `deps.poolExtendPass` stubbed to answer `{ ok: false, end: 'moved', moved:
  'bucket', code: null, because: <a sentence>, asked: <batch 2>, extended: [], demoted: [] }`: sendPoolList answers
  `ok: false`, end `moved`, `moved: 'bucket'` and that because, copied from the callee (read order step 1), with
  (d)'s counts (/manifest-pool exactly twice, the stub once, zero /extend at the coordinator). Mutant:
  step 1 copying the end but not `moved`, red (C8b's moved arm through takeSnapshot would then read `pool.moved`
  undefined). Arm (d'''), the code copy on an access-shaped stub, as endOf answers an access fault with the relay's
  code: `{ ok: false, end: 'access', code: <a relay code in none of endOf's sets>, because: <a sentence>, asked: <batch
  2>, extended: [], demoted: [] }`: sendPoolList answers end `access` with that code and because, with (d)'s counts
  (/manifest-pool exactly twice, the stub once, zero /extend at the coordinator). Mutant: step 1 not
  copying `code`, red on (d''').
  The fake's rule, stated so the control can go red: it answers backup_pool_stale
  for each STALE batch until it has seen /extend calls naming every name of that batch, then records it. The stale
  batches are a set the test gives its macRequest: batch 2 in the main arm and arms (a), (c), (d) and (e) (arm (b)
  answers batch 2 stale on every call instead, above), batches 1 AND 2 in
  arm (f) (review round 11 N6: with the rule on batch 2 alone, (f)'s batch 1 is recorded at once, no forced pass
  runs for it, no figure is adopted, and (f) completes on the ample fig under correct code too, so M-f could not go
  red). CONTROL: a mutant
  dropping `force` sends no /extend in the main arm, so the fake answers stale again and the list ends abandon, red.
  Arm (g), a replayed forced /extend (review round 14 W1, owner's call; section 6, "Charged as the pass is"): the
  main arm's numbers and stale set, but the test's macRequest answers the FIRST delivery of each /extend with the
  replayed refusal `{ ok: false, because: 'replayed', refusal: { status: 401, code: 'replayed' } }` (the relay's
  answer, `ApiError::unauthorized(REPLAYED_SENTENCE)` in auth.rs `verify_mac_request_once` at ba024b3fe6, :161; the
  shape of backuppoolextend-10544.test.js:159; askSigned keys on the code alone, backupupload.js:1053; review round 15 N3) without handing it on, and hands each re-signed delivery to the coordinator.
  The fake's rule counts only the deliveries handed on. Premise after the run: the main arm's (/manifest-pool exactly
  three times), and the test's macRequest saw four /extend deliveries, two refused `replayed`, and the coordinator saw exactly two /extend calls (500 and 400 names) with zero
  `unknown`. Its numbers: the charge test `0 + 900 <= 1000` and roomLeft are the main arm's (they run before the
  pass); after it, asked 900 and replayed 900, so `run.charge.objects` is `0 + 900 + 900 = 1800`, 2 x batch; step 5
  adopts the second answer's figure with lastAt `{ objects: 1800, bytes: 0 }`; batch 2 is resent and the list
  completes. Asserts `run.charge.objects === 1800` and `{ ok: true, complete: true }`. CONTROL: the main arm (no
  replay) ends with `run.charge.objects === 900`, so the arithmetic with no replay is unchanged. Mutant: sendPoolList
  charging the forced pass once (not adding `xr.replayed`), 900, red; mutant: extendPass not pushing a replayed
  success's names, 900, red. Arm (g'), a replay whose retry is lost: the first /extend's first delivery refused
  `replayed`, its re-signed delivery answered `{ ok: false, because: <a sentence>, refusal: { status: 503 } }`: the
  pass ends `weekly` (endOf's 5xx, backuppoolextend.js:136) with asked 500 (status set) and replayed 500 (`reached`),
  so the charge is `0 + 900 - 400 + 500 = 1000` and sendPoolList answers end `weekly`. Premises (Reaching the phase;
  review round 15 CONVENTION): the test's macRequest saw /manifest-pool exactly twice (batch 1, batch 2; a failing
  end decides at read order step 1, so no resend) and exactly two /extend deliveries, and the coordinator saw zero
  /extend calls (both deliveries are the test's own answers). CONTROL: the same 503 with no replay first gives `500`,
  with /manifest-pool exactly twice, exactly one /extend delivery at the test's macRequest and zero at the coordinator. Mutant: extendPass pushing `replayed` only on a success, 500, red on (g').
  Arm (g2), the lastAt after the second charge (review round 15 W3, the reviewer's arm, figures redone): (f)'s
  shape with batches 1 AND 2 stale and the FIRST delivery of every /extend refused replayed as in (g),
  `run.worstCase.objects` 3000, `extendRemaining: { objects: 1500, bytes: 2 ** 45 }`, the ample fig. Batch 1: charge
  test `0 + 900 <= 3000`, pass; roomLeft `100000 - (0 - 0) >= 10 + max(0, 3000 - 0)`, 100000 >= 3010, pass;
  batchFits between its two /extend calls `1500 - 400 >= 10`, pass; after the pass asked 900 and replayed 900, so the
  charge is `900 + 900 = 1800`, and step 5 adopts `{ objects: 1500, bytes: 2 ** 45 }` with lastAt `{ objects: 1800,
  bytes: 0 }`. Batch 2: charge test `1800 + 900 <= 3000`, 2700, pass; roomLeft `1500 - (1800 - 1800) >= 10 + max(0,
  3000 - 1800)`, 1500 >= 1210, pass (bytes `2 ** 45 >= 1000 + 2 ** 30`, pass); its pass charges `1800 + 900 + 900 =
  3600` (600 past worstCase.objects, within section 6's bound of one batch in all); batch 2 is resent and the list completes. Asserts `{ ok:
  true, complete: true }` and `run.charge.objects === 3600`. Premises (Reaching the phase): the test's macRequest saw
  /manifest-pool exactly four times (batch 1, its resend, batch 2, its resend) and eight /extend deliveries, four refused replayed; the
  coordinator saw exactly four /extend calls. Mutant: lastAt taken BEFORE the second charge (900): batch 2's roomLeft
  is `1500 - (1800 - 900) = 600 < 1210`, end `budget` with STALE_ROOM_WHY and zero /extend for batch 2, red. (Arm (g)
  cannot see this mutant: its list completes either way, 1800; (g') ends before step 5.)
- C6b (c3a2, through takeSnapshot in backupsnapshot-poolmode2-10544.test.js, with poolfake's MANIFEST_POOL_ROUTE
  answering batch 2 backup_pool_stale once by C6's rule through its `staleOnce: 2` option (step 4; review round 7 W2);
  review round 5 N6) Stale, the run's view: a primed table
  (every name PROVED past the floor), 1,800 names.
  The priming run `r1` (review round 9 B1, the reviewer's fix): the file's default gate, `GO()` with WC = { objects:
  100, bytes: 2 ** 30 } (poolmode2 :38-40, :72), cannot store 1,800 names, since storeBatch refuses a charge past the
  worst case (`charge`, backuppoolwalk.js:148-153), and the fake grant's default remaining, DEFAULT_REMAINING's 990
  objects (poolfake :25), fails the walk's roomLeft once adopted. So `r1` runs over a tree of 1,800 one-name files
  (each distinct) with `budget({ objects: 2000, bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 })` (both
  hooks, Reaching the phase; review round 11 B1: with `poolGate` alone the default `poolRegate: ECHO` put the worst
  case back to 100 objects at the pass re-gate, before the walk, and storeBatch refused past 100, backuppoolwalk.js:150;
  the `poolGate` and `relay` pair at poolmode2 :697 is a storeBatch UNIT call with no re-gate, so it was the wrong
  model) on `relay(b, { remaining: { objects: 100000, bytes: 2 ** 45 } })`, and asserts `r1.pool.end === 'complete'`
  and `Object.keys(storedOf(r1)).length === 1800` before any later run (Reaching the phase). Its arithmetic: the
  gate's roomLeft is `100000 >= 10 + 2000` (objects) and `2 ** 50 >= 1000 + 2 ** 30` (bytes); the pass re-gate's
  roomLeft (the table is new, so the pass asks nothing and adopts nothing: lastRem the gate's figure, lastAt and the
  charge 0) is the same, `100000 - (0 - 0) >= 10 + max(0, 2000 - 0)` and `2 ** 50 >= 1000 + 2 ** 30`; storeBatch's charge stays at most 1,800 of 2,000 objects and about 7.5 MB
  (1,800 x MIN_OBJECT 4,148, backupupload.js:89) of 2 ** 30 bytes; each adopted grant figure R = 100000 at charge A
  gives `100000 - (charge - A) >= 10 + (2000 - charge)`, that is `100000 + A >= 2010`, true for every A (at 990 it
  is `990 + A >= 2010`, false until A reaches 1,020, which is the failure the default hits); D3's check is `charge.bytes
  + 8 x size <= 2 ** 30` (the doubled reserve, section 3, review round 10 W4) with the manifest under a megabyte, so at
  most about 7.5 MB plus 8 MB of 2 ** 30.
  Every LATER run of C6b (the stale run, the no-stale run it is compared with, and the abandon arm) passes the whole
  pool form, `{ pool: { table: <a fresh primedFrom(r1, t1)>, bucket: { prefix: `${new URL(b.base).host}/bucket/` },
  deadlineMs: Date.now() + 10 * 60 * 1000 } }` (the walk sends no request, so no answer names the bucket and step 4
  would end it `weekly`; the forced pass's /extend comes after step 4; review round 9 W3), `budget({ objects: 1000,
  bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 })` (both hooks; review round 11 B1: on `poolGate` alone
  the pass re-gate's default ECHO answered 100 objects, and the forced pass's charge test `0 + 900 > 100` ended
  `budget` before any /extend), and the coordinator
  `relayK(b, r1, { staleOnce: 2, extendRemaining: { objects: 100000, bytes: 2 ** 45 } })` (the no-stale run the same
  without `staleOnce`), so the relay holds the primed names' rows (a coordinator without them answers every forced
  /extend `unknown` and the run ends `abandon`; review round 8 B1). Their arithmetic: the walk charges nothing (every
  name settles from the table) and the manifest grant charges bytes only (D3), so the forced pass's charge test is
  `0 + 900 <= 1000` (on the default 100 it is `900 > 100`, `budget` before any /extend, which is round 9 B1); its
  roomLeft on the gate's figure (nothing adopted since) is `100000 - 0 >= 10 + 1000` and `2 ** 50 - (size - 0) >= 1000
  + (2 ** 30 - size)`; the gate's own roomLeft is `100000 >= 10 + 1000`, and the pass re-gate's the same, `100000 -
  (0 - 0) >= 10 + max(0, 1000 - 0)` and `2 ** 50 >= 1000 + 2 ** 30` (every name is PROVED past the floor, so the
  walk's pass asks nothing, `asked` 0, and adopts nothing). Premises first (Reaching the phase), each run with its
  own counts in `routes(c)` (review round 16, the per-arm sweep; the walk sends no /extend, so every EXTEND_ROUTE is
  the forced pass's): the stale run MANIFEST_POOL_ROUTE exactly three times (batch 1, batch 2, its resend) and
  EXTEND_ROUTE exactly twice; the no-stale run MANIFEST_POOL_ROUTE exactly twice and EXTEND_ROUTE zero times; the
  abandon arm MANIFEST_POOL_ROUTE exactly twice and EXTEND_ROUTE exactly twice (below; it read "at least one" until
  round 16, but an `unknown` name does not stop the pass, backuppoolextend.js:209). The stale
  run ends `complete`, `pool.charge.objects` rose by exactly 900
  over the same run with no stale answer, and the /extend calls carry batch 2's names. Arm: one name answered
  `unknown` in the forced pass ends `abandon` with `pool.demoted` 1 and no setStat (spied). The name N (a batch 2
  name) is put in the coordinator's `gone` set, `relayK(b, r1, { staleOnce: 2, extendRemaining: ..., gone: new
  Set([N]) })` (relayK passes its options through, poolmode2 :92; poolfake :87 and :136, as C6's arm (a)); its
  premise adds exactly one `unknown` name in all, N (review round 12 B1), MANIFEST_POOL_ROUTE asked exactly
  twice (no resend: read order step 3 abandons before it; review round 13 N2), and EXTEND_ROUTE exactly twice.
  CONTROL: a mutant
  sendPoolList that does not charge the forced pass leaves the charge equal to the no-stale run's, red on "rose by
  exactly 900". The `abandon` arm also checks the caller's join (section 6, "The caller's read"): a mutant caller
  that does not join sendPoolList's `demoted` answers `pool.demoted` 0, red (review round 7 W1).
- C7 (c3a1) extendPass force (engine/backuppoolextend tests): with force, PROVED names locked past floorMs are sent;
  CANDIDATE and unknown names never are; an answer locking before floorMs is still refused. CONTROL: the same call
  without force sends nothing.
- C8 (c3a1, sendPoolList and listEnd unit tests in backuppoollist-10544.test.js, with a fake macRequest through the
  real askManifestPool and askSigned) List outcomes: each row of D6's table, one arm each (budget, bad_size, bad_hash,
  pool_off, the tunnel text with no status, three member codes, no status (a thrown macRequest), notSent (the board
  refusing before sending), 503, 429, a 401 with no code, an unparseable answer): sendPoolList answers `ok: false`
  with the stated end (and code where the row carries one), each arm first asserting its macRequest was called for
  /manifest-pool (Reaching the phase). No table-write clause here: sendPoolList never calls
  setStat or setManifestNames (they are section 7's, in the caller, c3a2), so "calls neither" could not go red in
  c3a1 and would invite moving the writes into sendPoolList, which would break C5's call sequence; the table writes
  are C8b's (review round 6 W1). (The takeSnapshot view of the same ends is C8b, c3a2.) Marker arms (backupupload tests):
  askManifestPool over an answer parseManifestPool refuses sets `badAnswer: true` and no `grantSpent`; over notSent, a
  thrown request and its own input refusals it sets neither. CONTROLS: the clean list answers `{ ok: true, complete:
  true }`; a
  mutant askManifestPool that drops `badAnswer` makes the unparseable arm end `weekly`, red; a 400 whose because
  carries the tunnel text ends `abandon`, not `poolOff` (mutant matching the text without the status test, red). The
  tunnel text arm is built THROUGH askSigned: its fake macRequest answers `{ ok: false, because: <the connector's
  sentence> }` with no status and no notSent, as remote.js:1684-1688 does, so the refusal reaching listEnd carries
  `retryLater: true` as the real one will; a mutant listEnd testing the transient row before the tunnel row ends that
  arm `weekly`, red. A refused relay answer (`badAnswer: true`, no status) whose because carries the tunnel text
  ends `abandon`, not `poolOff` (review round 3 N6; mutant dropping `!badAnswer` from the tunnel row, red).
- C8b (c3a2, in backupsnapshot-poolmode2-10544.test.js, through takeSnapshot, the list answered by poolfake's MANIFEST_POOL_ROUTE refusal option) List outcomes,
  the run's view: one arm per end listEnd gives (`abandon` from backup_pool_budget, `poolOff`, `member` with its
  code, `weekly` from a 503), each first asserting MANIFEST_POOL_ROUTE asked (Reaching the phase): the stated end,
  fallThrough true, reason failure, the fixed sentence at the top, the
  callee's sentence in pool.because, pending cleared, setStat and setManifestNames never called. Their counts (review
  round 16, the per-arm sweep): MANIFEST_POOL_ROUTE exactly once in `routes(c)` (the fixed refusal, `o.refuse[route]`,
  answers batch 1 and every D6 row but stale ABANDONs at once, section 6) and no EXTEND_ROUTE after it (no row but
  stale runs the forced pass; counted after it, so the walk's own /extend, which depends on the arm's table, is not
  in the count). These arms and their control run on C2's tree (two files) on a fresh table, so n = 3 and the list is one batch (review round 17 N3).
  CONTROL: the clean list completes and calls both, with MANIFEST_POOL_ROUTE exactly once (one batch of n = 3, poolBatchesOf) and no EXTEND_ROUTE after it. The forced pass's three ends, each through takeSnapshot with `staleOnce: 2` over a
  primed table whose every name is PROVED past the floor (so the walk sends no /extend and each option acts on the
  forced pass alone; review round 7 W1). They prime from an `r1` built exactly as C6b's (1,800 names, its `budget` helper and
  relay, asserting `complete` and 1,800 stored names; review round 9 B1). Each of the three passes the whole pool form,
  `{ pool: { table: <a fresh primedFrom(r1, t1)>, bucket: { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs:
  Date.now() + 10 * 60 * 1000 } }` (review round 9 W3), since its walk sends nothing that names a bucket, and runs on
  `relayK(b, r1, { staleOnce: 2, extendRemaining: { objects: 100000, bytes: 2 ** 45 }, <the arm's option> })`, since a
  coordinator without the primed rows answers every forced /extend `unknown` and the arm would end `abandon`, not the
  end it tests (review round 8 B1). The moved and access arms run on C6b's later-run budget, `budget({ objects: 1000,
  bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 })`, gate AND re-gate (review round 11 B1: a gate alone
  left the pass re-gate's default 100 in force), so the forced pass's charge test passes (`0 + 900 <= 1000`; on the
  default 100 both arms would end `budget` before any /extend, round 9 B1); the gate's and the pass re-gate's
  roomLeft are both `100000 - (0 - 0) >= 10 + 1000` and `2 ** 50 >= 1000 + 2 ** 30` (the walk's pass asks nothing).
  Premises
  first (Reaching the phase), each arm with its own counts in `routes(c)` (review round 16, the per-arm sweep; the
  walk sends no /extend, so every EXTEND_ROUTE is the forced pass's): the moved and access arms MANIFEST_POOL_ROUTE
  exactly twice (batch 1, batch 2; no resend) and EXTEND_ROUTE exactly once (the 500-name call: poolfake logs it
  before answering, :91, and extendPass ends on its refused answer, backuppoolextend.js:187; they read "at least one"
  until round 16); the budget arm MANIFEST_POOL_ROUTE exactly twice and EXTEND_ROUTE zero times; its 900 control
  MANIFEST_POOL_ROUTE exactly three times and EXTEND_ROUTE exactly twice. `moved` (poolfake's `extendBucket2`, :138, so askExtend refuses the extension with otherBucket and
  extendPass ends moved bucket) ends `moved` with `pool.moved === 'bucket'`; `access` (`extendRefuseSeq` answering the
  first forced /extend a 403 with no code) ends `access`; `budget` runs on `budget({ objects: 899, bytes: 2 ** 30 },
  WK, { objects: 100000, bytes: 2 ** 50 })`, both hooks, one short of the charge at the pass (0 objects: the walk
  charged none and the manifest charges bytes only, D3) plus batch 2's 900, with the gate's roomLeft `100000 >= 10 +
  899` and the pass re-gate's the same (`100000 - (0 - 0) >= 10 + max(0, 899 - 0)`, nothing adopted), and ends
  `budget` with zero /extend calls and `pool.because === STALE_CHARGE_WHY`; its CONTROL, the same run on `budget({
  objects: 900, bytes: 2 ** 30 }, WK, { objects: 100000, bytes: 2 ** 50 })` (both hooks again: on a gate alone the
  default re-gate's 100 would end the control `budget` with the same STALE_CHARGE_WHY, `0 + 900 > 100`, and the pair
  could not tell 899 from 900; review round 11 B1), sends the two /extend calls and completes. Mutant: a POOL_LIST_ENDS without `moved` ends the moved arm `weekly`
  with no `pool.moved`, red.
- C9 (c3a2, in backupsnapshot-poolmode2-10544.test.js through poolfake's MANIFEST_ROUTE refusal option and the fake bucket's script, but the two key
  arms, below) Grant and PUT outcomes: each row of section 4's table (pool lists 429 with the relay's wording, a manifests 429,
  backup_pool_off, otherBucket, otherEpoch, outlastsChunks after a boundary, a refused PUT, a key under the next
  period, a key under another member): `manifestAsks >= 1` first (Reaching the phase), then the stated end;
  overAllowance never top-level; the next-period key carries
  `chargedPeriod` TOP-LEVEL and pool.newPeriod. CONTROL: mutant without chargedPeriod in POOL_TOP_KEYS, red; a manifests
  429 must NOT read as poolLists (mutant reading every 429 as pool lists, red).
  Which poolfake option builds which row (review round 7 W2): the pool lists 429, the manifests 429 and
  backup_pool_off use `o.refuse[MANIFEST_ROUTE]` (a fixed refusal, poolfake :92); otherBucket and otherEpoch arise
  only on an ok grant that passes checkOne, whose `x-amz-checksum-sha256` must equal the sealed bytes' SHA-256
  (backupupload.js:305), which a fixed answer cannot know, so they use MANIFEST_ROUTE's own options: `manifestBucket`
  (the bucket path segment of the manifest grant's URL, MANIFEST_ROUTE only) for otherBucket, and `manifestEpoch`
  (the epoch the manifest grant answers, MANIFEST_ROUTE only) for otherEpoch. Neither is the whole coordinator's
  `epoch` (which changes the pool grants too, so storeBatch ends `moved` first) nor `altBucket` or `grantBucket`
  (which act on GRANT_ROUTE only). The refused PUT is the fake bucket's script.
  The outlastsChunks after a boundary row (review round 12 W1) has one way in, the reviewer's: a clock already past
  the boundary at the phase hits the period check first (backupsnapshot.js:1566-1572, newPeriod with manifestAsks 0);
  a floor already past ends uploadManifest before it asks (backupupload.js:1234, manifestAsks 0); and a clock that
  jumps during the grant trips clockSkew (:1265) before the `retainMs > floor` test (:1275) and ends `weekly`. So the
  row sets poolfake's `manifestLockMs` to ONE SECOND past the lowest lock (as C3), wraps deps.uploadManifest so the
  run's deps.now moves forward a week only AFTER the real call resolves (the refusal is then already outlastsChunks,
  and the fresh reading after it, `tNow`, sees the boundary), and asserts manifestAsks 1, end `newPeriod` and
  `pool.newPeriod`. CONTROL: the same wrapper without the week's move ends `weekly` (C3's end), so the move is what
  makes the row.
  The two key arms run in backupsnapshot-poolmode-10544.test.js with the stand-in uploader, `fakeManifest({ key })`
  answering the key ok (review round 6 N9): through the real uploadManifest the another-member key never reaches the
  pool phase's key check, since uploadManifest refuses a grant key outside its chunks' owner itself
  (backupupload.js:1274, `ownerOf(up.key) !== owner`) and the run ends `weekly` on that refusal, not on the key
  check. The another-member arm (a key under this org and period, another member) ends `weekly` with the key
  check's sentence ('not this snapshot\'s', :1642) and no pool.newPeriod. Its mutant uses the wrong owner: the key
  check given `ownerOf(m.key)` in place of `poolOwner` completes, red (keyProblem, :279-285, checks the org and the
  period but not the member, so only the owner clause at :1639 catches this key). The next-period arm
  uses the same stand-in with a key under this owner and the next period.
- C10 (c3a2, in backupsnapshot-poolmode-10544.test.js, where c2c's C36 lives) Re-gate before the grant (c2c C36's tree: the last file's names differ after everything is queued): the
  re-gate is called once with that row before any manifest request; a re-gate answering no ends `regate` with
  `pool.because` 'the pool re-gate did not say go' (backupsnapshot.js:1170) and manifestAsks 0 (Reaching the phase). CONTROL: re-gate go completes; mutant skipping the re-gate, red.
  The refusing re-gate answers no ONLY on the step 5 call, `v.phase === 'walk'` with `v.demoted` holding the
  `a/2.txt` row, and go with the file's WC and WK on every other call (it names both hooks itself, Reaching the
  phase's re-gate exception; found by the round 11 sweep): the pass re-gate (:1245, phase 'pass') runs on every pool
  run before the walk, and a re-gate answering no on every call would end there with the SAME end, the same sentence
  and manifestAsks 0, so the arm would pass without reaching step 5. Premise first: the re-gate's recorded views
  are one `pass` view, then the `walk` view holding the row, and the run's one storeBatch call happened
  (`store.calls.length === 1`, as C36 asserts today), so the refusal came after the walk.
- C11 (c3a2, in backupsnapshot-poolmode-10544.test.js: the sealed size is the length of the bytes fakeManifest recorded, and its onManifestAsk call
  drives the count and the charge, Migration) Manifest bytes. Every arm of C11 that sets a worst case sets it through
  the unit file's `budget` helper, gate AND re-gate (review round 11 B1): the file's default re-gate answers WC = {
  objects: 1000, bytes: 2 ** 40 } (:35, :89), so a worstCase.bytes set at the gate alone is replaced at the pass
  re-gate and the one-byte-less arm asks the grant on 2 ** 40. The arithmetic: at step 8 the run's charge.bytes is 0
  in this file (fakeStore and fakePass charge no bytes, :62-80, and the pass pre-charge is objects only, :1216-1217;
  reasoned from the source, the arm asserts `pool.charge.bytes` 0 before the ask as its premise), so the edge arm
  runs on `budget({ objects: WC.objects, bytes: 8 * size })`; the gate's roomLeft and the pass re-gate's (fakePass
  answers no `remaining`, so nothing is adopted: lastRem REM, lastAt 0) are both `100000 >= 10 + 1000` for objects
  and `2 ** 50 >= 1000 + 8 * size` for bytes, and D3's check is `0 + 8 * size <= 8 * size`. The one-byte-less arm is
  `budget({ objects: WC.objects, bytes: 8 * size - 1 })`, the same roomLeft with `8 * size - 1`, and D3's `0 + 8 *
  size > 8 * size - 1`. worstCase.bytes exactly charge + 8 x sealed size (2 x (MAX_REGRANTS + 1), section 3 D3, review round 10 W4) asks the grant (manifestAsks 1); one byte less ends budget
  with `pool.because === MANIFEST_BYTES_WHY`, manifestAsks 0 and beforeManifest never called (no reservation written;
  Reaching the phase); the roomLeft half (review round 3 W7):
  worstCase.bytes ample but the last storeBatch's full figure too small for the run (roomLeft false,
  backuppoolextend.js:102-109) ends budget at STEP 5 (roomDue is set by that figure, :1412), with `pool.because` the
  roomLeft sentence (:1390), the seal marker of C16 absent, manifestAsks 0 and beforeManifest never called; a mutant removing step 5's roomLeft check reaches the
  grant, red (step 8 has no roomLeft check, section 3 D3); after a complete run with one grant,
  `pool.charge.bytes` rose by exactly one sealed size. CONTROLS: a mutant with no up-front check is red on the
  one-byte-less arm; so is a mutant keeping the single reserve, `(MAX_REGRANTS + 1) * size` (at charge + 8 x size - 1
  it still asks; review round 10 W4); a mutant that keeps the check but charges nothing per ask is red only on the "rose by exactly one
  sealed size" arm, which is the arm that catches it; a mutant checking after beforeManifest is red on "never called".
  The beforeManifest arm (review round 5 W4; section 1 step 9): worstCase.bytes ample and `deps.beforeManifest`
  answering false ends `weekly` with fallThrough true, pool.because the weekly path's sentence ('this computer could
  not keep the backup state, so no manifest was asked for', :1607) and manifestAsks 0. CONTROL: a mutant ending that
  refusal through `fail` (as :1607 does on the weekly path) ends `failed` under poolAnswer's default (:229), red.
  The replay arm (review round 9 W5; section 3 D3): `fakeManifest({ replayed: true })` calls `deps.onManifestAsk()`
  once and then `deps.onManifestReplay()` once, as the real uploadManifest does after a replayed first attempt (CR);
  the run completes (Reaching the phase) with manifestAsks 1 and `pool.charge.bytes` risen by exactly TWO sealed
  sizes. Mutant: the phase's deps copy without `onManifestReplay` (or one charging nothing), red: it rises by one.
  Run at worstCase.bytes exactly the walk's charge + 8 x sealed size (the doubled reserve's edge, review round 10 W4;
  through `budget`, as above), it still completes and its final `pool.charge.bytes` is at most worstCase.bytes: the
  charge the relay may hold never passes what the gate reserved. That assertion alone cannot go red (review round 11
  N1: one ask and one replay charge 2 sizes, under an 8-size reserve whatever the mutant), so it is kept as the
  statement of the invariant and the four-ask arm below is what can fail on it.
  The four-ask replayed arm (review round 11 N1, owner's call: added, the one-ask assertion kept): a fakeManifest
  option `fakeManifest({ asks: 4, replayed: true })` calls `deps.onManifestAsk()` and then `deps.onManifestReplay()`
  four times over (as four grants, each with a first attempt refused `replayed`, would in uploadManifest's loop,
  backupupload.js:1249, MAX_REGRANTS + 1 = 4) and then answers ok. At worstCase.bytes exactly the walk's charge + 8 x
  size (`budget({ objects: WC.objects, bytes: 8 * size })`) the run completes (Reaching the phase) with manifestAsks
  4 and `pool.charge.bytes` exactly worstCase.bytes (risen by 8 sizes). At worstCase.bytes the walk's charge + 8 x
  size - 1 it ends `budget` with `pool.because === MANIFEST_BYTES_WHY`, manifestAsks 0, and `pool.charge.bytes` at
  most worstCase.bytes. Mutant: the single reserve, `(MAX_REGRANTS + 1) * size`, asks at 8 x size - 1 (`0 + 4 * size
  <= 8 * size - 1`), the fake charges 8 sizes, and the final `pool.charge.bytes` is worstCase.bytes + 1: red on
  "budget" and on "at most worstCase.bytes".
- C12 (c3a2, in backupsnapshot-poolmode2-10544.test.js: the call order is recorded against poolfake's log) Table writes: after complete, setManifestNames got the exact list and setStat every statEntries entry in order,
  both after the last batch's answer (call order recorded against the fake's log); the test then compacts and
  reloads the table (loadTable) and a second identical run's predictFiles predicts every file. The first run asserts
  `complete` and its name count (it primes the second; Reaching the phase). That second run has every name PROVED
  past the floor and sends no request, so it passes the whole pool form, `{ pool: { table: <the reloaded table>,
  bucket: { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs: Date.now() + 10 * 60 * 1000 } }` (review round 9
  W3), and its coordinator is `relayK(b, r1)`; without the bucket it ends `weekly` at step 4, and a `{ pool: { bucket
  } }` input would end it `input`, neither of which the prediction assertion notices. So it now asserts
  `pool.end === 'complete'` (with `pool.because` as the message) before the prediction (round 9 W3). Arms: statEntriesDropped
  writes names and no stats, ok; a throwing setStat answers ok with statsWritten false; a listed file with a changed
  stat and no new entry loses its old entry while an unchanged one keeps it. CONTROL: the abandon arm of C8b leaves the
  table's stats and manifest names byte for byte as loaded.
- C13 (c3a2, in backupsnapshot-poolmode2-10544.test.js: the fall-through with manifestAsks 1 is C3's arm) withRun: over the ok pool answer, `sealed` is the pool hash, the index and bucket unchanged; over a fall-through
  with manifestAsks 1, `sealed` is dropped (existing rule, :565-569). CONTROL: a mutant answer putting sealedHash under
  pool leaves `sealed` unset, red. Premise first (Reaching the phase; review round 10 CONVENTION): the run whose ok
  answer feeds withRun asserts `pool.end === 'complete'` (with `pool.because` as the message) before withRun is read;
  the fall-through arm is C3's run, which carries its own premise.
- C14 (c3a2, in backupsnapshot-poolmode-10544.test.js, :141) lastSealed still refused in pool mode (c2c C1's arm,
  still green, GAINS one assertion; review round 11 N3: it is not kept unchanged). A pre-phase end (Reaching the phase; review round 10 CONVENTION): the arm asserts end `input` AND
  `pool.because === 'pool mode takes no last sealed hash and no hand-over'` (backupsnapshot.js:206), so no other
  `input` refusal can stand in for it.
- C15 (c3a1) setPending (backuppooltable tests): the stored record's names are a copy (a push to the caller's array after
  the call does not reach the table), and a compaction's `q` line equals the old JSON-copy form's for the same record.
  CONTROL: mutant keeping the caller's array, red.
- C16 (c3a2, in backupsnapshot-poolmode-10544.test.js) Guards: the MAX guard reads its cap from a deps seam, `deps.maxPoolPerManifest` (tests only; default
  MAX_POOL_PER_MANIFEST), because a real 1,000,001-name tree cannot be built: MAX_FILES is 500,000 (:100,
  :1087-1088) and the JSON budget ends such a walk first. With the seam at 2 and three distinct names the run ends
  `weekly` with `pool.because === TOO_MANY_POOL_WHY` and no seal (Reaching the phase); a null bucketPrefix ends `weekly` before the seal, with `pool.because === NO_BUCKET_WHY` (the arm passes `bucket:
  null` explicitly, since the unit file's take defaults it to `{ prefix: PFX }`, Migration; review round 12 N1). "No seal" is observed through
  `deps.sealWorkerFile` (a file PATH, :1602, not a function): the test points it at a stub worker script in its temp
  folder that writes a marker file and then requires the real `backupseal-worker.js` (:1680), so a run that seals
  leaves the marker and one that does not leaves none; beforeManifest and uploadManifest are also never called.
  CONTROL: the seam at 3 leaves the marker (reaches the seal). Stated in the code comment: behind today's JSON budget the guard is
  unreachable in production, and it stays as a guard against spending a seal if the budget ever grows.
- CR (c3a1, in backupupload-manifestpool-10544.test.js and backupupload.test.js; review round 9 W5, owner's call)
  The replay fact (section 3 D3). (a) askManifestPool through the real askSigned, its first attempt refused
  `replayed` and the retry answered ok (the :113 shape): `r.ok` true and `r.replayed === true`; the same call with no
  replay answers with no `replayed` key (`'replayed' in r` false), so a caller's answer is unchanged unless a replay
  happened. (b) uploadManifest over the replayed-first manifest coordinator (backupupload.test.js:1186's shape) with
  counting `onManifestAsk` and `onManifestReplay`: one ask counted and `onManifestReplay` called exactly once; a
  clean grant calls it zero times; a first attempt refused `replayed` whose retry is refused (askSigned's `reached:
  true`) calls it once too; a first attempt refused `replayed` whose retry is answered and REFUSED BY THE PARSER (an
  otherBucket grant URL, the replayed-first coordinator's second answer naming another bucket) answers `ok: false`
  with `out.grantSpent` and `out.reached` both true and calls it once (review round 10 W1); a deps with no `onManifestReplay` behaves as today (the existing :1183 test unchanged).
  Premise first (Reaching the phase): the coordinator saw two manifest grant bodies with different nonces in each
  replay arm. Mutants: askSigned not adding `replayed` on a success, red on (a) and on (b)'s replayed-ok arm;
  uploadManifest not reading `g.out.reached`, red on (b)'s refused arm; uploadManifest calling `onManifestAsk` a
  second time instead, red on (b)'s ask count; askSigned's parse-refused out without `reached` (today's code), red
  on (b)'s parse-refused arm, which then calls `onManifestReplay` zero times (review round 10 W1). The parse-refused
  arm's coordinator is the replayed-first shape with its second answer's grant URL under another bucket segment (a
  one-line option on that test coordinator; parseManifestGrant refuses it `otherBucket`, backupupload.js:1083),
  and its premise is the same two bodies with different nonces.
- Migration (c3a2): 61 lines naming `noManifest` (35 in backupsnapshot-poolmode-10544.test.js, 26 in
  -poolmode2-10544.test.js; about 56 assertions). Each is read, not swapped: an assertion whose SUBJECT is the walk's
  success (ok false, fallThrough true, the fixed sentence, because only the walk ended) would flip under `complete`,
  so it is retargeted to a fall-through end that still comes after the walk (the list answering backup_pool_budget,
  end `abandon`), keeping its subject; the rest move to `complete`. The retarget rule does NOT apply to a PRIMING
  run (Reaching the phase: every priming run ends `complete`, since a priming run that abandons hands later runs a
  short table and relay); a priming run's walk-success assertions flip with it (review round 13 W1). C17's allowed
  top-level keys become ten with D5. C36's pendingDemoted arm becomes C10.
  - C20 end to end's run 1 (poolmode2 :108-112) is the one run that is both priming (it feeds `primedFrom` at :128
    and :153 and `relayK` at :139 and :156) and matches the retarget rule (it asserts `r1.ok` false at :109 and
    `r1.pool.fallThrough` true at :112). It moves to `complete`: :109 becomes `r1.ok` true, :111 becomes `complete`
    (with `r1.pool.because` as the message) with `r1.manifestAsks >= 1` asserted first, :112 becomes
    `r1.pool.fallThrough` false, and the names count (:118, four distinct names, read in `storedOf(r1)` as the pool.stored migration moves it) stays. The
    titles that still say the old thing are renamed: C20 (:102) "run 1 stores every name once and writes no
    manifest" becomes "run 1 stores every name once and completes with its manifest", and C3 (:165) "keys under
    o1/m1 reach noManifest" becomes "keys under o1/m1 complete", and C29 (:596) "one below weeklyCost ends budget; an
    all-free tree at equality reaches noManifest" becomes "one below weeklyCost ends budget; an all-free tree at
    equality passes the walk to the manifest charge" (its controls end `budget` with MANIFEST_BYTES_WHY, below;
    review round 14 N2). Sweep for any other such run (round 13, at
    236b4ab93a): every other priming run in poolmode2 (the `r1` at :186, :275, :340, :370, :393, :601, :747, :855)
    asserts neither `ok` nor `fallThrough` (the `r1` at :226 ends `budget` and primes nothing), and the unit file
    has no `primedFrom` or `relayK`; its `prime()` (:99-104) asserts only its stat entries, and its `r1` at :359
    (`predict`) and :449 (`noManifest`, "no remaining accepted") prime nothing. Its `ok` false / `fallThrough`
    true lines (:163-165, :174, :210, :256, :288, :348, :499-504) are all on non-priming runs. So C20 run 1 is the
    only one.
  Every migrated run is read under "Reaching the phase": one moving to `complete` asserts it with `pool.because` as
  the message; one retargeted to `abandon` asserts MANIFEST_POOL_ROUTE asked first; one that now ends BEFORE the
  phase asserts its end and its sentence. Measured in round 9 (W4), two such runs were in no list:
  - C29 the pass figure's CONTROL (poolmode2 :612-614, `worstCase: { objects: 1, bytes: 0 }` at the gate and the
    re-gate) and the null arm's CONTROL (:617-625, `worstCase: { objects: S, bytes: 0 }`). Both learn the bucket from
    the pass's /extend and now reach the phase, where D3's `charge.bytes + 8 x size > worstCase.bytes` is `0 + 8 x size
    > 0` (the doubled reserve, review round 10 W4; it is still `> 0` for any size, so the retarget is unchanged): they end `budget` at step 8, neither `complete` nor `abandon`. Retargeted, not re-priced: each asserts end
    `budget`, `pool.because === MANIFEST_BYTES_WHY` and manifestAsks 0, and keeps its "the walk passed" subject (the
    first control's pass figure judged at equality, the null CONTROL's `store.length >= 1`). The sentence is what
    says the walk passed: every earlier `budget` in those runs carries another one. Raising `bytes` instead would
    break the null arm's equality arithmetic (`G = { objects: W.objects + S, bytes: W.bytes }`, :616, holds the gate
    at equality only while worstCase.bytes is 0), so the arms keep `bytes: 0`.
  Measured in round 10 (W2), two more migrated runs go red and were in no list:
  - C15's memory child (poolmode2 :498-535) calls `snap.takeSnapshot` DIRECTLY (:507), not through `take`, so no
    helper default reaches it: `pool: { table, bucket: null, ... }` (:508), a stub `poolStoreBatch` answering
    `bucketPrefix: null` (:517), no `uploadManifest` and no `poolSendList` in its deps, and `macRequest` answering 503
    (:508). It asserts `out.end === 'noManifest'` (:526); under c3a it ends `weekly` at step 4 (no bucket). Fix: the
    child's input gets `bucket: { prefix: 'h/bucket/' }` (the stub storeBatch names no bucket, so any prefix is the
    run's own), its deps gain a stub `uploadManifest` that calls `deps.onManifestAsk()` once and answers `{ ok: true, key }`
    with a key the child's ctx (org o1, member m1, epoch 1, this period) accepts, built as the unit file's fakeManifest
    builds its default key and a stub
    `poolSendList` answering `{ ok: true, complete: true }`, and :526 becomes `complete`; the child prints
    `manifestAsks` too and the parent asserts it is 1 before the end (Reaching the phase). Its subjects (the stat
    entry, the items count, the two opened seals, the kept copies' memory) are the walk's and stay. D3's check holds
    there: worstCase.bytes 2 ** 40 against a charge of the stub's (nothing charged, the stub storeBatch does not
    charge) plus 8 x size.
  - C10's `rc` CONTROL (poolmode2 :283-285) runs `relayK(b, r1, { extendBucket2: true, grantBucket: 'bucket2' })`, so
    the run learns `/bucket2/` from its /extend and its grants; poolfake's MANIFEST_ROUTE names the fake bucket under
    `/bucket/` (above), and `grantBucket` acts on GRANT_ROUTE only (poolfake :101), so the manifest grant is
    otherBucket and `rc` ends `moved`, not `complete`. Fix: `rc`'s coordinator also gets `manifestBucket: 'bucket2'`,
    and :285 becomes `complete` with `rc.manifestAsks >= 1` first.
  The sweep after W2 (owner's call), over both files at 236b4ab93a, for every run that calls takeSnapshot other than
  through `take`, or passes its own storeBatch, macRequest or bucket option:
  - Direct takeSnapshot calls: unit :91 (`take`) and :96 (`weekly`, no pool input, untouched by c3a); unit :277 (C1
    "read once", already listed above) and :286 (its `r2`, a throwing getter, ends `input` before the phase);
    poolmode2 :72 (`take`) and :507 (the C15 child, above). No other in the two pool files.
  - Outside them, engine/backuprun.test.js's `poolTaker` (:698-717, c2c C33) drives the real takeSnapshot with
    `bucket: null`, a stub storeBatch answering `bucketPrefix: null` and a throwing `uploadManifest`. Read and
    unaffected: arms (1) and (2) end `tooManyPieces` (:740, :754) and (3) `newPeriod` (:763), all before the
    phase; the unasserted calibration run `cal` (:748) moves from `noManifest` to `weekly` at step 4 (no bucket),
    and its only premise, the estimate (:750), is read at backupsnapshot.js :1544, before that step. Nothing reds
    and the 61-line count holds (it counts the two pool files only); review round 13 N3.
  - Bucket options in poolmode2 that act on one route only (`extendBucket2`, `grantBucket`, `altBucket`,
    `headBucket2`): :278 `cX`, :291 `cP`, :301 `cG` and :311 `c2` all end `moved` in the walk, before the phase, and
    their controls (`rPc` :296, `rGc` :306) run on `/bucket/` and reach `complete` under the default manifest route;
    :818 (`headBucket2`) is a storeBatch unit call. `rc` is the one run on another bucket that reaches the phase.
  - Custom storeBatch or macRequest in poolmode2: `statsOf` (:95, listed above), :774 `rii` (ends on its stub,
    listed), and :140, :157, :313, :350, :460, :559, :622, :719 wrap the real storeBatch (`spy` or a closure), so
    their requests reach the fake and the bucket is learned as today; the rest are storeBatch or extendPass unit
    calls (:266, :544, :578, :590, :643, :664, :678, :698, :786, :796, :811, :819, :824, :878, :883, :890, :899),
    which no c3a change touches.
  - Custom storeBatch or macRequest in the unit file: every run goes through `take`, whose new defaults (the PFX
    bucket, fakeManifest, the fake poolSendList) reach it; the ones naming a bucket themselves are already read
    above (:305-311, :621-633, the :1030 and :1109-1114 given `h/bucket/` pairs, where `rb` :1032 and `rm` :1110 end
    `moved` in the walk and `rmc` :1115 reaches the phase on `h/bucket/` with the default fakeManifest and completes).
    A custom macRequest there (:161, :332) is never read by the phase, which the fakes stand in for.
  No run beyond the two above changed class.
  The sweep after round 11 B1 (owner's call), over both files at 236b4ab93a and every new check in this plan, for any
  DEFAULT hook that could silently replace a figure a check relies on. Method: a grep of `worstCase` and `weeklyCost:
  {` in both files (each hit read with its run's end), then each of `take`'s defaults in turn.
  - poolRegate (the B1 class). Runs that set a figure at the gate alone and reach the pass re-gate:
    - poolmode2 :141 (C20 end to end, `r2`, worst case `v.extendNames.length + 1`, asserting `noManifest`, so a
      migrated run moving to `complete`): the default ECHO replaced its figure with 100 objects at the pass re-gate.
      Rewritten to `budget((v) => ({ objects: v.extendNames.length + 1, bytes: 2 ** 30 }))`, so the in-walk extend
      for `nu` is judged at the gate's own figure: charge `n + 1 <= n + 1` after it (n the short count), and the
      pass re-gate's roomLeft on the /extend answer's adopted DEFAULT_REMAINING (poolfake :25, 990 objects, lastAt
      the charge n) is `990 - 0 >= 10 + max(0, (n + 1) - n)`, `2 ** 40 >= 1000 + 2 ** 30`. Reasoned, not run: it
      completes either way; the rewrite is for the rule, and the test says its figure is now the whole run's.
    - the unit file :1025 (C29 the pass is given the gate's weeklyCost, `wk` = { 17, 4321 }, asserting `noManifest`,
      migrated to `complete`): the default re-gate put weeklyCost back to WK after the pass. Rewritten to
      `budget(WC, wk)`; its subject (the pass's `ctx.weeklyCost`, read before the re-gate) is unchanged, and the pass
      re-gate's roomLeft is `100000 >= 17 + 1000`, `2 ** 50 >= 4321 + 2 ** 40`.
    - C10's refusing re-gate (a new check): answering no on every call would end at the PASS re-gate with the same
      end and sentence; now scoped to the step 5 call (C10, above).
    - New checks: C6b's r1 and later runs, C8b's forced-pass arms and the budget control, C11's arms, all above.
    Left on the gate alone, because the run ends AT the gate or IN the pass, before the pass re-gate runs, so no
    re-gate answer is ever read: poolmode2 :226 (`budget` at the pass charge), :232 (`weekly`, a 503 in the pass),
    :241 (`threw` in the pass), :248 (`budget`, batchFits in the pass); the unit file :920 (`budget` at the gate's
    roomLeft) and :925 (its CONTROL, whose one assertion, the pass ran, is read before the re-gate; it then ends at
    the re-gate's roomLeft, `60 < 10 + 1000`, which nothing reads, and it is not a migrated run), and :321-323 (end
    `gate`). Naming both hooks on purpose, the re-gate exception: poolmode2 :327 (re-gate 0/0, ends `budget` at the
    re-gate), :416-441 (C14 (e) to (k)), :479-484 ((l)), :613 and :622 (C29's controls); :718 names both at one
    figure, 2/2 ** 30; poolmode2 :157 names
    the re-gate alone at 100/2 ** 30, which equals the default gate's WC, so the two agree; the C15 child
    (:510-511) names both at one figure; the unit file's re-gate tests (:404, :427, :440-457, :718, :782, :788, :832,
    :839, :968, :987, :1067) all answer its WC and WK, the same as its default gate.
  - Gate `remaining` and the fake's figures: the gate's REM (100000 objects) is lastRem only until a figure is
    adopted, and poolfake's grant and /extend answers default to DEFAULT_REMAINING, 990 objects (:25, :141). Only a
    run charging past about 980 objects can fail roomLeft on it: C6b's and C8b's r1 (the relay given 100000) and the
    later runs (extendRemaining 100000). C2, C3, C5, C9, C12 and C13 run small trees on the defaults,
    `990 >= 10 + 100`. Nothing found.
  - macRequest: poolmode2's is the coordinator's (no override); the unit file's `counted()` 503 is never read by the
    phase, since fakes stand in for storeBatch, the pass, the grant and the list; c3a1's checks pass their own.
    Nothing found.
  - storeBatch and extendPass: the unit file's fakeStore and fakePass answer no `remaining` and charge no bytes
    (:62-80), so nothing is adopted and the walk's charge.bytes is 0; C11's arithmetic rests on both and says so, and
    its roomLeft arm hands a figure in through `fakeStore(answer)` on purpose. poolmode2 uses the real ones. Nothing
    else found.
  - uploadManifest: the unit file's fakeManifest makes one ask per call (C11's one-size arithmetic; the four-ask
    option is explicit); poolmode2's real one signs relayManifestLockMs unless `manifestLockMs` is given (C3 only).
    The unit file's poolSendList fake and poolmode2's real sendPoolList charge nothing on a clean list. Nothing found.
  - beforeManifest and maxPoolPerManifest: neither `take` sets them, so the phase skips the first and uses
    MAX_POOL_PER_MANIFEST; only C11's beforeManifest arm and C16 set them. Nothing found.
  Result: three runs beyond the round 11 findings took a default figure they did not mean (poolmode2 :141, the
  unit file :1025, C10's refusal), all three rewritten above; no other default hook replaces a figure any check
  relies on.
  - What the helpers need to reach the manifest phase at all (review round 2 W3). Today both files' `take` pass
    `uploadManifest: noUpload` (it throws; poolmode :83 and :90, poolmode2 :67 and :73), the unit file's `take` has
    `pool: { bucket: null }` (:88) with fakeStore and fakePass answering `bucketPrefix: null` (:68, :78) and
    `macRequest: counted().fn` (503s, :82), so section 1 step 4 would end every run `weekly` at the no-bucket check.
    - Unit file (backupsnapshot-poolmode-10544.test.js): its `take` defaults `input.pool.bucket` to `{ prefix: PFX }`
      (a local-shaped `host/bucket/` string); `uploadManifest` defaults to `fakeManifest().fn` (fakeManifest() answers `{ fn, calls }`; review round 5 N5), a spy that records
      `(deps, bytes, opts)`, calls `deps.onManifestAsk()` ONCE per call (as the real uploadManifest does when it
      counts a grant request, backupupload.js:1253, kosmos#12032, before the request is sent; review round 6 W5,
      owner's call), and answers `{ ok: true, key }` with a key this ctx's key check accepts (owner o1/m1, this
      period). Without that call section 3's per-ask counter and charge never run in this file, so every
      "manifestAsks 0" arm could not go red and every "manifestAsks 1" or "rose by one sealed size" arm could not
      pass. An option `fakeManifest({ key })` answers another key (C9's another-member arm, N9). An option `fakeManifest({ replayed:
      true })` calls `deps.onManifestReplay()` once after that onManifestAsk call, when the deps carry it (C11's replay
      arm; review round 9 W5), and `fakeManifest({ asks: 4, replayed: true })` makes that pair of calls four times
      before answering (C11's four-ask arm; review round 11 N1). The file also gains the `budget` helper beside GO
      (Reaching the phase; review round 11 B1), and so does poolmode2. `poolSendList` defaults to a fake answering `{ ok: true, complete: true, recorded }`. No fake fetch or
      bucket is added to this file: the grant and PUT are uploadManifest's, stood in for whole. `noUpload` stays for
      `uploadChunks`. The tests that are ABOUT the bucket keep `bucket: null` explicitly and are read, not re-pointed:
      :144-150 (input refusals), :217, :305-311 (learned prefix and null on a refusal), :621-633 ('host/Y'),
      :1031 (bucket2); a default prefix would turn their learned prefix into otherBucket. Each of them that now
      reaches the phase with no bucket ends `weekly` at step 4, and its assertion is read for that, asserting
      `pool.because === NO_BUCKET_WHY` beside the end (W6).
      Tests that pass `bucket: null` for ANOTHER reason, with the walk's success as their subject and `noManifest`
      asserted, are re-pointed, not kept (review round 3 W5): the frozen-views test (:810-815, its `pool: { table:
      shared, bucket: null, ... }`) and the lock-ceiling test's `rl` run (:1135-1140) get `bucket: { prefix: PFX }`
      and assert `complete`; at bucket null they would end `weekly` at step 4 and lose their subject. So does the
      timer-ceiling test (:741-742, `pool: { table: t, bucket: null, deadlineMs }`, asserting `noManifest`; its
      premise is the absolute deadline past setTimeout's ceiling, review round 4 W3): `{ prefix: PFX }`, asserting
      `complete`. The other `bucket: null` runs in the file end before the walk and keep their assertions as they are
      (measured: :363 ends `predict`, :746 `input`, :773 `deadline`).
      The direct-call test C1 "input.pool is read once" (:265-281) builds its deps by hand (`uploadManifest: noUpload`,
      no `poolSendList`) with bucket 'bp/', so under c3a it reaches putManifest, whose noUpload throws, and ends
      `threw`: it gains `uploadManifest: fakeManifest().fn` and the fake `poolSendList`, and its end assertion (:279)
      becomes `complete`; :280's `bucketPrefix` 'bp/' and :281's read counts stay.
    - poolmode2 file: real storeBatch over test-support/poolfake-10544.js, whose coordinator has no manifest grant or
      /manifest-pool route (it throws `unexpected route`, :144). poolfake gains two routes: MANIFEST_ROUTE (a grant
      answer parseManifestGrant accepts, its URL on the fake bucket under the same `/bucket/` segment as the pool
      uploads) and MANIFEST_POOL_ROUTE (recording each batch and answering `recorded`
      `recordedBefore + batch.length`, `complete` on the last), each with a refusal option (`o.refuse[route]` already
      exists, :92). Three more options, because a fixed refusal per route cannot build every arm (review round 7 W2,
      owner's call; the tests do not wrap macRequest): `manifestBucket` and `manifestEpoch` act on MANIFEST_ROUTE only
      (the bucket segment of the grant's URL and the epoch it answers; C9's otherBucket and otherEpoch rows), and
      `staleOnce` (a batch number) makes MANIFEST_POOL_ROUTE answer that batch backup_pool_stale until the coordinator
      has been asked /extend for every one of its names, by C6's rule (C6b, and C8b's moved, access and budget arms).
      MANIFEST_ROUTE's lock is the relay's MANIFEST rule, not the chunk rule (review round 5 W1, measured):
      `relayLockMs` (poolfake :37-43) is retain_until_at, which locks to the NEXT period's date inside a period's last
      24 h, and kosmos-relay's retain_until_at says "Chunks only"; a manifest locks by manifest_retain_until
      (coordinator/src/backup.rs:495-497 at ba024b3fe6: "its own period's date, never the late-grant one"). With the
      chunk rule, in the last day of every week a run with a name PROVED from the table at a lock below next week's
      date would fail at uploadManifest's `up.retainMs > floor` (:1275) and end `weekly` where its test expects
      `complete`. So poolfake gains `relayManifestLockMs(now)` = the end of now's own period + 30 days + 15 minutes
      (whole seconds, as iso() writes them), exported beside relayLockMs, and MANIFEST_ROUTE signs it. A new option
      `manifestLockMs` (a number of ms) replaces that lock for one coordinator, for C3.
      MANIFEST_ROUTE's key is under the coordinator's owner and epoch and this period, with a last segment numbered
      from a counter KEPT ON THE BUCKET object (`b.manifestSeq`, raised on every manifest grant), so every manifest
      grant on one bucket gets a new key (review round 5 W2). The bucket is write-once and a 412 on a manifest's
      first attempt is refused (backupupload.js:395, `mayHaveLanded` false), and C20 runs r1, rU and r2 through three
      separate coordinators on ONE bucket (poolmode2 :107-140, `relay(b)` each time): a key from the ctx alone gives
      all three the same key, and so does a per-coordinator counter (each new coordinator starts at 1), so the second
      run's manifest PUT would 412 and the run end `weekly`. The counter on the bucket, which all of them share, is
      the smallest form that gives each a new key (see the Review log, round 5 W2, for why this departs from the
      owner's "per-coordinator"). Weakest premise of the bucket-held counter (review round 6 C): that no two runs
      needing distinct manifest keys use DIFFERENT bucket objects under one owner and period while writing to one
      store. Each fake bucket is its own server and store (`fake.bucket()`, one per `at`), so two buckets' equal keys
      never meet today; a test that shared one store across two bucket objects, or reset `b.manifestSeq`, would give a
      second run an earlier key, its first-attempt PUT would 412 (backupupload.js:395) and the run would end `weekly`.
      The manifest PUT goes to the fake bucket, which already serves write-once signed PUTs (poolfake :3-4), and TWO
      poolfake changes are needed, both made in c3a2 (review round 6 N8, measured): (1) the bucket's PUT handler
      refuses every PUT whose `content-md5` is not the body's MD5 with 400 BadDigest (poolfake :68), and a manifest
      carries no content-md5: it is bound by `x-amz-checksum-sha256` (manifestBind, backupupload.js:226). So the
      handler checks `x-amz-checksum-sha256` against the body's SHA-256 in base64 when that header is present (400
      BadDigest on a mismatch) and content-md5 otherwise, so a chunk PUT is checked as today; (2) MANIFEST_ROUTE signs
      the manifest's header list, a new `MANIFEST_SIGNED` = 'content-length;host;if-none-match;x-amz-checksum-sha256;
      x-amz-object-lock-mode;x-amz-object-lock-retain-until-date' (exported beside SIGNED, :30, which is the chunk
      list and which checkOne would refuse for a manifest: it requires exactly the bind header's six, :289-292), and its
      headers carry `x-amz-checksum-sha256` in place of `content-md5`. Because the real uploadManifest now
      PUTs the manifest to the same fake bucket, every assertion counting the bucket's PUTs changes (review round 4
      W4): `puts(b)` (:100, every PUT in `b.seen`) becomes the PUTs whose key has a `/pool/` segment, and a new
      `manifestPuts(b)` gives the rest, asserted separately (one manifest PUT per completed run). The readers, at
      236b4ab93a: :116 (PUT keys equal the distinct pool keys; red unfiltered, the manifest key is extra); :138 and
      :143 (run 2 "zero PUTs"; red unfiltered, run 2 now completes and PUTs its manifest; it also asserts
      `manifestPuts` rose by one); :326-329 (the first run ends `budget` at the re-gate, before the manifest, so it
      holds either way, and keeps its count through the filter); :588 and :909 filter by one pool key already and are
      unaffected. Route-sequence assertions (`routes(c)`) gain MANIFEST_ROUTE and MANIFEST_POOL_ROUTE on every run that
      reaches the phase: each is read, and where it states a whole sequence the two routes are appended at its end;
      where it counts one route (as :144's zero grants counts GRANT_ROUTE) it is unchanged. The file's `take`
      drops `uploadManifest: noUpload` (the real uploadManifest runs). The bucket prefix is learned from the fake's
      grant, extend and pool-head URLs as today ONLY on a run that sends one of them: `take` passes `pool: { table,
      bucket: null, ... }` (poolmode2 :71) and backupsnapshot.js:1013 sets `state.pool.bucketPrefix` from `pin.bucket`
      alone, and storeBatch settles a name PROVED past the floor with no request (backuppoolwalk.js:375, step 1, and `extend` returns at once on no short name, :176), so a run
      whose every name is PROVED past the floor learns nothing and ends `weekly` at step 4 (review round 8 B1; this
      line said "as today" for every run until round 8, which was false for those runs).
      - Runs that send no request (review round 8 B1, owner's call): each passes the WHOLE pool form, `{ pool: {
        table: <its table>, bucket: { prefix: `${new URL(b.base).host}/bucket/` }, deadlineMs: Date.now() + 10 * 60 *
        1000 } }`, with `take`'s table argument `null` (the prefix is the shape poolmode2 already uses at :819 and the
        one the fake's grant URLs name, so a later grant or extend under it is not otherBucket; the form is C10's
        `withX`, :289, because `take` merges input shallowly, :70-71, and `{ pool: { bucket } }` alone would drop
        `table` and `deadlineMs` and end the run `input`; review round 9 W3). Found by reading every primedFrom
        call (:128, :153, :187, :277, :341, :371, :397, :603, :751, :764, :774, :860, :865) and every new check over a
        primed table at 236b4ab93a: a table whose lockOf leaves a name short (below the floor) or a tree holding a new
        name sends an /extend or a grant and learns the bucket, so it is unaffected. The list, whole:
        - new checks: C3 (every run and its control), C13's C3 arm, C6b (the stale run, the no-stale run and the
          abandon arm), C8b's three forced-pass arms (moved, access, budget), C12's second identical run;
        - migrated runs moving to `complete`: C14 walk demotion's `r` (:352; its three names are all PROVED at their
          real lock, and file 1's and file 2's re-gate demotions are of stat rows, not names), C14 (d)'s `run` closure
          (:374, both calls: arm `a` at :381 sends nothing; arm `c`'s masked file is a new name and would learn it,
          but the closure is one call site).
        - kept with the bucket although it DOES send a request: C31's `r0` (:764). Round 8 listed it as sending none,
          and that reason was false (review round 9 W2): `r1` ran over `tree({ 'a/1.txt' })` alone (:747) while `w`
          holds `a/2.txt` as well (:743), so `primedFrom(r1, t1)` knows only N1; `relayK(b, r1)` has no row for N2,
          and `reset()` (:763) has dropped N2's object, so `r0` asks a grant for N2 and learns the bucket from it. The
          given bucket is harmless there: it is the prefix that grant names, so it is not otherBucket. The real gap
          was its assertion: `r0` asserts only `demoted` 0 (:765), which ANY early end also gives. So `r0` gains
          `assert.equal(r0.pool.end, 'complete', r0.pool.because)` before it (Reaching the phase).
        Not affected, and why: primedFrom at :128, :153, :187, :277, :603, :751 (through `mk`), :860 and :865 leave
        at least one name short, so an /extend is sent; :397's `mk` feeds a tree with the new `a/0.txt`, so a grant
        is sent; :774 (`rii`) and C31's `ri` end before the phase on their stubbed callee.
        Rechecked in round 9 (W2), all 13 primedFrom calls against the tree each run walks and the table and relay
        it gets, not only the lockOf: :128 and :153 (lockOf short), :187, :277, :751 and :860/:865 (FLOOR() - 1 on
        every name or on `ns`), :603 (`ns` at now + 2 days, below the floor) send an /extend; :397 grants `a/0.txt`;
        :341 and :371 (arm `a`) send nothing, as listed; :774 ends on its stub. :764 was the one misread, above; no
        other site changed class. The forced-pass arms and
        C6b also use `relayK(b, r1, ...)` (C6b, C8b), so the relay knows the primed rows. `statsOf` (:94-99) stubs storeBatch with `bucketPrefix: null` and a throwing
      macRequest: its premise becomes end `weekly` at the no-bucket check (it still sends nothing), not `noManifest`,
      and it asserts `pool.because === NO_BUCKET_WHY` too, so a walk broken partway (also `weekly`, such as :1430,
      with partial stat entries) cannot satisfy it (review round 3 W6).
  - The `pool.stored` readers (review round 2 W4): `pool.stored` is no longer answered, so every reader moves to the
    chunks uploadManifest was given. Both files' `take` wrap `deps.uploadManifest` in a spy recording `opts.chunks`
    (the `{ key, lockedUntilMs }` objects of `Object.values(stored)`), and a helper `storedOf(r)` rebuilds the old
    shape, `name -> { key, lockedUntilMs }`, taking each name from its key's `/pool/<name>` suffix. An answer carries
    no chunks, so `take` keeps a module-level WeakMap from each answer it returns to that run's spy record, and
    `storedOf(r)` reads the record through it (review round 7 N6, owner's call; callers still pass only `r`). Every reader, at
    236b4ab93a:
    - backupsnapshot-poolmode-10544.test.js: C20 keys (test at :1092; reads at :1125, :1128; the round-2 review placed
      them in C36, they are in C20 keys). Its "the copy, not the answer" arm keeps its subject: the objects uploadManifest
      received have no getter.
    - backupsnapshot-poolmode2-10544.test.js, helpers: `primedFrom` (:77, reads :80; called 13 times) and `relayK`
      (:92; called 25 times) take `storedOf(r1)` in place of `r1.pool.stored`; their callers change only through them.
    - backupsnapshot-poolmode2-10544.test.js, tests reading it directly or through those helpers: C20 end to end
      (:102; :118-122, :128, :134, :139, :153, :156), C5 the order (:181; :187, :194), C10 the bucket (:270; :277-296),
      C14 walk demotion (:335; :341, :343), C14 (d) (:364; :371, :374), C14 (e)-(k) the walk re-gate (:388; :397-440),
      C29 the pass figure (:596; :603-619), C31 demoted (:742; :751-774), C32 moved (:801; :858-865).
    A run that ENDS before uploadManifest gives the spy nothing; a reader of such a run (a fall-through whose subject
    was what the walk stored) reads the names the fake storeBatch or the fake bucket recorded instead, as poolmode2
    already does with `b.stored` (:90), and says so in the test.
  - The tables built from the method list (review round 6 W3): POOL_TABLE_METHODS gains setPending, setManifestNames,
    setStat and dropStat (section 7), so the two tests that build a table by hand from that list change with it. C1
    refusals' `METHODS` (backupsnapshot-poolmode-10544.test.js:133) gains the four names, so `without(m)` gains four
    arms, each ending `input` with nothing sent; the frozen-views test's `shared` wrapper (:807-808, whose loop
    forwards peek, entry, prove, demote, drop, addSeal and setAside to `t`) forwards the four as well, or its run,
    re-pointed above to assert `complete`, would end `input` at the new check.
  - Tables reused across runs (review round 6 W4): a run that reaches `complete` now WRITES its table (section 7:
    setManifestNames, setStat for each entry, dropStat), where a `noManifest` run wrote no stat entry and no manifest
    name. So a table handed to a later run in the same test is no longer the table that test primed. Measured case:
    poolmode2's C14 (d) (:364-385) reuses one `t` (primedFrom, :371) for runs `a` and `c`; run `a` reloads the known
    secrets inside the gate, its walk stamps each stat entry with the new set's tag (backupsnapshot.js:1342-1343), and
    section 7 writes them into `t`; run `c` then predicts under the original SECRETS tag, predicts nothing, and
    `c.seen` is `[]`, not `['a/holds.txt']`. Fix: each arm gets a FRESH `await primedFrom(r1, t1)`. The RULE, for
    every test that hands one table to more than one run (a second `take` with the same table, or one `take` inside a
    closure or loop called more than once): read it, and where an earlier run in it now reaches `complete` and a later
    run reads the table (its prediction, statOf, peek or entry), the later run gets a fresh table (primedFrom again in
    poolmode2; `newTable()` and the test's own priming in the unit file, whose fake poolSendList completes, so section
    7 writes there too); where every earlier run ends before the phase, the table is kept and the test says why in
    one line. The tests the rule covers, found by a grep of each test's `take(k, w, <name>` calls and
    `table: <name>` inputs at 236b4ab93a (a table made fresh in the call, `await newTable()`, is not a reuse):
    - backupsnapshot-poolmode-10544.test.js: C4 pre-checks (:184, one `take` over `t` inside the cases loop at :207;
      KEPT: every case ends `precheck`, before the phase, so no run writes `t`; review round 7 N5), C1 refusals (:130,
      `t`), C4 the allowance (:226), C1 input.pool is read
      once (:266), C6 the gate answers (:315), C7 the prediction (:353), C12 the re-gate answers (:436), C17 endings
      (:495), C18 the pool bucket and the charge (:617), C35 (c) the gate timer (:731), C35 (d) rows share statOf
      (:794, `t2`), C29 the gate figure (:908), C37 a partial figure (:959), C29 the pass is given the gate's
      weeklyCost (:1016);
    - backupsnapshot-poolmode2-10544.test.js: C8 the pass is charged before it is sent (:208), C14 (d) (:364, one
      `take` in the `run` closure, called twice).
    The grep finds a reuse by name, so a table passed through a helper would be missed, and the helpers were read too.
    poolmode2's `take`, `primedFrom` (a new table), `statsOf` (a new table) and `relayK` keep none. The unit file's
    `prime(k, w, t)` (:99-104) DOES: it runs takeSnapshot over the `t` it then primes and hands back, so every
    caller's next run on `t` follows a run that now completes and writes `t` (section 7) before prime's own setStat
    loop. Its 15 calls are in the CONTROL matching-stat test (:114), C11 the pass re-gate (:377), C17 endings (:495,
    `ts`), C34 the names test (:703), C35 (d) (:794, `t` and `t2`), C36 (:845), C29 the gate figure (:908), C37 (:959,
    `t` to `t5`) and C29 the pass (:1016, `t` and `t2`), each read under the same rule. prime's own fix is one line,
    and the simplest: its run takes a fresh `newTable()` and only its stat entries are written into `t`, so `t` holds
    exactly what prime wrote, as today. (Reasoned, not measured: a stat entry depends not on the table the run read but on the tree,
    the tag and the scan key, so the entries are the same; a caller that passes `deps` to prime is read for whether
    those deps need `t`.)
- M2 (c3a3; section 8), recorded, not a test, with its engine tests M2a, M2b and M2c.

## Order of work (c3a), by PR (section "PRs")
PR c3a1:
1. backuppooltable setPending by slice (C15); backuppoolextend `force` (C7), STATE_CODES exported, and `calleeEnd` and
   `POOL_PASS_ENDS` moved in from backupsnapshot (which imports them, no behaviour change), `POOL_LIST_ENDS`
   defined and exported beside them (section 6, "The caller's read"); backupupload
   askManifestPool's `badAnswer` marker (C8's marker arms), askSigned's `replayed` on a success answer and
   `reached` on a parse-refused one (round 10 W1), uploadManifest's `onManifestReplay` call (CR), and extendPass's
   `replayed` (section 6; review round 15 N2).
2. backuppoollist.js: sendPoolList (with the forced pass's second charge for `xr.replayed`, section 6), listEnd, the
   stale rule (unit tests of C4, C6, C8 against a fake macRequest that
   answers /manifest-pool itself and hands /extend to poolfake's coordinator).
3. Reachability (section 10, c3a1 lines: sendPoolList's temporary excuse, poolBatchesOf's and askManifestPool's off);
   yarn test:pre-pr; review loop; merge.
PR c3a2 (on main after c3a1):
4. poolfake: MANIFEST_ROUTE (the manifest lock rule, `manifestLockMs`, the bucket's key counter, `manifestBucket` and
   `manifestEpoch` for C9's otherBucket and otherEpoch rows) and MANIFEST_POOL_ROUTE (`staleOnce` for C6b and C8b's
   forced-pass arms), each with its refusal option (review round 7 W2).
5. backupsnapshot: poolContentHash (C1), the phase of section 1 in its order with section 8's releases, the outcomes
   (C2, C3, C5, C6b, C8b, C9, C10, C11, C16), the table writes (C12), poolAnswer and POOL_TOP_KEYS (C9, C13), the doc
   comment; migrate the c2c tests.
6. Reachability and sourcehash (section 10, c3a2 lines); yarn test:pre-pr; review loop; merge.
PR c3a3 (on main after c3a2; gates nothing in c3a):
7. The tests-only `deps.memoryAt` sites in backupsnapshot.js, backupupload.js (inside uploadManifest) and
   backuppoollist.js (section 8, each a no-op when undefined); M2a, M2b and M2c.
8. M2 (section 8), its figures into this plan's review log (the parent's gate line is already rewritten in this
   plan's commit); yarn test:pre-pr; review loop; merge. Its figures feed slice d's memory gate.

## c3b, sketched (planned in full after c3a merges)
Planned in full in poolunch-10544.md; where the two differ, that plan wins (its 'Where the plan and the code disagree';
the demotion's reason in the sketch's second bullet is restated there, item 4).
- poolInputProblem stops refusing a string `lastSealed` (the hand-over refusal stays, :205-206).
- After section 2's manifest and hash and BEFORE section 3 (nothing spent on the manifest yet), in the weekly order
  (:1590-1595): `input.lastSealed === poolHash` AND `state.pool.demotedNames.size === 0` answers the weekly unchanged
  shape (`{ ok: true, unchanged: true, sealedHash, files, skipped, skippedList, uploaded, reused, added, bucket }`) with
  `pool: { end: 'unchanged', fallThrough: false, reason: null, ... }`, outside the allowlist as `complete` is (D9).
  A demotion makes the run seal anew: the earlier manifest named an object the relay did not keep.
- On it, section 7's steps 3 and 4 only (the stat cache alone; the last completed manifest's names stay the earlier
  one's), with statsWritten.
- Checks: two pool runs over one tree, the second unchanged, nothing asked, stats written; a pool run after a weekly
  manifest (weekly hash as lastSealed) seals, and a weekly run given a pool hash seals (c2c's order premise,
  poolmode-10544.md section 1 review 8 C3, discharged);
  a demoted name seals; withRun over unchanged keeps `sealed`. CONTROL: mutant comparing against contentHash, red.

## Weakest premises (the three I am least sure of)
1. Section 8, M2's seams: that the five synchronous `deps.memoryAt` points are where the manifest phase peaks. The
   control proves a transient made and dropped in one synchronous stretch shows in a reading there; it cannot prove
   no larger transient lives between two seams (such as the seal's own copy in the
   worker, which only maxRSS sees). If the PR's maxRSS delta is well above the largest seam reading's, a peak sits
   between seams and M2 adds one. The converse does not hold: maxRSS is a high-water mark, so a between-seams peak
   below the walk's own peak leaves the delta at 0 and this detector silent (review round 4 N11); only a positive
   delta is evidence. (The earlier premise 1, D3's manifest charge in objects, is closed: measured in
   review round 2, N12, section 3.)
2. Restore and an incomplete pool manifest. Measured in review round 1: restore CAN pick one. The relay's manifest
   list (content.rs `listed`, :1027-1046) says nothing about a pool list's completeness, so an abandoned pool manifest
   (stored, list incomplete), or one sealed under the NEXT period's key with no list at all (section 4's key check),
   becomes the newest a restore sees when the weekly fallback also fails; its pool reads are then refused
   (content.rs:1137). The purge counts only complete lists (backuppurge.rs:255), so nothing is lost, but the restore
   fails. CLOSED: the relay already lists no part-recorded pool manifest for restore (kosmos#12129, closed 2027-01-02,
   "Not in this slice"), so d's switch-on does not depend on it.
3. Section 8: that landing c3a with its manifest phase peak over the gate is safe because nothing turns pool mode on
   before d, and that d's streaming prerequisite is enough. At the just-fits trees the manifest JSON alone is near
   the 153.6 MiB budget against a margin of about 42 MiB, so c3a's releases are not expected to close it; if streaming the
   build is not enough either, d's gate cannot be met at 500,000 files and the parent would have to lower the file
   count pool mode accepts. M2's result beside this: 902.4 MiB at the seams (under 1 GiB there), and the PUT in
   flight ESTIMATED at 1,096.9 to 1,370.4 MiB for j3 ("M2, measured"; code round 5 N3).

## Review log

Round 1 (opus): 0 B, 10 W, 4 C, 10 N
- W1 fixed: section 1's step list is now the one order (release, names in stored, MAX guard, no-bucket, re-gate, build
  and hash, seal, D3 check, beforeManifest, putManifest, list, writes); D3 is before beforeManifest, so a budget end
  writes no reservation (sections 1 and 3; C11 gains the "beforeManifest never called" arm).
- W2 fixed (card owner's call, the marker): askManifestPool sets `badAnswer: true` where it deletes `grantSpent`, and
  listEnd reads it as abandon, everything without it and with no status as weekly; notSent is its own C8 arm (section 6,
  C8). Name only: the owner's brief said `answered: true`; the plan uses `badAnswer`, the name askPoolHead already
  gives the same fact (backupupload.js:904-907, read by backuppoolwalk.js:143), so one fact has one name.
- W3 fixed: M2 rewritten (section 8): tree (b) is 333,333 x 3; the real plan budget and the ctx id lengths are named
  and each tree's fit is recorded, not assumed; in-phase sampling without gc plus maxRSS, with a 100 MiB transient
  control that must show or M2 reports no figure; baseline 982.0 MiB, margin about 42 MiB; the gate is defined at the
  walk's end on 500,000 x 3 and at the manifest phase peak of the largest tree that completes (here and in the parent).
- W4 fixed (card owner's call): the cut is planned, not conditional: prows and vrows at step 1, pendingDem at step 5,
  manifest and objects after the seal; the plan says plainly the peak will still be over the gate and names streaming
  the manifest build as a prerequisite of d's switch-on (section 8, "Not in this slice", parent order of work d).
- W5 fixed: C2's index control plants the entry under the POOL name, so the index.get mutant can go red.
- W6 fixed: C16 uses a `deps.maxPoolPerManifest` seam at small N; the guard is stated unreachable behind today's budget.
- W7 fixed (card owner's call): weekly runs' stat cache writes are d's ("Not in this slice"; parent order of work d).
- W8 fixed (card owner's call): premise 2 rewritten with the measured listing and the wrong-period case; d's switch-on
  depends on it; "card to file" line in "Not in this slice" (not filed here).
- W9 fixed: "d after c3b" in the split section, the decided index, "Not in this slice" and the parent's order of work.
- W10 answered: the reviewer's own note says it is a placeholder folded into W3; nothing separate to apply.
- C1 fixed: weakest premises added for D10 (the split), the statsWritten false call (section 7, measured against
  predictFiles' five-field match, backuppoolpredict.js:40) and STOP-FOR-REVIEW (section 8).
- C2 fixed: the order premise is cited as poolmode-10544.md section 1's review 8 C3 note, in the split section and in
  the c3b sketch.
- C3 fixed: STATE_CODES is exported by c3a (section 4 table, order of work step 1).
- C4 fixed: D1's premise now says the hash covers String(ctx.epoch) and pk only, the same coverage as contentHash.
- N1 fixed: shortNamesOf at :177; parsePoolGrant's prefix at :663; STATE_CODES export (C3).
- N2 fixed: items and queued are already empty after the last poolFlush (:1398, :1401); only prows and vrows are a cut.
- N3 fixed: the owner sentence in section 4 says :1071 takes owner from the index, same member, and why poolOwner.
- N4 fixed with C4.
- N5 fixed: the migration counts 61 lines (35 + 26, about 56 assertions), retargets walk-success subjects to a
  fall-through end after the walk, and C17's allowed keys become ten.
- N6 fixed: C4's restart mutant removed with the reason (the re-sign is inside askSigned); the recorded-1800 control
  stays.
- N7 fixed: C11 names which arm each mutant reddens.
- N8 fixed: D9 and C2 say "minus poolNames, plus pool".
- N9 fixed: the tunnel text arm requires no status; a 401 with no code reads weekly as endOf does, with the reason.
- N10 fixed: C6 states the fake's rule (stale until it has seen /extend for every name of the batch).

Round 2 (sonnet): 1 B, 4 W, 0 C, 7 N
- B1 fixed (owner's call): section 8 now says the JSON string lives from stringify (:1698) to the post (:1724-1725) in
  one synchronous stretch, never across the worker's wait; M2 reads memory synchronously through a tests-only seam,
  `deps.memoryAt(point)`, at after-stringify, after-post, upload-before-ask (inside uploadManifest before its first
  await), after-batches and after-manifest-names, a no-op in production (undefined by default, each site guarded,
  nothing read or allocated); the control allocates and drops 100 MiB synchronously at after-stringify and must show
  in that reading. The 10 ms timer is removed. Order of work step 3 names the seam; weakest premise 1 is now the
  seams' coverage.
- W2 fixed (owner's call): M2 sets planGb (else the budget is 51.2 MiB, :970-971) and records the value; the walk's
  estimate (about 207 bytes a name plus about 175 a file) is told apart from the 286 bytes of manifest JSON; a
  just-fits tree (j) is found by bisecting the file count to within 1,000 files, the found count recorded, and its
  peak is the gate's part (ii); (a), (b) and (c) are reached-where measurements. The walk's stop is cited at :1536
  (the planGb test), not :1538.
- W3 fixed: Checks, Migration now says what each file's helpers need: the unit file's take gets a default pool bucket
  prefix, a fakeManifest spy for uploadManifest and a fake poolSendList, with the bucket-subject tests (:144-150, :217,
  :280, :305-311, :621-633, :1031) kept at bucket null and read; poolmode2's poolfake coordinator gains the manifest
  grant and /manifest-pool routes, its take runs the real uploadManifest, and statsOf's premise becomes end weekly at
  the no-bucket check.
- W4 fixed (owner's call): a take-level spy on uploadManifest's chunks and a storedOf(r) helper replace every
  pool.stored reader; primedFrom (13 calls; this line said 14 until round 3 N1) and relayK (25 calls) change through it, and every direct reader is listed
  by test and line. One correction to the finding: the poolmode reads at :1125-1128 are in C20 keys (:1092), not C36.
- W5 fixed: listEnd tests D6's rows top to bottom with the tunnel row above the transient row (section 6); C8's tunnel
  arm is built through askSigned so it carries retryLater, with a row-swap mutant.
- N6 fixed: C11 gains the roomLeft arm (relay remaining too small, budget, manifestAsks 0, beforeManifest never called).
- N7 fixed: C16 observes "no seal" through a stub worker script at deps.sealWorkerFile that writes a marker and then
  runs the real worker; the control leaves the marker.
- N8 fixed: section 1 step 9, a beforeManifest refusal ends through poolEnd('weekly') with the same sentence.
- N9 fixed: the forced pass abandons when `r.demoted` is not empty, a lone 403 demoted on an ok pass included
  (backuppoolextend.js:32-34).
- N10 fixed: the forced pass's ctx is written out with weeklyCost, as :1219 passes it.
- N11 fixed: D9 says uploaded and reused answer 0 on a pool run (counted only at :1319 and :1526) and that none of
  the five snapshot readers takes them; filling them is d's.
- N12 fixed: measured at ba024b3fe6 (db.rs:18064-18110, backup.rs:2073): the manifest is counted on `m:<period>` and
  its bytes on the period row with objects 0; D3 says so and weakest premise 1 is replaced.

Round 3 (opus): 0 B, 8 W, 0 C, 6 N
- W1 fixed: section 8's cut list now empties `files` at step 7 (the count kept as `fileCount`; `files` is a const,
  :1248; this line said :1247 until round 4 N7) and releases `stored` and `sealed` at step 10 after the key check (`stored` becomes a let, :1387); section 1
  steps 7 and 10 name them. The earlier "files stays" was backwards: nothing after the seal reads it.
- W2 fixed: the 100 MiB control reads before and after inside the one hook call and takes that delta; the string is
  made by JSON.stringify over an array (heapUsed must rise 100 MiB) and the Buffer judged alone (external must rise
  100 MiB); no comparison against a separate plain run.
- W3 fixed (owner's call): both shapes are bisected (j1, 1 name a file, up to 500,000; j3, 3 names a file, up to
  333,333); a failing probe is tooManyPieces or the :1124 refusal, any other end aborts; endpoints and the monotonic
  assumption are stated; the gate is the higher peak, heapUsed plus external, each also reported. The parent's gate
  line (ii) now reads "at the just-fits tree of each shape", and its unmeasurable "even at 500,000 x 1" is gone, here
  and in the parent.
- W4 fixed: sendPoolList takes `fig` = { lastRem, lastAt, bucketPrefix } and answers lastRem and lastAt back; the
  forced pass's answer is read as :1223-1231 reads the walk pass's (another bucket ends moved bucket, a partial figure
  ends budget, a full one replaces the figure); C6 gains arms (d), (e) and (f).
- W5 fixed: the frozen-views test (:810-815) and the lock-ceiling `rl` run (:1135-1140) get `{ prefix: PFX }` and
  assert complete; the direct-call C1 test (:265-281) gains fakeManifest and the fake poolSendList. One correction:
  its end assertion is :279 and its read counts :281 at 236b4ab93a (the finding and the old list said :280), so :280
  is no longer in the bucket-subject list.
- W6 fixed (owner's call): `weekly` stays the end; the no-bucket check carries NO_BUCKET_WHY in pool.because, and
  every premise reading that end (statsOf, the unit bucket-null readers, C16) asserts the sentence too.
- W7 DROPPED: step 8's roomLeft check is removed (the final decision, after measuring; the finding's arm cannot be
  built on correct code). History: the first fold did not apply it as framed and kept the check. Owner's call then:
  keep step 8's roomLeft because it includes the manifest's bytes, and pin an arm where step 5 passes and step 8
  fails, with a mutant removing step 8's check going red. Measured against roomLeft (backuppoolextend.js:102-109):
  a field fails when `R - (charge - A) < weeklyCost + max(0, worstCase - charge)`, which for charge <= worstCase is
  `R + A < weeklyCost + worstCase`, independent of the charge. Step 8's first check puts charge plus the four grants'
  bytes within worstCase.bytes; storeBatch keeps the objects charge within worstCase.objects (backuppoolwalk.js
  :17-18, :149); and between step 5 and step 8 nothing changes lastRem, lastAt, worstCase or weeklyCost (a figure is
  adopted only at :1214, :1231 then the pass re-gate :1245 via :1172, and :1412 with roomDue, judged at step 5). So
  step 8's roomLeft, with or without the manifest's bytes added to the charge, cannot fail where step 5's passed, and
  the owner's arm cannot be built on correct code. Owner's decision on that measurement: step 8's roomLeft check is
  DROPPED (a check no test can turn red is dead weight); step 8 keeps only the worst-case check on the four grants'
  bytes; C11's roomLeft arm ends budget at step 5, and a mutant removing step 5's check goes red at the grant.
- W8 fixed: kosmos#12129 cited in "Not in this slice" and weakest premise 2, and added beside the memory gate in the
  parent's order of work d. (Later: #12129 closed 2027-01-02, the relay already filters part-recorded pool manifests, so
  d is not blocked by it; the three lines were edited to say so in c3a2.)
- N1 fixed: primedFrom is called 13 times (14 occurrences include its definition at :77); relayK 25 confirmed; the
  round 2 log line corrected.
- N2 fixed: the post's serialized message sits in the worker port queue outside the V8 heap across the wait; only
  maxRSS sees it (section 8).
- N3 fixed: D8 says c3a writes no compaction and no state file, and that table.demote journals a `d` line
  (backuppooltable.js:497).
- N4 fixed: C5 states the sequence, [record, null, null] on complete and [record, null] on every other end.
- N5 fixed: a second engine test asserts a complete run with a recording memoryAt records the five point names in
  order.
- N6 fixed: the tunnel row requires no `badAnswer`; C8 gains a badAnswer arm with the tunnel text (abandon) and its
  mutant.

Round 4 (sonnet): 0 B, 6 W, 0 C, 6 N
- W1 fixed (owner's call): the forced pass's answer is read in a numbered order, failing end, other bucket (moved),
  demoted (abandon), partial figure (budget), adopt the full figure; measured against the walk pass at
  backupsnapshot.js:1227-1231, whose failing-end test (:1227) does come before its other-bucket test (:1228); C6 gains
  arm (d') and the M-order mutant.
- W2 fixed (owner's call): sendPoolList honours `deps.poolExtendPass` as the walk's pass does (measured: :1218); arm
  (d) stubs an ok answer with another bucketPrefix (through the fake relay, askExtend's own otherBucket refusal,
  backupupload.js:786, would end it first); arm (e) puts the partial figure on the LAST /extend answer (on the first,
  batchFits at backuppoolextend.js:247 ends budget inside extendPass); mutants M-d, M-e, M-f named.
- W3 fixed: the timer-ceiling test (:741-742) gets `{ prefix: PFX }` and asserts complete; the file's other
  `bucket: null` runs were measured to end before the walk (:363 predict, :746 input, :773 deadline) and are kept.
- W4 fixed: poolmode2's `puts(b)` (:100) counts only `/pool/` keys and `manifestPuts(b)` is asserted apart; :116,
  :138 and :143 named; :326-329 measured to end at the re-gate before the manifest (holds either way); :588 and :909
  filter by one key already; route-sequence assertions read.
- W5 fixed (owner's call): the stringify input array is built before the `before` reading and kept alive; `gc()` just
  before `before` in the control arm only; M2 runs node with `--expose-gc`.
- W6 fixed (owner's call): ctx = { owner, epoch, floorMs } (poolOwner :1158, input.ctx.epoch :948, ctxManifestLock
  :1022) and list = { manifestKey, names } (m.key of the pool putManifest answer, poolList), with deps, table and run
  sourced too.
- N7 fixed: `const files` is :1248 (measured), in section 8 and the round 3 log.
- N8 fixed: section 1 step 5 says roomLeft is judged whenever roomDue is set, with nothing pending too (as
  :1390-1391).
- N9 fixed: the memoryAt-undefined test compares against the recording run, not today's noManifest; both memoryAt
  tests live in poolmode2, which runs the real uploadManifest.
- N10 fixed: the round 3 W7 line leads with DROPPED.
- N11 fixed: maxRSS is a high-water mark; section 8 and weakest premise 1 say a zero delta proves nothing.
- N12 fixed: the unexpected route throw is poolfake :144 (measured).

Round 5 (opus): 0 B, 5 W, 1 C, 6 N
- W1 fixed (owner's call, the reviewer's fix): measured at ba024b3fe6, kosmos-relay's retain_until_at is for chunks
  only and a manifest locks by manifest_retain_until (coordinator/src/backup.rs:495-497), its own period's date;
  poolfake's relayLockMs (:37-43) is the chunk rule. MANIFEST_ROUTE signs a new relayManifestLockMs (own period's end
  + 30 days + 15 minutes), a `manifestLockMs` option replaces it per coordinator, C3 moves to poolmode2 (it needs the
  real uploadManifest, :1275), and "one ms past" becomes "one second past" (iso() writes whole seconds).
- W2 fixed (owner's call: key from ctx plus a counter; manifestKey left out of the deep-equal comparison as askedAt is),
  with ONE measured departure: the counter is kept on the BUCKET object, not per coordinator. C20 (poolmode2 :102)
  runs r1 (:107), rU (:132) and r2 through three separate `relay(b)` coordinators on one write-once bucket, and a
  manifest's first-attempt 412 is refused (backupupload.js:395), so a per-coordinator counter, restarting at 1 for
  each, gives r1 and rU the same key and rU would end `weekly`. A counter on the shared bucket cannot collide. The
  owner may still prefer another form (a random segment); nothing else rests on the choice, since M2b leaves
  manifestKey out either way. M2b's recipe is stated too (one bucket, keepOf(b) between the runs, fresh coordinator
  and table), because without it the second run's pool PUTs 412 and rotate, whatever the manifest key.
- W3 fixed (owner's call): sendPoolList no longer answers lastRem or lastAt (nothing in snapshotInner reads them after
  it returns); it keeps the adopted figure for its later batches; arm (f) is now two batches each stale once, the
  second pass's roomLeft failing only on the figure the first adopted, with M-f keeping `fig` unchanged.
- W4 fixed: C11 gains the beforeManifest arm (false ends `weekly`, the :1607 sentence in pool.because, manifestAsks 0;
  a mutant ending through `fail` ends `failed`, red).
- W5 fixed (owner's call): c3a is three PRs, c3a1 (module changes, backuppoollist.js, C4, C6, C7, C8, C15,
  sendPoolList's temporary excuse), c3a2 (the phase, poolfake's routes, the migration, the other checks) and c3a3 (the
  memoryAt seams and M2, measurement only); a "PRs" section near the top, each check tagged, the order of work by PR.
  Two checks were split so that c3a1's stay self-contained: C6 keeps its sendPoolList arms and C6b (c3a2) takes the
  run's view (N6); C8 keeps the listEnd rows through sendPoolList and C8b (c3a2) takes fallThrough, the fixed sentence,
  pending cleared and no table writes, which only takeSnapshot can show. c3a1's unit tests answer /manifest-pool with
  a test-local fake, since poolfake's manifest routes are c3a2's. The memoryAt tests are named M2a and M2b (c3a3; M2c was added in its code round 1).
- C1 fixed: weakest premises added for the forced pass's read order (section 6), sendPoolList in its own module with
  `fig` passed in (section 5) and setPending's slice copy (section 5, with its callers measured at 236b4ab93a).
- N1 fixed: M-d is red on (d) because the list ends `abandon` with 900 demotions (the stub sends no /extend, so the
  resent batch is stale again), not because it completes.
- N2 fixed: section 1 step 7 and section 8 say uploadManifest and sealOffThread change only by c3a3's memoryAt site and
  opt; the order of work names backupsnapshot.js, backupupload.js and backuppoollist.js for the seams.
- N3 fixed: sendPoolList's deps list names memoryAt (from c3a3).
- N4 fixed: `const table = pin.table` is :1176 and poolFlush passes pin.table at :1399; the other-bucket test is
  :1223 (it ends at :1228); poolOwner, ctxManifestLock, run and the figures are locals of snapshotInner (:947).
- N5 fixed: `fakeManifest().fn` in both places (fakeManifest() answers `{ fn, calls }`).
- N6 fixed with W5: C6 is a sendPoolList unit test in c3a1; "the run completes, pool.charge.objects rose by 900" is C6b
  in c3a2.

Round 6 (sonnet): 0 B, 6 W, 1 C, 2 N
- W1 fixed (owner's call, the reviewer's fix): C8 drops both table-write clauses (sendPoolList never calls setStat or
  setManifestNames; they are section 7's, in the caller), and its control is now "the clean list answers
  `{ ok: true, complete: true }`"; C8b keeps the table writes.
- W2 fixed (owner's call): measured, `calleeEnd` and `POOL_PASS_ENDS` are defined at backupsnapshot.js:156 and :158 and
  exported by neither module (backupsnapshot's exports :1736-1740). c3a1 MOVES both into backuppoolextend.js, which
  exports them; backupsnapshot.js (which already requires backuppoolextend, :61) imports them, an import change only,
  and POOL_WALK_ENDS (:157) stays where it is. c3a1's file list names backuppoolextend.js and backupsnapshot.js; no
  copy.
- W3 fixed (owner's call): measured, POOL_TABLE_METHODS (:187) lists eight names and the phase calls four more. c3a2
  adds setPending, setManifestNames, setStat and dropStat (section 7); the migration updates C1 refusals' METHODS
  (poolmode :133) and the frozen-views test's `shared` wrapper (:807-808).
- W4 fixed (owner's call): C14 (d) gets a fresh primedFrom table per arm; the migration gains the rule for every test
  handing one table to more than one run, with the tests found by grep listed (13 in the unit file, 2 in poolmode2).
  One addition to the finding, measured: the unit file's `prime` helper (:99-104) runs takeSnapshot over the table it
  primes, so its 15 callers are reuses a by-name grep cannot see; they are listed, and prime's own run moves to a
  fresh table.
- W5 fixed (owner's call): fakeManifest calls `deps.onManifestAsk()` once per call (measured: the real uploadManifest
  calls it at backupupload.js:1253 before each grant request); every c3a2 check names its file (C1, C10, C11, C14, C16
  and C9's two key arms in the unit file; C2, C3, C5, C6b, C8b, C9's other rows, C12, C13 in poolmode2). C1 needs
  poolContentHash and contentHash exported for its unit check, as poolAnswer is; c3a2's backupsnapshot.js line says so.
- W6 fixed (owner's call): C3 asserts `pool.because` matches /past the earliest chunk it names/ (measured, the
  after-grant sentence at backupupload.js:1275); section 4's outcome row is not widened.
- C fixed: weakest premises added for the three-PR split (that c3a1's unit fakes do not make c3a2 reopen sendPoolList)
  and for the bucket-held manifest counter (that no two runs needing distinct keys use different bucket objects over
  one store).
- N8 fixed: measured, poolfake's PUT handler refuses a missing content-md5 with 400 BadDigest (:68) and SIGNED (:30) is
  the chunk list; c3a2 checks x-amz-checksum-sha256 when present and signs a new MANIFEST_SIGNED on MANIFEST_ROUTE,
  stated outright.
- N9 fixed: measured, uploadManifest refuses a grant key outside its chunks' owner (backupupload.js:1274), so C9's
  another-member arm runs with the stand-in uploader answering that key; keyProblem (:279-285) checks org and period
  only, so the owner clause (:1639) is what catches it, and the named mutant gives the key check `ownerOf(m.key)` in
  place of `poolOwner`.

Round 7 (opus): 0 B, 2 W, 1 C, 3 N
- W1 fixed (owner's call, the reviewer's fix): measured, sendPoolList takes no `state` (section 5) and the walk reads
  callees through calleeEnd and poolStopFields (backupsnapshot.js:1227, :1413, :219-225), where POOL_PASS_ENDS lacks
  `abandon`. c3a1 defines and exports `POOL_LIST_ENDS` (weekly, access, moved, poolOff, budget, member, abandon)
  beside calleeEnd in backuppoolextend.js; c3a2's caller joins `demoted` from every answer, then reads the end with
  `calleeEnd(r, POOL_LIST_ENDS)` and `poolStopFields(r, e)` (section 6, "The caller's read"); the forced pass's
  "join before any branch" now says the names go into the answer and the caller joins them. C8b gains the moved
  (`pool.moved === 'bucket'`, via extendBucket2), access (via extendRefuseSeq) and budget arms through takeSnapshot
  with the mutant dropping `moved` from the set; C6b's abandon arm gains a dropped-join mutant. No c3a1 test names
  POOL_LIST_ENDS, so the orphan search (engine.reachable.test.js:711) needs no excuse.
- W2 fixed (owner's call): measured, poolfake's refusals are one fixed object per route (:92) and checkOne needs the
  sealed bytes' SHA-256 (backupupload.js:305). c3a2 adds `manifestBucket` and `manifestEpoch` (MANIFEST_ROUTE only;
  C9's otherBucket and otherEpoch rows) and `staleOnce` (MANIFEST_POOL_ROUTE; C6b and C8b's forced-pass arms), in
  step 4, the c3a2 file line and the migration's poolfake paragraph; C9 names which option builds each row. macRequest
  is not wrapped.
- C fixed: weakest premises added for the calleeEnd and POOL_PASS_ENDS move (that no later slice needs a different
  end set for the forced pass than for the walk pass) and for the four new POOL_TABLE_METHODS (that every table a
  later slice hands in, d's table load, has all twelve, or every run ends `input`).
- N4 fixed: measured at ba024b3fe6, the pool-lists 429 comes after backup_grant_manifest committed the manifest count
  and bytes (backup.rs:2094-2108), while the byte refusal rolls back (db.rs:18098-18099); D3's premise now says the
  per-ask charge over-states on the one and matches on the other, never under-states.
- N5 fixed: C4 pre-checks (poolmode :184, the take at :207 inside the cases loop) joins the table-reuse list as kept,
  every case ending `precheck`.
- N6 fixed (owner's call): `take` keeps a WeakMap from each answer to its spy record, and storedOf(r) reads through it.

Round 8 (sonnet): 1 B, 1 W, 1 C, 2 N
- B1 fixed (owner's call, the reviewer's fix): measured, poolmode2's `take` passes `bucket: null` (:71),
  backupsnapshot.js:1013 sets bucketPrefix from `pin.bucket` alone, and storeBatch settles a name PROVED past the
  floor with no request (backuppoolwalk.js:375, :176), so an all-PROVED run ended `weekly` at step 4. Every such run
  passes `pool.bucket: { prefix: `${new URL(b.base).host}/bucket/` }` (the :819 shape): C3, its control, C13's C3 arm,
  C6b's three runs, C8b's three forced-pass arms, and the migrated C14 walk demotion (:352), C14 (d)'s `run` (:374)
  and C31's r0 (:764); the forced-pass arms and C6b run on `relayK(b, r1, ...)`. The search of every primedFrom call
  also found C12's second identical run, which gets the same bucket. The Migration line "learned ... as today" now says when.
- W1 fixed (owner's call): the second-stale bullet adds every name of the batch to the answer's `demoted`, including a
  name whose demote call failed; section 9 names the one route; C6 (b) asserts `demoted` is exactly those 900, with a
  failed-demote arm and two mutants.
- C fixed: the caller's read gains its weakest premise (that POOL_LIST_ENDS names every end sendPoolList can answer).
- N1 fixed: measured at ba024b3fe6 (backup.rs:2049-2063), the FIRST pool-lists check runs before anything is spent
  with the same message, so the Mac over-states there too; and on `replayed` the Mac may under-state by one ask's
  size (one onManifestAsk count, two deliveries). D3's premise says both.
- N2 fixed: read order step 1 says the callee's end, moved, code and because are copied into sendPoolList's answer;
  C6 gains arm (d'') with a stub answering `end: 'moved', moved: 'bucket'`, and a mutant not copying `moved`.

Round 9 (opus): 1 B, 5 W, 1 C, 2 N
- Structural rule (owner's call): rounds 8 and 9 both found runs that never reach the phase their check is about, so
  "Reaching the phase" (top of "Checks to write") now requires every arm testing the manifest or list phase, and every
  migrated run expected to reach it, to assert first that it got there (manifestAsks >= 1, MANIFEST_POOL_ROUTE asked,
  the fake poolSendList or the test's macRequest called); a pre-phase end is asserted by its end AND its sentence
  (three new fixed sentences: TOO_MANY_POOL_WHY, MANIFEST_BYTES_WHY, STALE_CHARGE_WHY); every priming run asserts
  `complete` and its stored-name count; a `pool` input is always the whole form. Each check cites it.
- B1 fixed (owner's call, the reviewer's fix): measured, the default gate's 100 objects (poolmode2 :38-40, :72) ends
  the forced pass `budget` at `0 + 900 > 100`, storeBatch refuses a charge past the worst case
  (backuppoolwalk.js:148-153), and poolfake's default 990 objects (:25) fails the walk's roomLeft. C6b's `r1` now runs
  on GO with 2,000 objects and `relay(b, { remaining: 100000 objects })` (the :697 shape) and asserts complete and
  1,800 names; its later runs and C8b's forced-pass arms run on GO with 1,000 objects and `extendRemaining` 100000;
  C8b's budget arm is 899 with a 900 control. The arithmetic for every roomLeft and charge test is written beside them.
- W1 fixed (the reviewer's fix): C6's coordinator gets the 1,800 rows, the bucket an object per name, `fig` the
  `host/bucket/` prefix, and `run` and `fig` their numbers; premises before and after. Line corrections: the fake's
  /extend unknown is poolfake :136 (the finding said :120) and the RETENTION 404 is :58 (it said :54-56).
- W2 fixed (owner's call): C31's `r0` keeps the bucket as harmless, with the reason corrected (it grants N2 and learns
  the bucket), and gains an end `complete` assertion. All 13 primedFrom sites were rechecked against the tree, table
  and relay each run gets: :764 was the only misread, and the finding is recorded in the Migration list.
- W3 fixed (owner's call): the whole pool form (C10's `withX` shape, :289) is spelled out at every site (C3, C6b, C8b,
  C12, the Migration list and the rule); C12's second run asserts `complete`.
- W4 fixed (owner's call): both C29 controls (poolmode2 :612-614, :617-625) are listed in the Migration and retargeted
  to end `budget` with MANIFEST_BYTES_WHY and manifestAsks 0, keeping "the walk passed"; `bytes: 0` stays for the null
  arm's equality.
- W5 fixed (owner's call, the exact fix): askSigned's success answer carries `replayed: true` after a replayed first
  attempt, uploadManifest calls `deps.onManifestReplay()` on it (or on a refusal with `reached`), and the pool phase
  charges `size` again; c3a1 carries the backupupload.js changes with CR (unit arms and mutants), C11 gains the
  replay arm. Every askSigned caller was read (none spreads or compares a success answer). D3's weakest premise is
  restated as the reserve not doubled, with its bound and reason.
- C fixed: the second-stale call gains its weakest premise (d reads pool.demoted only as re-price and drop sealed);
  section 9 now says pool.demoted counts names demoted or called stale twice.
- N1 fixed: both demote failures are named (false, and a rejection from appendLine, backuppooltable.js:494-501);
  sendPoolList catches a rejection as storeBatch's `journal` does. Line correction: that wrapper is
  backuppoolwalk.js:132 (the finding said :365). C6 (b) gains a rejecting-demote arm.
- N2 fixed: arm (d'') stubs a move with code null, as the real extendPass answers one (backuppoolextend.js:128-129);
  the code copy is tested on a new access-shaped stub, arm (d'''), with its own mutant.

Round 10 (sonnet): 1 B, 4 W, 1 C, 1 N
- B1 fixed (owner's call, the reviewer's fix): measured, C6 (f) on worstCase.objects 1000 ended batch 2 at the charge
  test (`900 + 900 > 1000`) before roomLeft, so M-f stayed green. (f) now runs on worstCase.objects 2000 with
  `extendRemaining` 500 objects; the arithmetic for both batches, and for M-f, is written beside the arm. The forced
  pass's roomLeft stop gets its own fixed sentence, STALE_ROOM_WHY, which (f) asserts and the rule lists.
- W1 fixed (the reviewer's fix, c3a1): askSigned's parse-refused out carries `reached: true` when the first attempt
  was refused `replayed`, so a replay whose retry the parser refuses is charged twice. Its two readers already key on
  `grantSpent`, so nothing else changes. CR gains the parse-refused arm and a mutant.
- W2 fixed (owner's call): the C15 memory child (poolmode2 :507, a direct takeSnapshot call) and C10's `rc` control
  (:284, grantBucket on GRANT_ROUTE only) are in the Migration list with their fixes (a bucket and stub
  uploadManifest and poolSendList; `manifestBucket: 'bucket2'`). Both files were then swept for direct takeSnapshot
  calls, single-route bucket options and custom storeBatch or macRequest. No other run changed class; the sweep is
  recorded in the Migration list.
- W3 fixed (the reviewer's fix): C5's refused-PUT control asserts `manifestAsks >= 1` and the manifest PUT seen by the
  fake bucket, since it never reaches MANIFEST_POOL_ROUTE.
- W4 fixed (owner's call: double the reserve, not the reviewer's record-and-defer option): D3's check reserves
  `2 * (MAX_REGRANTS + 1) * size` (8 x size), so replays can never push the relay's charge past what the gate reserved,
  and the weekly fallback's room holds on every end. D3's reason and weakest premise are rewritten; C11's edge (8 x
  sealed size, with a single-reserve mutant), its replay arm at that edge, C6b's r1 arithmetic and C29's controls
  (`0 + 8 x size > 0`, the retarget unchanged) move with it. Slice d's gate must reserve 8 manifest bounds in the
  POOL run's worst case where the parent (poolup-10544.md :288) says 4; that is added to "Not in this slice" for d,
  and the parent is not edited here. The round 3 W7 log entry's "four grants' bytes" is left as the record of
  that round.
- C fixed: C13 asserts `pool.end === 'complete'` before withRun is read; C14 asserts end `input` and its sentence
  (backupsnapshot.js:206).
- N1 fixed: C6 (e) gets its second /extend figure from the test's own macRequest rewriting the coordinator's answer,
  since poolfake's `extendRemaining` is one value (:141).

Round 11 (opus): 1 B, 1 W, 1 C, 5 N
- B1 fixed (owner's call, structural): measured at 236b4ab93a, the pass re-gate always runs (backupsnapshot.js:1245)
  and replaces the run's limits (:1171), and both files' `take` default it to the file's own figure (poolmode2 :72
  ECHO, 100 objects; the unit file :89, 2 ** 40 bytes), so C6b's r1 and later runs, C8b's forced-pass arms and budget
  control, and C11's arms judged the default, not their gate. Fixed for the class: one `budget(wc, weeklyCost,
  remaining)` helper per test file answers gate AND re-gate from one pair, and the "Reaching the phase" rule now
  requires it for every run that sets a worst case or a weekly cost (exceptions named: a re-gate that is the
  subject, and a run ending before the pass re-gate). Every affected run is rewritten on it, with the pass re-gate's
  roomLeft written into its arithmetic. No c3a1 check needs it (sendPoolList calls no gate).
- B1 sweep (owner's call): every default hook of both `take`s (poolRegate, gate remaining and the fake's figures,
  macRequest, storeBatch, extendPass, uploadManifest, poolSendList, beforeManifest, maxPoolPerManifest) was read
  against every run setting a figure and every new check; recorded in Migration. Three more runs took a default
  figure: poolmode2 :141 and the unit file :1025 (migrated runs, rewritten on `budget`), and C10's refusing re-gate
  (it would have ended at the pass re-gate; now refuses only the step 5 call). Nothing else found.
- W1 fixed (the reviewer's restatement): the weekly fallback's own replays are today's exposure, charged twice by
  the relay whatever the Mac records, the same for any weekly run and unchanged by the pool; "EVERY end" is about the
  pool's spend. Added as D3's third premise; "does weeklyCost reserve 8?" is on d's list in "Not in this slice".
- C fixed: "Where the parent and the code disagree" gains the fourth bullet (D3's 8 against the parent's 4 at
  poolup-10544.md:288), and the parent's order of work d gains a one-line pointer to it.
- N1 fixed (owner's call: added, not dropped): C11 gains a four-ask replayed arm (`fakeManifest({ asks: 4, replayed:
  true })`) at the edge and one byte under it, where the single-reserve mutant ends over worstCase.bytes; the one-ask
  edge assertion is kept as the invariant's statement.
- N2 fixed: uploadChunks (backupupload.js:508) and uploadManifest (:1262) spread the parse-refused out; named, with
  why it is harmless (refusalFields and handoversend read named fields).
- N3 fixed: C14 says c2c C1's arm gains the because assertion.
- N4 fixed: the manifest counter's undercount under replays is recorded for d beside MANIFEST_RESERVE
  (backuprun.js:325), in D3's third premise and "Not in this slice".
- N5 fixed: C5's refused-PUT control uses a 4xx `refused` answer (DENIED), since uploadManifest retries a 5xx, 409,
  429 and 400 RequestTimeout (:1303-1304).
- N6 fixed: C6's fake stale rule takes a set of stale batches, batches 1 and 2 in arm (f).

Round 12 (sonnet, full trace): 1 B, 1 W, 0 C, 2 N
- B fixed: C6 arm (b) no longer runs on the fake's stale-until-extended rule (under it the forced pass extended batch 2,
  the resend was recorded and no second stale happened); its macRequest answers batch 2 stale on every call, premise
  /manifest-pool saw batch 2 twice and two /extend calls. Arm (a) and C6b's abandon arm answer one name unknown through
  the coordinator's `gone` set (poolfake :87, :136; poolfake has one, so it is used rather than leaving the name out of
  rows), premise exactly one unknown.
- W fixed: C9's outlastsChunks-after-a-boundary row gets its route: manifestLockMs one second past the lowest lock, a
  deps.uploadManifest wrapper moving deps.now a week after the real call resolves, manifestAsks 1, end newPeriod,
  pool.newPeriod; control without the move ends weekly.
- N1 fixed: C16's null-prefix arm passes `bucket: null` explicitly.
- N2 fixed: D3's second premise says a second `replayed` falls to the ordinary refusal with `reached: true`
  (backupupload.js:1053-1058) and the "replayed twice" return (:1059) is unreachable; the two-delivery bound holds.

Round 13 (opus, migration trace): 0 B, 1 W, 0 C, 3 N
- W fixed: C20 end to end's run 1 (poolmode2 :108-112) is priming (primedFrom :128, :153; relayK :139, :156) and
  asserted the walk's success (ok false, fallThrough true), so two Migration rules gave opposite answers. It moves to
  `complete` (ok true, manifestAsks >= 1 then complete, fallThrough false, the names count kept); the retarget rule
  now says it does not apply to priming runs; the C20 (:102) and C3 (:165, the finding said :162) titles are renamed.
  Swept every other priming run in both pool files: none asserts ok or fallThrough, so run 1 is the only one.
- N1 fixed: the key check's owner note no longer says the index owner is always poolOwner; the unit file's index is
  under o1/acct1 with the context o1/m1 (C1 rc :178, C28 :690-695), and poolOwner is what lets them complete.
- N2 fixed: C6 arm (a) and C6b's abandon arm assert /manifest-pool seen exactly twice (no resend: read order step 3
  abandons first); the shared "at least three" would red correct code.
- N3 fixed: the direct-call sweep names backuprun.test.js poolTaker (C33, :698-717) as read and unaffected: its arms
  end before the phase, `cal` moves to weekly unasserted, nothing reds, the 61 count holds.

Round 14 (sonnet, whole plan): 0 B, 1 W, 0 C, 3 N
- W fixed (owner's call): a replayed /extend of the forced stale pass can cost the relay twice its names
  (backup.rs:1725-1800 at ba024b3fe6, once-only nonce, `known.len()` charged per delivery) where the Mac charged once.
  extendPass now reports `replayed` (the names of every /extend whose success carried askSigned's `replayed` or whose
  refusal carried `reached`), and sendPoolList adds them to `run.charge.objects` after the pass, before the read order;
  the pre-pass charge and roomLeft tests are unchanged, so C6, C6b and C8b's arithmetic is as before with no replay.
  C6 gains arms (g) (both /extends replayed: charge 1800 = 2 x batch, control 900, mutants charging once) and (g')
  (a replay whose retry answered 503: charge 1000, control 500). The walk's merged extends and grants have the same
  exposure, unchanged by c3a: D3's fourth premise, an entry on d's list ("the pool worst case reserves for replayed
  extend and grant objects"), a bullet in "Where the parent and the code disagree" (2e's one object a name), and a
  pointer in the parent's order of work d. Section 3's "EVERY end" sentence now says "the pool's manifest bytes", and
  "Objects are unaffected" names the manifest's objects only.
- N1 fixed: C20 run 1's names count is read in `storedOf(r1)`, not `r1.pool.stored`.
- N2 fixed: C29's title (poolmode2 :596) is renamed with C20's and C3's ("passes the walk to the manifest charge").
- N3 fixed: c3a1's Sections line names section 3's replay changes (askSigned, uploadManifest's onManifestReplay call)
  and section 6's extendPass `replayed`.

Round 15 (opus): 0 B, 3 W, 1 C, 4 N
- W1 fixed: the relay's pool grant charges objects AND bytes per delivery (backup.rs:1538-1545 at ba024b3fe6), so a replayed walk grant can cost twice its bytes; D3's fourth premise, d's list, the disagree bullet and the parent line now say "replayed extend objects, and replayed grant objects and bytes", and D3's bound reads "(given the walk's charge, fourth premise below)".
- W2 fixed: c3a2's doc comment item (PRs and section 1) qualifies :880's "worstCase bounds everything": a replayed forced /extend is charged again after the pass, so pool.charge.objects may pass worstCase.objects by at most one batch.
- W3 fixed: C6 arm (g2), batches 1 and 2 stale and every first /extend replayed, worstCase 3000, remaining 1500: batch 2's roomLeft 1500 >= 1210 passes only with lastAt 1800; the mutant (lastAt 900) gives 600 < 1210, budget, red. Figures redone and confirmed; the run's final charge 3600 added.
- C fixed: arm (g') asserts /manifest-pool for batch 2, exactly two /extend deliveries at the test's macRequest and zero /extend calls at the coordinator; its control asserts one delivery.
- N1 fixed: sendPoolList's `asked` is defined as backupsnapshot.js:1220 does (clamped to batch.length), and the second charge is guarded on `xr && Array.isArray(xr.replayed)`.
- N2 fixed: Order of work steps 1 and 2 name extendPass's `replayed` and sendPoolList's second charge.
- N3 fixed: arm (g)'s replayed refusal is 401, the relay's (auth.rs verify_mac_request_once, :161), as backuppoolextend-10544.test.js:159.
- N4 fixed: section 6's rejected alternative says why D3's argument is only partly met and names it D7's weakest premise (at most one batch in all, only on an end after one, the fallback's room resting on d).

Round 16 (sonnet): 0 B, 1 W, 0 C, 2 N
- W fixed (owner's call): C6's "after" premise is the main arm's only ((g) and (c)'s 900 control share it), stated once at C6's head; it now reads /manifest-pool exactly three (the resend answers complete, so no fourth) and two /extend; (c) states /manifest-pool exactly twice and zero /extend; (d) to (d''') /manifest-pool exactly twice, zero /extend at the coordinator, the stub called once; (e) /manifest-pool exactly twice and two /extend.
- N1 fixed: D7's weakest premise and section 6's charge paragraph say the excess past the worst case is at most one batch in all and a later batch's pass ends `budget` before any /extend (roomLeft first, then the charge test); the round 15 N4 log line and (g2)'s "by one batch" (it is 600) say the same.
- N2 fixed: Order of work step 1 names POOL_LIST_ENDS, defined and exported beside calleeEnd and POOL_PASS_ENDS.
- Per-arm counts sweep (owner's call), each derived from extendPass (backuppoolextend.js:177-259: an `unknown` name is demoted and the pass goes on, :209; a refused answer ends it, :187), the read order and poolfake (:91 logs before answering, :136-141). C6: main and (g) /manifest-pool 3, coordinator /extend 2 ((g) 4 deliveries); (a) 2 and 2 (was "at least one"); (b) and its demote sub-arms 3 in all (batch 2 twice) and 2; (c) 2 and 0, control 3 and 2; (d), (d'), (d''), (d''') 2, stub once, 0; (e) 2 and 2; (f) 3 and 2 (none for batch 2); (g') 2, 2 deliveries, 0 at the coordinator, control 2, 1 delivery, 0; (g2) 4, 8 deliveries, 4. C6b: stale run 3 and 2, no-stale run 2 and 0, abandon arm 2 and 2 (was "at least one"). C8b: the four list-outcome arms MANIFEST_POOL_ROUTE exactly once and no EXTEND_ROUTE after it, the clean control once per batch and none after the first; moved and access 2 and 1 (was "at least one"); budget 2 and 0, its 900 control 3 and 2.
- Round 17 (opus): 0 B, 0 W, 0 C, 3 N. CONVERGED. N1: Reaching the phase asks for each arm's exact /extend and /manifest-pool counts. N2: D7's premise names every end at or after the overshooting pass. N3: C8b's list-outcome arms and control named C2's tree on a fresh table (n = 3, one batch).

### M2, measured (c3a3, 2027-01-02 05:36 to 05:52 UTC)

This Mac, at abc03d4efd (c3a1 and c3a2 below it, the five memoryAt seams in), node v26.8.1 (read with `node --version` after the runs, not recorded by them) --expose-gc, one run each;
every search, second, control and raised run in the heavy queue (five turns, the record's Commands); the 20,000-file
undici diagnosis (the fetch stand-in and heap-snapshot runs, 23:38:20 to 23:38:57 CST, between the j1 and j3 turns)
ran outside it; harness in the session scratch folder, the 500,000-file tree deleted after. Real
takeSnapshot, an all-free walk over a table primed in memory, poolfake's coordinator with its call log emptied after
every call, a local bucket that discards the PUT, the real fetch. ctx ids 32/32/1/25 bytes (org, member, epoch,
snapshot), keyLen 137, planGb 2000, budget PLAN_MANIFEST_JSON_BUDGET. The tree: 60-byte files, paths of 17 bytes
(`d123/f0123456.txt`), j3 by c2c's M1 thirds chunker.
- Control (section 8): valid at j1's just-fits tree: the stringify string +108.7 MiB heapUsed, the Buffer +100.0 MiB
  external.
- Search: section 8's endpoints first (the upper bound, then N = 1), then the first two probes inside the interval
  seeded from the charges rather than at the midpoint (bisection would have gone on had they missed),
  4 probes a shape, the largest pass and the smallest fail 1,000 files apart, no pass above a fail (the monotonic
  assumption held over every probe; it is not proved). j1 just-fits 315,000 files (JSON 126,000,227 bytes, 33.4 MiB under the budget); 316,000 ends at the PRE-WALK
  EXPECTATION, not the JSON budget (the expectation charges 511 bytes a file here, the 17-byte path twice among them,
  from the expectation's formula, not read from a run; so this stop depends on path length), and builds
  no JSON. j3 just-fits 169,000 files, 507,000 names (JSON 160,212,227 bytes, 0.8 MiB under the budget); 170,000 ends
  tooManyPieces in the walk, and builds no JSON; the thirds chunker makes the expectation under-count j3's names
  (from the expectation's source, plannedChunks, not read from a run), and the walk fires first. So both trees are just-fits for THIS tree shape. Upper bounds
  500,000 and 333,333 end at the expectation; N = 1 completes.
- Part (ii), second runs (every file predicted), heapUsed + external at the seams, peak at upload-before-ask: j1
  557.9 + 248.3 = 806.2 MiB (+186.0 over walk-end 620.2); j3 586.1 + 316.3 = **902.4 MiB** (+370.1 over walk-end
  532.3). 902.4 MiB is the peak AT THE SEAMS, and part (ii) under 1 GiB is NOT established (code round 4 W1,
  the c3a3 decisions notes, in the PR; code round 6 N3): no seam reads memory while the manifest PUT is in flight.
  - Measured at 100 MiB, not at the gate trees and not M2 (the c3a3 record's Fold 5, in the PR, 2027-01-02 07:27 UTC, node v26.8.1,
    `node --expose-gc inflight.js`, five runs; the round 5 reviewer's own check agreed in seven): the real fetch, a
    local server, a 100 MiB Buffer body. External 2.2 MiB before, 102.2 with the caller's buffer, and DURING the PUT,
    at the server's first `data` event, 404.2, the same straight after a gc there: the caller's buffer plus THREE more
    copies live in flight. AFTER the PUT (the response read, gc, the caller's buffer still held) 304.2, two more
    copies; three turns after the buffer is dropped, 4.2. The round 4 figure "304.2 during the PUT" was the after-PUT
    figure (code round 5 W1).
  - ESTIMATED for j3, not a reading: the PUT window holds five sealed sizes of external (the caller's `sealedP`,
    uploadManifest's copy, undici's three), 5 x 156.0 + 4.3 = 784.3 MiB, beside heapUsed between 312.6 and 586.1:
    1,096.9 to 1,370.4 MiB, entirely over 1,024 (the round 4 estimate, 940.9 to 1,214.4 on four sealed sizes, was one
    copy low).
  Slice d measures that window before it relies on part (ii) (section 8). The seam peak is lower than section 8
  expected, because a pool run at the real
  budget and for this tree shape stops at 315,000 files (the pre-walk expectation) or 169,000 (the walk), so less walk
  state sits under the manifest (reasoned from the walk-end figures). M2 did not re-measure part (i)'s figure; it
  stands at c2c's (500,000 x 3: 1,601.8 MiB, 1,085.2 at the gate, both over 1 GiB, on an earlier tree), so the gate
  still fails on (i). M2's own raised (c) walk-end at 500,000 x 3 is 1,344.0 MiB, a first run with no predictions, not
  the same figure.
- maxRSS (section 8's rule): a positive delta is evidence of a peak between seams; a delta of 0 shows nothing. First runs: +1,366.8 (j1), +2,197.6 MiB (j3). Second runs, the gate arm: 0 (j1, blind: the first
  run in the same process set the mark) and +471.1 (j3); in that j3 run every seam's own rss reading is at most 2,945.5 MiB against the phase's maxRSS of
  3,984.9, so its peak fell between seams. The cause is reasoned, not measured (no instrument in the
  worker): the seal worker's own heap and the allocator.
- Found, for slice d: after putManifest returns, external stays at two sealed sizes through the list and the table
  writes, after gc (at the gate trees, the external figure only). What holds them was settled at 20,000 files, not at
  the gate trees (code round 3 W3; the c3a3 record's Fold 3, in the PR, 2027-01-02 06:47 UTC). Measured: a heap snapshot inside the
  after-putManifest reading, after `sealedP = null`, finds exactly two sealed-size buffers; the retainer script
  printed one path for each, and both paths run through undici's fetchParams and its request (request.body.source,
  and the request body stream's queue). One path a buffer cannot show that it is the only one, and the reviewer's
  check on the same snapshot (code round 4 W3) found that with the fetchParams objects taken out of the graph the
  request.body.source buffer is still reachable, from the stack roots through a Readable's _read closure to a
  `request`; the queued copy is not. Both routes pass through undici's request object, so neither path shows the
  engine holding either buffer (reasoned for the second route: fetch's response Readable); WeakRefs show the caller's sealed
  buffer and uploadManifest's copy both collected by then; three event-loop turns after the run, external is back to
  4.2 MiB. Reasoned from node v26.8.1's undici source: both held buffers are undici's own copies (extractBody copies
  the body into `source`, and the stream enqueues a second copy). So step 10's release frees the caller's sealed
  buffer, and external does not fall because the real fetch keeps two sealed-size copies of its own until a later
  event-loop turn; in this harness no turn passes before the run ends (reasoned: the relay is in memory; no
  instrument counted turns), and in a real run the
  list's network requests may end the hold sooner (reasoned, not measured). With a fetch stand-in, the one sealed-size
  buffer still held is the `sealed` field of an object held by a handle scope (its retainer path; reasoned: that
  object is the seal worker's answer message, and it is held because the stand-in answers without I/O, so the phase
  runs on inside that message's dispatch), gone three turns later.
- Not in the figure, and each could move it: the manifest PUT in flight (no seam reads it; the caller's buffer,
  uploadManifest's copy and the real fetch's three copies can all be live then, reasoned from the c3a3 record's Fold 3 retainers
  and the stand-alone check above, which measured three in flight at 100 MiB), the seal worker's heap and the allocator (only maxRSS sees them), a table
  loaded from disk (the prime is a started table in memory), and trees with longer paths or other file sizes than
  these.
- Reached-where: (a) 500,000 x 1, (b) 333,333 x 3 and (c) 500,000 x 3 all end at the pre-walk expectation. Raised (past
  the real budget, not for the gate; first runs): (a) and (b) seal 201,326,708 and 318,767,220 bytes and end at
  uploadManifest's size check (peaks 1,008.3 and 1,276.3 MiB at after-post); (c) ends at section 2's pool-name guard
  after a walk-end of 1,344.0 MiB.
- Full record (commands, every reading, free memory before and after): the c3a3 PR.
