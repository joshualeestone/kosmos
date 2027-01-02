# poolswitch-10544: slice d of kosmos#10544, the switch (backuprun and backuptick, parent section 2)

Parent plan: `.claude/plans/poolup-10544.md` (version 5.23), "Order of work" item d (:441-467). Base: origin/main
ccb15b3dd7, with c3a1, c3a2, c3a3 and c3b merged. Every file:line below is at that base and was read before it was
cited. Written 2027-01-02 (05:28 CST).

## 0. The call in one paragraph

d is too big for one PR. It is split into four slices, and this plan designs only **d1** in full. d1 wires the pool
run into backuprun behind the existing switch and behind a CLOSED MEMORY GATE in code, so that with the switch on a
production Mac still runs exactly today's path, while tests reach the whole pool path through a seam. d1 owns the
probe, the run mark, parent 2c, the table readings and load at 2d, the gate and re-gate arithmetic, `input.pool`, the
state write of every pool ending, the compaction before it, and the weekly fall-through in the same tick. The memory
gate FAILS today (part (i) at 1,601.8 MiB, part (ii) not established and estimated at 1,096.9 to 1,370.4 MiB while
the manifest PUT is in flight), so d1 does not meet it and does not pretend to: the slice that measures and meets
it is d4, and only d4 may open the gate.

## 1. The split

| slice | what | why apart |
|---|---|---|
| **d1** (this plan) | the pool run and its weekly fall-through in backuprun, section 2a to 2e, every ending's state write, compaction at a successful end, the answer the caller sees; pool mode reachable only through a test seam (memory gate closed) | the one coherent unit that can be tested end to end through backuprun with the real takeSnapshot |
| d2 | the stat cache writes of WEEKLY runs with the switch on (parent section 1, STAT CACHE, :152-171 and :179-190: advisory, after the final state write, the WEEKLY-TABLE mark, entry building caught); stat entry pruning by the run's listing (`keepPaths`); the seal cap HEAD pass (parent :194-197) | touches the weekly path's final write, which d1 leaves byte for byte as it is; needs the listing, which backuprun does not hold today |
| d3 | the fill pass (parent 2f, :307-334): the second probe, the fill-done mark, the residual test, a fill budget from `allowance`; parseExtend gains `allowance` (backupupload.js:789-790 parses only `remaining`); storedMatches' excuse (engine.reachable.test.js:28) resolved | needs d2's weekly entries to ever start (parent :160-162), and a relay field no Mac code reads yet |
| d4 | the memory gate (section 6 below): part (i) and part (ii) measured as the gate defines them, the work that brings both under 1 GiB, and the one-line change that opens the gate | the only slice allowed to turn pool mode on; its figures are its evidence |

Order: d1, then d2, d3 and d4 in any order; d4 last if it is the one that opens the gate, since opening it before d2
and d3 would run pool mode on a Mac that never fills (parent :160-162: without weekly entries the fill never starts,
and a tree over about half the allowance then never enters the pool). The drill (parent e, :468-469) does not wait for
d4: it measures relay and S3 answers, which backupupload's functions reach directly on a staging relay without
backuprun (weakest premise D1).

## 2. What other plans hand to d, and where each lands

| requirement | source | lands |
|---|---|---|
| the switch, section 2 | poolup :441 | d1 (sections 3 to 5) |
| d after c3b | poolup :441-442; poolseal :31 | met: c3b merged at ccb15b3dd7 |
| weekly runs' stat cache writes with the switch on | poolup :442-444; poolseal :905-909; poolunch :855-857 | d2 |
| memory gate, (i) and (ii), in-flight PUT measured before relying on (ii) | poolup :445-460; poolseal :625-642, :801-806, :910-913; c3a3 decisions D12 | d4; d1 keeps the gate closed (D1) |
| the pool run's worst case reserves 8 manifest bounds, not 4; d edits parent 2e with the gate | poolup :464-465; poolseal :875-879, :893-895 | d1 (section 4.6; the parent's 2e text is edited in d1's PR) |
| whether the weekly fallback's weeklyCost reserves 8 manifest bounds | poolseal :895-897 | d1: it does (D5) |
| the replay reserve: replayed extend objects, replayed grant objects and bytes | poolup :466-467; poolseal :880-885, :899-901 | d1 (section 4.6, D6) |
| compaction before the state write that records the manifest, for complete and unchanged | poolseal :608-615; poolunch :307-308, :854-855 | d1 (section 4.8) |
| the period marks for poolLists, abandon, poolOff (a day) and P4's weekly mode; accessFaultSince from access; rotation on moved bucket; sealed dropped on a fall-through with demotions | poolseal :890-892 | d1 (section 4.7) |
| lastSealed passed to a pool run | poolunch :851 | d1 (section 4.5) |
| an unchanged pool ending: clean for accessFaultSince, no failure mark, run mark cleared; weekly-by-choice from an unchanged ending in a choice period | poolunch :851-858 | d1 (section 4.7) |
| a null `pool.bucketPrefix` on an unchanged answer means "no bucket known", never a change; a null never overwrites the block's bucket; the stored pool bucket copied into `input.pool.bucket` | poolunch :345-374, :858-860 | d1 (section 4.5, check S10) |
| the fallback runs after every pool ending but precheck, complete and unchanged, in the same tick, with the same inputs the pre-checks read | poolmode :573-584 (D2), :146-150, :154-156, :170-172 | d1 (section 4.9) |
| a pool `newPeriod` answer: d decides the fallback's period | poolmode :700-702 (D17) | d1 (D3) |
| `pool.measuredStop` never kept; the fallback's stop is the one kept | poolmode :165-172 | d1: backuprun keeps only top-level measuredStop (backuprun.js:292), which a pool answer never carries |
| gate counts concrete, never null | poolmode :634-636 (D11) | d1 (D9) |
| the pass re-gate reads `asked === 0` as "the pass sent nothing" | poolmode :709-714 (D18) | d1 (section 4.6) |
| re-gate rows, not names; allProved decides the re-price | poolmode :720-723, :411-416 | d1 (section 4.6) |
| worst case counts every extendNames name once, on top of 2e's per-file figure | poolmode :730-735 | d1 (section 4.6) |
| the discounted pre-check (pool only removes cost from today's pre-check) | poolmode :585-594, :724-727 | not d1: "Not in this slice" (D2 of c2c stands) |
| chargedPeriod handled before the fallback re-reads | poolseal :825-830 (D5) | d1 (section 4.9) |
| `uploaded`/`reused` on a pool answer ("d owns what a person is shown") | poolseal :819-822 (D9) | d1: left at 0, no reader shows them (section 5) |
| the table d hands in has all twelve methods | poolseal :603-607 | d1: it is the real loadTable/startTable table (check S2) |
| the relay authenticates the account backuprun puts in ctx.member | poolmode :612-615 (D5) | d1 checks the Mac's half (owner = `${org}/${member}`); the relay's half is the drill's |
| readHeader, startTable, loadTable excuses come off; sealCapFor stays | engine.reachable.test.js:24-27 | d1 removes the three; sealCapFor waits for d2 |

## 3. The switch and the memory gate (d1)

- The switch stays where it is: `KOSMOS_BACKUP_POOL`, read by poolOn (backuprun.js:327-328), "1" trimmed, off by
  default, with `deps.pool` as the test override. d1 does not move or rename it.
- d1 adds ONE more condition, in backuprun beside poolOn:

  ```
  const POOL_MEMORY_GATE_MET = false;   // kosmos#10544 d4 opens it, with its figures (poolswitch-10544.md section 6)
  function poolRunOn(deps) {
    if (deps && typeof deps.poolRun === 'boolean') return deps.poolRun && poolOn(deps);   // tests only
    return poolOn(deps) && POOL_MEMORY_GATE_MET;
  }
  ```

  Everything in sections 4 and 5 runs only when `poolRunOn(deps)`. With the switch on and the gate closed, a run does
  exactly what it does at ccb15b3dd7: the slice (i) block is kept and its naming key handed to the snapshot
  (backuprun.js:219-228, :271), and no pool input, no probe, no run mark and no table step happen. C24
  (backuprun.test.js:683-693) and the two slice (i) tests (:450-501) stay green unchanged; C24's title gains "(without
  the test seam)".
