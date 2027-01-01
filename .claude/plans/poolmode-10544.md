# kosmos#10544 poolup slice c2c: pool mode inside the snapshot (prediction, gate, extend pass, re-gate, walk)

Parent plan: `.claude/plans/poolup-10544.md` sections 2d, 2e (the hook only), 3 (EXTEND PASS, RE-GATE, WALK) and P4.
Stacked on c2b (`poolwire-10544`, PR #12094). Every citation below is at worktree head ae730e474c.

c2c makes `takeSnapshot` run POOL MODE when its input carries a `pool` object: it predicts from the name table, asks an
injected gate, runs the extend pass, asks an injected re-gate, and walks the tree storing pool chunks through
storeBatch. It writes no manifest (c3), so every pool-mode answer in this slice ends with `fallThrough`. Nothing in
production passes `input.pool` (backuprun is unchanged; slice d wires it), so the switch-off path is untouched.

## In this slice

### 1. Pool input, and what pool mode refuses
- `input.pool = { table, bucket, deadlineMs }`: the loaded name table (a backuppooltable table, MATCH or fresh, loaded by
  slice d), the pool block's bucket (`{ prefix }` or null before the first answer names one), and the pre-gate
  deadline (ms on `deps.now`'s clock; parent section 1, "the whole pre-gate stretch 10 minutes"). The hooks come in
  `deps`, as every other function does (`deps.beforeManifest`, `deps.checkpoint`, backupsnapshot.js:1228, :1040):
  `deps.poolGate(view)` and `deps.poolRegate(view)` (sections 3 and 5). Test seams, named in takeSnapshot's contract
  beside c2b's (backupsnapshot.js:726-727): `deps.poolExtendPass`, `deps.poolStoreBatch` (defaults extendPass and
  storeBatch) and `deps.poolSeal` (default backupformat's sealNamedChunk, backupformat.js:161).
- Pool mode is `input.pool !== undefined`. It is refused, ending `input` (section 2) before anything is read or sent,
  when any of these holds:
  - no valid `poolNamingKey` (isKey32, backupsnapshot.js:677);
  - `input.index` is a non-empty Map, `input.lastSealed` is a string, or `input.handover` is given. A pool run names
    only pool keys (P1), so a weekly index has nothing to add; the unchanged answer is c3's (its hash must cover the
    pool naming key id, parent P4 "THE HASH SEPARATES THE TWO KINDS"); a hand-over is never pooled;
  - the table lacks `peek`, `statOf`, `entry` or a `names` Map (what predictFiles, storeBatch and extendPass read:
    backuppoolpredict.js:47, :74; backuppoolwalk.js:104; backuppoolextend.js:100);
  - `deps.poolGate` or `deps.poolRegate` is not a function, or `deadlineMs` is not finite (bounded work, parent section 1);
  - the pool key `${ctx.org}/${ctx.member}/${String(ctx.epoch)}/pool/<64 hex>` is longer than MAX_KEY_LEN (256,
    backupsnapshot.js:127): ctx ids may be 128 characters each (CTX_ID_RE, backupformat.js:221), and the pre-walk
    reserve charges MAX_KEY_LEN per object (upperBound, backupsnapshot.js:694), so a longer key could break the
    "nothing uploaded unless the manifest fits" bound (D6).
- The pool context every pool call uses: `owner = ${ctx.org}/${ctx.member}` (D5), `epoch = String(ctx.epoch)` (backuprun
  passes `k.epoch`, backuprun.js:280, and askPoolGrant, askExtend and askPoolHead refuse a non-string epoch,
  backupupload.js:677, :798, :899), `period = ctx.period`, `floorMs = ctxManifestLock` (backupsnapshot.js:838) for
  BOTH extendPass and storeBatch.

### 2. The answer: a `pool` field, and the fall-through rule
- takeSnapshot sets `state.pool = { bucketPrefix, charge }` before rootsOf when `input.pool` is present (as it sets
  `state.statEntries`, backupsnapshot.js:765), so its catch (:769-772) sees it. `bucketPrefix` starts as
  `input.pool.bucket && input.pool.bucket.prefix || null`; `charge` is the running charge `{ objects, bytes }`.
- Every pool-mode answer carries `pool: { end, because, code?, fallThrough, reason, bucketPrefix, charge }`:
  - `end`: one of `input`, `precheck`, `predict`, `gate`, `choice`, the extend pass's ends (`weekly`, `access`,
    `moved`, `poolOff`, `member`, backuppoolextend.js:34-46), `budget`, `regate`, storeBatch's ends (`weekly`,
    `access`, `breaker`, `rotate`, `budget`, `newPeriod`, `moved`, `poolOff`, `member`, backuppoolwalk.js:20-30), the
    snapshot's own (`newPeriod`, `tooManyPieces`, `tooLarge`, `nothing`), `noManifest`, `threw`, `failed`.
  - `fallThrough: true` on EVERY pool-mode answer except `precheck` (D2). takeSnapshot adds the default
    `{ end: 'threw' | 'failed', fallThrough: true, reason: 'failure' }` to any pool-mode answer that carries no `pool`,
    so a fail path nobody marked (e.g. 'a chunk the manifest names has no stored key', :1186) still falls through.
  - `reason`: `choice` only for `choice`, null for `precheck`, else `failure` (parent 2a: the weekly-mode reason).
  - `code` as the ending gave it (endOfAnswer's, backuppoolextend.js:70-91; storeBatch's, backuppoolwalk.js:99).
  - `bucketPrefix`: the run's POOL bucket (W10). `state.bucket` (the answer's `bucket`, the weekly index's) is never
    set from a pool answer; in pool mode it stays null (no index is accepted, section 1).
