# kosmos#10544 poolup slice c2c: pool mode inside the snapshot (prediction, gate, extend pass, re-gate, walk)

Parent plan: `.claude/plans/poolup-10544.md` sections 2d, 2e (the hook only), 3 (EXTEND PASS, RE-GATE, WALK) and P4.
c2b (`poolwire-10544`, PR #12094) is merged; this branch is off main, whose engine/ is identical to ae730e474c (c2b's
head), so every citation below is at ae730e474c (review 2 N17).

c2c makes `takeSnapshot` run POOL MODE when its input carries a `pool` object: it lists exactly as the weekly run would,
predicts from the name table, asks an injected gate, runs the extend pass, asks an injected re-gate, and walks the tree
storing pool chunks through storeBatch. It writes no manifest (c3), so every pool-mode answer in this slice is
`ok: false` and, past today's pre-checks, ends with `fallThrough`. Nothing in production passes `input.pool`
(backuprun is unchanged; slice d wires it), so the switch-off path is untouched.

## In this slice

### 1. Pool input, and what pool mode refuses
- `input.pool = { table, bucket, deadlineMs }`: the loaded name table (a backuppooltable table, MATCH or fresh, loaded
  by slice d), the pool block's bucket (`{ prefix }` or null before the first answer names one), and the pre-gate
  deadline (ms on `deps.now`'s clock; parent section 1, "the whole
  pre-gate stretch 10 minutes"). The hooks come in `deps`, as every other function does (`deps.beforeManifest`,
  `deps.checkpoint`, backupsnapshot.js:1228, :1040): `deps.poolGate(view)` and `deps.poolRegate(view)` (sections 4, 6
  and 7). Test seams, named in takeSnapshot's contract beside c2b's (backupsnapshot.js:726-727): `deps.poolExtendPass`,
  `deps.poolStoreBatch` (defaults extendPass and storeBatch), `deps.poolSeal` (default backupformat's
  sealNamedChunk, backupformat.js:161), `deps.poolHookMs` (default POOL_HOOK_MS, section 4) and `deps.onEstimate`
  (default none, C16) (review 7 N7).
- Pool mode is `(input || {}).pool !== undefined` (review 1 W7: takeSnapshot reads it before rootsOf, outside its try,
  backupsnapshot.js:765-768, and a null input must still answer).
- `input.index` and `input.bucket` are ACCEPTED in pool mode, for the stale checks and for counting only, never for
  naming (D14, review 2 B1): the index checks at backupsnapshot.js:847-887 run unchanged, so a stale index answers
  `staleIndex` exactly as the weekly run would (and withRun drops it, backupstate.js:542), `state.bucket` is the
  index's bucket as today (:861), and `index.size` feeds fits() (:899) and the chunk bound (:938) as today, so a pool
  run lists the same tree and answers the same pre-checks as its weekly fallback (review 1 B1, now with no separate
  indexSize). The pool walk never reads `index.get` (section 7).
- WHERE the refusals run (review 2 W6): fails before them keep their order and answer as today with the default pool
  field (section 2): rootsOf (:808-809), the member and naming keys (:810), a poolNamingKey that is given and not 32
  bytes (:811, which answers the default `failed`, not `input`), the naming key id (:814), the device and proof keys
  (:817-818), the context (:819), the hand-over shape (:821-822) and the epoch (:824). The pool refusals then run
  right after :824 and before the index checks at :847 (and before the clock reads at :825-835, so a refusal needs no
  clock). A pool run is refused, ending `input` before anything is read or sent, when any of these holds (and one
  refusal after the clock read, below):
  - `input.pool` is not a non-null object (null, a string, an array);
  - `input.pool.bucket` is neither null nor `{ prefix: <a non-empty string> }` (review 6 W2): the state file keeps the
    pool bucket as a plain string (backupstate.js:23, POOL_FIELDS :261), so slice d wraps it, and a malformed one
    must not read as "no bucket yet", since with no bucket extendPass and storeBatch accept whatever the relay names
    first (backuppoolextend.js:120, :147; backuppoolwalk.js:113-114) and otherBucket could never fire;
  - `poolNamingKey` is absent (a given but malformed one already failed at :811);
  - `input.lastSealed` is a string, or `input.handover` is given: the unchanged answer is c3's (its hash must cover
    the pool naming key id, parent P4 "THE HASH SEPARATES THE TWO KINDS"), so slice d passes no lastSealed to a pool
    run until c3; a hand-over is never pooled. Weakest premise (review 8 C3): that no pool run reaches the unchanged
    check at backupsnapshot.js:1215 before c3; it cannot, since every pool run ends `noManifest` before it (section
    8), and c3 must keep that order or give the pool run its own hash before accepting lastSealed;
  - the table lacks `peek`, `statOf`, `entry` or a `names` Map (what predictFiles, storeBatch and extendPass read:
    backuppoolpredict.js:47, :74; backuppoolwalk.js:104; backuppoolextend.js:100), or any of the writers storeBatch
    and extendPass call, `prove`, `demote`, `drop`, `addSeal`, `setAside` (backuppooltable.js:471-509; review 4 N11);
  - `deps.poolGate` or `deps.poolRegate` is not a function, or `deadlineMs` is not finite (bounded work, parent section 1);
  - the pool key `${ctx.org}/${ctx.member}/${ctx.epoch}/pool/<64 hex>` is longer than MAX_KEY_LEN (256,
    backupsnapshot.js:127): ctx ids may be 128 characters each (CTX_ID_RE, backupformat.js:221), and the pre-walk
    reserve charges MAX_KEY_LEN per object (upperBound, backupsnapshot.js:694), so a longer key could break the
    "nothing uploaded unless the manifest fits" bound (D6).
- ONE refusal after the clock read (the coordinator's extra call, review 14): right after `t = now()` (:825) and
  before the period checks, a `deadlineMs` more than 15 minutes past `t` ends `input` (fallThrough). Reason: the
  parent bounds the whole pre-gate stretch by 10 minutes (parent section 1), and the gate's timer and every bound in
  this plan rest on deadlineMs; refusing a far deadline here means "every hook is bounded" does not rest on slice d
  passing a sane one. 15 minutes leaves d room over the parent's 10. `state.pool.past` is set after this refusal.
- The pool context every pool call uses: `owner = ${ctx.org}/${ctx.member}` (D5), `epoch = ctx.epoch` (already a
  string: checkBackupContext (backupformat.js:235) refuses any other through contextBytes' loop (:224-227; review 8 N11), at backupsnapshot.js:819, and backupjob passes
  `String(kept.epoch)`, backupjob.js:156; review 1 W2), `period = ctx.period`, `floorMs = ctxManifestLock`
  (backupsnapshot.js:838) for BOTH extendPass and storeBatch.

### 2. The answer: a `pool` field, and the fall-through rule
- takeSnapshot sets `state.pool = { bucketPrefix: null, charge: { objects: 0, bytes: 0 }, demotedNames: new Set() }` before rootsOf
  when pool mode is on (as it sets `state.statEntries`, backupsnapshot.js:765), so its catch (:769-772) sees it. Every answer reports
  `pool.demoted` as `demotedNames.size`, never the Set itself.
  `bucketPrefix` starts null and is filled only after the pool refusals pass (after :824, section 1), from the pool
  input's `bucket.prefix` (null when the bucket is null; review 4 N15, review 6 W2): the object check comes first, so a
  malformed pool can never throw while reading it, and an answer before the refusals carries null. `state.pool.charge` IS the running charge: section 5's `run.charge` is this same object (review 1 W6), so a
  `threw` answer reports what was charged before the throw.
- Every pool-mode answer is `ok: false` with a person-facing `because`: ONE fixed sentence for every ending past the
  refusals ("the backup could not use the shared store this time, so it runs the usual way": lowercase, no final
  period, in the engine's fail() style, since backuptick.js:186 prefixes it with a label and personalbackup.js
  embeds it in its own sentences; review 20 N1), with the callee's
  technical sentence, which can name a hex pool name (for example backuppoolwalk.js:213), kept only in `pool.because`
  for logs and d (review 10 N13). HOW, so no path escapes it (review 11 W1): once the pool refusals pass, c2c sets
  `state.pool.past = true` (after the clock refusal `usable(t)` at backupsnapshot.js:829 too, so that refusal keeps
  its own sentence, review 19 N2); takeSnapshot's wrapper, after snapshotInner returns or its catch (:769-772) answers,
  moves the answer's `because` into `pool.because` and sets the fixed sentence on EVERY answer with
  `state.pool.past` except `precheck`, and in the same place applies an ALLOWLIST (the coordinator's call on review 14
  W1): every top-level key outside `{ ok, because, added, bucket, manifestAsks, askedAt, statEntries,
  statEntriesDropped, pool }` moves under `pool.*` (review 13 W1 first named four; an allowlist cannot miss a fifth,
  such as the plan backstop's measuredStop, review 14 W1). Checked against what the readers take from a snapshot
  answer: backuprun reads ok, manifestAsks, askedAt, measuredStop, newPeriod, grantedPeriod and chargedPeriod;
  backupstate.withRun reads ok, bucket, added, manifestAsks, askedAt, staleIndex, sealedHash and unchanged; backupjob
  reads ok and otherEpoch; backuptick reads the run's because, personActs and overAllowance; personalbackup (review
  16 N4) matches `because` against `code org_consent_changed` and then withdraws consent (runJob, personalbackup.js:558),
  reads personActs, tooLarge and overAllowance for its stop note (stopOf and noteRun, :583-587, :631-634) and
  skipped and skippedList on an ok run (:629). So a pool answer, whose because is the fixed sentence and whose flags
  sit under pool.*, never triggers a consent withdrawal or a stop note; only the fallback's answer does. Kept top-level: the
  nine, which every answer today has and withRun needs (added empty and bucket the index's keep withRun's reading
  unchanged). Moved: measuredStop, newPeriod, grantedPeriod, tooLarge, personActs, overAllowance (D17), otherEpoch
  (section 2), chargedPeriod and grantSpent (manifest answers, c3's), staleIndex (only a precheck sets it, and
  precheck is exempt), code, status, retryLater, overPlan, stoppedBefore, unsure. sealedHash and unchanged arise on
  no c2c pool answer; c3, which adds the pool's manifest, ok and unchanged answers, must revisit this list
  (weakest premise: that nothing c3 adds needs a key this list moves), so `threw` (the catch's "the snapshot failed unexpectedly (CODE)") and the
  default-field `failed` paths such as `usable(tEnd)` (:1206) get it too. An answer BEFORE `past` (the fails before
  the refusals, and the `input` refusals themselves) keeps its own sentence as `because` and in `pool.because`
  (review 11 N5): those sentences are today's fixed texts or name an input field, never a hex name, and say what the
  caller passed wrong. `precheck` keeps today's sentence (backuprun reads `ok === true` as a stored
  snapshot, backuprun.js:290; review 1 W5, review 2 N9), `added` empty (no weekly chunk is stored in pool mode), and carries
  `pool: { end, because, code?, why? (predict only), moved?, measuredStop?, newPeriod?, grantedPeriod?, tooLarge?,
  personActs?, pendingDemoted? (noManifest only), stored? (noManifest only), fallThrough, reason, bucketPrefix,
  charge, demoted }`, the one full shape (review 6 N8, review 12). `state.pool.past` and `state.pool.demotedNames`
  are internal and STRIPPED from every answer (review 12 N4: the default merged over state.pool would otherwise carry
  them). On every ending after `past` except `precheck`, the flags `newPeriod`, `grantedPeriod`, `tooLarge` and
  `personActs` go under `pool.*` ONLY, never top-level, as `measuredStop` does (D17, the coordinator's call on
  review 12 W3): top-level newPeriod and grantedPeriod drive backuprun's one granted-week retry (backuprun.js:313-316),
  and top-level tooLarge and personActs drive backuptick (backuptick.js:220-227: personActs skips the backoff and
  the person is told the because, which the wrapper has replaced with the fixed sentence). `precheck` keeps today's
  top-level flags:
  - `end`: one of `input`, `precheck`, `predict`, `gate`, `choice`, the extend pass's ends (`weekly`, `access`,
    `moved`, `poolOff`, `member`, backuppoolextend.js:34-46), `budget` (also the pass's remaining below weeklyCost,
    section 6), `regate`, `deadline` (section 4), storeBatch's ends (`weekly`,
    `access`, `breaker`, `rotate`, `budget`, `newPeriod`, `moved`, `poolOff`, `member`, backuppoolwalk.js:20-30), the
    snapshot's own (`newPeriod`, `tooManyPieces`, `tooLarge`, `nothing`), `noManifest`, `threw`, `failed`.
  - `moved: 'epoch' | 'bucket'` on every `moved` ending (review 1 W14): endOf folds both into `moved`
    (backuppoolextend.js:72-73), and storeBatch reads answers through the same endOfAnswer (backuppoolwalk.js:117),
    but the parent rotates on a bucket change and never on an epoch change (section 1, "An EPOCH that differs from the
    block is not a rotation"). endOf gains a `moved` field (`'epoch'` when `out.otherEpoch !== undefined`, `'bucket'`
    when `out.otherBucket`), extendPass's and storeBatch's `stop` carry it, and c2c copies it.
  - `fallThrough: true` on EVERY pool-mode answer except `precheck` (D2). takeSnapshot adds the default
    `{ end: 'threw' | 'failed', because: <the answer's own because, before the fixed sentence replaces it>,
    fallThrough: true, reason: 'failure' }`, MERGED
    OVER `state.pool` (so it carries the run's bucketPrefix, charge and demoted; review 2 N10, review 3 N12), to any
    pool-mode answer that carries no `pool`, so a fail path nobody marked still falls through.
  - `demoted` (review 3 W3, review 5 W1): the number of distinct pool names demoted in the run by an extend, the size
    of ONE run-wide Set `state.pool.demotedNames` (starts empty; the answer reports its size, so a `threw` answer
    carries it too). Every extend answer adds to it, OK OR NOT, before branching on ok: extendPass demotes unknown and
    NoSuchKey names at once (backuppoolextend.js:115 `demote`, pushing to `done.demoted`) and its failing answers
    spread the same `done` (stop), so a pass that demoted and then failed still reports them; storeBatch's `demoted`
    (section 9) likewise. It counts extend demotions only, a DEPARTURE from parent P4's "demoted for any reason" (D15). Parent P4 (poolup-10544.md:26-29) has the pool run's write drop `sealed` whenever a name
    of the run was demoted; that write is c3's and d's, and this count is what they read. It counts names, not
    files: a file demoted by the names test (section 7) demotes no pool name.
  - Two weekly flags a pool ending does NOT set (review 3 N12): `overAllowance` (a pool 429 or backup_quota is a
    retryLater transient in extendPass and storeBatch, backuppoolextend.js:77, so it ends `weekly` and falls through;
    the weekly fallback then meets the weekly allowance and sets overAllowance itself, as today) and `otherEpoch` (a
    `moved: 'epoch'` ending falls through, and the weekly fallback's own grant refusal carries otherEpoch, which
    backupjob.afterSnapshot reads, backupjob.js:132; setting it from the pool answer too would have afterSnapshot
    read the same fact twice in one tick). Weakest premise: that the fallback always runs in the same tick after a
    pool ending and asks for a grant; slice d owns the first and must not skip it on `moved: 'epoch'`. The second does
    not always hold (review 11 N6): a fallback that reuses every chunk from its index (:1156-1162) or answers
    unchanged (:1215) asks no grant, so the epoch change goes unreported that tick. That is no worse than today,
    where a weekly run that asks nothing learns of it no sooner, and the next tick that asks does.
  - The fails before the pool refusals (section 1, :808-824) and the clock and context checks after them (:825-835,
    newPeriod at :835) carry that default, `fallThrough: true`, though the fallback fails them the same way (review 2
    N18): they cost no listing, so a repeat is a few microseconds, and :811 itself depends on pool input, so the
    uniform rule is cheaper than proving each one repeats. Weakest premise (review 6 C5): that slice d's fallback
    meets the same fail and answers it itself; a fail the fallback would NOT meet (only :811, which only pool input
    reaches) then correctly runs the weekly backup.
  - `reason`: `choice` only for `choice`, null for `precheck`, else `failure` (parent 2a: the weekly-mode reason).
  - `code` as the ending gave it (endOfAnswer's, backuppoolextend.js:70-91; storeBatch's, backuppoolwalk.js:99).
  - `bucketPrefix`: the run's POOL bucket (W10). `state.bucket` (the answer's `bucket`, the weekly index's) is never
    set from a pool answer: it is `input.bucket` when an index was given (:861, as today) and null otherwise, so
    withRun never reads a pool bucket as the weekly bucket changing (backupstate.js:543).
- A `precheck` ending keeps today's top-level flags where today's ending has them (`tooLarge`, `personActs`,
  `overPlan`, `stoppedBefore`, `overAllowance`; review 6 N9), so backuprun's and backuptick's reading of them does
  not change meaning. Every later pool ending carries its flags under `pool.*` only (D17).
- EXCEPT `measuredStop` (review 4 W5): backuprun keeps any `result.measuredStop` as the next run's prior stop
  (backuprun.js:292), and priorStop then refuses later weeks (backupsnapshot.js:953-959). A pool stop is measured on
  the pool's estimate (the real pool key length, no :1026 correction), which is not the weekly run's, so a pool stop
  followed by a fallback that fails for another reason would stop later weeks on a figure the weekly run never
  measured. So a pool answer NEVER carries a top-level `measuredStop`; the pool's is carried as
  `pool.measuredStop` for d to read if it wants it, and the one backuprun keeps is the weekly fallback's own. Weakest premise (review 6 C5): that
  slice d's fallback always runs after a pool stop and its own answer replaces the kept stop (a measuredStop, or a
  snapshot, which clears it, backuprun.js:293); if d ever ended a tick on a pool stop without the fallback, a real
  over-size plan would be re-walked every tick instead of being remembered. A
  `precheck` answer is today's pre-check answer unchanged and keeps its flags (priorStop's `stoppedBefore` is read,
  not measured, there).
- The `precheck` pool field carries `bucketPrefix`, `charge` and `demoted` too, as every pool answer does (review 4
  N13): `{ end: 'precheck', because, fallThrough: false, reason: null }` merged over state.pool. A storeBatch `newPeriod` ending carries `pool.newPeriod: true` too (review 1 N18), and
  `pool.grantedPeriod` (the grant's period) as the weekly walk's wrong-period grant does (:1031; D17): storeBatch's two
  newPeriod stops (backuppoolwalk.js:285, :321) gain a `grantedPeriod` field (g.period, g2.period), which c2c copies
  (review 2 N11). statEntries ride every answer as in c2b (:773-774), unchanged.

### 3. Listing as the weekly run lists, then prediction after today's pre-checks (W4)
- The listing (review 1 BLOCKER 1, review 2 B1): `fits()` (backupsnapshot.js:899) decides which company OPTIONAL
  roots are taken (listRoots, :617-620), and it reads `index.size`, as the chunk bound does (:938). With the index
  accepted in pool mode (section 1, D14), both are unchanged, so a pool run lists the same files and skips, and
  answers the same pre-checks, as the weekly run that would follow it with the same index.
- Then today's spend-nothing pre-checks in today's order, each answering today's sentence and flags plus `pool: { end:
  'precheck', fallThrough: false, reason: null }` in pool mode (D2): the index checks (:850, :859, :882, :886, each
  `staleIndex`), the listing's own fails (:901, :903-904), overPlan (:940-946), priorStop (:953-959), the allowance
  (:961-964) and the manifest over (:966). They run undiscounted: a DEPARTURE from parent 2e in this slice (D2).
- The prediction is placed after the manifest-over check (:966) and before `files` is declared (:967).
- scanRulesHash() moves from :1055 to just before the prediction (still once per run; c2b plan section 2, review 19
  N4), and its one value feeds both predictFiles and the entry builder. It stays computed in BOTH modes, under the
  same condition as today (`state.statEntries ? scanRulesHash() : null`, :1055): a weekly run with a poolNamingKey
  still writes statEntries and needs the hash (review 15 N6); only the keyCache SEED below is pool-mode only. The tag is read ONCE here, with the build
  count: `builds0 = knownSetBuilds(); tag0 = knownSecretsTag(poolNamingKey)`. The walk's keyCache declaration (:1062)
  moves above the prediction and, in pool mode only (a weekly run keeps today's declaration and its lazy fill), is
  seeded `{ builds: builds0, tag: tag0, keys: new Map() }` (review 1 W4: without
  `keys`, scanKeyFor's `keyCache.keys.get` at :1067 throws, and startEntry's catch turns that into dropEntries), so
  one HMAC serves both while the set is not rebuilt.
- `nowMs = now()` read once, then `predictFiles(listed.files, table, { tag: tag0, rulesHash, maxText, floorMs:
  ctxManifestLock, nowMs, deadlineMs: input.pool.deadlineMs, now })`. Not ok (why table, deadline or input, carried as
  `pool.why`, review 12 N9) ends
  `predict`. The answer is checked once: `files.length === listed.files.length` and every `files[i].path ===
  listed.files[i].path` (predictFiles pushes one row per listed file in order, backuppoolpredict.js:65-79), else
  `predict`; the walk then reads row i for file i with no Map. The hooks receive FROZEN copies
  (review 8 N9, review 10 N5): the files and rows arrays are frozen slices, each row a frozen COPY with frozen
  copies of its `names` and `shortNames` (review 16 N9: since rowOf drops its slice, section 9, a row's `names` is
  the array statOf returned, and a test table that hands back its own objects,
  backupsnapshot-statentries2-10544.test.js:245, would have its internal arrays frozen by an in-place freeze; the
  walk keeps the unfrozen rows, and M1 records the copies), and `short` is a frozen copy;
  the listing's file objects are frozen copies holding exactly `{ path, size, dev, ino, mtimeNs, ctimeNs }` (dev
  and ino are BigInts) and NOTHING else (review 13 N8, review 14 N5): listFiles sets compressedOk (:330-331) and
  listRoots adds rel, rootReal, near, keepKeys and lineBlocks (:612 on), and rootReal is an absolute path, which a
  hook has no need of and must not be handed (one copy per
  file, about the listing's size again; they are built once for the gate and dropped when the last hook returns,
  and M1 measures them, review 12 N7). So no hook can
  reorder, shorten or rewrite what the walk reads, in sections 4 and 6 alike.
- N2 (c2b code review 2): predictFiles answers `{ ok: false, why: 'input' }` when nowMs or floorMs is not finite,
  checked at entry before any statOf, and its header (backuppoolpredict.js:10) names the new why. Today a NaN nowMs
  makes `lock <= nowMs` false for every lock (backuppoolpredict.js:49), so every PROVED name reads proved and a row
  reads FREE: the dangerous answer.

### 4. The gate hook (B1)
- `short = shortNamesOf(table, predictFiles' names, ctxManifestLock)` (section 5) is taken BEFORE the gate (review 2
  W2): the rows' `shortNames` leave out a PROVED name whose lock has lapsed (backuppoolpredict.js:49, `lock <= nowMs`
  is not short), while extendPass sends every PROVED name with a lock below floorMs, lapsed ones included
  (backuppoolextend.js:127). So the rows alone under-count what the pass will send.