- `deps.poolRun` is a test seam in the same family as `deps.pool` (backuprun.js:43-44 lists backuprun's test deps);
  no production caller passes it (personalbackup.js:557 passes ensureMemberKey, pointerName, requireProof and planGb;
  backuptick's startWorld passes none, backuptick.js:417-436).

## 4. The pool run (d1), in the order it happens

All of it lives in a NEW module, `engine/backuppoolswitch.js` (D8), called from backuprun's snapshotStep. backuprun
keeps the orchestration and the state writes; the new module holds the probe, the gate and re-gate factory, and the
pure block transitions (what each ending does to the pool block). It requires backupupload, backuppooltable,
backupstate, backupsnapshot and backuppoolextend (roomLeft is not re-implemented; the snapshot already applies it,
backupsnapshot.js:894-909). It is not a SCAN_RULES module and backupsnapshot does not require it, so the
fresh-process load test (backupsnapshot-statentries2-10544.test.js) and sourcehash are untouched.

### 4.1 Where it sits in snapshotStep

snapshotStep (backuprun.js:202-320) keeps its loop of two passes (`i`, :211). d1 adds the pool run to the FIRST pass
only (`i === 0`), after today's cap and pacing checks (:244-245) and the device key (:246-247), and before today's take
(:267). So a paced hour still sends nothing (D2), and the pool run is never tried in a granted week's second pass (D3).
The pool run answers one of two things to snapshotStep:
- `{ final: result }`: its answer is the tick's answer (complete, unchanged, precheck). snapshotStep runs the shared
  bookkeeping (4.9) on it and breaks out of the loop as it does today.
- `{ fellThrough: true }`: the ending's state write is done; snapshotStep re-reads the period record and runs today's
  weekly take, in the same tick (4.9).
Every other case (the gate closed, the seam off, a mark, a probe that does not admit, a throw before the run mark)
answers `{ weekly: true }` having written at most one state write, and today's path runs as it is.

### 4.2 2a: the leftover run mark, and the switch-level checks

- At the first state write of the run (backuprun.js:229), when `poolRunOn(deps)` and the block (from forEpoch, :226)
  has `runStarted` non-null, the mark is CONSUMED in that same write (parent 2a, :247-254): kind `run` marks its
  period `weekly: 'failure'` ONLY when that period's mark has no reason yet (a recorded choice is never replaced);
  kind `fill` has no further effect; `runStarted` is set null. It never touches accessFaultSince (parent :250-252).
  The transition is a pure function, `consumeLeftover(block)`, caught: a throw leaves the block as read and the run
  goes on (parent section 2, :234-242).
- Then, before the probe, the run is weekly (`{ weekly: true }`, nothing sent, nothing written) when any holds:
  `poolOffUntil` is ahead of `now()`; the label's mark has a `weekly` reason or `poolListsUsedUp`; the write at :229
  answered `poolLeftOut` (backupstate.js:487-489: the block was left out, so the run drops its in-memory block and
  passes NO poolNamingKey for the rest of the run, parent :238-242; today's take at :271 then gets none either);
  `p.manifestAsks + 2 * MANIFEST_RESERVE > ASK_CAP` (parent 2c, :273-276: 8 within the 40, backuprun.js:325-326).
  The marks are read under the CLOCK's label here, not the probe's period (D2).

### 4.3 2b: the probe

- `probe(macRequest, { owner: `${pair.org}/${pair.member}`, epoch: String(k.epoch), bucket })` in the new module: one
  fresh random 64-hex name (crypto.randomBytes(32)), sent first to /extend with `floorMs: null` (askExtend,
  backupupload.js:797-805; parseExtend refuses any extension in a probe answer, :758-759) and then to the pool-head
  route (askPoolHead, :898-909). Both spend nothing. `bucket` is the block's, wrapped `{ prefix }` or null.
- Outcomes, as parent 2b (:255-267):
  - both ok, the name `unknown` in both, and the extend answer's `remaining` with BOTH counts non-null safe integers:
    the probe ADMITS, answering `{ period, remaining }` (parseExtend's `period` and `remaining`, :789).
  - pool-off for a day (`poolOffUntil = now + DAY`, in one state write, caught; the run then goes on weekly): the extend
    refusal code `backup_pool_off`; the tunnel's exact text `does not sign POST "/v1/org/backup/extend"`; a 404 with no
    `backup_off` code; the same three for the pool-head route (its route string in place of /extend), and its 409
    `read_needs_escrowd`; an extend answer with `remaining` null or either count null (D9).
  - otherEpoch on the extend answer (parseExtend :750-751): weekly this run, no mark, no pool-off; the weekly run meets
    today's otherEpoch itself (parent :260-261, :212-213).
  - anything else (no status, `replayed` twice, any other refusal or a parse failure): weekly this run, no mark
    (P4: "the probe never stops a backup").
- 2c's one probe-dependent rule (parent :268-271): the probe's `period` must EQUAL the clock's label, else the run is
  weekly, writes NO period mark and no run mark.

### 4.4 2d: the run mark, the rotation triggers, the readings, the load

In this order, every step caught (a throw after the run mark is written clears it and records `weekly: 'failure'` in
one write, parent :236-237):
1. The RUN MARK `{ period: label, started: now(), kind: 'run' }` is written (one state write) BEFORE anything else of
   2d (parent :244-246). `t2d = now()` is taken here.
2. ROTATION TRIGGERS, before any reading that makes a table (parent :100-102, :208-210): `rotationOwed` set (it carries
   every source: an UNKNOWN reading taken at parse, backupstate.js:392-400; a member key changed within the epoch,
   :518; a bad field, :305-307), or `readHeader` (backuppooltable.js:197-226, deadline t2d + 5 minutes) plus `reading`
   (:229-240) answering MISSING or MISMATCH. Any one ROTATES (4.7, "rotate"): one state write that sets a new naming
   key, bucket null, the label into `rotations`, `rotationOwed` null, `runStarted` null and the label `weekly:
   'failure'`; NO table is made (parent :199-201). The run then goes on as today's weekly path in the same tick
   (`{ weekly: true }`).
3. Otherwise the reading:
   - MOVED, FRESH, STRAY: `startTable` (:755-770), then `tableKeyId = namingKeyId(block.namingKey)` in one state write
     (file first, then the key, parent :105-112). The table startTable answers is the one the run uses.
   - ADOPT: `tableKeyId` set (one write), then `loadTable` as MATCH.
   - MATCH: `loadTable` (:772-824) with deadline t2d + 5 minutes.
   A load that throws `corrupt` ends the pre-gate stretch weekly with `rotationOwed: true` in the write that records
   the weekly mark (parent :118-121); `io`, `deadline`, `toolarge` or `mismatch` record `weekly: 'failure'` and owe
   nothing (a read error discards nothing, parent :119-120), except `mismatch`, which owes a rotation (a header that
   changed between the reading and the load is a MISMATCH the next 2d must act on).

### 4.5 The pool input

takeSnapshot gets the weekly input backuprun builds today (backuprun.js:267-278: roots, memberPk, namingKey and id,
deviceKey, index, bucket, proofKey, priorStop, ctx with `period: label`) plus:
- `pool: { table, bucket: block.bucket ? { prefix: block.bucket } : null, deadlineMs: t2d + 10 * 60 * 1000 }` (pinOf,
  backupsnapshot.js:202-210, and poolInputProblem, :212-228; the pre-gate stretch is 10 minutes, parent :176-177; the
  snapshot refuses a deadline more than 15 minutes past its first clock reading, :1070, so 10 from t2d leaves room);
- `poolNamingKey: block.namingKey` (already passed, :271);
- `lastSealed: p.sealed` under today's rule (`typeof p.sealed === 'string' && p.askedFor === askedFor`, :270).
  The same field as the weekly run's: the hash separates the kinds (poolContentHash is tagged 'pool' and covers the
  period and the pool key id, backupsnapshot.js:988-991; contentHash is untouched, :979-982), so a pool run never
  answers unchanged against a weekly manifest, nor the reverse (parent :24-29).
- The period is the clock's label, equal to the probe's (4.3).
and in deps (snapshotDeps, backuprun.js:192-197, gains them only for the pool take): `poolGate` and `poolRegate`
(4.6), and the same `beforeManifest` reservation closure (:257-266), so a pool run's manifest requests are reserved on
disk exactly as a weekly run's are.

### 4.6 2e: the gate and the re-gate arithmetic

`gateFor({ remaining, planGb, maxFile })` in the new module answers `{ poolGate, poolRegate }`, two closures over
one run's memory. Units are the RELAY's (objects, sealed bytes), the same for a plan and a company (parent :283-286).
Per file f of the gate view (view.files[i] with view.predictions[i], backupsnapshot.js:891-893; rows from predictFiles,
backuppoolpredict.js:28, :44-56):
- UPPER(f): objects `chunksMax(f, maxFile)`, bytes `f.size > maxFile ? 0 : sealedMax(2 * f.size) + chunksMax * 4148`
  (the shape of backupsnapshot.js:1137-1140 and :1205; chunksMax and sealedMax at :806 and :126, exported by d1).
- KNOWN(f): a predicted row: `row.chunks` objects and `row.sealedBytes` bytes; a skipped row: 0 and 0; an unpredicted
  row: UPPER(f).
- MANIFEST BOUND M (objects 1 a grant; bytes `sealedMax(1024 + sum over files of upperBound-shape with the file's
  chunk count n + sum over view.skipped of entryBytes)`): upperBound's shape (backupsnapshot.js:807-812) with
  `n` the row's chunk count when predicted, chunksMax otherwise, and the real `view.keyLen` in place of MAX_KEY_LEN.
  Never the JSON budget (parent :288-290).
- weeklyCost = sum of KNOWN(f) + **8** x M (D5: 2 x (MAX_REGRANTS + 1), replays charged twice as on the pool side).
- worstCase = sum over files NOT all-proved of UPPER(f), times 2 for the replay reserve (D6); plus
  `2 x view.extendNames.length` objects (every name the pass sends, once, then its replay; this covers all-proved
  files' short names, so an all-proved file adds nothing else, poolmode :730-735); plus one object per listed name
  (the stale re-extend, parent :287-288: the sum of each row's chunk count, or chunksMax unpredicted), times 2
  (replay); plus **8** x M (poolseal :875-879).
- poolGate(view): `{ go: true, worstCase, weeklyCost, remaining }` when worstCase + weeklyCost fit `remaining` in
  both units (parent :299); else `{ go: false }`, which the snapshot ends `choice` (backupsnapshot.js:894-896), reason
  choice. `remaining` is the probe's, copied.
- poolRegate(view): the same weeklyCost; worstCase raised, for each demoted row with `allProved: true`, by that file's
  UPPER x 2 (it was priced as all-proved; poolmode :720-723); a row with allProved false changes nothing (it already
  cost its upper bound). The path-to-file map is kept from the gate's view. `view.asked === 0` is read as "the pass
  sent nothing" (poolmode D18). Always `{ go: true, worstCase, weeklyCost }`: the snapshot's roomLeft decides
  (backupsnapshot.js:926-931, backuppoolextend.js:117-123).
- d1's PR edits parent 2e (poolup :286-296) to say 8 manifest bounds and the replay reserve, as poolseal :878 asks.

### 4.7 Every ending, and what its one state write records

Applied by a pure `endedBlock(block, { period, end, answer, nowMs })` in the new module, then written by backuprun
with the answer's withRun (backupstate.js:537-572) in the SAME state write, so a kill between them loses neither
(parent :245-247). Every row clears `runStarted`.

| pool.end | block | period record (withRun) | then |
|---|---|---|---|
| complete | accessFaultSince null (a clean pool run); bucket set from `pool.bucketPrefix` only when the block's is null | sealed = the pool hash (:570) | compaction first (4.8); the tick's answer |
| unchanged | accessFaultSince null; a null bucketPrefix changes nothing (poolunch :345-358) | sealed kept (:570) | compaction first; the tick's answer |
| precheck | nothing else (no weekly mark: the weekly run would refuse the same way, poolmode D2) | as today (staleIndex drops the index, :542) | the tick's answer, no second listing |
| choice | the label `weekly: 'choice'` | as today | fall through |
| access | label `weekly: 'failure'`; accessFaultSince = now when null; when it is set and its period (periodOf(accessFaultSince)) is EARLIER than the label, poolOffUntil = now + 7 days (parent :358-360) | as today | fall through |
| breaker | failure; poolOffUntil = now + 7 days (parent :221-223) | as today | fall through |
| poolOff | failure; poolOffUntil = now + DAY | as today | fall through |
| poolLists | failure; `poolListsUsedUp: true` | as today | fall through |
| rotate, or moved with `moved: 'bucket'` | ROTATE: a new naming key, bucket null, label into rotations (newest 8), rotationOwed null, tableKeyId KEPT (so the next 2d reads MOVED, parent :200), failure; if another rotation in `rotations` is within 8 periods of the label (periodEndMs, backuppoolwalk.js:80), poolOffUntil = now + 28 days (parent :224-225) | sealed DELETED | fall through |
| moved with `moved: 'epoch'` | failure only (not a rotation, parent :211-213) | as today | fall through; the fallback's grant meets otherEpoch (poolmode :143-150) |
| newPeriod | failure | as today | fall through in the label; today's granted-week pass follows (D3) |
| every other end (input, predict, gate, deadline, budget, regate, weekly, member, abandon, tooManyPieces, tooLarge, nothing, threw, failed) | failure | as today | fall through |

And, on every fall-through row, when `answer.pool.demoted > 0` the period's `sealed` is deleted (P4 :26-29; the count is
extend demotions plus the list's forced and second-stale demotions, poolmode :133-140, poolseal :837-841). A pool
run's period has no reason when it starts (4.2 refuses a marked one), so each ending writes the period's first reason,
and a reason is never moved from failure back to choice (parent :66).

The weekly-by-choice mark (parent :63-66) is set by the WEEKLY run's write, not the pool run's: whenever
`poolRunOn(deps)`, the label's reason is `choice`, and the weekly answer is ok (a stored manifest, or a weekly
unchanged ending). Nothing reads it until d3.

### 4.8 Compaction

Only at `complete` and `unchanged`, before the state write (poolseal :608-615): `table.compact({ evict: { indexCap:
indexCapFor(deps.planGb) }, deadlineMs: now() + 5 min, now })` (backuppooltable.js:52-57, :588). Without keepPaths
(the listing is not in backuprun; d2). Without keepNames: at both ends the names this run relies on are the last
completed manifest's, which compaction never evicts (:55-57). A compaction that throws is caught, and the state write
still goes ahead (D4). No compaction on a fall-through: the journal already holds every append (each demote, seal and
proof is flushed as it happens, :45-46), and the only memory-only writes are the successful ends' (setStat,
setManifestNames, :47).

### 4.9 The fall-through, and the bookkeeping shared by both takes

- The bookkeeping after a take (backuprun.js:286-312: the reservation fallback, `ref.took`, measuredStop, chargedPeriod,
  withRun) becomes one inner function run on the pool answer AND on the weekly answer, so the pool run's requests are
  counted, and moved to the charged week when the relay charged another (poolseal D5, :825-830), before anything else.
- On a fall-through ending: that function runs over the pool answer with `endedBlock` applied, the state is WRITTEN
  (one write, caught: a failed write still runs the fallback, which meets the same failure and answers as today),
  then `p` is RE-READ (`forPeriod(ref.state, label, ...)`, backupstate.js:492-503), never the pool run's copy (parent
  :35-36). The fallback then re-checks the CAP (:244) on the re-read count and answers overAllowance as today if it
  fails, but does NOT re-check the pacing (:245): the pool run just set `askedAt` (parent :32-34). 2c admitted the pool
  run only with room for both (4.2), and one run sends at most MANIFEST_RESERVE requests (backuprun.js:325), so the
  re-check cannot fail on this run's own count; it is kept so that no count, from any source, is ever passed.
- The fallback is today's take, unchanged: same input (index and bucket from the re-read `p`, the same priorStop, roots,
  planGb), no `pool`, the block's poolNamingKey as today. Its answer is the tick's answer, with today's granted-week
  pass (:313-316) after it.
- The tick never sees the pool answer on a fall-through. backuptick's tick calls runBackup once and reads only the
  final answer (backuptick.js:209-230), so the fall-through is exempt from the tick's backoff by construction (parent
  :31-32), and backuptick needs no change in d1.