- A pool ending keeps today's flags where today's ending has them (`newPeriod`, `tooLarge`, `personActs`,
  `measuredStop`), so backuprun's existing reading of them does not change meaning. statEntries ride every answer as
  in c2b (:773-774), unchanged.

### 3. Prediction, after today's pre-checks (W4)
- Placed after the manifest-over check (backupsnapshot.js:966) and before `files` is declared (:967), so the four
  spend-nothing pre-checks run first in today's order: overPlan (:940-946), priorStop (:953-959), the allowance
  (:961-964), the manifest over (:966), and before them the listing's own fails (:901, :903-904). In pool mode each of
  these answers today's sentence and flags plus `pool: { end: 'precheck', fallThrough: false }` (D2).
- scanRulesHash() moves from :1055 to just before the prediction (still once per run; c2b plan section 2, review 19 N4),
  and its one value feeds both predictFiles and the entry builder. The tag is read ONCE here, with the build count:
  `builds0 = knownSetBuilds(); tag0 = knownSecretsTag(poolNamingKey)`, and the walk's keyCache (:1062) is seeded with
  `{ builds: builds0, tag: tag0 }` so one HMAC serves both while the set is not rebuilt.
- `nowMs = now()` read once, then `predictFiles(listed.files, table, { tag: tag0, rulesHash, maxText, floorMs:
  ctxManifestLock, nowMs, deadlineMs: input.pool.deadlineMs, now })`. Not ok (why table, deadline or input) ends
  `predict`. The answer is checked once: `files.length === listed.files.length` and every `files[i].path ===
  listed.files[i].path` (predictFiles pushes one row per listed file in order, backuppoolpredict.js:65-79), else
  `predict`; the walk then reads row i for file i with no Map.