- `await deps.poolGate({ files: <the frozen file copies>, predictions: <the frozen rows>, skipped: <frozen copies of listed.skipped>, skippedExtra:
  listed.skippedExtra, maxFile, keyLen, extendNames: short })` after the prediction and before the extend pass. The
  skipped copies (review 15 N5): the walk pushes the SAME objects of listed.skipped into its own skipped list
  (backupsnapshot.js:929-930, confirmed), so the view gets a frozen array of frozen shallow copies
  (`Object.freeze(listed.skipped.map((x) => Object.freeze({ ...x })))`) and the walk keeps the originals. keyLen
  is the pool key's byte length (section 1), which the manifest bound in slice d needs; skippedExtra (the skips past
  maxSkipped, backupsnapshot.js:274) and maxFile (:796, what chunksMax reads at :938) are what the weekly bound
  reads, so d's arithmetic can match it (review 4 N12). THE PRE-CHARGE RULE, stated in the view's contract: the pass is charged `short.length`
  objects and 0 bytes against the answer's worstCase before anything is sent (section 5), so a worstCase under
  `short.length` objects ends `budget` with nothing sent; d's worst case must count every name in `extendNames` once,
  lapsed ones included. The arithmetic is slice d's; c2c fixes only the call and the answer's shape.
- Answer: `{ go: true, worstCase: { objects, bytes }, weeklyCost: { objects, bytes }, remaining: { objects, bytes } }`
  with every count a safe non-negative integer (no null: storeBatch reads a null count as no limit, backuppoolwalk.js:101, :134-135, which no
  gate may ask for; D11), or `{ go: false }` (ends `choice`, reason choice). A throw or any other answer ends `gate`. `remaining` (the
  coordinator's call on review 15 W1) is the relay's figure the probe's slice d holds when it answers; a go without a
  valid remaining is a malformed gate answer and ends `gate`. c2c seeds the run's last remaining from it, with
  `chargeAtRemaining` `{ objects: 0, bytes: 0 }` (nothing is charged before the gate answers), so every roomLeft test
  (sections 6 and 7) has a figure: before round 15 a pass that sent nothing left the last remaining null and the
  roomLeft test was skipped, so a walk re-gate could raise worstCase past the fallback's room unchecked.
  Nothing is sent before the gate answers go. `worstCase` (the gate's and every regate's) is a RUN TOTAL, including
  what is already charged: run.charge is cumulative and storeBatch's charge compares `c.objects + objects` with
  `w.objects` (backuppoolwalk.js:134-135), so a regate answering only the cost still to come would end `budget` at
  once (review 7 N6).
- The deadline once more (review 3 N14): the parent bounds "the whole pre-gate stretch" by 10 minutes, and
  predictFiles checks `deadlineMs` only while it predicts. After the gate answers go, `now() > deadlineMs` ends
  `deadline` (fallThrough, reason failure) with nothing sent, so a gate hook that waited (d's probe is a relay
  request) cannot start the pass on a prediction older than the bound.
- The room after the gate (the coordinator's call on review 16 W1): after the go and the deadline check above, the
  run ends `budget` with nothing sent unless `roomLeft(remaining, { objects: 0, bytes: 0 }, { objects: 0, bytes: 0 },
  worstCase, weeklyCost)` passes, that is, for each of objects and bytes, `remaining.x >= weeklyCost.x +
  worstCase.x`. This IS parent 2e's pool-mode condition ("POOL MODE only if: worst case + full weekly cost both fit
  in the probe's `remaining`", poolup-10544.md:299), held by c2c rather than trusted to d. Without it the gate's go
  was held only to the pre-charge (short.length against worstCase, section 5), and extendPass sends up to 500 names
  (backuppoolextend.js:129-132) before any relay remaining is seen by this run.
- NO HOOK IS AWAITED WITHOUT A LIMIT (review 6 W4): the gate is raced against a timer of
  `Math.min(Math.max(deadlineMs - now(), 0), 2147483647)` ms (review 7 N5: setTimeout turns a delay over 2^31 - 1
  into 1 ms; a never-settling gate ends `deadline`), and every regate (after the pass and in the walk) against a fixed
  POOL_HOOK_MS, 2 minutes (`deps.poolHookMs` for tests), ending `regate`. The timers use the real setTimeout, are
  cleared when the hook settles, and a hook that settles after its race was lost is ignored. Weakest premise: that
  d's regate arithmetic never needs a relay round trip longer than 2 minutes; it is local arithmetic over the
  answer it is given, so it should need none.

### 5. The extend pass, charged before it is sent (W3, W6)
- A new export `shortNamesOf(table, predicted, floorMs, pause = () => new Promise((r) => setImmediate(r)))` in
  backuppoolextend.js, async: the distinct predicted names whose entry is PROVED with a lock below floorMs, in
  first-seen order, awaiting `pause()` every 5,000 names (review 9 N8). extendPass REPLACES its loop at
  backuppoolextend.js:121-128 with `await shortNamesOf(table, predicted, ctx.floorMs)` (the default pause), so there
  is one filter, not two copies (review 10 W2). c2c calls it with the walk's pause before the gate and hands the
  answer `short` to extendPass as its predicted list, over which the same filter runs again (it only drops names, so
  it answers `short` unchanged). Its time at MAX_FILES is recorded in M1.
- `run = { charge: state.pool.charge, worstCase, weeklyCost }` from the gate (storeBatch's shape,
  backuppoolwalk.js:13-17), worstCase and weeklyCost as FRESH objects holding the validated counts
  (`{ objects: a.worstCase.objects, bytes: a.worstCase.bytes }`), never the hook's own objects (review 16 N7:
  storeBatch reads run.worstCase at every charge, backuppoolwalk.js:133, so a hook that kept and later changed its
  answer would change the run's limits unchecked); the same for every re-gate go (section 6). The pass is charged `short.length` objects BEFORE it is sent; a charge past worstCase ends
  `budget` with no request sent. After it, the names it did not ask are refunded (`short.length - r.asked.length`,
  as storeBatch's own extend does, backuppoolwalk.js:161-164): asked is an upper bound on the relay's charge
  (backuppoolextend.js:10-14).
- `extendPass({ macRequest, fetch, now }, table, short, { owner, bucket:
  state.pool.bucketPrefix ? { prefix: state.pool.bucketPrefix } : null, epoch, floorMs, weeklyCost: run.weeklyCost })` (D16; review 7 N4). Not
  ok ends with its `end`, `code` and `moved`.
- W6: a returned `r.bucketPrefix` (set only when the caller gave none, backuppoolextend.js:147) becomes
  `state.pool.bucketPrefix` before the first storeBatch, which gets it as `ctx.bucket`. It is copied from EVERY
  answer, before branching on `ok` (review 3 W2): extendPass's failing answers carry it too (the same `done` object,
  backuppoolextend.js:147), so a pass that fixed the bucket and then failed still reports it.
- Every pass answer, ok or not, adds its `r.demoted` to `state.pool.demotedNames` before branching (section 2, review 5
  W1).
- `ctx.weeklyCost` (D16, the coordinator's call on review 5 W2): extendPass takes an optional `ctx.weeklyCost` and,
  after each passing batch of EXTEND_BATCH (500) names but the last (backuppoolextend.js:129-132), stops before the
  next batch unless `batchFits(remaining, next.length, weeklyCost)` (the coordinator's call on review 15 W2; it
  fails closed on any null field, review 16 W3, while the exported lowLeft KEEPS today's null-as-no-limit,
  backuppoolwalk.js:140, for c2a's callers and tests):
  `remaining.objects - next.length >= weeklyCost.objects` and `remaining.bytes >= weeklyCost.bytes`, with `next` the
  batch about to be sent and `remaining` the last answer's figure; a null figure (the relay always sends one,
  backup.rs:1712-1716 on origin/main, so only a fake omits it) fails closed. Bytes are not reduced by the batch
  because the relay charges an extend one object per known name and 0 bytes (`take_quota(..., known.len() as i64,
  0, ...)`, backup.rs:1791-1799 on origin/main, confirmed). The round-5 form, `lowLeft(remaining, weeklyCost)`, let
  the next batch itself spend the fallback's room. batchFits is pure, beside lowLeft (both DEFINED AND EXPORTED IN
  backuppoolextend.js, review 6 W1: backuppoolwalk.js already requires backuppoolextend at the top, :58, so a
  back-require would hand one side an empty exports object; backuppoolwalk imports lowLeft from it, section 6), with a new end `budget` and its because, carrying `done` as every stop does (asked, demoted, remaining,
  bucketPrefix). The check sits at the END of the loop body, after the per-batch access checks
  (backuppoolextend.js:191-194), so an all-403 batch still ends `access`, not `budget` (review 6 N14). Before it
  returns `budget` it runs the END-OF-PASS 403 test (:200, the coordinator's call on review 18 N7): every request so
  far answered 403 ends `access`; otherwise the denied names are demoted as :201 does (a failed journal write ends
  `weekly`), then `budget`. So a D16 stop never pre-empts the pass's own 403 rules (:196-201). c2c passes the
  gate's `run.weeklyCost`, and storeBatch passes `run.weeklyCost` to its in-walk extendPass too (the coordinator's
  call on review 7 W2, not a departure: the same D16 rule; an in-walk extend can exceed 500 names, for example after
  a scan-rules-hash change unpredicts every file, and storeBatch reads remaining only after the whole extendPass
  returns, :179). A `budget` from the in-walk extend flows out through storeBatch's existing stop (:169, which
  forwards r.end). Absent, extendPass behaves as today (its own tests). The end list in section 2 already holds
  `budget`.

### 6. The re-gate after the pass (B2)
- Always called once after a passing extend pass: `await deps.poolRegate({ phase: 'pass', demoted, asked,
  remaining, chargeAtRemaining, charge })`, where `chargeAtRemaining` is a copy of run.charge taken when that
  `remaining` was read (for the pass: right after the pass's refund, since nothing is charged after its last answer) (review 8 N4: remaining is the relay's figure at that moment, and d judges a raise against
  remaining minus what was charged since, charge minus chargeAtRemaining); when the pass carried no figure, both are
  the run's last remaining and its charge, the gate's seed `{ 0, 0 }` at first (section 4, review 15 W1):
  - `demoted`: `{ path, row, kind: 'pass' }` (the field is `kind`, not `why`: review 19 W1, see the rule after this
    list) for every row with `predicted && allProved` holding a name in `r.demoted`
    (only those rows were costed below their upper bound, parent 2e); one pass over the rows with a Set of r.demoted,
    yielding through the walk's pause. Each path so reported goes in a run-local `reported` Set keyed by kind: a row
    is reported at most once PER KIND per run (review 2 N14, narrowed by the coordinator's call on review 8 W1), so
    the walk's names test still reports a path the pass already reported;
  - `asked`: `r.asked.length` (review 1 N17: `remaining: null` alone is ambiguous, since extendPass also writes null
    when the relay's answer carried none, backuppoolextend.js:144);
  - `remaining`: the pass's last passing answer's figure when the pass asked anything and it is a FULL figure (both
    fields integers, as section 7; review 17 N3), otherwise
    the run's last remaining (the gate's, section 4; review 15 W1); never null now. When the pass sent nothing
    extendPass carries no `remaining` key at all, and `asked` (0) is what says so: the view then has the gate's
    figure with chargeAtRemaining `{ 0, 0 }`. This DEPARTS from the c2b carried item "regate given null remaining
    when the pass sent nothing" (poolwire-10544.md:171; D18): a null left the room test with no figure (review 15 W1);
  - `charge`: a copy of run.charge.
  NO NEW `why:` OR `refused:` STRING LITERAL GOES INTO backupsnapshot.js, COMMENTS INCLUDED (review 19 W1):
  web.personalbackup-job-7404.test.js:105 reads every match of `/(?:why|refused): *((?:[^,\n]*?\? *)?)(['`])(...)\2/`
  in that file (and backupscan, backupsessions, backupagy, :94) as a person-facing skip reason that must map to plain
  words or sit in MAY_FALL_BACK (:118-121), so `why: 'pass'` would red it. Hence `kind` for the demotion entries
  (the coordinator reports c2a met the same test and made the same rename), `pool.why` on a predict ending is assigned from the
  callee's variable (`why: r.why`, with no `?` and quote after it on the line, since the pattern also reads a
  ternary of literals), never a quoted literal, and nothing is added to MAY_FALL_BACK. Grep of this plan for every
  `why:` it adds to backupsnapshot.js: the two demotion entries (now `kind:`) and pool.why (a variable); the
  `why: 'input'` of section 3 is backuppoolpredict.js's, which the test does not read.
  EVERY re-gate view, pass and walk (review 18 W2): `remaining` and `chargeAtRemaining` are frozen copies made for
  that call (c2c's kept pair is read by roomLeft right after, so a hook must not be able to change it), `charge` is
  a frozen copy, and each `demoted[].row` is the SAME frozen row copy the gate got (section 4), never the walk's
  unfrozen row.
- The answer has the gate's shape WITHOUT `remaining` (review 16 N5): a re-gate makes no relay call (section 4), so
  it has no fresh figure; `remaining` is not required and is ignored if present, and the run's last remaining stays
  the one the relay answered. `go: true` replaces run.worstCase and run.weeklyCost with fresh copies of the validated
  counts (review 16 N7); anything else (go false, a throw, a malformed answer) ends `regate` before any upload.
- Then the pass's own remaining is held to the parent's rule (review 3 W1; parent section 3, a remaining below the
  full weekly cost ends the run), in its full form (the coordinator's call on review 14 W2): with R the last non-null
  remaining (seeded from the gate, section 4, so it always exists: review 15 W1), A its chargeAtRemaining, and
  charge, worstCase and weeklyCost the run's after the re-gate, the run ends `budget` with nothing granted unless,
  for each of objects and bytes (roomLeft and batchFits FAIL CLOSED on any null or non-integer field of any argument,
  review 16 W3: remainingOf passes null per field, backupupload.js:631-635, and `null - x` coerces to `-x`, so an
  unguarded formula would read a null as a figure),
  `R.x - (charge.x - A.x) >= weeklyCost.x + max(0, worstCase.x - charge.x)`: what the relay still has, less what
  this run charged since it said so, must cover the weekly fallback ON TOP of all this run may still spend. With
  worstCase equal to charge it is lowLeft (remaining below weeklyCost) adjusted for spend since. The plain lowLeft
  form, the round-3 rule, let a re-gate raise worstCase into the fallback's room, since storeBatch's charge compares
  only against worstCase (backuppoolwalk.js:132-138) and lowLeft on a grant acts only after its group (:287,
  :335; review 14 W2). The helper is `roomLeft(R, A, charge, worstCase, weeklyCost)` beside lowLeft in
  backuppoolextend.js. This is
  storeBatch's own lowLeft test on its in-walk extends (backuppoolwalk.js:140, :179), applied to the pass, which today
  nothing reads: without it a regate that says go lets the first group, up to IN_WALK_PUT (16) objects, be granted
  before lowLeft on that grant fires (:287, :335). The test is one shared helper: backuppoolextend.js defines and
  exports `lowLeft` as a pure function of `(remaining, weeklyCost)`, and backuppoolwalk.js takes it in its existing
  require (:58) in place of its closure's own (:140), so there is no require cycle (review 6 W1).

### 7. The walk in pool mode
- No weekly naming, sealing or uploading: the weekly `chunkName(namingKey, piece)`, `sealNamedChunk(memberPk,
  namingKey, piece)`, `pending`, `flush` and the index reuse (backupsnapshot.js:1145, :1156-1167, :1157 and :1162,
  :973-1047) are the weekly branch only. deps.uploadChunks and deps.uploadManifest are never called in pool mode, and
  `index.get` is never read there (D14).
- Per piece the pool name is the one c2b already computes (:1147), so one HMAC feeds poolNames, the stat entry and the
  item. The file entry's `chunks` are pool names (P1). A name already in `objects` or queued is not queued again
  (as :1156), so a name reaches storeBatch at most once per run.
- The estimate charges each distinct name `CHUNK_NAME_LEN + 6 + keyLen` (the REAL pool key length, known before any
  grant) in place of keyCharge (:1161); the weekly correction at :1026 never runs in pool mode.
- W5: an item is `{ name, seal: () => deps.poolSeal(memberPk, poolNamingKey, copy).object }` where `copy =
  Buffer.from(piece)` (chunkBuffer's pieces are subarrays of the whole file's buffer, backupformat.js:70); seal
  refuses a result whose `.name` is not the item's (cheap, as :1164). seal() may be called twice (backuppoolwalk.js:9-11).
  Every piece is copied, free ones too (a name PROVED past the floor, which storeBatch settles without sealing,
  :354; review 6 N12). Not skipped: a free item with no bytes would break the moment its entry changed between the
  walk and storeBatch's classify (a journal write by another batch's demotion), and the copy lives only until its
  batch is stored. The cost is recorded in M1 (the batch's copy bytes on an all-free tree). Weakest premise (review 8
  C3): that one batch of copies (at most batchBytes, 64 MiB) is an acceptable price on an all-free tree; if M1 shows
  the copy time dominating such a walk, the fix is a seal that re-reads the piece from the file, not skipping.
- Items are batched until their copies reach batchBytes (BATCH_BYTES, 64 MiB, backupsnapshot.js:95; plan review 1
  N12 of c2b). Peak held: one batch of plaintext copies plus storeBatch's IN_WALK_PUT (16) sealed objects
  (backuppoolwalk.js:60), about 128 MiB at 4 MiB chunks, plus the file being read; recorded in M1.
- A batch is also flushed at POOL_BATCH_ITEMS (10,000) items (review round 2 W4, a Build 01-01 deviation): an
  all-free tree's items count toward batchBytes with their small copies only, and M1 saw one batch of 500,000.
- PER-FILE DEMOTION in the walk (D4; the coordinator's call on review 8 W1): the names test runs on EVERY predicted
  row, not only allProved ones (review 10 N6: a predicted SKIPPED row has `names: []`, backuppoolpredict.js:42, so
  its file is demoted at its first piece). File i is demoted at its first piece k whose pool name is not
  `row.names[k]` (or k past the row's length), before that piece is queued (a file that walks FEWER pieces than
  its row, every walked one matching, is never demoted: intended, since its cost only goes down, review 19 N3), and
  reported as `{ path, row, kind: 'names', allProved: row.allProved }`, added to the pending demotion list unless
  `reported` already holds that path FOR kind 'names', even when it holds it for kind 'pass'. Reason: parent 2e prices
  the weekly fallback at the KNOWN cost of every predicted row, so a reload or a kept-stat edit that changes a
  not-all-proved row's names raises the weekly cost just as much, and d must re-price it; allProved tells d whether
  the pool cost rose too. This RESTORES the c2b carried item (poolwire-10544.md:168-169, "a file whose walk-time tag
  differs from it is a demotion the re-gate charges") that D4 had narrowed to allProved rows.
- A demotion still pending when the walk ends with no later storeBatch call (its file had no pieces left to queue,
  every one already queued or stored) is handed to c3 on the `noManifest` answer as `pool.pendingDemoted` (review 10
  N9): nothing was spent after it, but c3's manifest write and d's re-pricing must still see it.
- Before EVERY storeBatch call (mid-file flushes and the final one), a non-empty pending list is handed to
  `deps.poolRegate({ phase: 'walk', demoted, asked: 0, remaining, chargeAtRemaining, charge })` first (the same
  chargeAtRemaining rule: the charge copied when that last non-null remaining arrived; review 8 N4; since that
  figure arrives INSIDE storeBatch, at backuppoolwalk.js:179, :287 or :322, storeBatch returns it with
  `chargeAtRemaining`, section 9, and c2c keeps the pair together; copying run.charge after storeBatch returns would
  include later charges and err toward more room, review 9 W1), and cleared, where `remaining` is
  the last FULL figure seen in the run (the pass's, then each storeBatch answer's whose objects and bytes are both
  integers; a remaining with a null field never replaces the last full figure or its chargeAtRemaining, review 16 W3:
  the real relay always sends integers, `Amount { objects: i64, bytes: i64 }`, backup.rs:1307-1311 on origin/main,
  so a null field is only a fake's or a malformed answer's; storeBatch's own return rule is unchanged), or the
  gate's seeded figure when none was seen since (review 15 W1; review 1 N17, open question 2 adopted; review 2 W4: a batch whose names are all PROVED past the
  floor asks nothing, backuppoolwalk.js:354-360, and answers null, which must not replace a known figure). Its answer
  is read as in section 6, and, as after the pass (section 6), a go is followed by the same full test,
  `roomLeft(lastRemaining, its chargeAtRemaining, run.charge, run.worstCase, run.weeklyCost)`: short of room ends
  `budget` before that storeBatch is called (review 4 W1, review 14 W2: a raised weeklyCost or worstCase is otherwise
  first compared only after a grant's links are used, backuppoolwalk.js:287, :335, so one group of 16 could be
  granted and PUT into the fallback's room). So no item of a demoted file is sent under a worst case that did not count
  it. This DEPARTS from the parent (review 1 W8; D13).
- After EVERY storeBatch answer that carries a full figure (the coordinator's call on review 18 N8), before the next
  storeBatch call, demotion or not: `roomLeft(that figure, its chargeAtRemaining, run.charge, run.worstCase,
  run.weeklyCost)`; short of room ends `budget` before the next batch is sent. Without it the newest figure between
  calls met only storeBatch's lowLeft (remaining against weeklyCost alone), so a run could spend its remaining worst
  case into the fallback's room with no re-gate to catch it.
- storeBatch is called as `storeBatch({ macRequest, fetch, now, sleep }, table, items, { owner, epoch, period,
  floorMs, bucket, demotedBefore }, run)` with the ONE run object (charged in place across batches). `bucket` is
  `state.pool.bucketPrefix ? { prefix: state.pool.bucketPrefix } : null` READ AT EACH CALL (review 9 W4), so a
  bucket fixed by batch 1's grant (with none given and nothing to extend) binds batch 2; otherwise storeBatch would
  accept whatever the relay names next (backuppoolwalk.js:113-114) and otherBucket could never fire. An ok answer
  records each item's `{ key, lockedUntilMs }` from `proved.get(name)`, and an ok answer MISSING an item's name in
  `proved` ends `weekly` (review 10 N10: it would otherwise store undefined); c2c puts the Map on the `noManifest` answer as
  `pool.stored`, an object of `name: { key, lockedUntilMs }` (the coordinator's call on review 12 W1), which c3
  reads, and C20 asserts it (review 10 N11) (review 8 N12: c3 needs the lowest PROVED
  lock for the manifest's floor, as the weekly `added` entries keep key and lock together), in a run-local `stored`
  Map, and fills `objects[name] = key`. From EVERY answer, before branching on `ok` (review 3
  W2; storeBatch's stop carries bucketOut too, backuppoolwalk.js:99): its `bucketPrefix` (when not null) updates
  state.pool.bucketPrefix, its `demoted` (section 9) adds to state.pool.demotedNames, and its `remaining` (section 9),
  when not null, becomes the figure the next walk re-gate gets. Not ok then ends with its `end`, `code` and `moved`.
- `demotedBefore`: a Set of the pass's `r.demoted`, the same Set for every batch (section 9).

### 8. Endings after the walk (W9, and noManifest)
- During the walk, the plan's between-files stop (:1172) ends `tooManyPieces`, its measuredStop (:807) carried as
  `pool.measuredStop`, never top-level (section 2; review 6 W3).
- After the last storeBatch, in the code's own order (review 2 W7): (1) the estimate backstop (:1180) ends `tooLarge`
  (company) or `tooManyPieces` (plan); (2) the chunks loop (:1182-1188) is SKIPPED in pool mode: it reads
  `added.get(name) || index.get(name)`, every pool name misses both, and it would answer 'a chunk the manifest names
  has no stored key' (:1186) on every run; the manifest's chunks are c3's; (3) `nothing` when
  `Object.keys(objects).length === 0`, judged in place of `chunks.length` (:1189); (4) `usable(tEnd)` (:1206), which
  answers `failed` with the default pool field (review 4 N14); (5) the period check (:1207-1211) ends `newPeriod`
  with `pool.newPeriod: true` (D17); (6) `noManifest`: every batch stored, no manifest sealed or asked for (c3
  adds it), fallThrough, carrying `pool.stored` (below) and `pool.pendingDemoted`.
- No EMPTY storeBatch call is ever sent (review 12 W2): the final flush calls storeBatch only when items are queued,
  and a pending demotion with no later call is carried on the answer (section 7).
- Every ending after the gate says go, throws included, falls through (section 2). storeBatch and extendPass never
  reject (backuppoolwalk.js:6, backuppoolextend.js:106-107), and a throwing seal is caught inside storeBatch
  (backuppoolwalk.js:374-376) as `weekly`; a throwing gate or regate is caught in c2c; any other throw (a throwing
  scan: the walk calls it outside any try, :1133) reaches takeSnapshot's catch and answers `threw`.

### 9. storeBatch and extendPass changes
- `ctx.demotedBefore` (c2a round 9 N1): `demotedOnce` (backuppoolwalk.js:158) starts as
  `new Set(ctx.demotedBefore || [])` (refused, `weekly`, if given and neither a Set nor an Array: a string is
  iterable and would seed its characters; review 4 N16). Weakest premise (review 6 C5): that no caller passes another
  iterable on purpose; c2c passes a Set, and a refused one ends `weekly`, the safe side, so a caller that did would
  see every batch fall through and notice. So a name the extend pass demoted,
  proved again by a HEAD and demoted a second time by the in-walk extend, is `access` at that second demotion (P3: one
  extend, plus the HEAD-proved name's extend), with no third /extend of it. The header (backuppoolwalk.js:12) names
  the field.
- `chargeAtRemaining` (review 9 W1): storeBatch returns, beside `remaining`, a copy of run.charge taken at the moment
  it recorded that figure (after the grant's or extend's own charge and refund), or null with a null remaining.
- `remaining` (open question 2 adopted): storeBatch returns, on every answer, the last NON-NULL `remaining` a grant
  or extend answer gave it (g.remaining at backuppoolwalk.js:287, g2.remaining at :322, r.remaining at :179), or null
  when none did (review 5 N9): an extend that asked nothing carries no `remaining` key at all (undefined), and an
  answer with a null figure must not hide an earlier real one, as c2c's own walk rule (section 7) already keeps.
- `moved` (section 2): endOf and the stops carry it, at all FOUR forwarding sites (review 3 N10, review 5 W3):
  extendPass's stop; storeBatch's stop; storeBatch's in-walk extend, which today forwards only `r.end, r.because,
  r.code` (backuppoolwalk.js:169); and storeBatch's `refused` (:117), which destructures only `{ end, code }` from
  endOfAnswer and serves the grant (:280), the regrant (:319) and, through headRefused (:120-128), the pool-head
  answer (:206). Each gains `moved`; `stop` takes an extra-fields object for it. `grantedPeriod` (section
  2): storeBatch's two newPeriod stops.
- `demoted` (review 3 W3, review 5 W1): storeBatch returns, on every answer (ok and stop alike), `demoted: [...]`,
  every in-walk extend answer's `r.demoted`, OK OR NOT, taken before the `if (!r.ok)` return at
  backuppoolwalk.js:166-170 (today a failing extend returns there, before demotedOnce.add at :175, so its demotions
  would be lost), less any name in `ctx.demotedBefore`, so no name is counted twice. NOT the names added to
  demotedOnce at :173-175 (review 9 N5): those include names left short because table.prove answered false
  (backuppoolextend.js:176-178), which no extend demoted, and every real extend demotion is already in r.demoted, so
  counting them would break D15. The header (:18) names the
  field.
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
  it becomes `e.names`, halving the rows' array memory. Premise (review 6 N13): the real table's statOf returns a
  private copy (backuppooltable.js:553); test tables that hand back shared objects
  (backupsnapshot-statentries2-10544.test.js:245) then share the array with the row, which is harmless because no
  caller of predictFiles writes a row's names. This slice ADDS to predictFiles' header (backuppoolpredict.js:1-15,
  which says nothing of it today; review 14 N4) that a row and its arrays are read-only to the caller.

### 11. Reachability, the scan-rules list, and production
- engine.reachable.test.js (at the repo root, not engine/; review 2 C8): EVERY discharged excuse is removed alike,
  since an excuse is a claim (:362): storeBatch and predictFiles and extendPass (called from backupsnapshot now, and
  extendPass already from backuppoolwalk.js:162), askPoolGrant (backuppoolwalk.js:277), putPool (:298), askPoolHead
  (:205), headPool (:220), headProves (:223), askExtend (backuppoolextend.js:132) and putRetention (:169). The rest of
  the pool excuses stay: readHeader, startTable, loadTable, sealCapFor (the table load is slice d's), storedMatches,
  poolListsUsedUp, poolBatchesOf and askManifestPool; none has a caller outside its own module today. Four of them
  say "the walk uses it in slice c of .claude/plans/poolup-10544.md", which is false after c2c (review 4 W7), and are
  REWRITTEN: poolListsUsedUp (:35), poolBatchesOf (:36) and askManifestPool (:40) name c3's manifest phase as their
  caller; storedMatches (:33, backupupload.js:1029) names the inline duplicate in storeBatch
  (backuppoolwalk.js:300) and the slice that will either call it there or remove it. Rejected: have storeBatch call
  storedMatches now, which changes c2a's tested breaker for no behaviour gain in a slice that adds no PUT path.
  Weakest premise (review 8 C3): that the two stay equivalent (storedMatches at backupupload.js:1029 and the inline
  test at backuppoolwalk.js:300, both a lower-cased ETag equal to the seal's MD5); a change to either alone lets them
  drift, which is why the excuse names the other. Nothing checks EXCUSED for staleness (findOrphans skips it; only TRIAGED has a comes-off test,
  engine.reachable.test.js:812), so this is by hand and the PR lists the ten.
- sourcehash-10544.test.js (review 1 W3): backupsnapshot is a SCAN_RULES_MODULES module (sourcehash.js:18), and the
  test fails on any direct require of one that is neither listed nor in EXEMPT (sourcehash-10544.test.js:49-58). Its
  new direct requires go in EXEMPT with their reasons: `backuppoolwalk` (it stores sealed bytes that the walk already
  named and sized; it never decides a file's bytes, names or sealed size) and `backuppoolextend` (it extends locks of
  names already decided; it reads no file bytes). Both are required at the TOP of backupsnapshot
  (review 10 N15: the round-1 reason for lazy requires was false; backupsnapshot already requires backupupload at
  :55, and neither new module loads backuppooltable, backupstate or store, so the fresh-process load test,
  backupsnapshot-statentries2-10544.test.js, c2b review 19 W1, holds either way). The load test is what guards it. That test (backupsnapshot-statentries2-10544.test.js:255-262) requires only backupsnapshot and
  backuppoolpredict (review 2 N15): it also requires backuppoolwalk and backuppoolextend in the child and keeps
  asserting none of the three is loaded.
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
- d also owns the name table's COMPACTION in a pool run (parent section 1, NAME TABLE: compacted every 5 minutes and
  at the end of a pool run or a fill, poolup-10544.md:126, :176; review 9 N7): it loads the table and runs the run,
  so it compacts around takeSnapshot's call. c2c only journals through the table's writers.

## Decided
- D1: the snapshot RETURNS on every pool ending and the caller runs the weekly fallback, rather than switching to the
  weekly walk inside the same call. The weekly run needs what pool mode never uses (the index for naming and reuse,
  lastSealed), and one answer per mode keeps P4's "unchanged in what it spends and decides" literally true. Rejected: an in-call switch,
  which would need two index states in one call. Weakest premise, stated at its real cost (review 1 N18): a
  fall-through after the walk reads and scans every file twice in one tick (at 500,000 files and tens of GB, the
  whole of a weekly run's read time again), not only lists it twice. Acceptable while the fall-through is rare; the
  pool's point is that it is.
- D2: `fallThrough: false` only for today's spend-nothing pre-checks (the index checks' staleIndex, the listing's
  fails, overPlan, priorStop, the allowance, the manifest over), and slice d takes such an answer as the tick's answer
  with today's flags and no second listing (open question 1 adopted). Reason: with the weekly index itself passed in
  (D14), the pool run lists the same tree and computes the same pre-checks as its fallback, byte for byte, so the
  fallback would refuse with the same sentence; a staleIndex answer reaches withRun, which drops the index
  (backupstate.js:542), so the next tick starts clean. Everything else in pool mode falls through, and takeSnapshot's
  default is fall through, so an unmarked path errs to P4's side. Weakest premise: that d passes the fallback the
  same inputs in every field the pre-checks read (review 12 N8: the index, and also the prior stop, the roots,
  planGb, maxManifestJson and the budget), and that nothing changes the weekly index between the pool run and its
  fallback in the same tick (the pool run writes none; d's fallback re-reads the
  period record, parent P4) and that the tree does not change between the two listings (a change then only makes the
  fallback's own answer the one that counts).
  - A DEPARTURE from parent 2e, in this slice (review 2 W3). The parent's sentence in full: the pre-check "decides as
    it does today, and the pool only REMOVES cost from it" (the plan's previous quote kept only the first half). c2c
    runs today's pre-checks UNDISCOUNTED and takes them as a final refusal before the gate: a period whose weekly run
    would pass the allowance only because the pool stores fewer chunks is refused here as today. That is the cautious
    side (a pool run never refuses what the weekly would pass, and never passes what the weekly would refuse). The
    room for d: the discount belongs in the gate arithmetic, which is d's, and d may move the allowance and manifest
    pre-checks after the prediction and discount them there; then those two become fallThrough true (the weekly
    fallback would refuse them) and this bullet is rewritten. Weakest premise: that no real period sits between the
    discounted and undiscounted figure often enough to matter before d lands; with no production caller until d
    (section 11) it cannot cost a real run in this slice.
- D3: hooks in `deps`, data in `input.pool`, as the snapshot already splits them. Weakest premise: slice d may need
  more in the gate's view; adding a field costs nothing. One it may need is the index's size (this period's earlier
  chunks, which the weekly bound counts): the view has no index.size (review 18 N10), and d passes input.index to
  the snapshot itself, so it holds that figure already; if it does not, the field is added then.
- D4 (a DEPARTURE from the c2b plan's "a file whose walk-time tag differs from it is a demotion", poolwire-10544.md
  :168-169): a file is demoted when its walked pool names stop matching its predicted names, whatever the tag. Equal
  names are equal pieces (HMAC under one key), so equal sealed sizes and equal table entries: the predicted cost holds
  exactly, and a reload that changes no masked byte costs nothing. A tag-based demotion would demote every remaining
  file on any rebuild and could flip a run to fallThrough for no cost change; a changed tag that does change bytes is
  caught by the names. The demotion is still before anything is spent on the differing piece: it is queued only after
  the check. Since round 8 the test covers every predicted row with names, not only allProved ones (section 7), which
  restores the c2b item's reach while keeping its names-not-tags test. Weakest premise: that pieces before the first
  differing one cost what the gate charged (they are predicted names, settled by the pass or listed).
- D5: the pool owner is `${ctx.org}/${ctx.member}`. restore requires a pool key's first two segments to be org and
  member (restorefetch.js:69-71), and the relay builds every pool key as `{org}/{account}/{epoch}/pool/{name}`
  (kosmos-relay coordinator/src/backuppool.rs:26 on origin/main, pool_key), so a pool key whose account segment is not
  ctx.member could never be restored by the restore already merged (open question 4 settled, review 1). The weekly
  path learns its owner from the first grant instead (backupsnapshot.js:887, :1024). Weakest premise: that the
  account the relay authenticates is the ctx.member backuprun builds (pair.member, backuprun.js:278). C3 pins only
  the Mac's half (the keys it asks under and accepts); the relay's half, that it authenticates that same account, is
  the relay's own (pool_key at backuppool.rs:26) and is checked in slice d's live run (review 10 N14).
- D6: a pool key longer than MAX_KEY_LEN ends `input`, rather than widening upperBound, which would change today's
  pre-check for every run. Weakest premise: such ids exist only in theory (real ids are short).
- D7: `noManifest` is c2c's terminal pool ending, so a complete pool walk falls through until c3. The pool chunks it
  stored stay PROVED in the table for the next run, so the spend is not lost. Weakest premise (review 3 CONVENTION 9): that the
  next run's table still holds them; slice d's table load and c2a's journal must keep a PROVED entry across runs
  (backuppooltable.js prove), and a table rebuilt fresh would re-prove them by HEAD at a HEAD's cost, not a PUT's.
- D8: the mid-walk re-gate runs once before each storeBatch call with every demotion pending, not once per file: it
  bounds the calls to the number of batches, and nothing is spent between a demotion and the next storeBatch call.
  Weakest premise (review 3 CONVENTION 9): that the walk sends nothing outside storeBatch; a later slice adding any relay
  request in the walk (a probe, a fill) must re-gate before it too.
- D9: one shared `shortNamesOf`, which extendPass itself calls in place of its loop (review 10 W2), and its answer
  `short` is the list handed to extendPass (review 4 N10). The filter is idempotent on its own answer, so what is
  charged is exactly what the pass may send. Weakest premise: that no table write lands between c2c's call and
  extendPass's (nothing journals between the gate and the pass); if one did, extendPass's second run of the filter
  could only DROP a name, so the charge errs high and the unasked refund returns it; C9 pins the list.
- D10: demotedBefore holds the PASS's demoted names only. Names are queued at most once per run (section 7), so no name
  reaches two storeBatch calls and no batch's demotions need carrying to the next. Weakest premise: that dedup; C19
  asserts a repeated piece across files is one item in one batch.
- D11: gate and re-gate counts must be concrete. storeBatch keeps its null-means-no-limit reading for its own tests.
  Weakest premise (review 3 CONVENTION 9): that d can always name a concrete worst case; if a relay answer ever carries no
  figure, d must pick a cautious number rather than pass null, since c2c refuses null (C6).
- D12 (withdrawn in review 1 W2): there is no numeric epoch to convert; see section 1.
- D13 (a DEPARTURE from the parent, review 1 W8): the parent re-gates only after the extend pass, and "a walk demotion
  past the running charge falls through" (section 3 RE-GATE and its check). c2c also lets the walk's re-gate RAISE the
  worst case for a demoted file when d's arithmetic says the fallback still fits. Reason: an all-PROVED file was
  charged one object per short name, so without a raise every edited-in-place file whose stat was kept (parent
  section 3's residual) and every name-changing reload ends the run as budget, which is the parent's outcome but costs
  the period its pool run for one file. Weakest premise: the `remaining` the raise is judged against is the last
  non-null figure seen (section 7): the gate's seeded figure when no later answer carried one (review 15 N8, W1),
  otherwise at least one answer old, so spend inside the current batch is unseen by it. The
  guard under it is storeBatch's lowLeft (backuppoolwalk.js:140) on every grant's and extend's own `remaining`, and
  its real residual (review 2 N16): lowLeft on a grant does not refuse that grant, it ends the batch only after the
  grant's links, already counted, are used (`let low = lowLeft(g.remaining)` at :287, acted on at :335). So a run can
  go past the point where the relay has weeklyCost left by up to one grant's group (IN_WALK_PUT, 16 objects, and
  their bytes) before it stops. That overshoot is c2a's and exists without D13; D13 adds only that the raised
  worstCase lets more groups start. Since round 14 every re-gate go, pass and walk alike, must also pass roomLeft
  (section 6: the relay's last remaining, less spend since, covers the weekly cost plus all the run may still
  spend). That does not make it impossible for a raise to take the fallback's room (review 15 W1: the round-14 line
  said it could never, which was false while the null-figure case skipped the test; the gate's seeded remaining now
  closes that case): what stays is spend the relay's last answer could not see, other devices' spend since it and the
  one-grant overshoot above, so a raise can use only room the relay last said was there. Since round 18 the same
  roomLeft also runs after every storeBatch answer with a full figure, re-gate or not (section 7, review 18 N8), so
  the newest figure is judged against all the run may still spend before the next batch. If review prefers the parent, the one-line change is: a walk re-gate may only
  lower worstCase or stop, never raise it.
- D14 (the coordinator's call on review 2 B1; a DEPARTURE from the c2b plan's carried item "input.index, lastSealed
  and handover refused in pool mode", poolwire-10544.md:171, review 3 N11: the index half is reversed, lastSealed and
  handover stay refused): pool mode ACCEPTS `input.index` and `input.bucket`, for the stale
  checks and counting only, never for naming. Today's checks at backupsnapshot.js:847-887 run unchanged, so a stale
  index answers precheck with staleIndex exactly as the weekly run would, and withRun drops it (backupstate.js:542);
  `index.size` then feeds fits() (:899) and the chunk bound (:938) directly, and the separate `input.pool.indexSize`
  of round 1 is dropped (nothing else needed it). The pool walk never reads `index.get` and the pool endings skip the
  chunks loop that does (:1182-1188, section 8), so no weekly key can enter a pool run's objects (P1). Rejected: keep
  refusing the index and make precheck fallThrough whenever the index is not empty (it spends a second listing every
  tick and still never drops the stale index itself). Weakest premise: that counting the weekly index in the
  allowance and the chunk bound is right for a pool run, whose own chunks do not add to the weekly index; it is, for
  this slice, because those checks stand for the weekly fallback (D2), but d's discounted pre-check must count the
  index and the pool's new names separately.

- D15 (review 5 C5; a DEPARTURE from parent P4, poolup-10544.md:26-29, "a name of the run was demoted for any
  reason"): `pool.demoted` counts extend demotions only. storeBatch's two `table.demote` calls
  (backuppoolwalk.js:189, :267) are not counted: both demote an entry that is PROVED, and at classify time every
  PROVED name is settled or short (:350-357), so a candidate or fresh name reaching them is never PROVED; P4's concern
  is a name the run relied on that the relay could not keep, which is the extend's demotion. CORRECTED in round 8
  (review 8 N8): both sites ARE reachable with a PROVED entry. An extend can leave a name PROVED and still short
  without demoting it (table.prove answering false, backuppoolextend.js:176-178, or table.demote answering false,
  :115), and storeBatch then sends it to cands with e.proved set (backuppoolwalk.js:176); a HEAD matching another
  seal reaches :189, and a HEAD finding nothing reaches :267. Weakest premise, restated: each of those demotions is
  followed in the same call by a new proof of that name (a HEAD proof or a PUT) or the run ends (a stop), so no name
  the run ends up relying on was demoted uncounted. The alternative, counting those two sites too, is one line
  each; it is not taken because it would count a demotion that is re-proved in the same call and drop `sealed` for
  nothing.
- D16 (the coordinator's call on review 5 W2, tightened on review 15 W2): extendPass stops between its batches of
  500 unless the last remaining, less the next batch's names, still covers weeklyCost (batchFits, section 5). Reason: the parent's rule is that a remaining below the full weekly cost ends the
  run, and another device spending while a long pass runs is exactly what it guards; without this, a 600-name pass
  sends its second batch after the relay already said too little is left. Rejected: naming it a residual. Weakest
  premise: that `remaining` after one batch reflects other devices' spend at all (the relay answers its own count at
  that moment; spend landing after the answer is seen only by the next one). This run's own next batch is counted
  before it is sent (review 15 W2: the round-5 form judged remaining alone, so the next batch could spend up to 500
  objects of the fallback's room), so what is left unguarded is only other devices' spend between the answer and the
  next batch, not a batch of this run's.
- D17 (the coordinator's call on review 12 W3): past `past`, every pool ending except `precheck` carries
  newPeriod, grantedPeriod, tooLarge and personActs under `pool.*` only, as measuredStop (section 2). Reason: each
  top-level flag drives a weekly-run behaviour (backuprun.js:313-316's one granted-week retry; backuptick.js:220-227's
  no-backoff and telling the person the because), and a pool ending that fell through must not spend or trigger
  them. Weakest premise: that slice d reads `pool.*` and decides the fallback's period itself (a pool `newPeriod`
  means the fallback must take the new period, which d does by building its context, not by backuprun's retry); if
  d forgot, the fallback would run in the old period and be refused, which is loud, not silent. Since round 14 the
  four are a subset of the wrapper's allowlist rule (section 2): every top-level key outside the nine moves.
- Residual beside D9 (review 12 N10): a name the pass leaves short because table.prove answered false
  (backuppoolextend.js:176-178) stays PROVED-short and is extended again by storeBatch's classify
  (backuppoolwalk.js:355, :359), a second charged object outside P3's named exceptions. It is safe (storeBatch's
  charge check ends `budget` before it is sent, :161), rare (a refused proof is a table fault), and not listed in
  the regate view; recorded here rather than fixed.
- D18 (the coordinator's call on review 16 W2, a DEPARTURE from the c2b carried item "regate given null remaining
  when the pass sent nothing", poolwire-10544.md:171): the pass re-gate's view carries the gate's remaining with
  chargeAtRemaining `{ 0, 0 }` when the pass sent nothing (section 6). Reason: review 15 W1, a null left roomLeft
  with no figure, so a walk re-gate could raise past the fallback's room. Rejected: keeping null for d and seeding
  only c2c's own test (two figures for one fact). Weakest premise: that d reads `asked === 0`, not a null
  remaining, as "the pass sent nothing"; the view has carried asked since review 1 N17 for exactly that.
## Where the parent and the code disagree, and the call proposed
- Parent section 3 WALK: an in-walk extend "batched at most 16 names with their sealed bytes held". c2a departed (one
  extendPass per batch, no bytes held, a demoted name goes round again; poolwalk-10544.md round 2 W2). c2c keeps c2a.
- c2b plan "Not in this slice": the known-secrets reload as a tag demotion. D4 replaces it with the names test.
- Parent section 3 RE-GATE only after the pass: D13 adds the walk's re-gate.
- Parent section 3 RE-GATE: "every name it turned back into a CANDIDATE now costs today's cost for its file". c2c hands
  the FILES (rows) to the re-gate, not the names. The PASS's re-gate gets only allProved rows, since the rest already
  cost their upper bound in the gate (parent 2e); the WALK's names test reports every predicted row with `allProved`
  beside it (section 7, D4, C34; review 14 N6). d's arithmetic must read it that way.
- Parent P4 lists no exception for today's pre-check; parent 2e says that pre-check "decides as it does today, and
  the pool only REMOVES cost from it". D2 reads the first half as the rule for the spend-nothing pre-checks (no
  fall-through), made sound by D14's accepted index, and DEPARTS from the second half in this slice: the pre-checks run
  undiscounted, and the discount is left to d's gate arithmetic (D2's departure bullet, with its weakest premise).
- The code folds an epoch change and a bucket change into one `moved` (backuppoolextend.js:72-73); the parent treats
  them differently. Section 2's `moved` field.
- Parent 2e prices a not-all-proved predicted file at its upper bound and adds nothing for extending. c2c's
  PRE-CHARGE RULE (section 4) charges the pass `extendNames.length` objects before anything is sent and asks d's
  worst case to count every name in `extendNames` once, lapsed ones and names of not-all-proved rows included
  (review 8 C2). Reason: extendPass sends every PROVED name with a lock below floorMs (backuppoolextend.js:127),
  whatever its row, and each is a relay-counted object; a worst case without them could be passed by the pass
  alone. The call: keep the rule; d's arithmetic adds the extends on top of 2e's per-file figure.
- Parent P4 drops `sealed` when a name was demoted "for any reason"; c2c counts extend demotions only (D15, with its
  weakest premise).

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
| lastSealed, handover refused in pool mode; the index accepted for stale checks and counting only (D14) | 1 | C1, C4, C28 |
| the extend pass's names (lapsed included) in the gate view, pre-charge rule (review 2 W2) | 4 | C8, C9 |
| the walk re-gate keeps the last non-null remaining (review 2 W4) | 7 | C14 |
| pool endings skip the chunks loop; nothing judged on objects (review 2 W7) | 8 | C17, C20 |
| a row is reported demoted at most once per kind (review 2 N14, as narrowed in review 8 W1; review 11 N4) | 6, 7 | C11 |
| grantedPeriod on a storeBatch newPeriod ending (review 2 N11) | 2, 9 | C17 |
| the pass's remaining below weeklyCost ends budget (review 3 W1) | 6 | C29 |
| bucketPrefix copied from every answer, ok or not (review 3 W2) | 5, 7 | C30 |
| demoted names counted for the sealed drop (review 3 W3) | 2, 5, 7, 9 | C31 |
| moved at the in-walk extend site; the deadline after the gate (review 3 N10, N14) | 4, 9 | C32 |
| regate given the gate's remaining and chargeAtRemaining 0 when the pass sent nothing (D18, review 16 W2) | 6 | C11 |
| noManifest with fallThrough | 8 | C20 |
| N2 predictFiles refuses non-finite nowMs or floorMs | 3 | C7 |
| N3 the listing's stamp strings in the memory check | 10 | M1 |
| N4 the sourcehash probe file out of engine/ | 10 | C22 |
| N6 the table path stored, not hashed per call | 10 | C21 |
| the same listing as the weekly run (review 1 B1, review 2 B1) | 3 | C4, C26 |
| moved split into epoch and bucket (review 1 W14) | 2, 9 | C17 |
| owner org/member | 1 (D5) | C3 |
| production unchanged: backuprun passes no pool | 11 | C24 |
| statEntries equal in pool and weekly mode | 7 | C25 |
| c2a round 9 leftover arms of storeBatch | 9 | C27 |
| no top-level measuredStop on a pool answer (review 4 W5) | 2 | C33 |
| every extend answer's demotions counted, ok or not; one run-wide Set (review 5 W1) | 2, 5, 9 | C31 |
| extendPass stops between batches on a low remaining (review 5 W2, D16) | 5 | C29 |
| moved at all four forwarding sites (review 5 W3) | 9 | C32 |
| a malformed pool bucket refused (review 6 W2) | 1 | C1 |
| no hook awaited without a limit (review 6 W4) | 4, 6 | C32 |
| lowLeft in backuppoolextend, no require cycle (review 6 W1) | 5, 6 | C29 |
| names test on every predicted row, reported once per kind (review 8 W1) | 6, 7 | C11, C34 |
| chargeAtRemaining in both re-gate views (review 8 N4, review 9 W1) | 6, 7, 9 | C11, C14 (j) |
| c2c passes the pass's demotions to every storeBatch (review 9 W2) | 7 | C20 |
| walk re-gate answers read in full (review 9 W3) | 7 | C14 (g)-(i) |
| the bucket read at each storeBatch call (review 9 W4) | 7 | C10 |
| demotedBefore Set or Array, in-call last non-null remaining, gate timer clamp, rowOf slice (review 8 N7) | 3, 4, 9, 10 | C35 |
| the real pool key length in the estimate, exposed by a hook (review 4 W6; rows merged, review 7 N8) | 7 | C16 |
| the in-walk extend stops between batches on a low remaining (review 7 W2) | 5 | C29 |
| D13: a walk re-gate may RAISE worstCase (review 13 W2) | 7 | C14 (k) |
| every re-gate go passes roomLeft, pass and walk (review 14 W2) | 6, 7 | C14 (f), C29 |
| the wrapper's allowlist of top-level keys (review 14 W1) | 2 | C17, C33 |
| a deadlineMs over 15 minutes ahead refused (review 14 extra call) | 1 | C35 (c) |
| the gate's go carries remaining; it seeds the last remaining with chargeAtRemaining 0 (review 15 W1) | 4, 6, 7 | C6, C14 (l), C29 |
| the gate's go held to roomLeft with zero charge, parent 2e (review 16 W1) | 4 | C29 |
| the stripped file copies in the gate view (review 17 N4) | 4 | C36 (c) |
| no new why: or refused: literal in backupsnapshot.js; demotions carry kind (review 19 W1) | 6, 7 | web.personalbackup-job-7404.test.js (existing), C11 |
| re-gate views get frozen copies of remaining, chargeAtRemaining and the gate's rows (review 18 W2) | 6, 7 | C35 (d) |
| roomLeft after every storeBatch answer with a full figure (review 18 N8) | 7 | C29 |
| a D16 stop runs the end-of-pass 403 test first (review 18 N7) | 5 | C29 |
| pool.past and pool.demotedNames stripped (review 18 N3) | 2 | C17, C18 |
| null fields fail closed in roomLeft and batchFits; a partial remaining never replaces a full one (review 16 W3) | 5, 6, 7 | C37 |
| fresh copies of worstCase and weeklyCost; frozen row copies; a re-gate's remaining ignored (review 16 N5, N7, N9) | 4, 5, 6 | C12, C35 (d) |
| the next extend batch must fit: remaining less the batch covers weeklyCost (review 15 W2) | 5 | C29, C37 |
| roomLeft and batchFits literal unit tests (review 15 W3, W4) | 5, 6 | C37 |
| frozen copies of skipped in the gate view; the rules hash in both modes (review 15 N5, N6) | 3, 4 | C36 (c) |
| a top-level newPeriod from :835 moved into pool.* by the wrapper (review 13 W1) | 2 | C17 |
| the excuses and EXEMPT lines, the load test (section 11) | 11 | C23 |
| one fixed person-facing because past the refusals (review 10 N13, review 11 W1) | 2 | C17 |
| pool flags under pool.* past the refusals (D17, review 12 W3) | 2 | C17, C33 |
| pool.stored and pool.pendingDemoted on noManifest; no empty storeBatch (review 12 W1, W2) | 7, 8 | C20, C36 |
| a missing proved entry ends weekly; the gate view's fields (review 12 N5) | 4, 7 | C36 |

## Checks to write
New files: engine/backupsnapshot-poolmode-10544.test.js (hooks and endings, through the seams) and
engine/backupsnapshot-poolmode2-10544.test.js (end to end with a fake relay and bucket). Each starts with
`'use strict';` and then `require('../test-support/tmpscope')` as its first require (review 20 N3: the guard
test-support.tmpscope-first-9104.test.js reds a test file that does not). The c2a test's fake relay
(backuppoolwalk-10544.test.js from about :73, `coordinator`) and its S3 bucket (`bucket()`, from about :38) move to
test-support/poolfake-10544.js, used by both it and the new files. It becomes a caller file for the orphan sweep
(engine.reachable.test.js:602 reads test-support/; review 10 N8), so it must not name an excused export such as
startTable or readHeader (that would read as a real caller while the excuse stays); it builds tables through the
tests' own helpers. The move takes `owner` and `epoch` as options
(review 6 N10: today OWNER is 'org1/acct1' at backuppoolwalk-10544.test.js:29, keyOf hard-codes epoch 1 at :32, and
the answers say `epoch: 1` at :94, :108, :121), defaulting to today's values so c2a's tests are unchanged; C3 and C20
pass `o1/m1` and ctx.epoch. The fake bucket also records, per PUT key, the `x-amz-object-lock-retain-until-date`
header it was sent (today it keeps the bytes and a boolean `retained`, backuppoolwalk-10544.test.js:39, :50), which
C20's `pool.stored` arm compares against (review 13 N5). The moved fake's default remaining (grant and extend)
becomes `{ objects: 990, bytes: <an integer> }` for the new files (review 16 W3: today it defaults to `bytes: null`,
backuppoolwalk-10544.test.js:121, which the fail-closed roomLeft would read as no room); c2a's tests keep null
bytes through an option (`nullBytes: true`), as their runs use null bytes (:142, :302); under that option grants
also keep NO default remaining (today a grant carries one only when `remaining` or `remainingSeq` is given, :95;
review 18 N5), so c2a's arms keep exercising the same lowLeft arm. The fake also gains `extendRefuseSeq` (review 18
N6): a per-CALL list of /extend answers, consumed one per request (an entry `null` answers normally), since `refuse`
applies to every request of a route (:80); C31 (i) uses it for its second batch's 503. In the move, the fake's grant and extension locks
follow the relay's rule (review 1 W11, review 2 N13, review 3 W8): `retain_until_at(now)` (kosmos-relay
origin/main coordinator/src/backup.rs:482-489), which is `retain_until_for(period end) = period end + 30 days + 15 minutes`
(backuppoolwalk.js:66-67, headLockOf), moved to the NEXT period's end when the grant is made within the period's last
LATE_GRANT_SECS (24 hours, :477), in place of today's `signedAt + 33 days` (backuppoolwalk-10544.test.js:88, :113), so
a lock is at or past ctxManifestLock on every weekday and a Sunday run sees the relay's later lock too; c2a's own tests keep their FLOOR-relative premises
through an option that keeps 33 days for them, asserted in their premise lines. Periods follow the clock (THIS_WEEK from
Date.now, as c2a round 4 B2 learned), deps.now in the end-to-end tests is the real clock, and every snapshot run that
expects stat entries passes `deps.statClock` far ahead (c2b's AHEAD), since a freshly written tree is racy otherwise.
A loaded known-secrets set is a PREMISE of both new files (review 3 W7): with none loaded knownSecretsTag is null
(secretmask.js:68), scanKeyOf answers null and predictFiles never calls statOf (backuppoolpredict.js:73), so every
row is unpredicted and the statOf-based arms prove nothing. Each file calls `setKnownSecrets([...])` at load, as
backupsnapshot-statentries-10544.test.js:21 does, and its first test is the CONTROL: a passing pool run over a tree
with a matching stat entry calls statOf at least once and predicts that file. C1's and C4's zero-statOf assertions
are meaningful only beside that control.
Each check names a mutant that must go red; the mutants are run by hand before each review round.
- C1 Refusals (in section 1's order, each input otherwise valid so only the arm under test can refuse): each of
  `input.pool` null, a string and an array; a lastSealed string; a hand-over; no poolNamingKey; a table missing each
  of peek/statOf/entry/names and each of the writers prove/demote/drop/addSeal/setAside (review 5 N10); a pool
  bucket that is a string and one of `{ prefix: 5 }` (review 6 W2); a
  non-function gate or regate; a non-finite deadlineMs; org and member of 128 characters
  each: each answers `ok === false`, `pool.end === 'input'`, `fallThrough === true`, charge zero, with zero macRequest
  calls, zero statOf calls and zero deps.now calls (the refusals run before the clock reads, :825), and none throws
  out of takeSnapshot. A poolNamingKey of 31 bytes answers `pool.end === 'failed'` with fallThrough true and the
  default pool field (:811 runs first). CONTROL: a valid pool input with a non-empty, current index is NOT refused
  (it reaches the gate). Mutants: drop the lastSealed refusal: red; read `input.pool.bucket` without the object check
  (a null pool throws before the try, or answers `threw`): red; the refusals moved after the clock reads (deps.now
  called): red.
- C2 (withdrawn, review 1 W2: checkBackupContext refuses a numeric epoch before pool mode runs).
- C3 Owner: the fake relay's keys are under `o1/m1`; the run reaches noManifest. CONTROL: the same relay answering
  keys under `o1/other` ends not ok before any PUT. Mutant: owner built from org and ctx.snapshot: red.
- C4 Pre-checks: for a stale index (each of :850, :859, :882, :886's cases), overPlan, priorStop, the allowance and
  the manifest over, a pool-mode run and a weekly run of the same tree with the same index give the same `because`
  and flags (`staleIndex` for the index arms), `pool.end === 'precheck'`, `fallThrough === false`, `pool.reason ===
  null`, and `pool.bucketPrefix`, `pool.charge` (zero) and `pool.demoted` (0) present (review 10 N7), and the
  table's statOf and the gate are never called. The allowance arm uses an index that tips it: a tree under CHUNK_ALLOWANCE
  alone refuses with an index of `CHUNK_ALLOWANCE - chunks + 1` entries both ways, and passes with an empty index both
  ways (the control). Size and cost (review 20 N4): CHUNK_ALLOWANCE is 200,000 (backupsnapshot.js:119) and the
  allowance counts index.size (:899, :938), so the tipping index holds about 200,000 entries, built twice (pool and
  weekly run). The seam allows it in memory: input.index is any Map (:847), so it is a Map built in the test, not on
  disk, each entry well formed for the stale checks it must pass (:849-860: a 64-hex name, a key keyOf accepts and
  unique across the index, :882, this member's key id, and backupEntryProblem clean); the checks yield every 50,000
  entries (:854), so both builds and walks should take seconds, not minutes; the time is read once when the test
  is written and, if over a few seconds, the arm moves to its own file. (listed.over is not tested here: it needs over
  500,000 files and listRoots passes MAX_FILES with no seam, backupsnapshot.js:597; review 1 N16.) Mutants: the
  prediction moved before the pre-checks (statOf called): red; precheck with fallThrough true: red; the index checks
  skipped in pool mode (the stale arm reaches the gate): red; the allowance check reading 0 for the index in pool
  mode: red.
- C5 Order: one call log across statOf, the gate, /extend, the regate, pool-head and pool grant: the gate precedes
  the first /extend, the regate follows the pass's last /extend and precedes the first pool-head or grant. Mutant:
  the gate after the pass: red.
- C6 The gate's answers: a throw, a go of 'yes', a null count, a negative, NaN, a missing weeklyCost, a missing
  remaining, and a remaining with a null or fractional count (review 15 W1) each end `gate`
  (reason failure); `{ go: false }` ends `choice` (reason choice); each with zero relay requests. Mutant: accept a
  null worstCase count: red; accept a go with no remaining: red.
- C7 Prediction: a table whose statOf throws ends `predict`; a deadlineMs already past ends `predict`. N2, unit on
  predictFiles: nowMs NaN, floorMs NaN and floorMs Infinity each answer exactly `{ ok: false, why: 'input' }`, and the
  CONTROL with finite values answers ok with allProved false for a lapsed lock. Mutant: drop the check (NaN nowMs
  rows read allProved true): red. The keyCache seed: a pool run over a tree with a keepKeys file and a plain file
  writes both stat entries and no statEntriesDropped. Mutant: the seed without `keys` (review 1 W4): red.
- C8 W3: with worstCase.objects one below the short count, the run ends `budget` with zero /extend requests; at
  exactly the short count the pass is sent. With 600 short names and a transient on the first /extend answer (a 503,
  reached), pool.charge.objects is 500 (100 refunded). The gate view's `extendNames` equals the names the pass then
  sends, and holds a lapsed PROVED name that no row's `shortNames` holds (review 2 W2). Mutants: charge after
  sending: red; no refund: red; the pre-charge from the rows' shortNames (the lapsed name uncharged): red.
- C9 shortNamesOf, against a LITERAL expected list (review 2 W5: a shared helper cannot disagree with itself, so a
  mutant inside it moves both sides): over a table holding, in this order, A PROVED at floorMs - 1, B PROVED at
  exactly floorMs, C PROVED with a lock already lapsed (below nowMs), D CANDIDATE, E unknown, and A again,
  shortNamesOf answers exactly `[A, C]`, and the real extendPass's one /extend request names exactly `[A, C]`.
  Mutants: `<=` in place of `<` (B appears): red; a lapsed lock left out as predictFiles does (C missing): red; no
  dedup (A twice): red.
- C10 W6: the fake relay's /extend answer names bucket X and its grant bucket Y: storeBatch ends `moved` with
  `pool.moved === 'bucket'`. The shared fake gains `grantBucket: '<segment>'` (review 4 N18), the bucket segment
  every grant names from the FIRST one on; today's `altBucket` switches only when `grants > 1`
  (backuppoolwalk-10544.test.js:85), so it cannot put the first grant in Y. CONTROL: grant under X reaches noManifest. Mutant: storeBatch not given the pass's bucket
  (it fixes Y itself): red. Two-batch arm (review 9 W4): no pool bucket given and nothing to extend, batchBytes so
  the walk makes two storeBatch calls, the fake's `altBucket` (the second grant under /bucket2/): the run ends
  `moved` with `pool.moved === 'bucket'` at the second batch; premise line: batch 1 made exactly ONE grant (altBucket
  switches on `o.grants > 1`, backuppoolwalk-10544.test.js:85; review 10 N4). Mutant: storeBatch's bucket read once before the walk
  (batch 2 given null, accepting /bucket2/): red.
- C11 The regate after the pass: the pass demotes N (unknown), which allProved file A and not-allProved file B both
  hold: the regate's demoted is exactly [A] with kind 'pass', asked is the pass's count, remaining is the pass's figure.
  A pass with no short names: the regate is called once with `asked === 0`, `remaining` deep-equal to the gate's
  figure and `chargeAtRemaining` `{ objects: 0, bytes: 0 }` (review 16 W2, D18). Per-kind dedup
  (review 2 N14, review 8 W1): when A's walk also differs from its row's names, the walk's re-gate names A once with
  kind 'names' (A appears exactly twice over the run's regate calls, once per kind), and a file whose names differ in
  two places is reported once. `chargeAtRemaining` equals the charge when the pass's remaining was read (review 8
  N4). Mutants: B included: red; in the first arm, remaining passed as undefined or as the gate's figure: red; in
  the no-short arm, null passed (the c2b item): red; no `reported` Set (A
  reported twice with kind 'names'): red; `reported` keyed by path only (A never reported with kind 'names'): red.
- C12 The regate's answers: a throw, go false and a malformed answer each end `regate` with zero grants and PUTs.
  A go with NO remaining (review 16 N5) is accepted and reaches noManifest; a go carrying a remaining far below the
  relay's is ignored (the run's last figure is kept, the run reaches noManifest). Mutants: remaining required: red;
  a re-gate's remaining adopted: red.
  Mutant: a throwing regate not caught (the run answers `threw`): red.
- C13 B2: the regate returns a worst case below the charge plus the first group's cost: the batch ends `budget`,
  `pool.end === 'budget'`, zero PUTs. CONTROL: the regate echoing the gate's worst case reaches noManifest. Mutant: the
  walk charging against the gate's worst case: red.
- C14 Walk demotion: (a) a predicted allProved file whose stat entry (set by hand to match its real stat and scan key)
  names other names is demoted, and the regate receiving it (phase 'walk', kind 'names') is logged BEFORE the
  storeBatch call whose items hold its first differing name, with the last storeBatch `remaining` as its remaining;
  (b) a predicted SKIPPED row whose file is now stored is demoted; (c) CONTROL: a file walked to exactly its predicted
  names is not demoted; (d) a known-secrets reload between prediction and walk (through deps.yielder, as c2b's tests
  do; the walk's pause is now also called by shortNamesOf and the pass-row scan, which shifts the yielder's call
  count, and the test author settles which call reloads, review 14) that changes no masked byte demotes nothing, and one whose new set holds a string in the file demotes it;
  (e) review 2 W4: batch 1 answers remaining R, batch 2 holds only names PROVED past the floor (asks nothing, answers
  remaining null), then a demotion before batch 3: that re-gate gets R, not null; (f) review 4 W1: a walk re-gate
  answering go with a weeklyCost raised above the last non-null remaining ends `budget` with zero grants for that
  batch (CONTROL, rebuilt on review 17 W2: the round-14 form, worstCase equal to the charge, is unbuildable, since
  storeBatch charges the group against worstCase BEFORE its grant, backuppoolwalk.js:261 then :277, so it ends
  `budget` with no grant, and raising worstCase then fails roomLeft when weeklyCost equals the remaining. With X the
  next group's objects and bytes exactly, the re-gate answers weeklyCost = `R - (charge - A) - X` and worstCase =
  `charge + X`: roomLeft holds at equality and the group's charge fits worstCase at equality, so the batch proceeds,
  shown by asserting the storeBatch spy WAS called for that batch and its grant asked, review 15 W3, not only by the
  run's ending, which an unrelated later stop could match; weeklyCost one higher ends `budget`); and
  an arm with weeklyCost equal to the remaining and worstCase ABOVE the charge ends `budget` with zero grants
  (mutant: lowLeft alone after a re-gate, the round-3 form: red). Mutants: the regate after the
  storeBatch call: red; a tag-based demotion in place of the names test (d's first half): red; the last answer's
  remaining taken as is (null in (e)): red; no lowLeft after a walk re-gate (a grant asked in (f)): red.
  Walk-phase answers (review 9 W3), the pass re-gate answering go each time: a walk re-gate answering (g) go false,
  (h) a throw, (i) go with a worstCase below the charge plus the next group's cost: (g) and (h) end `regate` and (i)
  ends `budget`, each with zero grants for that batch. Mutant: reading only weeklyCost from a walk answer (worstCase
  kept): red on (i). (k) D13, the RAISE (review 13 W2): a demoted file whose cost takes the charge past the gate's
  worstCase, and a walk re-gate answering go with worstCase raised to cover it (weeklyCost unchanged, the last
  remaining ample): the run reaches noManifest. CONTROL: the same re-gate echoing the old worstCase ends `budget`.
  Mutant: a walk re-gate that may only lower worstCase (min(old, new)): red. (j) review 9 W1: batch 1's grant answers remaining R, its in-walk extend then answers no
  remaining (the fake's new `extendRemaining: 'none'`, which omits the field; today it sends `o.extendRemaining ||`
  a default, backuppoolwalk-10544.test.js:121; review 10 N3), and a demotion before batch 2: that re-gate's `chargeAtRemaining` equals the charge right after the
  grant, not after the extend. Premise (review 11 W2): storeBatch's extend of names already PROVED-short runs in
  classify BEFORE any grant (backuppoolwalk.js:350-359), so the extend that must follow the grant is round's trailing
  extend of a NEW name PUT with a short `grantLockMs`; the arm's premise line asserts, from the fake's call log, that
  the one /extend of the batch comes after its one grant. Mutant: chargeAtRemaining copied after storeBatch
  returns: red. The same arm with outcomes (review 15 W3): the grant's R, the extend's charge and the re-gate's
  weeklyCost set so that `R - (charge - A)` is one object short of weeklyCost plus the remaining worst case only
  because of the extend's charge (with A taken after the extend it would pass): the run ends `budget` with zero
  grants for batch 2; CONTROL: the extend charging one object fewer (its batch one name smaller) proceeds, the
  storeBatch spy called. Mutant: A copied after storeBatch returns: red (batch 2 granted). (l) review 15 W1: every
  name of the tree is new (no short names, so the pass sends nothing and no answer carries a remaining); the gate
  answers remaining G; the demoted file is in batch 1 (review 18 N4: grants now carry the fake's default remaining,
  so after batch 1 a grant's figure would replace G; before batch 1 no grant has answered, so G is the only figure);
  a walk re-gate (after a demotion) raises worstCase so that G - charge is below weeklyCost plus
  the raise's extra: the run ends `budget` with zero grants. CONTROL: a raise that fits G proceeds, the storeBatch
  spy called. Mutant: the seed left null and the roomLeft test skipped on null (the round-14 form): red.
- C15 W5, in a child process with --expose-gc: a 32 MiB file of seeded BINARY bytes with NULs in its first 8 KiB (so
  looksLikeText is false, backupsnapshot.js:84-92, and maxText never applies) and `deps.scanFile` (the seam at :1053)
  stubbed to `{ action: 'store', data: buf }` (review 4 W2: the real scan of 32 MiB of text through secretmask is the
  slow, memory-hungry path the header at :75-79 measured, 14 MB at 2.5 s and 1.5 GB, and would measure the scanner,
  not the items; so no maxText change), with the premise asserted first on what the walk did, not on the row (an
  empty table predicts nothing, so the row's names are null): the file's stat entry is written and storeBatch
  received at least eight items for it, batchBytes 1 MiB, deps.poolStoreBatch keeping
  the FIRST batch's items alive past the walk; after gc, arrayBuffers above the baseline are under 8 MiB (one batch of
  1 MiB plus one chunk of up to CDC.max, 4 MiB, with room; review 1 N15). Mutant: the item holding the subarray (the
  whole file buffer stays alive, about 32 MiB): red. Also: an item's seal() output opens under its pool name with the
  member's secret key (openVerifiedChunk) to the piece, twice.
- C16 The estimate, through a test-only hook (review 4 W6: no answer exposes the estimate, which is internal from
  :945 on): `deps.onEstimate(estimate)`, called once in pool mode just before the backstop (:1180), named in
  takeSnapshot's seam list beside deps.poolSeal. Plan runs with `deps.planExpectNothing` (so the plan's expectation,
  which charges PLAN_KEY_LEN and 200 bytes a file, backupsnapshot.js:939-940, does not refuse first; review 1 W13):
  (a) four runs, E(org, N): one file of N distinct pieces for N = 1 and 2, each under an org id and under one 10
  characters longer (a pool key 10 bytes longer); `(E(long, 2) - E(short, 2)) - (E(long, 1) - E(short, 1)) === 10`.
  The double difference cancels any estimate term that holds the org id once per run or per file, so it needs no
  premise about the other terms;
  (b) with maxManifestJson set to the reported estimate the run passes (reaches noManifest), and at one below it ends
  `tooManyPieces`. With one file the between-files check (:1172) sees the same estimate first and fires before the
  backstop (:1180), so (b) tests whichever of the two fires (both answer tooManyPieces in a plan run; review 5 N6);
  the backstop alone fires only on a plan's skips, which (b) does not need. Mutant: keyCharge in pool mode: red on (a) (the double difference is 0).
- C17 W9, each forced, each `ok === false` with the fixed because (and the callee's in `pool.because`), `added.size
  === 0`, `fallThrough === true`, no top-level `overAllowance` or `otherEpoch` (review 10 N7, N13), and no `past`
  or `demotedNames` key under `pool` (review 18 N3; mutant: the default merged over state.pool unstripped: red). Premise
  (review 6 N11): deadlineMs is finite and far, and the advancing deps.now of the tEnd arm jumps only after the last
  storeBatch (the same clock drives predictFiles' deadline, the post-gate deadline and storeBatch's link deadlines,
  backuppoolwalk.js:298, :307), asserted by a premise line that storeBatch's last call saw the un-jumped clock: every
  storeBatch end through deps.poolStoreBatch (code carried; `newPeriod` carries `pool.newPeriod: true` and the
  stop's `pool.grantedPeriod`, with NO top-level newPeriod or grantedPeriod (D17), and the real storeBatch's grant in
  another period carries them too; `moved` carries its
  `moved`); every extendPass end through deps.poolExtendPass, and through the real extendPass an answer
  with otherEpoch (`moved: 'epoch'`) and one with otherBucket (`moved: 'bucket'`); a throwing seal through
  deps.poolSeal with the real storeBatch (`weekly`); the tEnd period check through an advancing deps.now
  (`newPeriod`, with `pool.newPeriod` true, none top-level); the plan's tooManyPieces (with `pool.measuredStop`,
  `pool.tooLarge` and `pool.personActs` as the weekly stop would set them, and NO top-level `measuredStop`,
  `tooLarge` or `personActs` key, asserted; review 6 W3, D17); a context whose period is two weeks old (the :835
  check, after `past`): `pool.newPeriod` true and NO top-level newPeriod (review 13 W1; mutant: the wrapper moving
  only `because`: red); a PLAN run ending at the backstop (:1180), not :1172: its last file a read-time skip
  (:1108 or :1121, or a skipSure at :1117 or :1124; review 18 N9: :1104 is the walk-time over-maxFile skip, not a
  read-time one) whose charge pushes the estimate over budget after the last between-files check, so
  tooManyPieces (:807, :918-923) attaches measuredOn: `pool.measuredStop` set, NO top-level measuredStop (review 14
  W1; mutant: the wrapper's four-key list in place of the allowlist: red); only empty files (`nothing`); a
  throwing deps.scanFile on the second file (`threw`: the walk calls it outside any try, :1133, where a throwing
  readSync would be caught by readListed, :674, and read as a skip; review 1 W9). The company backstop (`tooLarge`)
  is not forced: it cannot fire by construction (:1179), and deps.maxManifestJson is read once into a const (:798), so
  no seam reaches it. The ending order (review 2 W7): a run whose walk stores names ends `noManifest`, never 'a chunk
  the manifest names has no stored key'; a run with only empty files ends `nothing` before the period check (an
  advancing deps.now there still answers `nothing`, as today's order :1189 before :1205 gives). Mutants: takeSnapshot's
  catch not adding the pool default: red; endOf without `moved`: red; the chunks loop left in pool mode: red (every
  storing run answers `failed`); `nothing` judged on `chunks.length`: red. The `threw` arm and a
  `usable(tEnd)` arm (deps.now answering NaN after the last storeBatch) carry the fixed sentence, the catch's text in
  `pool.because` (review 11 W1). Mutant: the fixed sentence set only on c2c's own endings, not in the wrapper: red.
- C18 W10 and the charge: after a storeBatch answer fixed bucket Y, the `budget`, `noManifest` and `threw` answers
  each carry `pool.bucketPrefix === Y` and no `pool.past` or `pool.demotedNames` key (review 18 N3; mutant: the
  default merged over state.pool unstripped: red), and `bucket === null` with no index given, `bucket === input.bucket` (weekly
  W) with an index given; the `threw` answer's `pool.charge` equals the charge the fake relay counted before the throw
  (deps.scanFile throwing on a later file), and its `pool.bucketPrefix` is Y (review 2 N10: the default is merged over
  state.pool). Mutants: state.bucket set from the pool answer: red; run.charge a separate object from
  state.pool.charge (threw reports zero; review 1 W6): red; the default replacing state.pool (threw's bucketPrefix
  and charge lost): red.
- C19 demotedBefore, unit on storeBatch: N is a CANDIDATE holding its proved seal; its HEAD matches an OLD_WEEK seal
  (a short headLockOf lock), its pool-head answer proves it, and every /extend of it answers unknown, through the
  fake's EXISTING `extendForget` option (review 4 N9: backuppoolwalk-10544.test.js:117, used at :720 and :730; the
  round-2 `extendUnknown` is withdrawn), not `forget` (:75, which makes the pool-head answer unknown: the inverse).
  Its premise line asserts the pool-head answer proves N. With `ctx.demotedBefore = new Set([N])` the batch
  ends `access` after exactly ONE /extend naming N; without it, exactly TWO /extend requests name N before access
  (review 1 W10: without the Set, the same HEAD proves N again and its second extend is the second demotion, so both
  end access and only the count tells them apart). Mutant: demotedOnce not seeded: red on the count. A repeated piece
  across two files is one item in one batch (D10).
- C20 End to end, two runs (and a third below): run 1 on an empty table PUTs each distinct pool name once, calls neither uploadChunks nor
  uploadManifest, and ends `ok === false`, `added.size === 0`, `noManifest` with fallThrough and statEntries (statClock
  ahead); each PUT's lock is at or past ctxManifestLock. Run 2's table is built fresh by hand from run 1's
  answers and state: its statEntries (setStat, compact) from run 1's answer, and each name PROVED with its run-1
  seal read from run 1's TABLE (table.entry(name).proved, whose md5 and size the fake bucket's stored bytes confirm;
  review 5 N8: a pool answer is ok false and carries no seals or objects), at ctxManifestLock - 1 for
  half of them and at its real lock for the rest (review 1 W11). Run 2 (a gate that prices allProved rows at their
  short names and adds ONE object for the unpredicted file below, review 7 W3: it is unpriced otherwise and its
  in-walk extend's one-object charge could end `budget`, backuppoolwalk.js:161) predicts every file but that one, extends each short name exactly once in the pass and no other, sends zero grants and PUTs, and
  ends `noManifest`; in run 2 an UNPREDICTED file whose name is PROVED at ctxManifestLock - 1 (no row names it, so the
  pass never extends it) is extended by storeBatch's in-walk extend exactly once (review 16 N8: moved here from after
  run 3, where it read as run 3's). The floor each callee gets (review 3 W4: through the real path the storeBatch arm cannot go red,
  since the pass already extended the short half and storeBatch settles them as before, :354): spies wrapping the
  real functions as deps.poolExtendPass and deps.poolStoreBatch record `ctx.floorMs`, and each equals
  ctxManifestLock; and a THIRD run (review 9 W2, the owed c2a N9, poolwalk-10544.md:155-156), on a table built FRESH
  from run 1's answers with N PROVED at ctxManifestLock - 1 (review 10 W1: run 2 extends every short name and the fake
  locks by the relay's rule, and proofCheck refuses a lower lock, backuppooltable.js:304, so run 2's table cannot be
  reused), a premise line asserting N is short before run 3, and N made unknown by extendForget, so the pass demotes it and N's file is stored again (a gate and a regate
  pricing it; batchBytes so the walk makes at least two storeBatch calls): the storeBatch spy records
  `ctx.demotedBefore` on EVERY call, and each equals `new Set([N])`, the pass's `r.demoted` (run 2 is left as it is,
  with zero grants and PUTs). Mutant: c2c not passing demotedBefore (or a fresh empty Set per call): red. Run 1's
  `pool.stored` (review 12 W1) holds every distinct pool name once, each `key` the fake's pool key and each
  `lockedUntilMs` the lock the fake bucket recorded for that PUT (at or past ctxManifestLock). Mutant: the lock taken
  from the wrong field (the grant's expiry, or the seal's size): red. Mutants: the weekly seal left in pool
  mode (uploadChunks called): red; extendPass given ctxManifestLock - 2: red (the short half not extended, and the
  spy); storeBatch given ctxManifestLock - 2: red (the spy, and the unpredicted name settles with no extend).
- C21 N6: after a load, backupstate.tableFileFor patched with a counter: 1,000 peeks and 1,000 statOfs make zero
  calls, and table.entry still answers on the same path. Mutant: fileFor per call: red (2,000).
- C22 N4: directRequiresOf over the probe text finds a1, a2, a3 and not fs, with fs.writeFileSync and
  fs.promises.writeFile wrapped by a counter for the control's duration that must read zero (review 1 W12: today's
  control removes its probe in finally, so an engine/ listing before and after cannot tell). Mutants: restoring the
  probe file write: red on the counter; the reader without the template-literal form: red on the control.
- C23 engine.reachable.test.js passes with the ten excuses removed (section 11). No mutant is claimed for that half:
  nothing checks EXCUSED for staleness (review 2 C8), so a stale excuse left in would stay green; the PR lists each
  removed name with its caller instead. sourcehash-10544.test.js passes with the two EXEMPT lines, and fails (by
  hand) with either removed; the fresh-process load test, now also requiring backuppoolwalk and backuppoolextend in
  the child (review 2 N15), still finds no backuppooltable, backupstate or store in require.cache. Mutant: a
  top-level require of backuppooltable from backuppoolwalk: red on the load test.
- C24 Production: a fake deps.takeSnapshot in a backuprun test records its input: no `pool` key with the switch on or
  off. Mutant: snapshotStep passing a pool: red.
- C25 Stat entries: over one tree with one poolNamingKey and statClock ahead, a pool-mode run's statEntries equal a
  weekly run's. Mutant: pool mode skipping pushEntry: red.
- C26 The listing (review 1 B1): a company run with a required root and two optional roots, the second of which
  fits only when the index is small: with an index large enough to drop it, the pool run's files and skipped (gate
  view) equal a weekly run's with the same index (the optional root named in skipped both ways); with an empty index
  both take it (the control). Mutant: fits() reading 0 for the index in pool mode: red.
- C27 storeBatch's c2a round 9 arms: a regrant refused before sending gives its charge back (run.charge as before the
  regrant), and a PUT retried past its link's deadline asks for a regrant (the "retry after its deadline" arm,
  backuppoolwalk.js:309): the clock is BEFORE `until` when :298 reads it (so the PUT is sent), and a `deps.fetch`
  wrapper moves it past `until` before passing the PUT on to the bucket, whose scripted answer is retry (review 10
  N3: the fake bucket has only canned script answers, backuppoolwalk-10544.test.js:46-47) (review 8 N6: a clock already past at :298 answers expired
  with no PUT and never reaches :307-309); the arm asserts one PUT before the regrant, then the regrant asked with ZERO calls to
  deps.sleep. Mutants: no refund on the regrant's
  unreached refusal: red; `late` never true: red on the sleep count (review 7 W1: the regrant COUNT cannot tell, since
  with late false the retry sleeps, continues, and the next try reads expired at :298 and regrants anyway; only the
  sleep before it differs).
- C28 D14, the index never names (review 2 B1): a pool run with a current index that holds TWO entries for one piece
  (review 4 W3: pool mode no longer computes the weekly name, so a lookup left in could use either), one keyed by its
  WEEKLY name `chunkName(namingKey, piece)` and one by its POOL name (:1147), each with a valid weekly key
  `o1/m1/<epoch>/<period>/<random>`
  (review 3 W5: keyProblem, applied at backupsnapshot.js:856, needs segment 4 to be ctx.period, so a `chunks`
  segment ends staleIndex before the walk), the entry otherwise current (backupEntryProblem passes), stores that
  name through storeBatch (one pool PUT; review 8 N5: a pool answer is ok false and exposes no objects, so the PUT
  count is the assertion), and the weekly key appears in no answer field. Its premise line asserts the run passed the index checks (no staleIndex). Mutant: the weekly index reuse
  (:1157, :1162) left in pool mode, by either name: red (the name is skipped, no PUT).
- C29 Gate arm first (review 16 W1): a gate answering go with remaining `weeklyCost + worstCase - 1` (objects; then
  the same on bytes) ends `budget` with zero /extend requests; CONTROL: remaining equal to `weeklyCost + worstCase`
  reaches the pass (one /extend request). Mutant: no check after the gate: red.
  The pass's remaining (review 3 W1): the fake relay's /extend answer carries a remaining one object below
  weeklyCost.objects; the regate answers go: the run ends `budget` with zero grants and PUTs. Same for bytes. CONTROL
  (review 15 W3): an ALL-FREE tree (every name but the short ones PROVED past the floor, so the walk asks nothing) with
  worstCase equal to the short count (so the charge equals it and the worst case adds nothing) and a remaining equal
  to weeklyCost reaches noManifest. Null arm (review 15 W1, rebuilt on review 17 W1: the round-15 form, gate
  remaining `weeklyCost + short - 1`, ended at the gate's own roomLeft since worstCase >= short, so it sent no
  /extend and "null skipped" stayed green; rebuilt again on review 18 W1, the coordinator's call: the round-17 form
  set worstCase.objects to the short count, so storeBatch's charge of any new group, backuppoolwalk.js:261, ended
  `budget` before its grant, :277, and neither the control nor the weeklyCost sub-arm could tell the mutant apart).
  The tree is ALL-FREE: S short names (PROVED with a lock above now and below ctxManifestLock, S <= 500) and every
  other name PROVED past the floor, so after the pass nothing in the walk is charged. The fake's /extend answers
  with NO remaining (`extendRemaining: 'none'`). THE TRACE, every refusal and charge the setup passes, written into
  the arm as premise lines (this class recurred in rounds 17 and 18):
  (1) gate go with worstCase `{ S, 0 }`, weeklyCost W and remaining G = `{ W.objects + S, W.bytes }`: the gate's
  roomLeft (section 4) holds at equality on both fields; (2) deadlineMs far, so the post-gate deadline check passes;
  (3) the pre-charge, S objects and 0 bytes against worstCase `{ S, 0 }`, fits at equality; (4) S <= 500, so one
  /extend batch and no D16 check (it runs only between batches); every extension PUT answers 200 and the fake locks
  by the relay's rule, past the floor; the refund is 0; a premise line asserts exactly one /extend was sent and
  run.charge is `{ S, 0 }`; (5) the pass re-gate's view carries G with chargeAtRemaining `{ 0, 0 }` (the pass had no
  figure); (6) the walk: every name is PROVED past the floor, so storeBatch charges nothing and sends no grant,
  extend or PUT (backuppoolwalk.js:354-360), answers remaining null (so the between-calls roomLeft below has no new
  figure), and no file's names differ from its row, so no walk re-gate runs.
  ARMS, each after (1)-(5): the pass re-gate answers go with worstCase.objects + 1, then separately weeklyCost.objects
  + 1, then worstCase.bytes + 1, then weeklyCost.bytes + 1: roomLeft needs `G - charge >= W' + (worstCase' -
  charge)` and each is one short, so each ends `budget` with ZERO storeBatch calls (the spy asserts it). CONTROL: a
  re-gate echoing the gate's figures: the storeBatch spy IS called and the run reaches noManifest. Mutant: the null
  skipped (no roomLeft when the pass carried no figure): red on every arm (storeBatch called).
  Mutants: no check after the regate (a grant is asked): red; the check against the gate's weeklyCost instead of the
  regate's (a regate raising weeklyCost above the remaining): red. D16 arm (review 5 W2, review 15 W2): 600 short
  names, the first /extend batch (500) answering a remaining of `weeklyCost.objects + 99` (the next batch is 100): the
  pass ends `budget` after exactly ONE /extend request, its answer carrying the 500 asked and the batch's demotions;
  CONTROL: `weeklyCost.objects + 100` sends the second batch (two requests). Bytes: objects ample and remaining.bytes
  one below weeklyCost.bytes stops after one request; CONTROL: bytes equal sends two. A null remaining on the first
  answer stops after one request (fail closed). Mutants: extendPass without the between-batch check: red (two
  requests); the round-5 lowLeft form (remaining alone against weeklyCost): red (`+ 99` sends the second batch); the
  batch subtracted from bytes too: red (the bytes CONTROL stops). In-walk arm (review 7 W2, review 15 W2), unit on
  storeBatch: a batch of 600 names PUT short (grantLockMs), the first in-walk /extend batch answering a remaining of
  `run.weeklyCost.objects + 99`: storeBatch ends `budget` after ONE in-walk /extend request; CONTROL: `+ 100` sends
  two. Mutant: storeBatch not passing weeklyCost to its extendPass: red (two requests). D16 and the 403 rules
  (review 18 N7): 501 short names; the first batch's answer holds 499 unknown and ONE extension, which answers 403,
  and a remaining of `weeklyCost.objects` (below the one-name next batch): the pass ends `access` (every request so
  far 403, :200), not `budget`. Premise lines: deniedHere is 1, so :191-194 do not fire. Mutant: the D16 stop before
  the :200 test: red (`budget`). Between storeBatch calls (review 18 N8): batch 1's grant answers a remaining R with
  `R >= weeklyCost` on both fields (so storeBatch's lowLeft does not stop) but `R - (charge - A)` one object short
  of `weeklyCost + (worstCase - charge)` after batch 1, with no demotion before batch 2: the run ends `budget` with
  ZERO batch-2 calls to the storeBatch spy; CONTROL: R one object higher, batch 2 sent. Trace premise lines: the gate
  go passes its roomLeft; the pass sends nothing (no short names); batch 1's group charge fits worstCase (:261).
  Mutant: no roomLeft between calls: red.
- C30 bucketPrefix from failing answers (review 3 W2): (a) the FIRST storeBatch answer itself fails (`weekly`, a 503)
  after the grant named bucket Y: the answer carries `pool.bucketPrefix === Y`; (b) the pass fixes X and then ends
  `weekly`: the answer carries X. Mutant: copying only from ok answers: red on both.
- C31 demoted (review 3 W3): the pass demotes N1 and the walk's in-walk extend demotes N2 (a name PUT short, then
  unknown on /extend through extendForget). The short PUT needs a lock the fake would not give by the relay's rule
  (every retain_until_at lock is at or past ctxManifestLock, and c2a's 33-day option is short only early in the
  week), so the shared fake gains `grantLockMs: (name) => ms` (review 4 W4), the lock a grant signs for that name,
  and C31's premise lines assert that lock is at least LOCK_MIN_MS (29 days) after the grant, since checkOne
  refuses a shorter one (backupupload.js:118, :284 on), and below ctxManifestLock (review 5 N7: there is always such a
  window, since the run's now is before its period's end and ctxManifestLock is past that end by 30 days), and that
  N1's seal is THIS period's (an older seal would make the HEAD proof short, the name go round again and, with
  demotedBefore, end `access`, not noManifest): `pool.demoted === 2` on the noManifest answer; a run with no demotion answers 0; a `threw`
  answer after the pass's demotion carries 1. Unit on storeBatch: `demoted` lists exactly N2, and a name in
  `ctx.demotedBefore` is not listed. Failing paths (review 5 W1): (i) the pass demotes N1 in its first batch and its
  second batch's /extend answers 503 (`extendRefuseSeq: [null, { ok: false, status: 503 }]`, review 18 N6): `pool.demoted === 1` on the `weekly` answer; (ii) storeBatch's in-walk extend
  demotes N2 and its answer then fails (a later name's NoSuchKey with an access fault in the same batch, or a 503 on
  a second in-walk extend): storeBatch's `demoted` lists N2 and `pool.demoted` counts it. Mutants: storeBatch
  returning no `demoted` (count 1): red; demotions taken only from ok answers: red on (i) and (ii). The
  "demotedBefore counted again" mutant cannot change `pool.demoted` (demotedNames is a Set; review 11 N3), so it is
  checked in the storeBatch unit only: premise, the demotedBefore name N1 is demoted AGAIN by the in-walk extend
  (HEAD-proved from an old-week seal, then unknown through extendForget), which ends `access`; the `access` stop's
  `demoted` must not list N1. Mutant: demotedBefore not subtracted: red on that list.
- C32 moved at the third site and the deadline (review 3 N10, N14): the real storeBatch whose in-walk extend answers
  otherEpoch ends `moved` with `moved: 'epoch'` (mutant: backuppoolwalk.js:169 forwarding without moved: red); the
  real storeBatch whose pool-head answer carries otherBucket ends `moved` with `moved: 'bucket'`, and whose grant
  answer carries otherEpoch ends with `moved: 'epoch'` (review 5 W3; mutant: `refused` at :117 without moved: red on
  both); a never-answering gate ends `deadline` and a never-answering regate ends `regate` (deps.poolHookMs small),
  each with zero grants, and a late answer after the race is ignored (review 6 W4; mutant: the hook awaited bare, the
  test's own timeout fires: red); a gate
  hook that advances deps.now past deadlineMs before answering go ends `deadline` with zero /extend requests
  (CONTROL: the same gate without the advance reaches the pass; mutant: no check after the gate: red).
- C33 measuredStop (review 4 W5): a plan pool run stopped between files (:1172) answers `tooManyPieces` with
  `pool.measuredStop` set and NO top-level `measuredStop`; fed through backuprun's keep by a backuprun test whose
  `deps.takeSnapshot` WRAPS the real takeSnapshot, adding a pool input to the input backuprun gives it and the hooks,
  fetch, sleep and yielder to its deps (snapshotDeps passes none of these, backuprun.js:192-197; review 14 N3), with
  `deps.pool: true` (backuprun passes poolNamingKey only with the pool switch on, backuprun.js:223) and the
  wrapper adding `planExpectNothing` and `maxManifestJson` to the deps (snapshotDeps does not pass them; review 13
  N6), so the answer backuprun reads is the real pool answer and the mutant changes it (review 5 W4; there is no
  weekly fallback in backuprun until slice d, backuprun.js:270-300 calls take again only for a granted new
  period): the kept state has no `stop`, and the answer backuprun read has no top-level newPeriod, grantedPeriod,
  tooLarge or personActs (D17), so backuprun makes no second iteration. CONTROL: a weekly answer with measuredStop
  is kept as today. A second arm ends at the backstop (:1180, as in C17) and is kept with no `stop` too (review 14
  W1). A third arm (review 14 N3): the wrapper's deps.poolStoreBatch answers `newPeriod` with a grantedPeriod of
  next week, and backuprun calls the wrapped take exactly ONCE. Mutants: the pool answer carrying measuredStop at
  the top: red (both arms); newPeriod and grantedPeriod top-level on that pool newPeriod (backuprun runs a second
  iteration, two take calls): red.
- C34 Names test on every predicted row (review 8 W1): a predicted NOT-all-proved row whose file's names now differ
  (a kept-stat edit: the stat entry set by hand to the new stat) is reported `{ kind: 'names', allProved: false }`
  before the storeBatch call holding its first differing name; an allProved row the same way carries `allProved:
  true`; CONTROL: an unpredicted row is never tested. Mutant: the names test limited to allProved rows: red.
- C35 Owed arms (review 8 N7): (a) storeBatch with `ctx.demotedBefore` a string ends `weekly` with zero requests,
  with a Set and with an Array it runs (mutant: any iterable accepted: red); (b) within ONE storeBatch call, a grant
  answering remaining R then an in-walk extend answering none (`extendRemaining: 'none'`): storeBatch's answer carries R, with the same
  premise as C14 (j) (a new name PUT with a short grantLockMs, the /extend after the grant in the call log; review 11
  W2) (mutant: last figure taken as is, null: red); (c) premise (review 15 N7): deps.now returns a REAL epoch time
  (Date.now() at the test's start plus the fake clock's offset), since the timer mutant below reds only when
  deadlineMs itself is past 2^31 - 1, which a small fake epoch is not; a premise line asserts deadlineMs > 2^31 - 1.
  Then a gate with deadlineMs 14 minutes ahead (inside the 15-minute window, section 1) answering
  go after 10 ms reaches the pass (mutant: the timer set from deadlineMs itself, an absolute time past 2^31 - 1,
  unclamped, so setTimeout fires at 1 ms and ends `deadline`: red); and a deadlineMs 16 minutes ahead ends `input`
  after one deps.now call and before any statOf (mutant: no far-deadline refusal: red); (d) rowOf without slice(): a
  predictFiles row's names are the same array statOf returned (strict equal), that array is NOT frozen after the
  gate (review 16 N9; mutant: an in-place freeze: red); a re-gate (in a 'use strict' test file) writing
  `view.remaining.objects` throws, uncaught it ends `regate`, and caught (the hook then answers go) the NEXT
  re-gate's view carries the original figure and roomLeft judges it (review 18 W2; mutant: the kept object passed:
  red); a `demoted[].row` is `===` the gate's row copy (mutant: the walk's row: red); and the rows are frozen to the hooks
  (mutant: slice() kept: red on the identity; a hook pushing to files: it throws, the run ends `gate`, the walk
  never misaligns); (e) review 9 N6: the real storeBatch whose REGRANT (:319, after an expired link) answers another
  period ends `newPeriod` carrying that `grantedPeriod` (mutant: grantedPeriod only on the first grant's stop,
  :285: red); (f) a deps.poolSeal answering an object whose `.name` is not the item's: storeBatch ends `weekly`
  (the throwing seal, :374-376) with no PUT of that name (mutant: no name check in the item's seal: red, the PUT is
  sent).
- C36 (review 12 W2, N5): (a) pendingDemoted: file 1 stores piece P; file 2, the last file, is a predicted row whose
  only differing piece is P (already stored, so nothing is queued after the demotion; batchBytes at most P's size, so
  file 1's batch is sent and P stored before file 2 is walked, review 13 N3): no storeBatch call follows,
  and the noManifest answer carries file 2's row in `pool.pendingDemoted`, and storeBatch was never called with an
  empty list. Mutants: the field omitted: red; an empty final storeBatch sent (the regate then sees it): red. (b) a
  deps.poolStoreBatch answering ok with one item's name missing from `proved`: the run ends `weekly` (mutant: the
  missing entry stored as undefined, the run reaches noManifest: red). (c) the gate view: `keyLen` equals
  Buffer.byteLength of a real pool key, `maxFile` equals deps.maxFile, and `skippedExtra` is present and equals the
  listing's (0 here: MAX_SKIPPED is a constant of 100,000 with no seam, backupsnapshot.js:104, :597, so a tree over it
  is not built; review 13 N4): mutants, each field omitted (skippedExtra then undefined, not 0) or keyLen and maxFile
  from the wrong source: red. Review 17 N4: each view file's sorted keys equal `['ctimeNs', 'dev', 'ino', 'mtimeNs',
  'path', 'size']` and the object is `!==` the walk's file object (mutants: the listing's object passed, or a copy
  keeping rootReal: red). Review 15 N5, N6: the view's `skipped` is frozen and its entries are not the walk's
  objects (`!==` each; mutant: listed.skipped passed as is: red); and a WEEKLY run with a poolNamingKey writes
  statEntries carrying the rules hash (mutant: the hash computed in pool mode only: red).
- C37 (review 15 W3, W4), literal unit tests of the two pure helpers in backuppoolextend.js, each field tested alone
  (the other ample). roomLeft(R, A, charge, worstCase, weeklyCost) on objects: R=100, A=10, charge=30, worst=30,
  weekly=90 refuses (100 - 20 = 80 < 90); weekly=80 passes (equality); worst=35, weekly=75 passes (80 = 75 + 5) and
  worst=36 refuses; worst=20 (below charge), weekly=85 refuses (the max(0, ...) floor). The same five on bytes.
  Mutants, each red on a named case: the spent-since term dropped (R alone, the first case passes); A ignored
  (charge in place of charge - A, the equality case refuses); `>` for `>=` (the equality case refuses); the max floor
  dropped (the worst=20 case passes); the worst-case term dropped (worst=36 passes). batchFits(remaining, n,
  weeklyCost): remaining {590, B}, n=100, weekly {490, B} passes; 589 refuses; bytes B - 1 refuses; a null remaining,
  or either field null, refuses. Mutants: n not subtracted (589 passes): red; n subtracted from bytes (the pass case
  refuses): red; null read as no limit: red. Null fields in roomLeft (review 16 W3), each alone on an otherwise
  passing case: R.objects null, R.bytes null, A with a null field: each refuses (mutant: null as no limit, and the
  unguarded formula where `null - x` is `-x`: red on each). And in c2c: after a full R, a storeBatch answer with
  remaining `{ objects: 5, bytes: null }`: the next re-gate's view carries R and its chargeAtRemaining, and the run
  proceeds (mutant: the partial figure adopted: red, roomLeft then fails closed and the run ends `budget`).
- M1 (a measurement, recorded here, not a test; open question 3 adopted): at MAX_FILES (500,000) with --expose-gc,
  heap after gc AND heap plus external (process.memoryUsage heapUsed, and heapUsed + external + arrayBuffers), the
  listing with its stamp strings (N3, about 57 MiB at c2b's estimate), a loaded table of 500,000 stat entries, the
  prediction rows and the run's statEntries, plus `objects`, the `stored` Map, poolNames, the queued set (review 10
  N12) and the gate view's frozen per-file copies (review 12 N7), at one and three names per file; and the WEEKLY run's figure at the same
  file count (the listing and its statEntries), so the pool's extra is stated, not only its total. 1 GiB of heap for
  the four together is a STOP-FOR-REVIEW line: over it, the design goes back to plan review before the PR. Also
  recorded (review 6 N12): the peak copy bytes one batch holds on an all-free tree (every name PROVED past the floor),
  and the wall time the copies add to that walk, beside the same walk with the copy removed by hand; and
  shortNamesOf's wall time and its longest stretch between yields at MAX_FILES (review 9 N8).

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
- Plan round 2 (opus, blind, at e4b7c05ec1): 1 BLOCKER, 7 WARNING, 1 CONVENTION, 10 NIT, every claim checked against
  the code first; all true (one cite corrected below). All folded:
  - B1 (a refused index means a stale large index refuses the allowance pre-check with fallThrough false forever, and
    nothing drops it; withRun drops an index only on staleIndex, backupstate.js:542 (corrected in round 20, N2), confirmed): the
    coordinator's call, D14. The index and input.bucket are accepted for the stale checks (:849-887, unchanged) and for
    counting (:899, :938); `input.pool.indexSize` dropped; the walk never reads index.get (:1157) and the chunks loop
    (:1185) is skipped. Section 1, 2, 3, 7, D1, D2; C1 (index arm now a control), C4 (stale arms), C18, C26, C28 new.
  - W2 (rows' shortNames omit lapsed PROVED names, backuppoolpredict.js:49, while extendPass sends them,
    backuppoolextend.js:127, confirmed): shortNamesOf runs before the gate, the view carries `extendNames`, and the
    pre-charge rule is stated in the view's contract (section 4); C8 arm.
  - W3 (parent 2e's full sentence "and the pool only REMOVES cost from it"): named as a departure in D2 and in "Where
    the parent and the code disagree", with its weakest premise and the room d has.
  - W4 (a free all-PROVED batch answers remaining null, backuppoolwalk.js:354-360, confirmed): the walk re-gate keeps
    the last non-null figure (section 7); C14 (e).
  - W5 (C9's mutant could not go red through one shared helper): C9 asserts a literal `[A, C]` with the at-floor,
    lapsed and repeated arms named.
  - W6 (where the refusals sit): after :824, before the clock reads (:825) and the index checks; a malformed
    poolNamingKey answers the default `failed` at :811 (section 1); C1 states the order, asserts zero deps.now calls, and
    adds the 31-byte arm.
  - W7 (ending order; every pool name misses the chunks loop and would answer 'no stored key', :1185-1186,
    confirmed): section 8 gives the code's order, skips :1182-1188 in pool mode and judges `nothing` on objects; the
    :1186 example is no longer cited as a fall-through case (section 2); C17 arms.
  - C8 (excuse cleanup uneven): every discharged pool excuse removed alike, ten named with callers, the eight kept
    named with why (section 11, grep confirmed each kept one has no caller outside its module); C23's mutant claim for
    EXCUSED dropped (findOrphans does not check EXCUSED staleness; only TRIAGED, engine.reachable.test.js:812).
  - N9: backuprun :290. N10: the default pool field is merged over state.pool (section 2; C18). N11: storeBatch's
    two newPeriod stops gain grantedPeriod (:285 confirmed `g.period`), copied by c2c (sections 2, 9; C17). N12: C15
    uses seeded printable bytes, premise asserted. N13: the shared fake models retain_until_at. (CORRECTED in round 3:
    this entry first said the reviewer's cite :482-489 was wrong and cited :382-384; that read a stale working tree.
    On origin/main retain_until_at is at coordinator/src/backup.rs:482-489 and LATE_GRANT_SECS at :477, as the
    reviewer said.) N14: a `reported` Set, a row is demoted once per run (sections 6, 7; C11). N15: the
    load test also requires backuppoolwalk and backuppoolextend (section 11; C23). N16: D13's residual restated as
    lowLeft's one-group overshoot (:287, :335 confirmed). N17: header says c2b merged, branch off main. N18: why the
    pre-listing fails fall through (section 2). N19: the fake's `extendUnknown` option, not `forget` (C19).
- Plan round 3 (sonnet, blind, at faf7e0849a): 0 BLOCKER, 8 WARNING, 1 CONVENTION, 5 NIT, every claim checked
  against the code first (relay read only as `git show origin/main:coordinator/src/backup.rs` after a fetch); all
  true. All folded:
  - W1 (the pass's remaining never met weeklyCost; storeBatch tests its own at backuppoolwalk.js:179, lowLeft :140,
    and a grant's low remaining acts only after its links, :287, :335, confirmed): after the regate a non-null pass
    remaining below run.weeklyCost ends `budget`, through an exported pure lowLeft (section 6); C29.
  - W2 (bucketPrefix only from ok answers; stop carries bucketOut at backuppoolwalk.js:99, extendPass's done at
    backuppoolextend.js:147, confirmed): copied from every answer before branching (sections 5, 7); C30.
  - W3 (no demotion reported; parent P4 at poolup-10544.md:26-29 drops sealed on any demotion, confirmed; the only
    storeBatch site that adds one is backuppoolwalk.js:175): storeBatch returns `demoted`, c2c carries
    `pool.demoted`, a count of names (sections 2, 5, 7, 9); C31.
  - W4 (C20's storeBatch floor mutant green, confirmed by the settle at :354): spies on ctx.floorMs at both seams
    plus an unpredicted name PROVED at ctxManifestLock - 1 (C20).
  - W5 (C28's index key fails keyProblem at :856, keyOf at :840, confirmed): keyed by the pool name with a valid
    `o1/m1/<epoch>/<period>/<random>` key, premise asserted (C28).
  - W6 (C15's file skipped as text over MAX_TEXT, :81, :1128-1131; names null on an empty table, confirmed):
    deps.maxText 64 MiB, premise on the stat entry and item count (C15).
  - W7 (no known-secrets set means a null tag, secretmask.js:68, and no statOf, backuppoolpredict.js:73; c2b sets
    one at backupsnapshot-statentries-10544.test.js:21, confirmed): a premise of both new files with a statOf
    control (Checks preamble).
  - W8 (relay cites from a stale tree): retain_until_at :482-489 and LATE_GRANT_SECS :477 on origin/main, confirmed
    after a fetch; the round-2 entry is corrected, it had wrongly called the reviewer's :482-489 wrong.
  - CONVENTION 9 (D7, D8, D9, D11 named no weakest premise): each now does.
  - N10: the third moved site (backuppoolwalk.js:169, forwards r.end, r.because, r.code only, confirmed) named in
    section 9; C32. N11: D14 names its departure from poolwire-10544.md:171. N12: the default carries because;
    overAllowance and otherEpoch are decided NOT set on pool answers, with the reason (backuppoolextend.js:77,
    backupjob.js:132) and weakest premise (section 2). N13: C27's second arm has a mutant. N14: deadlineMs checked
    again after the gate, a new `deadline` ending (section 4); C32.
- Plan round 4 (opus, blind, at 5eff967475): 0 BLOCKER, 6 WARNING, 1 CONVENTION, 11 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (a walk re-gate raising weeklyCost never met the last remaining; lowLeft acts after a grant's links,
    backuppoolwalk.js:287, :335): lowLeft(lastRemaining, run.weeklyCost) after every walk re-gate go (section 7);
    C14 (f).
  - W2 (C15's 32 MiB text scan through secretmask, header measurements at backupsnapshot.js:75-79, looksLikeText
    :84-92, seam :1053, confirmed): binary bytes with NULs and a stubbed deps.scanFile; the maxText change dropped.
  - W3 (C28's mutant green, since pool mode computes no weekly name, :1145): two index entries, weekly name and pool
    name; either lookup left in goes red.
  - W4 (C31's short PUT unbuildable after the fake's retain_until_at move): a `grantLockMs` option, premise asserted.
  - W5 (measuredStop kept by backuprun.js:292, priorStop at :953-959, confirmed): no top-level measuredStop on a pool
    answer, carried as pool.measuredStop; the fallback's is the one kept (section 2); C33.
  - W6 (C16's estimate unexposed): a test-only deps.onEstimate hook, and a key-length delta arm.
  - CONVENTION 7 (four excuses say "the walk uses it in slice c", engine.reachable.test.js:33, :35, :36, :40,
    confirmed; storeBatch's inline breaker at backuppoolwalk.js:300): the four rewritten; storedMatches names the
    inline duplicate (section 11), with the rejected alternative.
  - N8: `demoted` counts extend demotions only, the two table.demote sites (:189, :267) named with why. N9: C19 uses
    extendForget (:117), extendUnknown withdrawn. N10: `short` itself is extendPass's predicted list; D9's premise
    rewritten. N11: the table refusal also checks prove, demote, drop, addSeal, setAside (backuppooltable.js:471-509).
    N12: the gate view carries skippedExtra and maxFile. N13: the precheck pool field carries bucketPrefix, charge,
    demoted. N14: usable(tEnd) at :1206 is in the ending order. N15: bucketPrefix starts null, filled after the
    refusals. N16: demotedBefore must be a Set or an Array. N17: C27 now precedes C28; rows for C24, C25, C27 (and
    C16, C33) added. N18: the fake's `grantBucket` option for the first grant (altBucket needs grants > 1, :85).
- Plan round 5 (sonnet, blind, at 1538374686): 0 BLOCKER, 4 WARNING, 1 CONVENTION, 5 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (demotions lost on failing extends: extendPass's `demote` pushes to done.demoted at backuppoolextend.js:115 (cited as :112 until round 6)
    and its stop spreads done; storeBatch's failing in-walk extend returns at backuppoolwalk.js:166-170 before
    demotedOnce.add at :175, confirmed): every extend answer's demotions are added, ok or not, into one run-wide Set
    `state.pool.demotedNames` (sections 2, 5, 9); C31 failing-path arms (i) and (ii).
  - W2 (no remaining check between extendPass's batches of 500, :129-132, confirmed): the coordinator's call, D16, an
    optional ctx.weeklyCost and a `budget` stop between batches (section 5); C29 arm with 600 names.
  - W3 (a fourth moved site: `refused` at backuppoolwalk.js:117 destructures only end and code, serving the grant
    :280, the regrant :319 and headRefused :120-128, confirmed): named in section 9; C32 pool-head and grant arms.
  - W4 (C33's backuprun half could not go red; no fallback in backuprun until d, confirmed at backuprun.js:270-300):
    deps.takeSnapshot wraps the real function with a pool input; the fallback wording dropped.
  - CONVENTION 5 (extend demotions only departs from P4 unnamed): D15 with its weakest premise, and a line in "Where
    the parent and the code disagree".
  - N6: C16 (b) tests whichever of :1172 and :1180 fires, said so. N7: C31 premises on LOCK_MIN_MS (29 days,
    backupupload.js:118) and N1's seal being this period's. N8: C20 takes run 2's seals from run 1's table, checked
    against the fake bucket's bytes. N9: storeBatch returns the last non-null remaining. N10: C1 has the writer arms.
- Plan round 6 (opus, blind, at 8fcab87f66): 0 BLOCKER, 4 WARNING, 1 CONVENTION, 9 NIT, every claim checked against
  the code first; all true. All folded:
  - W1 (require cycle: backuppoolwalk.js:58 requires backuppoolextend at the top, confirmed): lowLeft is defined in
    backuppoolextend.js and imported by backuppoolwalk (sections 5, 6).
  - W2 (a malformed pool bucket reads as none; the state keeps a plain string, backupstate.js:23, :261; a caller's
    null bucket is fixed by the relay's first answer, backuppoolextend.js:120, :147, backuppoolwalk.js:113-114,
    confirmed): refused as `input` unless null or `{ prefix: non-empty string }` (section 1); C1 arms.
  - W3 (measuredStop top-level in section 8 and C17): both now say pool.measuredStop; C17 asserts no top-level key.
  - W4 (hooks awaited with no limit): the gate raced against deadlineMs, every regate against POOL_HOOK_MS (2 min),
    late answers ignored (section 4); C32 arms.
  - CONVENTION 5: weakest premises added for the pre-refusal fall-through, the missing top-level measuredStop and the
    demotedBefore refusal.
  - N6: backuppoolextend.js:115 (was :112) in section 2 and the round-5 entry. N7: one name, demotedNames. N8: the
    full pool field written once; newPeriod and grantedPeriod top-level. N9: overAllowance at precheck only. N10:
    the shared fake takes owner and epoch options (backuppoolwalk-10544.test.js:29, :32, :94, :108, :121 confirmed).
    N11: C17's clock premise. N12: NOT skipped, with the reason (a free item with no bytes breaks if its entry
    changes before classify); the copy cost recorded in M1. N13: rowOf's premise named (test tables share objects,
    backupsnapshot-statentries2-10544.test.js:245, confirmed). N14: D16's check after the access checks (:191-194).
- Plan round 7 (sonnet, blind, at a9cb72674c): 0 BLOCKER, 3 WARNING, 0 CONVENTION, 5 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (C27's late mutant green: retry, sleep, continue, then :298 reads expired and :309 regrants, confirmed at
    backuppoolwalk.js:296-309): the arm is a first-try retry already past the deadline, asserting zero sleeps.
  - W2 (the in-walk extendPass unprotected, storeBatch reads remaining only at :179 after the whole pass, confirmed):
    the coordinator's call, storeBatch passes run.weeklyCost to it, budget out through :169 (section 5); C29 arm.
  - W3 (C20 run 2's unpredicted file unpriced; charge at :161, confirmed): the gate adds one object for it and run 2
    predicts every file but that one.
  - N4: section 5's extendPass ctx carries weeklyCost. N5: the gate timer clamped to 2^31 - 1 ms and at least 0. N6:
    worstCase is a run total (:134-135). N7: deps.poolHookMs and deps.onEstimate in the seam list. N8: the two C16
    rows merged.
- Plan round 8 (opus, blind, at 39d0011db9): 0 BLOCKER, 1 WARNING, 2 CONVENTION, 10 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the names test covered only allProved rows; parent 2e prices every predicted row at known cost): the
    coordinator's call. Every predicted row with names is tested, reported with `allProved`, once per why, restoring
    the c2b carried item (poolwire-10544.md:168-169, confirmed) (sections 6, 7, D4); C11 rewritten, C34.
  - CONVENTION 2 (the pre-charge rule departs from parent 2e): added to "Where the parent and the code disagree",
    reason backuppoolextend.js:127.
  - CONVENTION 3: weakest premises for copying free pieces, refusing lastSealed (the unchanged check at
    backupsnapshot.js:1215 is after noManifest, confirmed) and keeping storedMatches out of storeBatch.
  - N4: chargeAtRemaining in both re-gate views. N5: C28 asserts the PUT count only. N6: C27's clock moves past the
    deadline inside the PUT handler (:298 reads it before, confirmed). N7: C35 covers the four owed items. N8: D15's
    premise was false, :189 and :267 are reachable with a PROVED entry (backuppoolextend.js:115, :176-178;
    backuppoolwalk.js:176, :185-189, :262-267, confirmed); restated as "followed in the same call by a new proof or
    the run ends". N9: the hooks get frozen copies. N10: `{ prefix: state.pool.bucketPrefix }`. N11: checkBackupContext
    at backupformat.js:235, contextBytes' loop :224-227. N12: storeBatch's stored names keep key and lockedUntilMs.
    N13: d's fallback must not let a pool answer use backuprun's granted-week retry (backuprun.js:313-316, confirmed).
- Plan round 9 (sonnet, blind, at e75a33f535): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 4 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the walk's chargeAtRemaining could not be built: the figure arrives inside storeBatch, :179, :287, :322):
    storeBatch returns chargeAtRemaining beside remaining (section 9); the pass's is copied after its refund; C14 (j).
  - W2 (nothing checked c2c passes demotedBefore, the owed c2a N9 at poolwalk-10544.md:155-156, confirmed): C20 gains a
    third run whose storeBatch spy records ctx.demotedBefore on every call (run 2 keeps zero grants and PUTs).
  - W3 (walk re-gate answers untested): C14 (g) go false, (h) throw, (i) a lowered worstCase.
  - W4 (a bucket fixed by batch 1 must reach batch 2; storeBatch accepts the relay's first bucket when given none,
    :113-114, confirmed): bucket read at each call (section 7); C10 two-batch arm with altBucket.
  - N5: storeBatch's demoted counts r.demoted only (the :173-175 names include prove-false leftovers,
    backuppoolextend.js:176-178, confirmed). N6: C35 (e) the regrant's grantedPeriod, (f) the seal's name check. N7:
    table compaction in a pool run is d's (poolup-10544.md:126, :176). N8: shortNamesOf yields every 5,000 names, its
    time in M1.
- Plan round 10 (opus, blind, at 09b2a0d99b): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 13 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (C20 run 3 could not reach its premise; proofCheck refuses a lower lock at backuppooltable.js:304,
    confirmed): run 3's table is built fresh with N at ctxManifestLock - 1, premise asserted.
  - W2 (shortNamesOf's contract contradicted itself): one signature with a default setImmediate pause, and extendPass
    replaces its loop at :121-128 with a call to it (section 5, D9).
  - N3: the fake's `extendRemaining: 'none'` (:121), and C27's clock moved in a deps.fetch wrapper (canned answers,
    :46-47). N4: C10's one-grant premise (:85). N5: rows, their names arrays, short and file copies all frozen. N6:
    every predicted row is tested, a skipped row's `names: []` (backuppoolpredict.js:42) demotes at its first piece.
    N7: C4 and C17 assert the precheck fields and no overAllowance or otherEpoch. N8: the fake is a caller file for
    the orphan sweep (engine.reachable.test.js:602) and names no excused export. N9: a pending walk demotion with no
    later storeBatch is handed on noManifest as pool.pendingDemoted. N10: a missing proved entry ends weekly. N11:
    the stored Map asserted in C20 (CORRECTED in round 12: that assertion was not in C20 and nothing exposed the
    Map; it is now pool.stored on noManifest, asserted in C20). N12: M1 counts objects, stored, poolNames and the queued set. N13: one fixed
    person-facing because, the callee's in pool.because. N14: D5 says C3 pins the Mac half only. N15: the two new
    modules are required at the top; the lazy-require reason was false (backupupload already at :55).
- Plan round 11 (sonnet, blind, at 0b45279939): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 4 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the fixed because missed threw and failed: the catch at backupsnapshot.js:769-772 and usable(tEnd) at :1206,
    confirmed): `state.pool.past` once the refusals pass, and takeSnapshot's wrapper sets the fixed sentence on every
    such answer but precheck, the original moved into pool.because (section 2).
  - W2 (C14 (j) and C35 (b) mutants green: the classify extend runs before any grant, backuppoolwalk.js:350-359,
    confirmed): premise a new name PUT with a short grantLockMs, the /extend after the grant in the call log.
  - N3: C31's demotedBefore mutant moved to the storeBatch unit with an access-ending premise. N4: the requirements
    row says once per why. N5: refusals and earlier fails keep their own sentence, with the reason. N6: otherEpoch's
    weakest premise adds the fallback that asks no grant (:1156-1162, :1215).
- Plan round 12 (opus, blind, at 447216e999): 0 BLOCKER, 3 WARNING, 0 CONVENTION, 7 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the stored Map unexposed and unasserted, the round-10 entry wrong): the coordinator's call, pool.stored on
    noManifest, C20 arm and mutant; the round-10 entry corrected.
  - W2 (pendingDemoted unchecked; empty final batch unstated): no empty storeBatch is sent (section 8); C36 (a).
  - W3 (top-level newPeriod and grantedPeriod drive backuprun.js:313-316; tooLarge and personActs drive
    backuptick.js:220-227, confirmed): the coordinator's call, D17, flags under pool.* past the refusals; C17 and C33
    assert no top-level keys.
  - N4: past and demotedNames stripped from every answer. N5: C36 (b) the missing proved entry, (c) the gate view's
    keyLen, maxFile, skippedExtra. N6: rows for C23, the fixed because and the new items; the in-walk row cites
    section 5. N7: the frozen per-file copies dropped after the last hook and measured in M1. N8: D2's premise names
    every pre-check input. N9: pool.why on predict. N10: the prove-false re-extend named as a residual beside D9.
- Plan round 13 (sonnet, blind, at da7f5540e4): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 6 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the :835 newPeriod fail is past `past` and keeps a top-level newPeriod, confirmed at backupsnapshot.js:830-835):
    the wrapper moves newPeriod, grantedPeriod, tooLarge and personActs into pool.* on every past answer but
    precheck (section 2); C17 arm with a two-week-old context.
  - W2 (D13's raise untested): C14 (k), raise reaches noManifest, echo ends budget, min(old, new) mutant; table row.
  - N3: C36 (a) states batchBytes. N4: C36 (c) drops the over-maxSkipped tree (MAX_SKIPPED constant, :104, :597,
    confirmed). N5: the fake bucket records each PUT's retain-until header (today a boolean, :39, :50, confirmed). N6:
    C33's deps.pool true (backuprun.js:223, confirmed), planExpectNothing and maxManifestJson from the wrapper. N7:
    C27 says one PUT before the regrant. N8: the file copies' exact fields (:330-331) and the gate call shows the
    frozen copies.
- Plan round 14 (opus, blind, at 873787ad49): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 4 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (a top-level measuredStop survives at the plan backstop: tooManyPieces at :807 attaches measuredOn,
    :918-923, and :1180 calls it, confirmed): the coordinator's call, an ALLOWLIST of nine top-level keys, checked
    against what backuprun, backupstate.withRun, backupjob and backuptick read (listed in section 2, with
    chargedPeriod at backuprun.js:297 and otherEpoch at backupjob.js:132 moved); C17 and C33 arms at :1180.
  - W2 (after a re-gate go only lowLeft was checked; storeBatch's charge compares only with worstCase,
    backuppoolwalk.js:132-138, confirmed): the coordinator's call, roomLeft after every re-gate go, pass and walk,
    named in D13; C14 (f)'s control changed to equality, a worstCase-above-charge arm added.
  - Extra call: a deadlineMs over 15 minutes past the first clock read ends `input`; C35 (c) uses 14 minutes and
    adds a 16-minute arm.
  - N3: C33's newPeriod mutant gets its arm (one take call); the wrapper adds fetch, sleep and yielder
    (backuprun.js:192-197, confirmed); hooks in deps. N4: the read-only sentence is added to predictFiles' header
    (it is not there today, backuppoolpredict.js:1-15, confirmed). N5: the copies hold six fields and nothing else,
    rootReal named; dev and ino BigInts. N6: the pass's re-gate gets allProved rows only, the walk's names test every
    predicted row. Also noted: the walk's pause is called by shortNamesOf and the pass-row scan, which shifts C14
    (d)'s yielder count.
- Plan round 15 (sonnet, blind, at f2af671ac8): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 4 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (a pass that sends nothing leaves the last remaining null, so roomLeft was skipped and a walk re-gate could
    raise past the fallback's room; D13's "never" was false): the coordinator's call, the gate's go carries
    `remaining`, a go without a valid one ends `gate`, and c2c seeds the last remaining from it with chargeAtRemaining
    `{ 0, 0 }` (section 4); sections 6 and 7 and D13 rewritten; C6 arms, C14 (k), C29's null arm.
  - W2 (D16 judged remaining alone, so the next batch could spend the fallback's room): the coordinator's call,
    batchFits: remaining.objects less the next batch's names, and remaining.bytes unreduced, must cover weeklyCost
    before every next batch, pass and in-walk; the relay charges an extend one object per known name and 0 bytes
    (backup.rs:1791-1799 on origin/main, confirmed); D16's premise rewritten; C29's D16 and in-walk arms at `+ 99`
    and `+ 100`.
  - W3, W4 (no literal test of roomLeft's boundary or its spent-since term; C14 (f)'s control could not show
    proceeding; C29's control could not reach noManifest with a worst case above the charge; nothing made the
    charge - A term decide): C37 unit tests of roomLeft and batchFits with a mutant per term; C14 (f)'s control
    asserts the storeBatch spy; C29's control on an all-free tree with worstCase equal to the short count; C14 (j)
    gains an outcome arm where only the extend's charge decides.
  - N5 (the walk pushes the same listed.skipped objects, backupsnapshot.js:929-930, confirmed): the gate view gets
    frozen copies. N6 (a weekly run with a poolNamingKey needs the hash, :1055, confirmed): the hash stays computed in
    both modes, the keyCache seed is pool-mode only. N7: C35 (c) states its real-epoch deps.now premise. N8: D13's
    weakest premise names the gate-seeded case.
- Plan round 16 (opus, blind, at 59af46105c): 0 BLOCKER, 3 WARNING, 0 CONVENTION, 6 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (the gate's go was held only to the pre-charge; extendPass sends up to 500 names before any remaining,
    backuppoolextend.js:129-132, confirmed): the coordinator's call, roomLeft with zero charge after the go and the
    deadline check, which is parent 2e's pool-mode condition (poolup-10544.md:299, confirmed); C29 gate arm.
  - W2 (C11 and its row still said null remaining): C11 asserts asked 0 with the gate's figure and chargeAtRemaining
    0, the null mutant added; the row fixed; D18 names the departure from poolwire-10544.md:171 (confirmed).
  - W3 (null fields: remainingOf passes null per field, backupupload.js:631-635; storeBatch's lowLeft reads null as no
    limit, backuppoolwalk.js:140; the fake defaults bytes null, backuppoolwalk-10544.test.js:121, :142, :302; all
    confirmed): roomLeft and batchFits fail closed on any null field; a partial remaining never replaces a full one
    (the relay's Amount is i64 on both fields, backup.rs:1307-1311 on origin/main, confirmed); lowLeft keeps
    null-as-no-limit; the fake defaults to integer bytes with a c2a option; C37 null cases.
  - N4: personalbackup.js added to the allowlist readers (:558, :583-587, :629, :631-634, confirmed). N5: a re-gate's
    remaining is not required and is ignored; C12 arms. N6: the second C14 (k) relabelled (l), its row updated. N7:
    fresh copies of the validated counts (backuppoolwalk.js:133, confirmed). N8: C20's unpredicted-file arm moved into
    run 2. N9: the hooks get frozen row copies (backupsnapshot-statentries2-10544.test.js:245 hands back its own
    objects, confirmed); C35 (d) asserts statOf's array is not frozen.
- Plan round 17 (sonnet, blind, at 2db06444f0): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 2 NIT, every claim checked
  against the code first; all true. All folded:
  - W1 (C29's null arm could not fail: its gate remaining ended at the gate's own roomLeft with zero /extend): gate
    remaining exactly weeklyCost + worstCase, an /extend answer with no remaining, a premise of one /extend, and a
    pass re-gate raising worstCase or weeklyCost by one ends `budget`; the control echoes the gate and reaches the
    storeBatch spy.
  - W2 (C14 (f)'s control was unbuildable: storeBatch charges the group before its grant, backuppoolwalk.js:261,
    :277, confirmed): weeklyCost = R - (charge - A) - X and worstCase = charge + X, X the next group's cost; equality
    still exercised on both tests.
  - N3: section 6 says a full figure, as section 7. N4: C36 (c) asserts the six sorted keys and `!==` per view file.
- Plan round 18 (opus, blind, at 7e15637ffb): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 8 NIT, every claim checked
  against the code first; all true (the grant's remaining is given only by an option, backuppoolwalk-10544.test.js:95,
  not :100-101, which is the pool-head route). All folded:
  - W1 (C29's null arm: worstCase equal to the short count makes storeBatch's charge, backuppoolwalk.js:261, end
    `budget` before the grant, :277, confirmed): the coordinator's call, an all-free tree, four one-short sub-arms
    each asserting ZERO storeBatch calls, a control reaching noManifest with the spy called, and the full trace of
    every refusal and charge written into the arm as premise lines.
  - W2 (re-gate views could hand the hook c2c's own objects): frozen per-call copies of remaining,
    chargeAtRemaining and charge, demoted[].row the gate's frozen copy; C35 (d) arms.
  - N3: C17 and C18 assert past and demotedNames stripped. N4: C14 (l)'s demoted file is in batch 1. N5: under
    `nullBytes` grants keep no default remaining (:95). N6: `extendRefuseSeq`, since `refuse` is per route (:80,
    confirmed); C31 (i) uses it. N7: a D16 stop runs the :200 end-of-pass test first (backuppoolextend.js:196-201,
    confirmed); a C29 arm. N8: the coordinator's call, roomLeft after every storeBatch answer with a full figure,
    named in D13; a C29 arm with its trace. N9: C17 cites :1108, :1121 and the skipSure sites :1117, :1124 (:1104 is
    the over-maxFile walk-time skip, confirmed). N10: D3's premise names index.size.
- Plan round 19 (sonnet, blind, at 8408b05ffc): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 2 NIT, every claim checked
  against the code first; all true (the regex at web.personalbackup-job-7404.test.js:105 reads backupsnapshot.js,
  :94, confirmed; the c2a "Build 12-31" note was not found in origin/main's poolwalk-10544.md, the hazard stands on
  the regex alone). All folded:
  - W1: the demotion field renamed `kind` in sections 6 and 7 and every check (C11, C13, C34 and the rows); the rule
    that no new why: or refused: literal goes into backupsnapshot.js, comments included; pool.why from a variable;
    nothing added to MAY_FALL_BACK. Earlier log entries keep the word why as written then.
  - N2: state.pool.past set after the :829 clock refusal too. N3: fewer pieces than the row is never a demotion, by
    intent.
- Plan round 20 (opus, blind, at 62fcc90437): 0 BLOCKER, 0 WARNING, 0 CONVENTION, 4 NIT. THE PLAN HAS CONVERGED AT
  ROUND 20 (no BLOCKER, WARNING or CONVENTION). Every claim checked against the code first; all true. All folded:
  - N1: the fixed sentence in the engine's fail() style, lowercase with no final period (backuptick.js:184-186 puts
    a label before it, confirmed); it is quoted in one place only (section 2).
  - N2: the round-2 cite corrected to backupstate.js:542 (`if (r.staleIndex) index = new Map();`, confirmed).
  - N3: both new test files start with the tmpscope require (the guard and its own first lines, confirmed).
  - N4: C4's allowance arm states its size, about 200,000 entries built twice (CHUNK_ALLOWANCE :119, index.size at
    :899 and :938, confirmed), as an in-memory Map, which the seam allows (`input.index instanceof Map`, :847,
    confirmed), each entry well formed for :849-860 and :882.

## Build 01-01

Calls made while building c2c against this plan. Each names what was done, why, and its weakest premise.

- C4 allowance arm: the tipping index holds exactly CHUNK_ALLOWANCE (200,000) entries, not `CHUNK_ALLOWANCE - chunks
  + 1`. Why: the tree's own chunk bound then adds at least one, so the check trips both ways, and the count needs no
  premise about chunksMax for this tree. Weakest premise: a change to chunksMax that made a file count zero chunks
  would let the arm pass for the wrong reason; the empty-index control still shows the tree alone passes.
- C14 (d): the known-secrets reload happens inside the gate hook (deps.poolGate sets the new set), not on a counted
  deps.yielder call. Why: the gate runs after the prediction and before the walk, which is exactly the window the
  check names, and it does not depend on how many times the pause is called (the plan itself flags that count as
  shifting). Weakest premise: a reload between the gate and the first walked piece is the same as one at the gate;
  nothing in c2c reads the set in between.
- C16: text files and a general piece count, `(l2 - s2) - (l1 - s1) === 10 * (pieces2 - pieces1)`, in place of "one
  file of N distinct pieces". Why: the helper's random binary file is skipped, so the run ended `nothing`. The cause
  (review round 1 N4): binaryClean deletes the non-printable bytes and scans the rest (engine/backupscan.js:494); in
  random data the printable leftovers form long runs, secretmask's long_token rule fires, and the file is skipped
  fail-closed. The weekly run skips it the same way, so it is not a c2c defect (kosmos#12105).
  Text files store reliably and the double difference still cancels every per-run and per-file term. C26's
  binary(2 MiB, 'c') is skipped the same way, not stored, and C26 now asserts that skip on both runs.
- C30 (b), C31 (i) and (ii): the failing pass and the failing storeBatch answers are stand-ins through
  deps.poolExtendPass and deps.poolStoreBatch (an ok:false answer carrying its bucketPrefix or demoted list), not
  the fake relay's extendRefuseSeq. Why: c2c's reading of a failing answer is what the check is about, and a stand-in
  names it exactly; storeBatch's own `demoted` on a failing answer is checked as a unit on the real storeBatch.
  Weakest premise: the real extendPass puts demoted on its failing answers (it does: stop() spreads `done`).
- pool.because holds the callee's own sentence (the real because), and the top-level because is POOL_FALL_BACK past
  the refusals, as section 2 says.
- C8: the mutant "charge after sending" stayed green on the plan's arms, since the final charge is the same either
  way. An arm was added: a pass that throws mid-flight leaves the whole pre-charge (601) on the `threw` answer. Red
  after that.
- C11: the mutant "no reported Set" (for kind 'names') stays green, and that is equivalent, not a missing check:
  demotedHere already reports a file once within its walk, and a listed path is walked once. Measured: the two
  guards removed together go red; demotedHere alone removed stays green (reported guards it). The Set is kept
  because it is what keeps the per-kind rule when a later slice walks a path twice.
- C14: the "lowLeft alone" mutant needed the arm the plan names (weeklyCost equal to the last remaining, worstCase
  above the charge); it was added as (f2) in the walk re-gate test, red after.
- C17 "endOf without moved": the P1 endings test uses stand-ins for moved, so this mutant was run against the
  real-pass arms, C10 (bucket) and C32 (epoch, the in-walk extend); red on both.
- C24 and C33 live in engine/backuprun.test.js. C33 wraps the REAL takeSnapshot: the wrapper supplies the pool
  input (a real table), the gate, re-gate, a stand-in storeBatch and pass, planExpectNothing and maxManifestJson,
  and passes `root` in place of backuprun's `roots`. Weakest premise: the stand-in storeBatch answers ok for every
  item, so C33 says nothing about a real PUT; C20 covers that end to end.
- C15: the 32 MiB buffer has three NUL bytes in its first 8 KiB, not 8 KiB of NULs: filling the head with zeros made
  looksLikeText read it as UTF-16 (zerosEven and zerosOdd both high) and the file was scanned as text and stored as
  nothing.
- engine/backupsnapshot-poolmode2-10544.test.js holds the end-to-end checks (C3, C5, C8, C9, C10, C13, C14, C15, C19,
  C20, C27, the C29 pass, D16 and between-calls arms, C30, C31, C32, C35 a b e f); the split from the first file is
  by harness (fake relay and real callees here, stand-ins there), not by check number.
- C35 (d) "demoted row is the walk's row": the plan's row-identity assertion covered the pass kind only, so the names
  kind's mutant stayed green; C11 now also asserts the walk demotion's row is the gate's own copy. Red after, and the
  pass kind's own mutant is red too.
- C32 "the re-gate awaited bare" was first red by timeout (a hook that never answers). Review round 1 N9: the hook
  now rejects 3 seconds after the call, long after the 50 ms race, so the bare-await mutant ends `threw` and fails
  cleanly (re-run: rc 1, 1 of 1 failed, no timeout).
- The mutant table is .claude/plans/poolmode-10544-mutants.md.

### Review round 1 (01-01)

- W1 C26: the weekly run now succeeds (stand-in uploads that answer ok), and the test asserts its skippedList names
  opt2, its skip paths equal the pool gate view's, and its file count equals the gate view's. Mutant: the gate view
  handed an empty skipped list, red.
- W3 D16 with a partial 403: 600 names, one 403 among 499 extensions answered 200, remaining weekly + 99: end budget,
  the denied name in demoted, its entry's proof gone; and the same with a demote that throws: end weekly. Mutants:
  the demote loop removed (red), the demote failure ignored (red).
- N8: C4's listing arm in P1: overlapping required roots give end precheck, fallThrough false, reason null, the
  weekly run's own sentence, no statOf and no gate. Mutant: `pre()` dropped at backupsnapshot.js:996, red.
- N7: storeBatch's demoted list is a Set (insertion order kept), returned as `[...set]`. Both C31 mutants re-anchored
  on the Set form, red.
- N5, N6: the reachable excuse names backuppoolwalk.js:320; the P2 leftovers are gone.
- W2 M1, measured 01-01 on this Mac (node --expose-gc, process.memoryUsage after two gc calls; script kept out of the
  repo, in the session scratch folder, its trees deleted after). Files are about 60 bytes, one name each. The pool
  figure is the all-free walk over a table primed in memory with every name PROVED past the floor:

  | files | pool heap at the gate | pool heap at the end (heap + external) | weekly heap at the manifest (heap + external) |
  |---|---|---|---|
  | 2,000 | 11.7 MiB | 13.1 (15.7) MiB | |
  | 20,000 | 41.0 MiB | 50.1 (52.6) MiB | 32.7 (41.0) MiB |
  | 100,000 | 145.4 MiB | 195.2 (197.6) MiB | 134.7 (165.8) MiB |
  | 500,000 | 739.0 MiB | 967.8 (970.3) MiB | about 645 MiB, scaled linearly from the two rows above |

  - 500,000 pool: 967.8 MiB of heap, UNDER the 1 GiB stop line by about 56 MiB (5 percent). Peak RSS 3.2 GB. The
    pool's extra over the weekly run at 500,000 is about 320 MiB (table, prediction rows, frozen views, stored map).
    At three names per file it was not measured; the table and stored map grow with names, so three names per file
    would very likely cross the line. This is the stop-for-review the plan names, stated as close, not crossed.
  - Wall time of the all-free walk at 500,000: 93.8 s (the prime run before it: 87.7 s).
  - shortNamesOf at 500,000 names: 96 to 117 ms in all, longest stretch between yields 7.8 to 10.5 ms.
  - Copy cost: on the all-free tree one batch held all 500,000 items (peakItemsPerBatch), since free items carry no
    sealed bytes toward batchBytes. The copy bytes and the walk with the copy removed by hand were NOT measured.
  - Owed before slice d: the three-names-per-file figure, the copy bytes and the copy-removed wall time, and the
    weekly 500,000 figure measured rather than scaled (it takes about 4 minutes, past this harness's foreground limit).
  - Found while measuring, NOT a c2c defect (the line is from 2026-10-09): listRoots' `out.files.push(...mine)`
    (backupsnapshot.js:694) throws RangeError (maximum call stack) for ONE root of 500,000 files, so the weekly run
    and the pool run both answer `threw` there. The measurement used five roots of 100,000. Carded as kosmos#12106.

### Review round 2 (01-01)

- W1: a storeBatch figure is adopted only when both remaining and chargeAtRemaining are full. A full remaining with
  no charge beside it used the run's charge, which is later and larger than the one the figure was read at, so it
  granted more room than the relay did. C37's new arm answers chargeAtRemaining null and asserts the walk re-gate
  still sees the gate's figure at charge zero.
- W2: poolNames is made and filled only outside pool mode (only the weekly ok answer reads it); pool mode still
  computes the one pool name per piece it names the chunk by.
- W3: the walk's stored names go straight into a null-prototype object, answered as pool.stored; the Map and the copy
  at the end are gone. The shape (an object of name: { key, lockedUntilMs }) is unchanged and C20 still holds.
- W4, a DEVIATION from section 7: a pool batch is also flushed at POOL_BATCH_ITEMS (10,000) items, not only at
  batchBytes, because an all-free tree puts no sealed bytes toward batchBytes (M1: one batch held all 500,000 items).
  Every storeBatch call still follows the roomLeft check and the walk re-gate, as before. deps.poolBatchItems is the
  test seam; "C20 items" checks a flush at the limit against a one-batch control. Weakest premise: 10,000 is a
  memory cap, not a cost figure; the relay's request size is governed by storeBatch's own batches.
- N5: the gate's and the re-gate's answers are copied first (answerCopy, each field read once) and the copy is
  validated and used. C6 and C12 each gained an arm with a getter that answers a good figure on the first read and a
  bad one after; both assert a single read.
- N6: the C35 (c) premise message now says the ABSOLUTE deadline is past setTimeout's ceiling (the delay itself is
  deadlineMs - now()). The TIMER_MAX_MS clamp is a guard the 15-minute refusal makes unreachable; its comment says so.
- N7: a prediction that fails without a reason reads "the pool prediction gave no answer". Not tested: predictFiles
  always gives a reason on its failures and has no seam in takeSnapshot, so the branch is defensive.
- N8: an ok storeBatch answer needs a non-empty string key for every item ("C20 keys": empty, a number, missing).
- N9: C12 has C6's null, negative and NaN count arms for the re-gate.
- N10: the cards are cited above (kosmos#12105, kosmos#12106).
- M1 re-measured after round 2, same setup (500,000 files in five roots, the all-free walk, scratch folder, trees
  deleted after). One run each, so a difference of a few MiB is within noise:

  | at 500,000 | before round 2 (e5c52fa2f6) | after round 2 |
  |---|---|---|
  | heap at the gate | 739.0 MiB | 739.0 MiB |
  | heap at the end (heap + external) | 967.8 (970.3) MiB | 982.0 (984.4) MiB |
  | peak RSS | 3.2 GB | 2.1 GB |
  | items in the largest batch | 500,000 | 10,000 |
  | all-free walk wall time | 93.8 s | 93.6 s |

  - The item limit (W4) is what moved: peak RSS fell by about a third. The heap left after gc at the end did not
    fall: W2 drops a Set whose strings the rows share anyway (its own cost is small), and W3's null-prototype object
    with 500,000 keys costs about what the Map did. The end figure stays under the 1 GiB stop line, now by about 42
    MiB (4 percent); everything owed before slice d in round 1's list still stands, the three-names-per-file figure
    first, since it is the one likely to cross.

### Review round 3 (01-01)

- W1, M1 completed (same scratch setup, one run each, trees deleted after):
  - THREE NAMES PER FILE at 500,000 files (1,500,000 distinct names). Real three-chunk files need at least 512 KiB
    each (CDC min 256 KiB), about 384 GB at this count against 110 GB free, so the measuring script replaced the
    chunker, before backupsnapshot loaded, with one that cuts each file into three equal thirds; the files' thirds
    each name the file, so every piece is distinct. Everything else is the real engine: heap at the gate 1085.2 MiB,
    heap at the end 1601.8 MiB (heap + external 1604.2 MiB), peak RSS 4.1 GB, 150 batches of at most 10,000 items,
    the all-free walk 118.0 s, shortNamesOf over 1,500,000 names 276 ms with a longest stretch of 25.8 ms.
    THREE NAMES PER FILE CROSSES THE 1 GIB LINE: by about 578 MiB at the end, and already at the gate (by about 61
    MiB). One name per file (round 2) is 982.0 MiB.
  - The copy bytes one batch holds, on an all-free tree of 150 files of 1 MiB (about one name per file, so the
    bytes limit is the one that flushes): 3 batches, the largest 74 items, under batchBytes plus one piece (64 + 4
    MiB) by construction. Peak external plus array buffers at a storeBatch call: 135.1 MiB (the batch's copies, the
    file being read and the run's other buffers). At 500,000 small files with three names: 130.1 MiB.
  - The same walk with the copy removed by hand (`const copy = piece`, restored after, byte for byte, and `git diff`
    clean of it): 49.4 s against 53.3 s with the copy (about 7 percent, one run each), and peak external 131.5 MiB
    against 135.1: without the copy a batch holds views that keep the files' buffers alive, which costs about the
    same. So the copy is not what dominates the walk; the section 7 fallback (a seal that re-reads the piece) is not
    needed on this figure.
  - The ruling is Baron's as PLAN OWNER, not a builder's call, and is written where d will see it: the "Memory gate"
    paragraph under slice d in .claude/plans/poolup-10544.md (Order of work, d), a comment at the pool-mode entry in
    backupsnapshot.js, and card #10544. Verbatim: "Baron 01-01: c2c ships behind input.pool, which no production caller passes until slice
    d, so the plan's 1 GiB stop line is moved to slice d: d may not turn pool mode on until the three-names-per-file
    heap at 500,000 files is under 1 GiB. If it is over today, d owns the fix (candidates: drop rows after the walk
    reads them, stream the prediction)."
  - It is over today (1601.8 MiB), so d owns the fix. Still owed, measured rather than scaled: the weekly run at
    500,000 (about 4 minutes).
- W2: the takeSnapshot comment now states the gate and re-gate contract: both view shapes, both answer shapes, the
  gate's required remaining, the pre-charge of extendNames.length objects against worstCase (lapsed PROVED names
  included, the unasked given back), worstCase and weeklyCost as run totals including what is already charged, and
  that a re-gate's remaining is ignored. extendNames is named.
- C1: backuppoolextend.js's header names the D16 budget stop as the one ending before the pass is over that demotes
  (the 403 names read as missing so far), and lists 'budget' among the end values.
- N4: the C35 (c) mutant row now says what was run: the gate timer given the absolute deadlineMs (no `- now()`, no
  clamp), which fires at once.
- N5: answerCopy reads remaining only for the gate; C12's getter arm asserts a re-gate's remaining is never read.
- N6: section 7 names the 10,000-item flush.

### Review round 4 (01-01)

- W1: the takeSnapshot comment now matches the code: the refusals keep their own sentence (input.pool's shape and the
  15-minute refusal end input; an unusable first clock reading ends failed); past them POOL_FALL_BACK and the
  allowlist, except a pre-check, which keeps its own sentence and flags with end precheck, fallThrough false and
  reason null; the three deadline ends; a gate go held to roomLeft(remaining, zero, zero, worstCase, weeklyCost);
  every batch after a full figure held to roomLeft; the re-gate once after a pass that SUCCEEDS.
- W2: the 1 GiB ruling is marked as the plan owner's and written into poolup-10544.md's slice d (see round 3).
- W3, the coordinator's call: noteRemaining and extendPass are unchanged (c2a's null-as-no-limit arms rest on them);
  in c2c an ok pass answer or an ok storeBatch answer whose remaining is non-null but not a full figure ends budget.
  A failing answer keeps its own end. C37 now asserts both (storeBatch: budget after batch 2, no batch 3; the pass:
  a null count and a missing count end budget before any batch, none and full are the controls). This replaces the
  earlier C37 arm, where a partial figure after a full one was kept and the run went on.
- C4: the poolNamingKey input note says what it does now (poolNames in a weekly run, the only name in pool mode).
- N5: the gate's deadline check is `!(now() <= deadlineMs)`, so a NaN clock ends deadline. No arm: deadlineMs is
  refused unless finite, and a NaN at that one reading needs a clock that answers NaN only there.
- N6: C35 (c) asserts the far refusal's top sentence is its own (equal to pool.because, not the fixed one), and a NaN
  first clock reading answers its own sentence with end failed. Mutants: past set before the 15-minute refusal, and
  before the usable-clock refusal, both red.
- N7: the weekly manifest (and memberProof) is built only after the pool-mode return, so pool mode never builds or
  signs it. The period-boundary check before it still applies to both.
- N8: C20 keys asserts the weekly end's own sentence in place of `pool.stored === undefined`.
- N9: input.pool is read once, in takeSnapshot; its table, bucket (and the bucket's prefix) and deadlineMs are copied
  into state.pool.pin, and every site reads the copy. "C1 input.pool is read once" counts each getter at one read.

### Review round 5 (01-01)

- W1: C17's "only empty files" arm could not fail: its clock jumped only past the sixth reading, and the run makes
  five. It now jumps from the first reading after the after-gate deadline check (keyed on the gate having answered,
  not on a raw count), and asserts as premises five readings in all and one after the gate, so a new clock reading
  cannot disarm it silently. Mutant: the tEnd period check moved above the nothing check, red.
- N2: the "Why pool mode refuses this input" comment sits on poolInputProblem, not pinOf.
- N3: the takeSnapshot comment says a go that arrives past the deadline is refused (a late go false still ends
  choice, a late malformed answer still ends gate), and names pool.stored and pool.pendingDemoted on noManifest.

### Review round 6 (01-01)

- W1: an ok storeBatch answer whose remaining is non-null ends budget unless both remaining and chargeAtRemaining
  are full figures; a full remaining with no charge beside it used to be ignored, and the run spent on the older
  figure. C37's round-2 arm now expects budget after that one batch, with a control (the same figure with its charge
  is adopted and the run goes on). This replaces the round-2 W1 behaviour (figure kept, run goes on).
- N2: a proved entry must carry its name's own pool key (poolKeyOf, the same `<org>/<member>/<epoch>/pool/<name>`
  storeBatch's keyOf builds from owner and epoch) and a safe-integer lockedUntilMs at or past the manifest lock floor;
  else end weekly. C20 keys gained another name's key, another owner's, a NaN lock, a lock one below the floor and a
  fractional lock. The P1 stand-in storeBatch now builds its keys from its context, since C16 runs under other orgs.
- N3: input.pool is read inside a try; a getter that throws is pool mode with no usable input, end input (arm in
  "C1 input.pool is read once").
- N4: the frozen-view arm returns a valid go, so it is the write to the frozen view that ends regate.
- N5: C3 asserts the exact end (access, "not under o1/m1, this run's account"); C1's refusal loop asserts no gate
  call, no pass and no batch in place of a relay count the stand-ins made empty.
- N6: the takeSnapshot comment lists every refusal, says fails before them keep their own sentence with end failed,
  that the budget rule applies to ok answers only, and that the pass figure is adopted only when it asked a name and
  a storeBatch figure only with its charge.
- N7: bucketPrefix is set with `past`, after every refusal (null on all of them; arm: a far deadline with a bucket).
- For the PR: round 4 moved the weekly manifest build below the end-of-run clock and period check, so the WEEKLY
  path now reads the clock and checks the period before it builds the manifest and signs memberProof. No behaviour
  change (neither step reads the other's result), but the PR touches the weekly path and should say so.
- A correction to my own reports: in rounds 1 to 5 the test loops printed `rc=$?` after a `$(basename ...)` in the same
  echo, so the rc shown was basename's, not node's. The tallies on the same lines (fail 0 every time) were the
  node runs' own, so no failure was hidden; from this round the exit code is captured on the line after node.

### Review round 7 (01-01)

- W1: C32's gate-race arm now gives a deadline 1.5 s ahead and a gate that rejects 3 s after the call; it asserts end
  deadline and the gate-timeout sentence. The "gate awaited bare" mutant now fails cleanly (the late reject ends the
  run threw), not by timeout.
- W2: "C29 the pass is given the gate's weeklyCost" asserts the stand-in pass's ctx.weeklyCost equals the gate's; and
  C8 gained a run through takeSnapshot with 601 short names and the relay's figure one short of the next 101 plus
  the weekly cost: one /extend, end budget. Mutant (weeklyCost dropped at the pass call) red on both.
- N3: C5's order check asserts its premises: the walk sent a pool-head or a grant, and the pass sent an /extend
  before it. Mutant (a pass that sends nothing) red; before, it would have passed vacuously.
- N4: C17 asserts every top-level key is one of the nine allowed. No c2c ending reaches poolAnswer with a key outside
  the named flags today, so the "move only the named flags" mutant stayed green on the endings alone; poolAnswer is
  now exported for a unit arm (retryLater and staleIndex move under pool past the refusals; a pre-check keeps
  staleIndex at the top), and the mutant is red.

### Review round 8 (01-01)

Blind opus round: 0 B, 1 W, 0 C, 6 N. All folded.

- W1 (re-gate timer): the C32 re-gate arm's hook now RESOLVES a valid go 500 ms after the call, against poolHookMs 50; the
  arm asserts end regate and under 450 ms. Both mutants red: no timer, and a timer on POOL_HOOK_MS.
- N2: pinOf's Array.isArray is inside its try, so a revoked Proxy as input.pool gives pin null and ends input (C1 arm).
  pinOf now catches everything itself, so its call in takeSnapshot needs no second try.
- N3: poolAnswer keeps the ending's own pool key when a top-level key of the same name moves under pool (C17 unit arm).
- N4: a storeBatch chargeAtRemaining past run.charge (either field) is unusable and ends budget (C37 arm). The two older
  C37 arms answered a fixed charge of 1 object, which was past run.charge at the first batch; they now answer the run's
  own charge, which is what a relay reports.
- N5: usable(t) runs before the 15-minute refusal, whose sentence is built from POOL_DEADLINE_AHEAD_MS (same text; C35 (c)
  asserts it). Arm: a first reading of -1e16 ends failed, not input.
- N6: a stored lock past t + LOCK_MAX_MS + 1 h ends weekly (C20 keys arm, with a 38-day CONTROL). The new ceiling found
  C15's stand-in answering a 40-day lock, which uploadManifest would refuse: it now answers 38 days. backuprun's C33
  stand-in likewise moved from 60 days to 38.
- N7: C33 (3) has a control: a weekly taker answering top-level newPeriod with next week's grantedPeriod makes two take
  calls. Mutant (no retry) red.

Weakest premise: the W1 arm's 450 ms bound rests on the run before the re-gate taking well under 400 ms on a busy Mac;
it took far less in every run here, but a loaded CI box is where it would flake first.

### Review round 9 (01-01)

Blind sonnet round: 0 B, 3 W, 0 C, 2 N. All folded; tests only, the engine is unchanged.

- W1 (a given bucket): C10 now runs with input.pool.bucket set to the fake relay's <host>/bucket/. With short names, an
  /extend under /bucket2/ ends moved/bucket; with none, a grant under /bucket2/ (grantBucket) does too; each has a
  matching-bucket CONTROL ending noManifest. keepOf puts the bucket back before each storing run. Mutants red: both hooks
  given bucket: null, the pass alone, storeBatch alone.
- W2: the C32 gate arm no longer sleeps. Deadline 5 s, reject at 8 s; the hook settles a promise the arm awaits, and the
  arm asserts late is false when take returns. The bare-await mutant is red again.
- W3: the C32 re-gate arm has no wall-clock bound: the hook sets answered just before it resolves, and the arm asserts
  answered is false when take returns. Both timer mutants red again. This retires round 8's weakest premise.
- N4: the "two builds under 60 s" assertion in C1's over-allowance arm is gone, with its unused start time.
- N5: C36 (d): deps.fs lists 100,001 unreadable names in one folder, so the gate view has 100,000 skipped and
  skippedExtra 1. MAX_SKIPPED is not exported, so the test holds its value (100000) with a note. Mutant (view
  skippedExtra fixed at 0) red.

Weakest premise: the W1 extend arm's moved answer rests on the fake relay's extendBucket2 URL being the pass's first
answer; the arm asserts /extend came first, but not that no grant was made before it.

### Review round 10 (01-01)

Blind opus round: 0 B, 1 W, 0 C, 5 N. All folded.

- W1: C37 has a bytes arm: chargeAtRemaining with the run's objects and one byte past its bytes ends budget after one
  storeBatch call. Mutant (bytes half deleted) red.
- N2: pinOf gives an array bucket a prefix nothing accepts (so it is refused) and reads an object's prefix once; an
  array's prefix getter is never read (C1 arm asserts 0 reads). Mutant (array passed through) red.
- N3: storeBatch's prefix is adopted only when the run has none, as the pass's is; an ok storeBatch answer naming
  another prefix than the run's ends moved/bucket (C20 keys arm, same-bucket CONTROL). Mutant red. Call: only an ok
  answer is turned into a move; a failing one keeps its own end, as the contract says of every failing answer.
- N4: the doc comment says a storeBatch figure is adopted only "not past the run's charge", and states the bucket rule.
- N5: C15's child makes its kbpool15-* folder under the parent's SANDBOX, which test.after removes whatever happens.
  No check changed, so no mutant; no kbpool15-* folder is left in TMPDIR.
- N6: poolInputProblem's table checks sit in a try, so a throwing names getter is the table refusal, end input (C1
  arm). Mutant (no try) red.

Weakest premise: N3 is checked through a stand-in storeBatch; the real one already ends moved/bucket on a grant under
another bucket when it is given the run's, so this arm covers an answer the real callee should never give.

### Review round 11 (01-01)

Blind sonnet round: 0 B, 1 W, 0 C, 5 N. All folded.

- W1: the pool.stored lock ceiling reads the clock after each storeBatch answer (tLock + LOCK_MAX_MS + 1 h), as
  uploadManifest does at its check, not the run's start. C20 keys arm: a run 30 minutes into a period, the clock 6
  days on (same period) at storeBatch, a lock 44 days past the start, reaches noManifest. Mutant (t instead) red.
  Call: the new reading fails closed when unusable (failed, the clock sentence), else a NaN would refuse every lock as
  weekly. That moved the C17 usable(tEnd) arm's NaN to the second reading after storeBatch (premise: two readings),
  and a new C17 arm covers the lock reading itself. Mutant (no usable check there) red. The doc comment states the rule.
- N2: C35 (c) arm: no poolHookMs, a re-gate answering go after 20 ms, noManifest. Mutant (default 1 ms) red.
- N3: both hook views are frozen at the top level; C35 (c) arm writes two fields of each and expects a TypeError.
  Mutants (either view unfrozen) red.
- N4: the lock comment names LOCK_MAX_MS, not a line; engine.reachable's storedMatches excuse names the PUT's ETag
  test in putNames, not backuppoolwalk.js:320.
- N5: C15's child execFileSync has timeout 120000.
- N6: C17 asserts only afterGate === 1, not five clock readings. The round 5 swapped-order mutant rerun: red.

Weakest premise: the W1 arm moves the clock only inside storeBatch, so it shows the ceiling is read after the
answer, not that no earlier reading (the gate's) is used; the t mutant is the one it was built to catch.

### Review round 12 (01-01)

Blind opus round: 0 B, 1 W, 0 C, 6 N. All folded.

- W1: the gate reads the clock once before the race; a reading below the run's first (t) ends deadline with its own
  sentence, and the race is capped at deadlineMs - t as well as deadlineMs - tGate. C35 (c) arm: the clock steps back
  an hour after t, the gate never answers, deadline 300 ms ahead; end deadline with the clock sentence. Mutants: no
  refusal red; no cap EQUIVALENT while the refusal holds (a reading at or past t cannot leave more than deadlineMs - t);
  both removed red by timeout. Kept the cap anyway, as the second of two guards.
- N2: an ok pass answer naming another bucket than the run's set one ends moved/bucket, as storeBatch's does (C29 arm,
  same-bucket CONTROL). Mutant red.
- N3: POOL_PASS_ENDS and POOL_WALK_ENDS hold each callee's end list (the pass: weekly, access, moved, poolOff, budget,
  member; the walk adds breaker, rotate, newPeriod); any other end reads as weekly. C29 arms for each callee with a
  listed-end CONTROL. Both mutants red.
- N4: pool mode no longer writes objects: the walk skips a name already in stored, and the nothing check counts stored.
  The weekly path is unchanged. Mutants (nothing check on objects; no skip of a stored name) red.
- N5: each proved entry is read once into { key, lockedUntilMs } (in a try: a throwing answer is no entry, weekly), and
  that copy is checked and kept. C20 keys arm with counting getters. Mutant (the answer kept as given) red.
- N6: keys() builds ctx.period from the clock at each call in P1 and P2.
- N7: statentries2's execFileSync has timeout 60000.

Weakest premise: the W1 arm cannot show the cap alone; only the refusal-off mutant with the cap off turns it red.

### Review round 13 (01-01)

Sonnet round: 0 B, 0 W, 0 C, 5 N, converged. NITs folded.

- N1: poolStopFields takes the end the run answers (calleeEnd's): moved only on a moved end, the grant only on a
  newPeriod end. C29 arm: an unlisted end with grantedPeriod and moved reads weekly with neither; a newPeriod CONTROL
  keeps its grant and no move. Mutant (raw answer) red; the new-period half alone is EQUIVALENT (newPeriod is listed).
- N2: C29 arm: two short names, an ok pass asking one with a full figure; the re-gate sees chargeAtRemaining.objects 1.
  Mutant (refund below the adoption) red.
- N3: the prediction's clock reading below the run's first ends deadline ("... before the pool prediction"). C35 (c)
  arm. Mutant red. The round 12 gate arm now finds the gate's reading on a counted run and steps back only from it;
  its refusal mutant rerun: red.
- N4: UNTESTED, recorded here: the refusal of a prediction that does not answer one row per listed file
  ('the pool prediction did not answer one row per listed file') is reachable only through predictFiles, which builds
  its rows from the same list; no seam replaces predictFiles in pool mode, and none was added.
- N5: P1 and P2 take one clock reading per test (test.beforeEach sets T0), and PERIOD, OLD_WEEK, FLOOR() and keys()'s
  period all come from it.
