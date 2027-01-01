# kosmos#10544 poolup slice c2c: pool mode inside the snapshot (prediction, gate, extend pass, re-gate, walk)

Parent plan: `.claude/plans/poolup-10544.md` sections 2d, 2e (the hook only), 3 (EXTEND PASS, RE-GATE, WALK) and P4.
Stacked on c2b (`poolwire-10544`, PR #12094). Every citation below is at ae730e474c (c2b's head, the same engine/ as this
worktree's base).

c2c makes `takeSnapshot` run POOL MODE when its input carries a `pool` object: it lists exactly as the weekly run would,
predicts from the name table, asks an injected gate, runs the extend pass, asks an injected re-gate, and walks the tree
storing pool chunks through storeBatch. It writes no manifest (c3), so every pool-mode answer in this slice is
`ok: false` and, past today's pre-checks, ends with `fallThrough`. Nothing in production passes `input.pool`
(backuprun is unchanged; slice d wires it), so the switch-off path is untouched.

## In this slice

### 1. Pool input, and what pool mode refuses
- `input.pool = { table, bucket, indexSize, deadlineMs }`: the loaded name table (a backuppooltable table, MATCH or
  fresh, loaded by slice d), the pool block's bucket (`{ prefix }` or null before the first answer names one), the
  size of the period's WEEKLY index (what the weekly fallback would pass as `input.index`, a safe integer, 0 when
  there is none; section 3), and the pre-gate deadline (ms on `deps.now`'s clock; parent section 1, "the whole
  pre-gate stretch 10 minutes"). The hooks come in `deps`, as every other function does (`deps.beforeManifest`,
  `deps.checkpoint`, backupsnapshot.js:1228, :1040): `deps.poolGate(view)` and `deps.poolRegate(view)` (sections 4, 6
  and 7). Test seams, named in takeSnapshot's contract beside c2b's (backupsnapshot.js:726-727): `deps.poolExtendPass`,
  `deps.poolStoreBatch` (defaults extendPass and storeBatch) and `deps.poolSeal` (default backupformat's
  sealNamedChunk, backupformat.js:161).
- Pool mode is `(input || {}).pool !== undefined` (review 1 W7: takeSnapshot reads it before rootsOf, outside its try,
  backupsnapshot.js:765-768, and a null input must still answer). It is refused, ending `input` (section 2) before
  anything is read or sent, when any of these holds:
  - `input.pool` is not a non-null object (null, a string, an array);
  - no valid `poolNamingKey` (isKey32, backupsnapshot.js:677);
  - `input.index` is a non-empty Map, `input.lastSealed` is a string, or `input.handover` is given. A pool run names
    only pool keys (P1), so a weekly index has nothing to add; the unchanged answer is c3's (its hash must cover the
    pool naming key id, parent P4 "THE HASH SEPARATES THE TWO KINDS"); a hand-over is never pooled;
  - `indexSize` is not a safe non-negative integer;
  - the table lacks `peek`, `statOf`, `entry` or a `names` Map (what predictFiles, storeBatch and extendPass read:
    backuppoolpredict.js:47, :74; backuppoolwalk.js:104; backuppoolextend.js:100);
  - `deps.poolGate` or `deps.poolRegate` is not a function, or `deadlineMs` is not finite (bounded work, parent section 1);
  - the pool key `${ctx.org}/${ctx.member}/${ctx.epoch}/pool/<64 hex>` is longer than MAX_KEY_LEN (256,
    backupsnapshot.js:127): ctx ids may be 128 characters each (CTX_ID_RE, backupformat.js:221), and the pre-walk
    reserve charges MAX_KEY_LEN per object (upperBound, backupsnapshot.js:694), so a longer key could break the
    "nothing uploaded unless the manifest fits" bound (D6).
- The pool context every pool call uses: `owner = ${ctx.org}/${ctx.member}` (D5), `epoch = ctx.epoch` (already a
  string: checkBackupContext refuses any other, backupformat.js:227-229, at backupsnapshot.js:819, and backupjob passes
  `String(kept.epoch)`, backupjob.js:156; review 1 W2), `period = ctx.period`, `floorMs = ctxManifestLock`
  (backupsnapshot.js:838) for BOTH extendPass and storeBatch.

### 2. The answer: a `pool` field, and the fall-through rule
- takeSnapshot sets `state.pool = { bucketPrefix, charge: { objects: 0, bytes: 0 } }` before rootsOf when pool mode
  is on (as it sets `state.statEntries`, backupsnapshot.js:765), so its catch (:769-772) sees it. `bucketPrefix` starts
  as the pool input's `bucket.prefix` when it is a non-empty string, else null, read only after the object check
  above. `state.pool.charge` IS the running charge: section 5's `run.charge` is this same object (review 1 W6), so a
  `threw` answer reports what was charged before the throw.