- N2 (c2b code review 2): predictFiles answers `{ ok: false, why: 'input' }` when nowMs or floorMs is not finite,
  checked at entry before any statOf. Today a NaN nowMs makes `lock <= nowMs` false for every lock
  (backuppoolpredict.js:49), so every PROVED name reads proved and a row reads FREE: the dangerous answer.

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
- `run = { charge: { objects: 0, bytes: 0 }, worstCase, weeklyCost }` from the gate (storeBatch's shape,
  backuppoolwalk.js:13-17). The pass is charged `short.length` objects BEFORE it is sent; a charge past worstCase ends
  `budget` with no request sent. After it, the names it did not ask are refunded (`short.length - r.asked.length`,
  as storeBatch's own extend does, backuppoolwalk.js:161-164): asked is an upper bound on the relay's charge
  (backuppoolextend.js:10-14).
- `extendPass({ macRequest, fetch, now }, table, rows' distinct names (predictFiles' `names`), { owner, bucket:
  state.pool.bucketPrefix ? { prefix } : null, epoch, floorMs })`. Not ok ends with its `end` and `code`.
- W6: a returned `r.bucketPrefix` (set only when the caller gave none, backuppoolextend.js:147) becomes
  `state.pool.bucketPrefix` before the first storeBatch, which gets it as `ctx.bucket`.

### 6. The re-gate after the pass (B2)
- Always called once after a passing extend pass: `await deps.poolRegate({ demoted, remaining, charge })`:
  - `demoted`: `{ path, row, why: 'pass' }` for every row with `predicted && allProved` holding a name in `r.demoted`
    (only those rows were costed below their upper bound, parent 2e); one pass over the rows with a Set of r.demoted,
    yielding through the walk's pause;
  - `remaining`: the pass's last passing answer's figure (backuppoolextend.js:144) when the pass asked anything, and
    exactly `null` when it sent nothing (extendPass then carries no `remaining` key at all);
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
  N12). Peak held: one batch of plaintext copies plus storeBatch's IN_WALK_PUT (16) sealed objects
  (backuppoolwalk.js:60), about 128 MiB at 4 MiB chunks, plus the file being read; recorded in the memory check.
- PER-FILE DEMOTION in the walk (D4): for file i whose row is `predicted && allProved`, the file is demoted at its
  first piece k whose pool name is not `row.names[k]` (or k past the row's length: a predicted SKIPPED row has none),
  before that piece is queued. A demoted file is added to a pending demotion list `{ path, row, why: 'names' }`.
- Before EVERY storeBatch call (mid-file flushes and the final one), a non-empty pending list is handed to
  `deps.poolRegate({ demoted, remaining: null, charge })` first, and cleared; its answer is read as in section 6. So no
  item of a demoted file is sent under a worst case that did not count it.
- storeBatch is called as `storeBatch({ macRequest, fetch, now, sleep }, table, items, { owner, epoch, period,
  floorMs, bucket, demotedBefore }, run)` with the ONE run object (charged in place across batches). An ok answer
  fills `objects[name] = proved.get(name).key` for each item; its `bucketPrefix` updates state.pool.bucketPrefix; not
  ok ends with its `end` and `code`.
- `demotedBefore`: a Set of the pass's `r.demoted`, the same Set for every batch (section 9).

### 8. Endings after the walk (W9, and noManifest)
- After the last storeBatch: the estimate backstop (:1180) ends `tooLarge` (company) or `tooManyPieces` (plan, with
  its measuredStop, :807); the plan's between-files stop (:1172) ends `tooManyPieces`; the period check (:1205-1211)
  ends `newPeriod` with `newPeriod: true`; no chunk at all (:1189) ends `nothing`. Then `noManifest`: every batch
  stored, no manifest sealed or asked for (c3 adds it), fallThrough.
- Every ending after the gate says go, throws included, falls through (section 2). storeBatch and extendPass never
  reject (backuppoolwalk.js:6, backuppoolextend.js:106-107), and a throwing seal is caught inside storeBatch
  (backuppoolwalk.js:374-376) as `weekly`; a throwing gate or regate is caught in c2c; any other throw reaches
  takeSnapshot's catch and answers `threw`.

### 9. storeBatch: ctx.demotedBefore (c2a round 9 N1)
- `demotedOnce` (backuppoolwalk.js:158) starts as `new Set(ctx.demotedBefore || [])` (refused, `weekly`, if given and
  not iterable). So a name the extend pass demoted, proved again by a HEAD and demoted a second time by the in-walk
  extend, is `access` (P3: one extend, plus the HEAD-proved name's extend; a second demotion is a further trip), not a
  third round. The header (backuppoolwalk.js:12) names the field.

### 10. The folded NITs
- N2: section 3.
- N3: the memory check below counts the listing's mtimeNs and ctimeNs strings (backupsnapshot.js:330).
- N4: the sourcehash test's reader becomes `directRequiresOf(src, asIf)` (source text and the path it is read as if
  at), so its control (sourcehash-10544.test.js:43-47, which writes `.sourcehash-probe-<pid>.js` into engine/)
  writes no file at all; `directRequires(file)` reads the file and calls it.
- N6: the Table keeps `this.file = fileFor(org, member)` from its constructor and every method uses it (today
  fileFor, a sha256 through backupstate.fileFor, backupstate.js:153-159, is computed per call at
  backuppooltable.js:372, :377-378, :390, :535, :581-582, :660; refuseSync runs on every peek and statOf, so the
  prediction hashed once per name peeked).
- Also: rowOf's `e.names.slice()` (backuppoolpredict.js:52) copies a copy statOf already made (backuppooltable.js:553);
  it becomes `e.names`, halving the rows' array memory at no risk (the statOf copy is private to the caller).

### 11. Reachability and production
- engine.reachable.test.js: the EXCUSED entries for storeBatch, predictFiles and extendPass (:37-39) are removed,
  since backupsnapshot now calls them (an excuse is a claim, :362). askPoolHead (:30) is called by storeBatch today
  (backuppoolwalk.js:205); its excuse is stale already and is removed too (say so in the PR).
- backuprun is unchanged: snapshotStep passes no `pool` key (backuprun.js:268-281), so pool mode is unreachable in
  production until slice d. stripState (backuprun.js:175-180) needs no change: no production answer carries `pool`.

## Not in this slice
- c3: the manifest (uploadManifest with the lowest PROVED lock as its floor, /manifest-pool, the pending manifest), the
  unchanged answer for a pool run, the stat cache writes after a completed manifest.
- d: the gate and re-gate ARITHMETIC (worst case, full weekly cost, manifest bound), the probe and its remaining, the
  run marks, pool-off, accessFaultSince, the rotation on `rotate`/`moved`, the fill, the table load and its readings,
  and the weekly fall-through run itself (backuprun calling takeSnapshot again without `pool`). Also what d does with
  `precheck` (D2) and the `remaining` it gives the mid-walk re-gate (open question 2).

## Decided
- D1: the snapshot RETURNS on every pool ending and the caller runs the weekly fallback, rather than switching to the
  weekly walk inside the same call. The weekly run needs inputs pool mode refuses (the index, lastSealed), and one
  answer per mode keeps P4's "unchanged in what it spends and decides" literally true. Rejected: an in-call switch,
  which would need two index states in one call. Weakest premise: a fall-through lists the tree twice in one tick
  (minutes at 500,000 files); acceptable while the fall-through is rare.
- D2: `fallThrough: false` only for today's listing pre-checks (the listing's fails, overPlan, priorStop, the
  allowance, the manifest over), which answer today's refusal. Everything else in pool mode falls through, and the
  default in takeSnapshot is fall through, so an unmarked path errs to P4's side. Reason: the pool-mode pre-check is
  never stricter than the weekly one (pool mode has no index, and the allowance check only ADDS the index's size,
  backupsnapshot.js:938; nothing else in :937-966 reads pool input), so a pool-mode refusal there is one the weekly
  run repeats after a second listing. Weakest premise: a future edit that makes a pre-check read pool input; the check
  below runs each pre-check both ways and compares.