### 4.10 A pool step that throws

Every pool step before and at 2e runs in a catch (parent section 2, :234-242): consuming the leftover, reading the
marks, the probe, 2d, building the gate. A throw before the run mark is written: `{ weekly: true }`, nothing written.
A throw after it: one write clears it and records `weekly: 'failure'`, then the fallback. takeSnapshot itself never
throws (backupsnapshot.js:942-974, its catch at :966-970 answers a pool `threw` ending that falls through).

## 5. What the person sees

Nothing new. Screens show nothing a person does not need (Josh 12-17), and a pool run changes only what a backup
costs, never whether it happens.
- stripState (backuprun.js:175-180) gains `pool` in its drop list, so no caller sees a pool field: `pool.because` can
  name a pool name (backupsnapshot.js:146-151), and no reader wants any of it.
- A complete or unchanged pool answer has the weekly ok shape at the top (poolAnswer's exemption,
  backupsnapshot.js:246; poolunch :316-320), so personalbackup's noteRun (personalbackup.js:616-638) writes lastOk and
  skippedFiles from it exactly as from a weekly ok. `uploaded` and `reused` stay 0 on a pool answer; no reader shows
  them (poolseal :819-822).
- A fall-through answer is the weekly fallback's, so stopOf (personalbackup.js:582-588) and the tick's say-once
  (backuptick.js:227-230) see today's flags. A precheck answer keeps today's top-level flags (poolmode :162-164).