- Every pool-mode answer is `ok: false` with a person-facing `because` (backuprun reads `ok === true` as a stored
  snapshot, backuprun.js:287; review 1 W5), `added` empty (no weekly chunk is stored in pool mode), and carries
  `pool: { end, because, code?, moved?, fallThrough, reason, bucketPrefix, charge }`:
  - `end`: one of `input`, `precheck`, `predict`, `gate`, `choice`, the extend pass's ends (`weekly`, `access`,
    `moved`, `poolOff`, `member`, backuppoolextend.js:34-46), `budget`, `regate`, storeBatch's ends (`weekly`,
    `access`, `breaker`, `rotate`, `budget`, `newPeriod`, `moved`, `poolOff`, `member`, backuppoolwalk.js:20-30), the
    snapshot's own (`newPeriod`, `tooManyPieces`, `tooLarge`, `nothing`), `noManifest`, `threw`, `failed`.
  - `moved: 'epoch' | 'bucket'` on every `moved` ending (review 1 W14): endOf folds both into `moved`
    (backuppoolextend.js:72-73), and storeBatch reads answers through the same endOfAnswer (backuppoolwalk.js:117),
    but the parent rotates on a bucket change and never on an epoch change (section 1, "An EPOCH that differs from the
    block is not a rotation"). endOf gains a `moved` field (`'epoch'` when `out.otherEpoch !== undefined`, `'bucket'`
    when `out.otherBucket`), extendPass's and storeBatch's `stop` carry it, and c2c copies it.
  - `fallThrough: true` on EVERY pool-mode answer except `precheck` (D2). takeSnapshot adds the default
    `{ end: 'threw' | 'failed', fallThrough: true, reason: 'failure' }` to any pool-mode answer that carries no `pool`,
    so a fail path nobody marked (e.g. 'a chunk the manifest names has no stored key', :1186) still falls through.
  - `reason`: `choice` only for `choice`, null for `precheck`, else `failure` (parent 2a: the weekly-mode reason).
  - `code` as the ending gave it (endOfAnswer's, backuppoolextend.js:70-91; storeBatch's, backuppoolwalk.js:99).
  - `bucketPrefix`: the run's POOL bucket (W10). `state.bucket` (the answer's `bucket`, the weekly index's) is never
    set from a pool answer; in pool mode it stays null (no index is accepted, section 1).
- A pool ending keeps today's flags where today's ending has them (`newPeriod`, `tooLarge`, `personActs`,
  `measuredStop`, `overPlan`, `overAllowance`, `stoppedBefore`), so backuprun's reading of them does not change
  meaning. A storeBatch `newPeriod` ending carries `newPeriod: true` too (review 1 N18), as the weekly walk's
  wrong-period grant does (:1031). statEntries ride every answer as in c2b (:773-774), unchanged.

### 3. Listing as the weekly run lists, then prediction after today's pre-checks (W4)
- The listing (review 1 BLOCKER 1): `fits()` (backupsnapshot.js:899) decides which company OPTIONAL roots are taken
  (listRoots, :617-620), and it reads `index.size`, as the chunk bound does (:938). In pool mode the index is refused,
  so both read `indexSize` instead: `const indexCount = pool ? input.pool.indexSize : index.size`, used at :899 and
  :938 and nowhere else. Then a pool run lists the same files and skips, and answers the same pre-checks, as the weekly
  run that would follow it with an index of that size. Without this, a pool run could take an optional root the
  weekly run drops, gate and spend on a tree its fallback does not back up, and misjudge the allowance pre-check.
- Then today's four spend-nothing pre-checks in today's order: overPlan (:940-946), priorStop (:953-959), the allowance
  (:961-964), the manifest over (:966), and before them the listing's own fails (:901, :903-904). In pool mode each
  answers today's sentence and flags plus `pool: { end: 'precheck', fallThrough: false, reason: null }` (D2).
- The prediction is placed after the manifest-over check (:966) and before `files` is declared (:967).
- scanRulesHash() moves from :1055 to just before the prediction (still once per run; c2b plan section 2, review 19
  N4), and its one value feeds both predictFiles and the entry builder. The tag is read ONCE here, with the build
  count: `builds0 = knownSetBuilds(); tag0 = knownSecretsTag(poolNamingKey)`. The walk's keyCache declaration (:1062)
  moves above the prediction and is seeded `{ builds: builds0, tag: tag0, keys: new Map() }` (review 1 W4: without
  `keys`, scanKeyFor's `keyCache.keys.get` at :1067 throws, and startEntry's catch turns that into dropEntries), so
  one HMAC serves both while the set is not rebuilt.
- `nowMs = now()` read once, then `predictFiles(listed.files, table, { tag: tag0, rulesHash, maxText, floorMs:
  ctxManifestLock, nowMs, deadlineMs: input.pool.deadlineMs, now })`. Not ok (why table, deadline or input) ends
  `predict`. The answer is checked once: `files.length === listed.files.length` and every `files[i].path ===
  listed.files[i].path` (predictFiles pushes one row per listed file in order, backuppoolpredict.js:65-79), else
  `predict`; the walk then reads row i for file i with no Map.
- N2 (c2b code review 2): predictFiles answers `{ ok: false, why: 'input' }` when nowMs or floorMs is not finite,
  checked at entry before any statOf, and its header (backuppoolpredict.js:10) names the new why. Today a NaN nowMs
  makes `lock <= nowMs` false for every lock (backuppoolpredict.js:49), so every PROVED name reads proved and a row
  reads FREE: the dangerous answer.

### 4. The gate hook (B1)
- `await deps.poolGate({ files: listed.files, predictions: rows, skipped: listed.skipped, keyLen })` after the
  prediction and before the extend pass. keyLen is the pool key's byte length (section 1), which the manifest bound in
  slice d needs. The arithmetic is slice d's; c2c fixes only the call and the answer's shape.
- Answer: `{ go: true, worstCase: { objects, bytes }, weeklyCost: { objects, bytes } }` with every count a safe
  non-negative integer (no null: storeBatch reads a null count as no limit, backuppoolwalk.js:101, :134-135, which no
  gate may ask for; D11), or `{ go: false }` (ends `choice`, reason choice). A throw or any other answer ends `gate`.
  Nothing is sent before the gate answers go.

### 5. The extend pass, charged before it is sent (W3, W6)
- A new export `shortNamesOf(table, predicted, floorMs)` in backuppoolextend.js: the distinct predicted names whose
  entry is PROVED with a lock below floorMs, in first-seen order: exactly the loop at backuppoolextend.js:121-128,
  which extendPass then calls, so the charge and the pass cannot count differently (D9).