- D3: hooks in `deps`, data in `input.pool`, as the snapshot already splits them. Weakest premise: slice d may need
  more in the gate's view; adding a field costs nothing.
- D4 (a DEPARTURE from the c2b plan's "a file whose walk-time tag differs from it is a demotion", poolwire-10544.md
  :168-169): a file is demoted when its walked pool names stop matching its predicted names, whatever the tag. Equal
  names are equal pieces (HMAC under one key), so equal sealed sizes and equal table entries: the predicted cost holds
  exactly, and a reload that changes no masked byte costs nothing. A tag-based demotion would demote every remaining
  file on any rebuild (secretmask rebuilds on every setKnownSecrets with a changed set) and could flip a run to
  fallThrough for no cost change; a changed tag that does change bytes is caught by the names. The demotion is still
  before anything is spent on the differing piece: it is queued only after the check. Weakest premise: that pieces
  before the first differing one cost what the gate charged (they are predicted names, settled by the pass or listed).
- D5: the pool owner is `${ctx.org}/${ctx.member}`. restore checks a pool key's first two segments against org and
  member (restorefetch.js:69-71), and the parent names the key `<org>/<member>/<epoch>/pool/<name>` (section 3). The
  weekly path learns its owner from the first grant instead (backupsnapshot.js:887, :1024). Weakest premise: that the
  relay's account segment is the member id; if not, storeBatch refuses every grant's keys as another owner's
  (backupupload.js:625), an `access` ending, which over two periods would turn the pool off. The drill (parent slice
  e) confirms it; the end-to-end check below pins the shape.