- Pool-off, the breakers and the access rule are NOT said to the person or the log (D7). The tick's say is for "a
  reason a person must act on" (backuptick.js:36-37) and a pool-off needs no act.

## 6. The memory gate: the call, how d4 measures it, and how d4 may meet it

**The call (d1): the gate FAILS today, so pool mode stays unreachable in production: `POOL_MEMORY_GATE_MET` is
false, and only d4 sets it true.** The evidence, each from the M2 record and the plans, not re-measured here:
- Part (i), the walk's end on 500,000 files x 3 names: c2c measured 1,601.8 MiB (poolup :446-447), over 1 GiB. M2 did
  not re-measure it; its own raised (c) walk-end, a first run with no predictions, is 1,344.0 MiB, also over
  (poolseal-c3a3-m2.md "Reached-where" and "What this says for slice d"). **Part (i) fails outright.**
- Part (ii), the manifest phase peak at the just-fits trees (j1 315,000 x 1, j3 169,000 x 3): 902.4 MiB AT THE SEAMS
  (j3, heapUsed 586.1 + external 316.3), but no seam reads memory while the manifest PUT is in flight. The real fetch
  holds the caller's buffer plus THREE copies for the whole PUT (Fold 5 at 100 MiB in process, Fold 7 with the server
  in a separate process: 404.1 MiB external in flight against 102.1 with the buffer alone). Five sealed sizes are then
  live (sealedP, uploadManifest's copy, undici's three), so j3 is ESTIMATED at 1,096.9 to 1,370.4 MiB, entirely over
  1,024. **Part (ii) under 1 GiB is not established, and the estimate says it fails.**