- `run = { charge: state.pool.charge, worstCase, weeklyCost }` from the gate (storeBatch's shape,
  backuppoolwalk.js:13-17). The pass is charged `short.length` objects BEFORE it is sent; a charge past worstCase ends
  `budget` with no request sent. After it, the names it did not ask are refunded (`short.length - r.asked.length`,
  as storeBatch's own extend does, backuppoolwalk.js:161-164): asked is an upper bound on the relay's charge
  (backuppoolextend.js:10-14).
- `extendPass({ macRequest, fetch, now }, table, predictFiles' distinct `names`, { owner, bucket:
  state.pool.bucketPrefix ? { prefix } : null, epoch, floorMs })`. Not ok ends with its `end`, `code` and `moved`.
- W6: a returned `r.bucketPrefix` (set only when the caller gave none, backuppoolextend.js:147) becomes
  `state.pool.bucketPrefix` before the first storeBatch, which gets it as `ctx.bucket`.

### 6. The re-gate after the pass (B2)
- Always called once after a passing extend pass: `await deps.poolRegate({ phase: 'pass', demoted, asked,
  remaining, charge })`:
  - `demoted`: `{ path, row, why: 'pass' }` for every row with `predicted && allProved` holding a name in `r.demoted`
    (only those rows were costed below their upper bound, parent 2e); one pass over the rows with a Set of r.demoted,
    yielding through the walk's pause;
  - `asked`: `r.asked.length` (review 1 N17: `remaining: null` alone is ambiguous, since extendPass also writes null
    when the relay's answer carried none, backuppoolextend.js:144);
  - `remaining`: the pass's last passing answer's figure when the pass asked anything, and exactly `null` when it sent
    nothing (extendPass then carries no `remaining` key at all);
  - `charge`: a copy of run.charge.
- The answer has the gate's shape. `go: true` replaces run.worstCase and run.weeklyCost; anything else (go false, a
  throw, a malformed answer) ends `regate` before any upload.

### 7. The walk in pool mode
- No weekly naming, sealing or uploading: the weekly `chunkName(namingKey, piece)`, `sealNamedChunk(memberPk,
  namingKey, piece)`, `pending` and `flush` (backupsnapshot.js:1145, :1156-1167, :973-1047) are the weekly branch only.
  deps.uploadChunks and deps.uploadManifest are never called in pool mode.
- Per piece the pool name is the one c2b already computes (:1147), so one HMAC feeds poolNames, the stat entry and the
  item. The file entry's `chunks` are pool names (P1). A name already in `objects` or queued is not queued again
  (as :1156), so a name reaches storeBatch at most once per run.
- The estimate charges each distinct name `CHUNK_NAME_LEN + 6 + keyLen` (the REAL pool key length, known before any
  grant) in place of keyCharge (:1161); the weekly correction at :1026 never runs in pool mode.
- W5: an item is `{ name, seal: () => deps.poolSeal(memberPk, poolNamingKey, copy).object }` where `copy =
  Buffer.from(piece)` (chunkBuffer's pieces are subarrays of the whole file's buffer, backupformat.js:70); seal
  refuses a result whose `.name` is not the item's (cheap, as :1164). seal() may be called twice (backuppoolwalk.js:9-11).
- Items are batched until their copies reach batchBytes (BATCH_BYTES, 64 MiB, backupsnapshot.js:95; plan review 1
  N12 of c2b). Peak held: one batch of plaintext copies plus storeBatch's IN_WALK_PUT (16) sealed objects
  (backuppoolwalk.js:60), about 128 MiB at 4 MiB chunks, plus the file being read; recorded in M1.
- PER-FILE DEMOTION in the walk (D4): for file i whose row is `predicted && allProved`, the file is demoted at its
  first piece k whose pool name is not `row.names[k]` (or k past the row's length: a predicted SKIPPED row has none),
  before that piece is queued. A demoted file is added to a pending demotion list `{ path, row, why: 'names' }`.
- Before EVERY storeBatch call (mid-file flushes and the final one), a non-empty pending list is handed to
  `deps.poolRegate({ phase: 'walk', demoted, asked: 0, remaining, charge })` first, and cleared, where `remaining` is
  the last `remaining` storeBatch returned (below), or the pass's figure before the first batch (review 1 N17, open
  question 2 adopted). Its answer is read as in section 6. So no item of a demoted file is sent under a worst case that
  did not count it. This DEPARTS from the parent (review 1 W8; D13).
- storeBatch is called as `storeBatch({ macRequest, fetch, now, sleep }, table, items, { owner, epoch, period,
  floorMs, bucket, demotedBefore }, run)` with the ONE run object (charged in place across batches). An ok answer
  fills `objects[name] = proved.get(name).key` for each item; its `bucketPrefix` updates state.pool.bucketPrefix, and
  its new `remaining` (section 9) the figure the next walk re-gate gets; not ok ends with its `end`, `code` and
  `moved`.
- `demotedBefore`: a Set of the pass's `r.demoted`, the same Set for every batch (section 9).

### 8. Endings after the walk (W9, and noManifest)
- After the last storeBatch: the estimate backstop (:1180) ends `tooLarge` (company) or `tooManyPieces` (plan, with
  its measuredStop, :807); the plan's between-files stop (:1172) ends `tooManyPieces`; the period check (:1205-1211)
  ends `newPeriod` with `newPeriod: true`; no chunk at all (:1189) ends `nothing`. Then `noManifest`: every batch
  stored, no manifest sealed or asked for (c3 adds it), fallThrough.
- Every ending after the gate says go, throws included, falls through (section 2). storeBatch and extendPass never
  reject (backuppoolwalk.js:6, backuppoolextend.js:106-107), and a throwing seal is caught inside storeBatch
  (backuppoolwalk.js:374-376) as `weekly`; a throwing gate or regate is caught in c2c; any other throw (a throwing
  scan: the walk calls it outside any try, :1133) reaches takeSnapshot's catch and answers `threw`.

### 9. storeBatch and extendPass changes
- `ctx.demotedBefore` (c2a round 9 N1): `demotedOnce` (backuppoolwalk.js:158) starts as
  `new Set(ctx.demotedBefore || [])` (refused, `weekly`, if given and not iterable). So a name the extend pass demoted,
  proved again by a HEAD and demoted a second time by the in-walk extend, is `access` at that second demotion (P3: one
  extend, plus the HEAD-proved name's extend), with no third /extend of it. The header (backuppoolwalk.js:12) names
  the field.
- `remaining` (open question 2 adopted): storeBatch returns, on every answer, the last `remaining` a grant or extend
  answer gave it (g.remaining at backuppoolwalk.js:287, g2.remaining at :322, r.remaining at :179), or null when none
  did.
- `moved` (section 2): endOf and both stops carry it.
- c2a round 9 leftover NITs (review 1 N18), decided here since c2c is storeBatch's first caller: the header's seal()
  sentence (backuppoolwalk.js:9-11) also names the PUT-200-short-then-demoted path; the "W52" premise message in
  backuppoolwalk-10544.test.js is corrected to THIS_WEEK; the two untested arms get tests (C27).

### 10. The folded c2b NITs
- N2: section 3.
- N3: M1 counts the listing's mtimeNs and ctimeNs strings (backupsnapshot.js:330).
- N4: the sourcehash test's reader becomes `directRequiresOf(src, asIf)` (source text and the path it is read as if
  at), so its control (sourcehash-10544.test.js:43-47, which writes `.sourcehash-probe-<pid>.js` into engine/)
  writes no file at all; `directRequires(file)` reads the file and calls it.
- N6: the Table keeps `this.file = fileFor(org, member)` from its constructor and every method uses it (today
  fileFor, a sha256 through backupstate.fileFor, backupstate.js:153-159, is computed per call at
  backuppooltable.js:372, :377-378, :390, :535, :581-582, :660; refuseSync runs on every peek and statOf, so the
  prediction hashed once per name peeked).
- Also: rowOf's `e.names.slice()` (backuppoolpredict.js:52) copies a copy statOf already made (backuppooltable.js:553);
  it becomes `e.names`, halving the rows' array memory at no risk (the statOf copy is private to the caller).

### 11. Reachability, the scan-rules list, and production
- engine.reachable.test.js: the EXCUSED entries for storeBatch, predictFiles and extendPass (:37-39) are removed,
  since backupsnapshot now calls them (an excuse is a claim, :362). askPoolHead (:30) is called by storeBatch today
  (backuppoolwalk.js:205); its excuse is stale already and is removed too (say so in the PR).
- sourcehash-10544.test.js (review 1 W3): backupsnapshot is a SCAN_RULES_MODULES module (sourcehash.js:18), and the
  test fails on any direct require of one that is neither listed nor in EXEMPT (sourcehash-10544.test.js:49-58). Its
  new direct requires go in EXEMPT with their reasons: `backuppoolwalk` (it stores sealed bytes that the walk already
  named and sized; it never decides a file's bytes, names or sealed size) and `backuppoolextend` (it extends locks of
  names already decided; it reads no file bytes). Both are required lazily inside pool mode, as backuppooltable is
  (:1093), so the fresh-process load test (backupsnapshot-statentries2-10544.test.js, c2b review 19 W1) still holds:
  backuppoolwalk requires backupupload and backuppoolextend, neither of which loads backuppooltable, backupstate or
  store, and the test keeps asserting that.
- backuprun is unchanged: snapshotStep passes no `pool` key (backuprun.js:268-281, ctx at :278), so pool mode is
  unreachable in production until slice d. stripState (backuprun.js:175-180) needs no change: no production answer
  carries `pool`.

## Not in this slice
- c3: the manifest (uploadManifest with the lowest PROVED lock as its floor, /manifest-pool, the pending manifest), the
  unchanged answer for a pool run, the stat cache writes after a completed manifest.
- d: the gate and re-gate ARITHMETIC (worst case, full weekly cost, manifest bound), the probe and its remaining, the
  run marks, pool-off, accessFaultSince, the rotation on `rotate` and `moved: 'bucket'`, the fill, the table load and
  its readings, the weekly fall-through run itself (backuprun calling takeSnapshot again without `pool`), and taking a
  `precheck` answer as the tick's answer (D2).

## Decided
- D1: the snapshot RETURNS on every pool ending and the caller runs the weekly fallback, rather than switching to the
  weekly walk inside the same call. The weekly run needs inputs pool mode refuses (the index, lastSealed), and one
  answer per mode keeps P4's "unchanged in what it spends and decides" literally true. Rejected: an in-call switch,
  which would need two index states in one call. Weakest premise, stated at its real cost (review 1 N18): a
  fall-through after the walk reads and scans every file twice in one tick (at 500,000 files and tens of GB, the
  whole of a weekly run's read time again), not only lists it twice. Acceptable while the fall-through is rare; the
  pool's point is that it is.
- D2: `fallThrough: false` only for today's listing pre-checks (the listing's fails, overPlan, priorStop, the
  allowance, the manifest over), and slice d takes such an answer as the tick's answer with today's flags and no second
  listing (open question 1 adopted). Reason: with the weekly index's size passed in (section 3), the pool run lists the
  same tree and computes the same pre-checks as its fallback, byte for byte, so the fallback would refuse with the same
  sentence. Everything else in pool mode falls through, and takeSnapshot's default is fall through, so an unmarked path
  errs to P4's side. Weakest premise: that nothing changes the weekly index between the pool run and its fallback in
  the same tick (the pool run writes none; d's fallback re-reads the period record, parent P4) and that the tree does
  not change between the two listings (a change then only makes the fallback's own answer the one that counts).
- D3: hooks in `deps`, data in `input.pool`, as the snapshot already splits them. Weakest premise: slice d may need
  more in the gate's view; adding a field costs nothing.
- D4 (a DEPARTURE from the c2b plan's "a file whose walk-time tag differs from it is a demotion", poolwire-10544.md
  :168-169): a file is demoted when its walked pool names stop matching its predicted names, whatever the tag. Equal
  names are equal pieces (HMAC under one key), so equal sealed sizes and equal table entries: the predicted cost holds
  exactly, and a reload that changes no masked byte costs nothing. A tag-based demotion would demote every remaining
  file on any rebuild and could flip a run to fallThrough for no cost change; a changed tag that does change bytes is
  caught by the names. The demotion is still before anything is spent on the differing piece: it is queued only after
  the check. Weakest premise: that pieces before the first differing one cost what the gate charged (they are
  predicted names, settled by the pass or listed).
- D5: the pool owner is `${ctx.org}/${ctx.member}`. restore requires a pool key's first two segments to be org and
  member (restorefetch.js:69-71), and the relay builds every pool key as `{org}/{account}/{epoch}/pool/{name}`
  (kosmos-relay coordinator/src/backuppool.rs:26 on origin/main, pool_key), so a pool key whose account segment is not
  ctx.member could never be restored by the restore already merged (open question 4 settled, review 1). The weekly
  path learns its owner from the first grant instead (backupsnapshot.js:887, :1024). Weakest premise: that the
  account the relay authenticates is the ctx.member backuprun builds (pair.member, backuprun.js:278); C3 pins it.
- D6: a pool key longer than MAX_KEY_LEN ends `input`, rather than widening upperBound, which would change today's
  pre-check for every run. Weakest premise: such ids exist only in theory (real ids are short).
- D7: `noManifest` is c2c's terminal pool ending, so a complete pool walk falls through until c3. The pool chunks it
  stored stay PROVED in the table for the next run, so the spend is not lost.
- D8: the mid-walk re-gate runs once before each storeBatch call with every demotion pending, not once per file: it
  bounds the calls to the number of batches, and nothing is spent between a demotion and the next storeBatch call.
- D9: one shared `shortNamesOf`, so the pre-charge can never differ from what extendPass sends.
- D10: demotedBefore holds the PASS's demoted names only. Names are queued at most once per run (section 7), so no name
  reaches two storeBatch calls and no batch's demotions need carrying to the next. Weakest premise: that dedup; C19
  asserts a repeated piece across files is one item in one batch.
- D11: gate and re-gate counts must be concrete. storeBatch keeps its null-means-no-limit reading for its own tests.
- D12 (withdrawn in review 1 W2): there is no numeric epoch to convert; see section 1.
- D13 (a DEPARTURE from the parent, review 1 W8): the parent re-gates only after the extend pass, and "a walk demotion
  past the running charge falls through" (section 3 RE-GATE and its check). c2c also lets the walk's re-gate RAISE the
  worst case for a demoted file when d's arithmetic says the fallback still fits. Reason: an all-PROVED file was
  charged one object per short name, so without a raise every edited-in-place file whose stat was kept (parent
  section 3's residual) and every name-changing reload ends the run as budget, which is the parent's outcome but costs
  the period its pool run for one file. Weakest premise: the `remaining` the raise is judged against is at most one
  batch old (storeBatch's last grant or extend answer, section 9), so spend inside the current batch is unseen by it;
  that is bounded because storeBatch still checks every grant's and extend's own `remaining` against weeklyCost before
  using it (lowLeft, backuppoolwalk.js:140, :179, :287, :322), which is the parent's P4 guard. If review prefers the
  parent, the one-line change is: a walk re-gate may only lower worstCase or stop, never raise it.

## Where the parent and the code disagree, and the call proposed
- Parent section 3 WALK: an in-walk extend "batched at most 16 names with their sealed bytes held". c2a departed (one
  extendPass per batch, no bytes held, a demoted name goes round again; poolwalk-10544.md round 2 W2). c2c keeps c2a.
- c2b plan "Not in this slice": the known-secrets reload as a tag demotion. D4 replaces it with the names test.
- Parent section 3 RE-GATE only after the pass: D13 adds the walk's re-gate.
- Parent section 3 RE-GATE: "every name it turned back into a CANDIDATE now costs today's cost for its file". c2c hands
  the FILES (rows) to the re-gate, not the names, and only allProved rows, since the rest already cost their upper
  bound in the gate (parent 2e). d's arithmetic must read it that way.
- Parent P4 lists no exception for today's pre-check; parent 2e says that pre-check "decides as it does today". D2
  reads 2e as the rule for the listing pre-checks (no fall-through), made sound by section 3's indexSize.
- The code folds an epoch change and a bucket change into one `moved` (backuppoolextend.js:72-73); the parent treats
  them differently. Section 2's `moved` field.

## Requirements, where each lands, and the check that proves it
| Requirement | Section | Check |
|---|---|---|
| B1 gate hook after pre-checks and prediction, before the pass | 3, 4 | C4, C5, C6 |
| B2 regate with per-file demotions; a lower worst case ends budget | 6, 7 | C11, C12, C13, C14 |
| W3 the pass charged before it is sent; unasked refunded | 5 | C8, C9 |
| W4 the pass after overPlan, priorStop, allowance, manifest over | 3 | C4, C5 |
| W5 a seal item copies its piece | 7 | C15 |
| W6 bucket seeded from the pass before the first storeBatch | 5, 7 | C10 |
| W9 every ending after the pass falls through, throws included | 2, 8 | C17 |
| W10 pool endings carry the pool bucketPrefix; state.bucket weekly | 2 | C18 |
| known-secrets reload between prediction and walk | 7 (D4) | C14 |
| storeBatch ctx.demotedBefore | 9 | C19 |
| floorMs = ctxManifestLock for extendPass and storeBatch | 1 | C20 |
| the real pool key length in the estimate | 7 | C16 |
| index, lastSealed, handover refused in pool mode | 1 | C1 |
| regate given null remaining when the pass sent nothing | 6 | C11 |
| noManifest with fallThrough | 8 | C20 |
| N2 predictFiles refuses non-finite nowMs or floorMs | 3 | C7 |
| N3 the listing's stamp strings in the memory check | 10 | M1 |
| N4 the sourcehash probe file out of engine/ | 10 | C22 |
| N6 the table path stored, not hashed per call | 10 | C21 |
| the same listing as the weekly run (review 1 B1) | 3 | C4, C26 |
| moved split into epoch and bucket (review 1 W14) | 2, 9 | C17 |
| owner org/member | 1 (D5) | C3 |

## Checks to write
New files: engine/backupsnapshot-poolmode-10544.test.js (hooks and endings, through the seams) and
engine/backupsnapshot-poolmode2-10544.test.js (end to end with a fake relay and bucket). The c2a test's fake relay
(backuppoolwalk-10544.test.js from about :73, `coordinator`) and its S3 bucket (`bucket()`, from about :38) move to
test-support/poolfake-10544.js, used by both it and the new files. In the move, the fake's grant and extension locks
follow the relay's rule (review 1 W11): `retain_until_for(period end) = period end + 30 days + 15 minutes`
(backuppoolwalk.js:66-67, headLockOf), in place of today's `signedAt + 33 days` (backuppoolwalk-10544.test.js:88,
:113), so a lock is at or past ctxManifestLock on every weekday; c2a's own tests keep their FLOOR-relative premises
through an option that keeps 33 days for them, asserted in their premise lines. Periods follow the clock (THIS_WEEK from
Date.now, as c2a round 4 B2 learned), deps.now in the end-to-end tests is the real clock, and every snapshot run that
expects stat entries passes `deps.statClock` far ahead (c2b's AHEAD), since a freshly written tree is racy otherwise.
Each check names a mutant that must go red; the mutants are run by hand before each review round.
- C1 Refusals: each of `input.pool` null, a string and an array; a non-empty index; a lastSealed string; a hand-over;
  no poolNamingKey; a table missing each of peek/statOf/entry/names; a non-function gate or regate; a non-finite
  deadlineMs; an indexSize of -1 and of 1.5; org and member of 128 characters each: each answers `ok === false`,
  `pool.end === 'input'`, `fallThrough === true`, charge zero, with zero macRequest calls and zero statOf calls, and
  none throws out of takeSnapshot. Mutants: drop the index refusal (the run predicts and gates with an index): red;
  read `input.pool.bucket` without the object check (a null pool throws before the try, or answers `threw`): red.
- C2 (withdrawn, review 1 W2: checkBackupContext refuses a numeric epoch before pool mode runs).
- C3 Owner: the fake relay's keys are under `o1/m1`; the run reaches noManifest. CONTROL: the same relay answering
  keys under `o1/other` ends not ok before any PUT. Mutant: owner built from org and ctx.snapshot: red.
- C4 Pre-checks: for overPlan, priorStop, the allowance and the manifest over, a pool-mode run with `indexSize` N and a
  weekly run of the same tree with an index of N entries give the same `because` and flags, `pool.end ===
  'precheck'`, `fallThrough === false`, and the table's statOf and the gate are never called. The allowance arm uses
  an indexSize that tips it: a tree under CHUNK_ALLOWANCE alone refuses at `indexSize = CHUNK_ALLOWANCE - chunks + 1`
  both ways, and passes at indexSize 0 both ways (the control). (listed.over is not tested here: it needs over
  500,000 files and listRoots passes MAX_FILES with no seam, backupsnapshot.js:597; review 1 N16.) Mutants: the
  prediction moved before the pre-checks (statOf called): red; precheck with fallThrough true: red; the allowance
  check reading index.size in pool mode: red.
- C5 Order: one call log across statOf, the gate, /extend, the regate, pool-head and pool grant: the gate precedes
  the first /extend, the regate follows the pass's last /extend and precedes the first pool-head or grant. Mutant:
  the gate after the pass: red.
- C6 The gate's answers: a throw, a go of 'yes', a null count, a negative, NaN, a missing weeklyCost each end `gate`
  (reason failure); `{ go: false }` ends `choice` (reason choice); each with zero relay requests. Mutant: accept a
  null worstCase count: red.
- C7 Prediction: a table whose statOf throws ends `predict`; a deadlineMs already past ends `predict`. N2, unit on
  predictFiles: nowMs NaN, floorMs NaN and floorMs Infinity each answer exactly `{ ok: false, why: 'input' }`, and the
  CONTROL with finite values answers ok with allProved false for a lapsed lock. Mutant: drop the check (NaN nowMs
  rows read allProved true): red. The keyCache seed: a pool run over a tree with a keepKeys file and a plain file
  writes both stat entries and no statEntriesDropped. Mutant: the seed without `keys` (review 1 W4): red.
- C8 W3: with worstCase.objects one below the short count, the run ends `budget` with zero /extend requests; at
  exactly the short count the pass is sent. With 600 short names and a transient on the first /extend answer (a 503,
  reached), pool.charge.objects is 500 (100 refunded). Mutants: charge after sending: red; no refund: red.
- C9 shortNamesOf: over a table of PROVED below floor, at exactly floor, lapsed, CANDIDATE, unknown and repeated
  names, extendPass asks exactly shortNamesOf's names and the pre-charge equals its length. Mutant: `<=` in one of
  the two: red.
- C10 W6: the fake relay's /extend answer names bucket X and its grant bucket Y: storeBatch ends `moved` with
  `pool.moved === 'bucket'`. CONTROL: grant under X reaches noManifest. Mutant: storeBatch not given the pass's bucket
  (it fixes Y itself): red.
- C11 The regate after the pass: the pass demotes N (unknown), which allProved file A and not-allProved file B both
  hold: the regate's demoted is exactly [A] with why 'pass', asked is the pass's count, remaining is the pass's figure.
  A pass with no short names: the regate is called once with `asked === 0` and `remaining === null`. Mutants: B
  included: red; remaining passed as undefined or as the gate's figure: red.
- C12 The regate's answers: a throw, go false and a malformed answer each end `regate` with zero grants and PUTs.
  Mutant: a throwing regate not caught (the run answers `threw`): red.
- C13 B2: the regate returns a worst case below the charge plus the first group's cost: the batch ends `budget`,
  `pool.end === 'budget'`, zero PUTs. CONTROL: the regate echoing the gate's worst case reaches noManifest. Mutant: the
  walk charging against the gate's worst case: red.
- C14 Walk demotion: (a) a predicted allProved file whose stat entry (set by hand to match its real stat and scan key)
  names other names is demoted, and the regate receiving it (phase 'walk', why 'names') is logged BEFORE the
  storeBatch call whose items hold its first differing name, with the last storeBatch `remaining` as its remaining;
  (b) a predicted SKIPPED row whose file is now stored is demoted; (c) CONTROL: a file walked to exactly its predicted
  names is not demoted; (d) a known-secrets reload between prediction and walk (through deps.yielder, as c2b's tests
  do) that changes no masked byte demotes nothing, and one whose new set holds a string in the file demotes it.
  Mutants: the regate after the storeBatch call: red; a tag-based demotion in place of the names test (d's first
  half): red.
- C15 W5, in a child process with --expose-gc: a 32 MiB random file, batchBytes 1 MiB, deps.poolStoreBatch keeping
  the FIRST batch's items alive past the walk; after gc, arrayBuffers above the baseline are under 8 MiB (one batch of
  1 MiB plus one chunk of up to CDC.max, 4 MiB, with room; review 1 N15). Mutant: the item holding the subarray (the
  whole file buffer stays alive, about 32 MiB): red. Also: an item's seal() output opens under its pool name with the
  member's secret key (openVerifiedChunk) to the piece, twice.
- C16 The estimate: a plan run with `deps.planExpectNothing` (so the plan's expectation, which charges PLAN_KEY_LEN
  and 200 bytes a file, backupsnapshot.js:939-940, does not refuse first; review 1 W13) and a maxManifestJson between
  the estimate at the real pool key length and at PLAN_KEY_LEN (140) reaches noManifest; at one byte below the
  real-length estimate it ends `tooManyPieces`. Mutant: keyCharge in pool mode: red.
- C17 W9, each forced, each `ok === false` with a because, `added.size === 0` and `fallThrough === true`: every
  storeBatch end through deps.poolStoreBatch (code carried; `newPeriod` also carries `newPeriod: true`; `moved`
  carries its `moved`); every extendPass end through deps.poolExtendPass, and through the real extendPass an answer
  with otherEpoch (`moved: 'epoch'`) and one with otherBucket (`moved: 'bucket'`); a throwing seal through
  deps.poolSeal with the real storeBatch (`weekly`); the tEnd period check through an advancing deps.now
  (`newPeriod`, with newPeriod true); the plan's tooManyPieces (with measuredStop); only empty files (`nothing`); a
  throwing deps.scanFile on the second file (`threw`: the walk calls it outside any try, :1133, where a throwing
  readSync would be caught by readListed, :674, and read as a skip; review 1 W9). The company backstop (`tooLarge`)
  is not forced: it cannot fire by construction (:1179), and deps.maxManifestJson is read once into a const (:798), so
  no seam reaches it. Mutants: takeSnapshot's catch not adding the pool default: red; endOf without `moved`: red.
- C18 W10 and the charge: after a storeBatch answer fixed bucket Y, the `budget`, `noManifest` and `threw` answers
  each carry `pool.bucketPrefix === Y` and `bucket === null`, and the `threw` answer's `pool.charge` equals the
  charge the fake relay counted before the throw (deps.scanFile throwing on a later file). Mutants: state.bucket set
  from the pool answer: red; run.charge a separate object from state.pool.charge (threw reports zero; review 1 W6): red.
- C19 demotedBefore, unit on storeBatch: N is a CANDIDATE holding its proved seal; its HEAD matches an OLD_WEEK seal
  (a short headLockOf lock), and every /extend of it answers unknown. With `ctx.demotedBefore = new Set([N])` the batch
  ends `access` after exactly ONE /extend naming N; without it, exactly TWO /extend requests name N before access
  (review 1 W10: without the Set, the same HEAD proves N again and its second extend is the second demotion, so both
  end access and only the count tells them apart). Mutant: demotedOnce not seeded: red on the count. A repeated piece
  across two files is one item in one batch (D10).
- C20 End to end, two runs: run 1 on an empty table PUTs each distinct pool name once, calls neither uploadChunks nor
  uploadManifest, and ends `ok === false`, `added.size === 0`, `noManifest` with fallThrough and statEntries (statClock
  ahead); each PUT's lock is at or past ctxManifestLock. Run 2's table is built fresh by hand from run 1's
  answers: its statEntries (setStat, compact), and each name PROVED with its run-1 seal, at ctxManifestLock - 1 for
  half of them and at its real lock for the rest (review 1 W11). Run 2 (a gate that prices allProved rows at their short names)
  predicts every file, extends each short name exactly once in the pass and no other, sends zero grants and PUTs, and
  ends `noManifest`. Mutants: the weekly seal left in pool mode (uploadChunks called): red; extendPass or storeBatch
  given floorMs other than ctxManifestLock (ctxManifestLock - 2: the short half is not extended, or a storeBatch
  in-walk extend appears): red.
- C21 N6: after a load, backupstate.tableFileFor patched with a counter: 1,000 peeks and 1,000 statOfs make zero
  calls, and table.entry still answers on the same path. Mutant: fileFor per call: red (2,000).
- C22 N4: directRequiresOf over the probe text finds a1, a2, a3 and not fs, with fs.writeFileSync and
  fs.promises.writeFile wrapped by a counter for the control's duration that must read zero (review 1 W12: today's
  control removes its probe in finally, so an engine/ listing before and after cannot tell). Mutants: restoring the
  probe file write: red on the counter; the reader without the template-literal form: red on the control.
- C23 engine.reachable.test.js passes with the four excuses removed; sourcehash-10544.test.js passes with the two
  EXEMPT lines, and fails (by hand) with either removed; the fresh-process load test still finds no backuppooltable,
  backupstate or store in require.cache after loading backupsnapshot.
- C24 Production: a fake deps.takeSnapshot in a backuprun test records its input: no `pool` key with the switch on or
  off. Mutant: snapshotStep passing a pool: red.
- C25 Stat entries: over one tree with one poolNamingKey and statClock ahead, a pool-mode run's statEntries equal a
  weekly run's. Mutant: pool mode skipping pushEntry: red.
- C26 The listing (review 1 B1): a company run with a required root and two optional roots, the second of which
  fits only when the index is small: with `indexSize` large enough to drop it, the pool run's files and skipped
  (gate view) equal a weekly run's with an index of that size (the optional root named in skipped both ways); at
  indexSize 0 both take it (the control). Mutant: fits() reading index.size in pool mode: red.
- C27 storeBatch's c2a round 9 arms: a regrant refused before sending gives its charge back (run.charge as before the
  regrant), and a PUT retried past its link's deadline asks for a regrant (the "retry after its deadline" arm,
  backuppoolwalk.js:309). Mutant: no refund on the regrant's unreached refusal: red.
- M1 (a measurement, recorded here, not a test; open question 3 adopted): at MAX_FILES (500,000) with --expose-gc,
  heap after gc AND heap plus external (process.memoryUsage heapUsed, and heapUsed + external + arrayBuffers), the
  listing with its stamp strings (N3, about 57 MiB at c2b's estimate), a loaded table of 500,000 stat entries, the
  prediction rows and the run's statEntries, at one and three names per file; and the WEEKLY run's figure at the same
  file count (the listing and its statEntries), so the pool's extra is stated, not only its total. 1 GiB of heap for
  the four together is a STOP-FOR-REVIEW line: over it, the design goes back to plan review before the PR.

## Open questions
All four of the first draft's are settled in round 1 (the reviewer's proposals, adopted; see the Review log). None is
open now.

## Review log
- Plan round 1 (sonnet, blind, draft 1 at 859c159f7f): 1 BLOCKER, 13 WARNING, 0 CONVENTION, 4 NIT, every claim checked
  against the code first. All folded:
  - B1 (pool mode lists a different tree; fits() at backupsnapshot.js:899 reads index.size and listRoots :617 uses it
    for optional roots, confirmed): `input.pool.indexSize`, read at :899 and :938 in pool mode (section 3); D2
    rewritten on it; C4 rewritten (the allowance arm now tips on indexSize both ways); C26 added.
  - W2 (numeric epoch premise false; checkBackupContext, backupformat.js:227-229, refuses it at backupsnapshot.js:819,
    and backupjob.js:156 passes String, confirmed): the bullet and D12 withdrawn, C2 withdrawn, the backuprun cite
    corrected to :278.
  - W3 (sourcehash test fails on a new unlisted direct require of backupsnapshot, sourcehash-10544.test.js:49-58,
    confirmed): backuppoolwalk and backuppoolextend go in EXEMPT with reasons, required lazily (section 11, C23).
  - W4 (keyCache seed without keys throws at :1067, caught as dropEntries at :1079, confirmed): seeded with
    `keys: new Map()`, the declaration moved above the prediction (section 3); C7 arm added.
  - W5 (ok never stated): every pool-mode answer is ok false with a because and added empty (section 2); asserted in
    C1, C17, C20.
  - W6 (two charge objects): run.charge IS state.pool.charge (sections 2, 5); C18 asserts the threw charge.
  - W7 (a null input.pool throws before the try, :765-768, confirmed): guarded `(input || {}).pool`, a non-object pool
    ends input (sections 1, 2); C1 arms added.
  - W8 (the walk's re-gate raising the cap departs from the parent): named as D13 with its weakest premise, and judged
    against storeBatch's last `remaining` (section 9) rather than null; the parent-faithful alternative is stated.
  - W9 (two C17 arms unbuildable: maxManifestJson read once at :798; readListed's catch at :674 turns a throwing
    readSync into a skip, both confirmed): the backstop arm dropped with the reason; threw forced by a throwing
    deps.scanFile (C17, C18).
  - W10 (C19's mutant stays green on the end, since headProof re-proves N by the same HEAD, confirmed in
    backuppoolwalk.js:185-195 and :342-367): C19 counts /extend requests naming N (one with the Set, two without).
  - W11 (the fake's 33-day locks go short of the real floor Monday to Thursday; C20 run 2 could not go red; racy fresh
    trees, confirmed at backuppoolwalk-10544.test.js:31, :88, :113): the shared fake locks per retain_until_for, C20
    builds run 2's table with half its locks just below the floor, statClock ahead in every entry-writing run.
  - W12 (C22 could not fail: today's control removes its probe in finally, confirmed at :44-46): C22 counts file writes
    during the control.
  - W13 (C16 trips overPlan first, :939-940, confirmed): C16 uses deps.planExpectNothing.
  - W14 (moved folds epoch and bucket, backuppoolextend.js:72-73, confirmed): a `moved` field on endOf, both stops and
    the pool answer (sections 2, 9); C10 and C17 assert it.
  - N15: C15's bound is 8 MiB. N16: C4's listed.over arm dropped with the reason. N17: the re-gate also gets `asked`.
  - N18: the fake's line corrected (about :73 for the coordinator, :38 for the bucket); a storeBatch newPeriod ending
    carries newPeriod true (section 2); predictFiles' header names why 'input' (section 3); D1's cost restated as a
    second read and scan, not a second listing; c2a round 9's leftovers decided here (section 9, C27).
  - Open questions, all four proposals adopted: (1) precheck is the tick's answer in d (D2); (2) storeBatch returns its
    last remaining, given to the walk's re-gate (sections 7, 9); (3) 1 GiB is a stop-for-review line, heap and
    heap plus external both recorded, with the weekly run's figure beside it (M1); (4) the owner needs no drill:
    checked restorefetch.js:69-71 and kosmos-relay origin/main coordinator/src/backuppool.rs:26 (`pool_key(org,
    account, epoch, name)`), D5 rewritten.