- D6: a pool key longer than MAX_KEY_LEN ends `input`, rather than widening upperBound, which would change today's
  pre-check for every run. Weakest premise: such ids exist only in theory (real ids are short).
- D7: `noManifest` is c2c's terminal pool ending, so a complete pool walk falls through until c3. The pool chunks it
  stored stay PROVED in the table for the next run, so the spend is not lost.
- D8: the mid-walk re-gate runs once before each storeBatch call with every demotion pending, not once per file: it
  bounds the calls to the number of batches, and nothing is spent between a demotion and the next storeBatch call.
- D9: one shared `shortNamesOf`, so the pre-charge can never differ from what extendPass sends.
- D10: demotedBefore holds the PASS's demoted names only. Names are queued at most once per run (section 7), so no name
  reaches two storeBatch calls and no batch's demotions need carrying to the next. Weakest premise: that dedup; a
  check below asserts a repeated piece across files is one item in one batch.
- D11: gate and re-gate counts must be concrete. storeBatch keeps its null-means-no-limit reading for its own tests.
- D12: `String(ctx.epoch)` for every pool call; the weekly path keeps ctx.epoch as given.

## Where the parent and the code disagree, and the call proposed
- Parent section 3 WALK: an in-walk extend "batched at most 16 names with their sealed bytes held". c2a departed (one
  extendPass per batch, no bytes held, a demoted name goes round again; poolwalk-10544.md round 2 W2). c2c keeps c2a.
- c2b plan "Not in this slice": the known-secrets reload as a tag demotion. D4 replaces it with the names test.
- Parent section 3 RE-GATE: "every name it turned back into a CANDIDATE now costs today's cost for its file". c2c hands
  the FILES (rows) to the re-gate, not the names, and only allProved rows, since the rest already cost their upper
  bound in the gate (parent 2e). d's arithmetic must read it that way.
- Parent P4 lists no exception for today's pre-check; parent 2e says that pre-check "decides as it does today". D2
  reads 2e as the rule for the listing pre-checks (no fall-through).
- The code's askPoolGrant, askExtend and askPoolHead refuse a numeric epoch (backupupload.js:677, :798, :899) while
  backuprun passes a number (backuprun.js:280): D12.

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
| epoch as a string; owner org/member | 1 (D5, D12) | C2, C3 |

## Checks to write
New files: engine/backupsnapshot-poolmode-10544.test.js (hooks and endings, through the seams) and
engine/backupsnapshot-poolmode2-10544.test.js (end to end with a fake relay and bucket). The c2a test's fake relay
and S3 bucket (backuppoolwalk-10544.test.js:100-145 and its `bucket()` helper) move to
test-support/poolfake-10544.js, used by both it and the new file. Their periods follow the clock (THIS_WEEK from
Date.now, as c2a round 4 B2 learned), and deps.now in the end-to-end tests is the real clock. Each check names a
mutant that must go red; the mutants are run by hand before each review round.
- C1 Refusals: each of a non-empty index, a lastSealed string, a hand-over, no poolNamingKey, a table missing each of
  peek/statOf/entry/names, a non-function gate or regate, a non-finite deadlineMs, and org and member of 128
  characters each, answers `pool.end === 'input'`, `fallThrough === true`, charge zero, with zero macRequest calls and
  zero statOf calls. Mutant: drop the index refusal (the run predicts and gates with an index): red.
- C2 A numeric ctx.epoch (1): the pass and the first grant are sent with epoch '1' and the run reaches noManifest.
  Mutant: pass ctx.epoch unconverted: askPoolGrant refuses it before sending (backupupload.js:677), the run ends
  weekly: red.
- C3 Owner: the fake relay's keys are under `o1/m1`; the run reaches noManifest. CONTROL: the same relay answering
  keys under `o1/other` ends not ok before any PUT. Mutant: owner built from org and ctx.snapshot: red.