- The gate is the higher of the two (poolup :450), so it fails on (i) whatever (ii) turns out to be.

**How d4 measures it** (a measurement recorded in d4's PR and its plan's log, not a test; the harness in the session
scratch folder, never the repo):
1. The trees: M2's builder (60-byte files in thirds, 1,000 to a folder). Part (i): 500,000 x 3. Part (ii): the
   just-fits search re-run at d4's head for both shapes (d4 changes what the walk holds, so M2's 315,000 and 169,000
   may move).
2. Through backuprun, not takeSnapshot alone: a SECOND run of the pool path (the first completes and compacts), so the
   table is LOADED FROM DISK by d1's 2d (M2's was primed in memory, c3a3 decisions D5's weakest premise).
3. Readings as M2's (heapUsed + external, each also stated; the two-gc retained readings; the synchronous no-gc peaks at
   the five memoryAt seams), PLUS an IN-FLIGHT reading: a sampler started at upload-before-ask and stopped at
   after-putManifest, reading process.memoryUsage() on a short timer (the PUT awaits the network, so timers run) and
   keeping the maximum; the bucket server in a SEPARATE process (Fold 7's method), so the client's figure counts none
   of the server's received chunks. A control arm shows the sampler sees a 100 MiB Buffer allocated and held during a
   PUT (it must read at least 100 MiB over its baseline).
4. The gate figure is the higher of part (i)'s walk-end and the highest part (ii) reading (seams and in flight), both
   shapes; it passes only under 1,024 MiB. maxRSS is reported beside it (between-seams evidence, never the gate).

**How d4 may meet it** (candidates, none measured; d4 picks and measures):
- Part (ii): hand fetch a body it does not copy three times (a ReadableStream over the sealed bytes rather than a
  Buffer: undici's extractBody copies a Buffer body and its stream enqueues another copy, c3a3 Fold 3 "Reasoned from
  the source"); release uploadManifest's own copy before the PUT; stream the manifest build and seal so the JSON
  string and the sealed bytes are never whole at once (poolseal :676-678).
- Part (i): drop prediction rows after the walk reads them and stream the prediction (poolup :462-463).
- If d4 cannot bring (i) under 1 GiB for 500,000 x 3, the alternative it may propose instead of opening the gate for
  every tree: a file-count ceiling in d1's gate (poolGate answering `{ go: false }` above N files, N the largest tree
  d4 MEASURED under 1 GiB at both parts), which a person never sees (their backup runs weekly). That is a design change
  to this plan and needs its own review.

## 7. Checks (d1)

New file `engine/backuprun-poolswitch-10544.test.js` (through backuprun, with `deps.poolRun: true` unless the check says
otherwise), and `engine/backuppoolswitch-10544.test.js` (the new module's pure parts). The fake relay is
test-support/poolfake-10544.js (its /extend answer carries period and remaining, :136-139; its pool-head route, :145-152);
the probe's refusals are stubbed macRequest answers. Each check states the PREMISE that shows it reached what it tests;
each has a MUTANT that must turn it red, recorded in `.claude/plans/poolswitch-10544-mutants.md` when the code lands.

- **S1 The memory gate is closed in production.** Switch on (`deps.pool: true`), no `deps.poolRun`: the take gets no
  `pool`, the macRequest log has no /extend and no pool-head request, and the block's runStarted, marks and tableKeyId
  are as before. Premise: `poolNamingKey` IS in the take's input (the switch is on, the slice (i) path ran). Mutant:
  `POOL_MEMORY_GATE_MET = true`: red (a pool input and a probe appear).
- **S2 The seam opens it, and the input is right.** `deps.poolRun: true`, poolfake answering: the take gets `pool` with a
  table carrying all twelve POOL_TABLE_METHODS (backupsnapshot.js:192), `bucket` null for a block with none and
  `{ prefix: 'X' }` for a block with `'X'`, `deadlineMs` within 10 minutes of the run mark's `started`, `ctx.period`
  the label, and `lastSealed` equal to `p.sealed` when askedFor matches. Premise: the coordinator log shows exactly one
  /extend with one name and one pool-head with the same name before the first take. Mutant: the bucket passed as the
  plain string: red (the snapshot ends `input`, poolInputProblem :215).
- **S3 Probe outcomes, one arm each.** backup_pool_off, the tunnel text, a 404 with no code, the pool-head's 409
  read_needs_escrowd, remaining absent, remaining with bytes null: poolOffUntil = now + DAY, no run mark, one take
  WITHOUT pool. A transient (no status), replayed twice, another refusal: no poolOffUntil, no mark, one weekly take.
  otherEpoch: no mark, one weekly take. A probe period unlike the label: no mark of any kind. Premise per arm: the
  stubbed answer was the one given (the macRequest log holds that route, once). Mutants: a transient read as pool-off
  (transient arm red); the period check dropped (skew arm red).
- **S4 The probe spends nothing.** Over two runs: every probe name is unknown, is 64 hex, and the two differ; the bucket
  got no PUT and the coordinator no grant from the probe. Premise: both runs reached the probe (log). Mutant: a fixed
  probe name: red.
- **S5 What stops a pool run before the probe.** A label marked weekly (either reason), poolListsUsedUp, poolOffUntil
  ahead, and `manifestAsks: 33` (33 + 8 = 41): no probe, one weekly take, which succeeds (33 + 4 is within 40).
  Boundary: `manifestAsks: 32` probes. Premise: the weekly take ran (calls 1). Mutant: `+ MANIFEST_RESERVE` in place of
  `+ 2 * MANIFEST_RESERVE`: the 33 arm red.
- **S6 The run mark.** A stub loadTable reads the state file from disk: it already holds runStarted `{ period: label,
  kind: 'run' }`. After a fall-through ending, runStarted is null and the label is `weekly: 'failure'` in the SAME file
  version (one write: the test counts writeStateAsync calls between the take and the fallback's take). Leftover: a
  state with runStarted `{ period: P, kind: 'run' }` and no reason for P gets `weekly: 'failure'` for P and runStarted
  null at the first write; with P already `choice` it stays `choice`; kind `fill` adds no mark; accessFaultSince never
  changes. Premise: the leftover was on disk before the run (read back). Mutants: consumption overwriting a reason
  (choice arm red); the mark cleared in a second write (the write count red).
- **S7 Complete, then unchanged, end to end.** The real takeSnapshot and poolfake, two small files. Run 1: ok,
  `pool` absent from the answer, period `sealed` equal to the answer's sealedHash, the table file has `m` and `s` lines,
  and the state file was NOT yet showing the new `sealed` when compact ran (a wrapped compact reads the state file).
  Run 2, four hours later on the fake clock: ok and unchanged, zero manifest grant requests, one take call. Premise:
  run 1's coordinator log shows /manifest-pool (it reached complete); run 2's shows the probe. Mutants: compaction after
  the state write (the order arm red); lastSealed left out of the pool input (run 2 seals: red).
- **S8 The fall-through in the same tick.** A stub take: the pool call answers `ok: false, pool: { end: 'weekly',
  fallThrough: true, reason: 'failure', demoted: 0 }, manifestAsks: 2, askedAt: now`; the weekly call answers ok.
  Two take calls in one runBackup; the second has no `pool`; inside it the state on disk has the pool run's 2 requests
  counted and runStarted null; it is not paced. A second arm seeds `manifestAsks: 32` (32 + 8 admits the pool run)
  and has the stub pool answer report 5 requests (one more than one uploadManifest sends, only to reach the arm): the
  re-read count 37 + 4 = 41 is past ASK_CAP, and the fallback answers `overAllowance` with no second take. Premise:
  the pool call's answer reached backuprun (call 1 logged). Mutants: the fallback uses the pre-pool `p` (count arm red); the pacing re-checked (the
  fallback answers paced: red).
- **S9 The ending table (section 4.7), one arm per row.** Stub pool answers for each end; assert the block and period
  record after the run, and the take count (1 for complete, unchanged and precheck; 2 otherwise). Includes: access
  twice in one period (accessFaultSince kept, no pool-off) and in a later period (pool-off 7 days); a second rotation
  3 periods after the first (pool-off 28 days) and one 9 periods after (none); `moved: 'epoch'` (no rotation, the key
  unchanged); `demoted: 1` on a fall-through (sealed deleted). Premise per
  arm: the stub answered that end (its call log). Mutants, one per row: each mapping swapped for failure-only (that
  row's arm red), and `moved: 'epoch'` mapped to a rotation (the epoch arm red).
- **S10 The bucket rules.** A complete answer with prefix 'P' over a null block bucket sets 'P'; an unchanged answer
  with a null prefix over block 'X' keeps 'X' and keeps `sealed`; a complete answer with prefix 'X' over 'X' changes
  nothing. Premise: each stub answer carried the prefix stated. Mutant: the block's bucket copied from the answer
  unconditionally (the null arm red).
- **S11 The readings at 2d.** Each reading prepared on disk: FRESH and STRAY and MOVED start a table (the file exists
  before tableKeyId is written: a wrapped startTable reads the state file and finds the OLD tableKeyId); ADOPT sets
  tableKeyId and loads; MATCH loads; MISSING, MISMATCH and rotationOwed rotate in one write (new naming key, runStarted
  null, no table file made or changed) and the weekly take runs in the same tick. A `corrupt` load sets rotationOwed;
  an `io` load does not. Premise: `reading()` over the prepared files answers the reading named (asserted directly
  first). Mutants: rotationOwed ignored (red); a table started before the rotation (MISSING arm: a file appears, red).
- **S12 Throws never cost the backup.** readHeader rejecting with a TypeError, a gate closure that throws, a marks
  field that is null: the weekly take runs and succeeds; with the run mark written, it is cleared with `weekly:
  'failure'`. Premise: the throw happened (a counter in the stub). Mutant: the catch around 2d removed (the run answers
  no backup: red).
- **S13 A block left out.** writeStateAsync wrapped to answer `{ poolLeftOut: true }` for the first write: no probe,
  and the weekly take gets NO poolNamingKey. Premise: the wrapper answered left out (its log). Mutant: poolLeftOut
  ignored (red: a probe and a poolNamingKey).
- **S14 The gate arithmetic** (backuppoolswitch-10544.test.js). An all-proved tree whose known cost is 70 percent of
  the byte remaining is admitted; the same tree unpredicted is not (parent :481-482). Boundary arms, each at the exact
  figure where one more object or byte refuses: 8 manifest bounds in both worstCase and weeklyCost; the replay x 2;
  extendNames counted once (plus its replay); a skipped row costs 0; an unpredicted row costs UPPER. Re-gate: a demoted
  allProved row raises worstCase by 2 x UPPER; an allProved-false row changes nothing. Premise: each arm's inputs
  compute the stated figure (asserted before the go). Mutants: 4 bounds in place of 8 (both boundary arms red); no
  replay double (red); extendNames counted twice (red).
- **S15 A go-false gate is choice.** The real takeSnapshot with a gate answering go false: the label is `weekly:
  'choice'`, the fallback's ok write sets `weeklyByChoice: true`. A failure period's weekly ok never sets it. Premise:
  the gate closure was called once (spy). Mutant: choice written as failure (red).
- **S16 The caller's answer.** After S7's run 1, the answer has no `pool`, and personalbackup's noteRun, driven with
  it, writes the same note fields (lastOk set, skippedFiles, no stopped) as with a weekly ok of the same tree.
  Premise: run 1 reached complete (S7's premise). Mutant: `pool` left out of stripState's drop list (red).
- **S17 Deadlines.** A loadTable past its 5 minutes (the fake clock advanced inside the stub read): weekly, the label
  `failure`, no rotationOwed, the backup completes. Premise: the stub saw the clock past the deadline. Mutant: the
  load given no deadline (the arm hangs on the stub's never-settling read; the test's own timeout makes it red).
- **S18 Reachability and the existing checks.** engine.reachable.test.js passes with the readHeader, startTable and
  loadTable excuses removed; sealCapFor's stays. C24, the slice (i) tests and every #12032 test in backuprun.test.js
  pass unchanged. Premise: a control run of engine.reachable.test.js with the backuprun call to loadTable removed is
  red (the excuse removal is load-bearing). Mutant: as the premise.

Before the review loop, per Baron's rule: `yarn test:pre-pr`, then the loop.

## 8. Not in this slice

- d2: weekly runs' stat cache writes with the switch on, the WEEKLY-TABLE mark, entry pruning by the listing
  (`keepPaths`), the seal cap HEAD pass and its rotationOwed (parent :194-197), sealCapFor's excuse.
- d3: the fill pass, its second probe and budget, `allowance` in parseExtend, storedMatches' excuse.
- d4: the memory gate measured and met, and the one-line change that opens it.
- Compaction every 5 minutes during a run (parent :126-127): d1 compacts only at a successful end (D4).
- The discounted pre-check (the pool removing cost from today's pre-check, parent :279-283): c2c's undiscounted
  pre-check stands (poolmode D2 departure).
- Saying pool-off, the breakers or the access rule to the person or the log (D7).
- A pool run in a granted week's second pass (D3).
- The drill (parent e), and any relay change.
- backuptick: no change (4.9).

## 9. Decisions

- **D1. The memory gate as a closed constant, not the switch alone.** Call: `POOL_MEMORY_GATE_MET = false` in
  backuprun; pool mode needs it (or the test seam) as well as KOSMOS_BACKUP_POOL. Rejected: relying on the switch being
  off by default (anyone can set an environment variable on a Mac with a big tree, and the gate says d may not turn pool
  mode on, poolup :445); rejected a file-count ceiling now (no N is measured under 1 GiB at both parts, section 6).
  Weakest premise: that nothing needs pool mode on a real Mac before d4; the drill needs a staging relay and
  backupupload's own functions, not backuprun. If the drill turns out to need the whole run, d4 must come before it, or
  the drill gets a scratch harness over takeSnapshot. What would change my mind: a drill plan that needs backuprun.
- **D2. The probe only on a run that could be a pool run, after today's pacing, with the marks read by the clock's
  label.** Rejected: probing every run with the switch on (parent 2b, "weekly runs included"): in d1 nothing a weekly run
  does needs the period (its stat writes are d2's, the fill d3's), and it would add a request to every paced or
  weekly-marked hour, where today's run sends nothing (backuprun.js:237-239). Weakest premise: that the clock's label
  and the probe's period agree whenever it matters; they must be equal for a pool run anyway (parent 2c), so a mark
  read under the label can only refuse a run 2c would also refuse, or admit one that the probe's period then refuses.
  d2 or d3 may need the probe on weekly runs; they add it then.
- **D3. A pool run only in the first pass; a pool `newPeriod` falls through in the label.** Rejected: building the
  fallback's context in the granted week from `pool.grantedPeriod` (poolmode D17's suggestion): today's loop already
  runs the granted week once after a weekly newPeriod (backuprun.js:313-316), and the fallback in the label meets the
  same grant refusal. Weakest premise: it costs one extra listing near Monday 00:00 (the fallback in the old label is
  refused, then the granted pass runs); acceptable for an hour a week.
- **D4. Compaction only at a successful end, and a failed compaction does not stop the state write.** Rejected: a
  5-minute timer during the walk (a compaction queued on the table's path makes peek and statOf throw `busy`,
  backuppooltable.js:48-51, under the walk's own reads); rejected failing the run on a failed compaction (the manifest
  is complete on the relay; a fallback would store a redundant backup, the reason poolseal :616-618 gives). Weakest
  premise: that losing the in-memory stat entries and manifest names after a complete run costs only cost: the next
  run predicts nothing (upper bounds), and may go weekly by choice, never a wrong backup.
- **D5. The weekly fallback's cost reserves 8 manifest bounds.** Rejected: 4 (parent :295-296): the relay charges a
  replayed manifest ask twice for the fallback too (poolseal :895-897). Weakest premise: 8 shuts out trees whose
  fallback fits at 4; only pool admission is lost, never a backup.
- **D6. The replay reserve doubles every request class in the worst case.** Rejected: one batch's worth (not a bound:
  every request can be replayed once, askSigned, backupupload.js:1041-1069). Weakest premise: a not-all-proved tree is
  admitted only under about a quarter of the remaining; once all-PROVED, its worst case is its extends and the
  manifest, and it fits.
- **D7. Nothing said to the person.** Rejected: the parent's "said once" for pool-off (poolup :223, :360): the backup
  runs weekly either way, and the tick says only what a person must act on (backuptick.js:36-37). Weakest premise: an
  operator cannot tell from any screen that the pool is off; the state file says so (poolOffUntil).
- **D8. A new module for the pool run's parts.** Rejected: growing backuprun (330 lines today) by the probe, the gate and
  the block transitions, which are pure and testable alone. Weakest premise: two modules must agree on when a write
  happens; backuprun owns every write, the module owns none.
- **D9. A `remaining` with a null count is pool-off for a day.** Rejected: reading null as "no limit" (remainingOf's
  meaning, backupupload.js:629-635): the gate needs concrete counts (poolmode D11), and a relay with #1178 always sends
  both. Weakest premise: a relay that truly has no limit would never run the pool; it would say so by a number.
- **D10. precheck writes no weekly mark.** Rejected: marking failure (the weekly run refuses the same way, poolmode D2,
  so the mark would only make the next hour weekly for no reason). Weakest premise: that the pre-checks really are
  identical between the two runs; the fallback is not run, so a difference would not be seen.

## 10. Weakest premises (the plan's own)

1. That `POOL_MEMORY_GATE_MET` stays false until d4 has MEASURED both parts under 1 GiB. It is one word; a reviewer
   or a later slice flipping it to test something on a real Mac would put the over-gate peak on a person's machine
   (poolseal :801-806). S1's mutant is what guards it.
2. That the gate arithmetic (section 4.6) bounds what the relay charges. It is built from the parent's shapes and
   c2c's view, not measured against a relay; the drill and d4's run through backuprun are the first places a real
   charge meets it.
3. That one state write per ending is enough to keep P4 under a kill: the run mark and the consequence land together,
   and a kill before that write leaves the mark for the next run to consume as failure. It rests on writeStateAsync's
   atomic rename (backupstate.js:477), as every other write does.