- C4 Pre-checks: for overPlan, priorStop, the allowance, the manifest over and listed.over, the pool-mode answer's
  `because` and flags equal the same input's weekly answer (no pool; and, for the allowance, with a period index
  too), `pool.end === 'precheck'`, `fallThrough === false`, and the table's statOf and the gate are never called.
  Mutants: the prediction moved before the pre-checks (statOf called): red; precheck with fallThrough true: red.
- C5 Order: one call log across statOf, the gate, /extend, the regate, pool-head and pool grant: the gate precedes
  the first /extend, the regate follows the pass's last /extend and precedes the first pool-head or grant. Mutant:
  the gate after the pass: red.
- C6 The gate's answers: a throw, a go of 'yes', a null count, a negative, NaN, a missing weeklyCost each end `gate`
  (reason failure); `{ go: false }` ends `choice` (reason choice); each with zero relay requests. Mutant: accept a
  null worstCase count: red.
- C7 Prediction: a table whose statOf throws ends `predict`; a deadlineMs already past ends `predict`. N2, unit on
  predictFiles: nowMs NaN, floorMs NaN and floorMs Infinity each answer exactly `{ ok: false, why: 'input' }`, and the
  CONTROL with finite values answers ok with allProved false for a lapsed lock. Mutant: drop the check (NaN nowMs
  rows read allProved true): red.
- C8 W3: with worstCase.objects one below the short count, the run ends `budget` with zero /extend requests; at
  exactly the short count the pass is sent. With 600 short names and a transient on the first /extend answer (a 503,
  reached), pool.charge.objects is 500 (100 refunded). Mutants: charge after sending: red; no refund: red.
- C9 shortNamesOf: over a table of PROVED below floor, at exactly floor, lapsed, CANDIDATE, unknown and repeated
  names, extendPass asks exactly shortNamesOf's names and the pre-charge equals its length. Mutant: `<=` in one of
  the two: red.
- C10 W6: the fake relay's /extend answer names bucket X and its grant bucket Y: storeBatch ends `moved`. CONTROL: grant
  under X reaches noManifest. Mutant: storeBatch not given the pass's bucket (it fixes Y itself): red.
- C11 The regate after the pass: the pass demotes N (unknown), which allProved file A and not-allProved file B both
  hold: the regate's demoted is exactly [A] with why 'pass', remaining is the pass's figure. A pass with no short
  names: the regate is called once with `remaining === null`. Mutants: B included: red; remaining passed as undefined
  or as the gate's figure: red.
- C12 The regate's answers: a throw, go false and a malformed answer each end `regate` with zero grants and PUTs.
  Mutant: a throwing regate not caught (the run answers `threw`): red.
- C13 B2: the regate returns a worst case below the charge plus the first group's cost: the batch ends `budget`,
  `pool.end === 'budget'`, zero PUTs. CONTROL: the regate echoing the gate's worst case reaches noManifest. Mutant: the
  walk charging against the gate's worst case: red.
- C14 Walk demotion: (a) a predicted allProved file whose stat entry (set by hand to match its real stat and scan key)
  names other names is demoted, and the regate receiving it (why 'names') is logged BEFORE the storeBatch call whose
  items hold its first differing name; (b) a predicted SKIPPED row whose file is now stored is demoted; (c) CONTROL: a
  file walked to exactly its predicted names is not demoted; (d) a known-secrets reload between prediction and walk
  (through deps.yielder, as c2b's tests do) that changes no masked byte demotes nothing, and one whose new set holds a
  string in the file demotes it. Mutants: the regate after the storeBatch call: red; a tag-based demotion in place of
  the names test (d's first half): red.
- C15 W5, in a child process with --expose-gc: a 32 MiB random file, batchBytes 1 MiB, deps.poolStoreBatch keeping
  the FIRST batch's items alive past the walk; after gc, arrayBuffers above the baseline are under 4 MiB. Mutant: the
  item holding the subarray (the whole file buffer stays alive, about 32 MiB): red. Also: an item's seal() output
  opens under its pool name with the member's secret key (openVerifiedChunk) to the piece, twice.
- C16 The estimate: a plan run whose maxManifestJson lies between the estimate at the real pool key length and at
  PLAN_KEY_LEN (140) reaches noManifest; at one byte below the real-length estimate it ends `tooManyPieces`. Mutant:
  keyCharge in pool mode: red.
- C17 W9, each forced and each `fallThrough === true`: every storeBatch end through deps.poolStoreBatch (code
  carried); every extendPass end through deps.poolExtendPass; a throwing seal through deps.poolSeal with the real
  storeBatch (`weekly`); the tEnd period check through an advancing deps.now (`newPeriod`, with newPeriod true); the
  plan's tooManyPieces (with measuredStop); the company backstop (`tooLarge`, by a deps.maxManifestJson lowered after
  the pre-check through a getter, since it cannot fire by construction); only empty files (`nothing`); a throw in the
  walk (a deps.fs whose readSync throws on the second file: `threw`). Mutant: takeSnapshot's catch not adding the
  pool default: red.
- C18 W10: after a storeBatch answer fixed bucket Y, the `budget`, `noManifest` and `threw` answers each carry
  `pool.bucketPrefix === Y` and `bucket === null`. Mutant: state.bucket set from the pool answer: red.
- C19 demotedBefore, unit on storeBatch: N is a CANDIDATE holding its proved seal; its HEAD matches an OLD_WEEK seal
  (a short headLockOf lock), its extend answers unknown. With `ctx.demotedBefore = new Set([N])` the batch ends
  `access`; without it, N goes round once more (a new seal and PUT). Mutant: demotedOnce not seeded: red. A repeated
  piece across two files is one item in one batch (D10).
- C20 End to end, two runs: run 1 on an empty table PUTs each distinct pool name once, calls neither uploadChunks nor
  uploadManifest, and ends `noManifest` with fallThrough and statEntries; each PUT's grant and each extension's
  retention date is at or after ctxManifestLock. Its statEntries are put in the table (setStat, compact), and run 2
  (a gate that prices allProved rows at their short names) predicts every file, extends each short name once in the
  pass, sends zero grants and PUTs, and ends `noManifest`. Mutants: the weekly seal left in pool mode (uploadChunks
  called): red; storeBatch given floorMs other than ctxManifestLock (a name PROVED at a lock between the two is
  extended or not): red.
- C21 N6: after a load, backupstate.tableFileFor patched with a counter: 1,000 peeks and 1,000 statOfs make zero
  calls, and table.entry still answers on the same path. Mutant: fileFor per call: red (2,000).
- C22 N4: directRequiresOf over the probe text finds a1, a2, a3 and not fs; engine/'s listing is the same before and
  after the test. Mutant: the reader without the template-literal form: the control is red.
- C23 engine.reachable.test.js passes with the four excuses removed.
- C24 Production: a fake deps.takeSnapshot in a backuprun test records its input: no `pool` key with the switch on or
  off. Mutant: snapshotStep passing a pool: red.
- C25 Stat entries: over one tree with one poolNamingKey and statClock, a pool-mode run's statEntries equal a weekly
  run's. Mutant: pool mode skipping pushEntry: red.
- M1 (a measurement, recorded here, not a test): at MAX_FILES (500,000) with --expose-gc, heap after gc, the
  listing with its stamp strings (N3, about 57 MiB at c2b's estimate), a loaded table of 500,000 stat entries, the
  prediction rows, and the run's statEntries, at one and three names per file. CEILING: over 1 GiB for these four
  together sends the design back to plan review before the PR (open question 3).

## Open questions (not settled here)
1. D2 `precheck`: should slice d still run the weekly fallback after it (a second listing that refuses the same
   way), or take the refusal as the tick's answer? c2c reports `fallThrough: false`; d may overrule.
2. The mid-walk re-gate gets `remaining: null`: storeBatch reads each grant's `remaining` (backuppoolwalk.js:287,
   :322) but does not return it. If d's arithmetic needs a fresher figure than the probe's minus the charge, storeBatch
   should return its last `remaining`; c2c leaves that out.
3. M1's 1 GiB ceiling is a proposal: c2b's entries alone measured 244.8 to 328.4 MiB, and pool mode holds a loaded
   table's entries, the rows and the run's entries at once. If it is too high for the board, the rows for unpredicted
   files and the table's copies are where to cut.
4. D5's owner rests on the relay's account segment being the member id; only the drill settles it.

## Review log
- (none yet; plan round 1 next)
