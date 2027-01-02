# poolswitch-10544: slice d of kosmos#10544, the switch (backuprun and backuptick, parent section 2)

Parent plan: `.claude/plans/poolup-10544.md` (version 5.23), "Order of work" item d (:441-467). Base: origin/main
ccb15b3dd7, with c3a1, c3a2, c3a3 and c3b merged. Every file:line below is at that base and was read before it was
cited. Written 2027-01-02 (05:28 CST). Review round 1 folded 2027-01-02 (05:44 CST): section 11. Review round 2
folded 2027-01-02 (05:58 CST): section 12. Review round 3 folded 2027-01-02 (06:08 CST): section 13. Review round 4
folded 2027-01-02 (06:23 CST): section 14. Review round 5 folded 2027-01-02 (06:31 CST): section 15. Review round 6
folded 2027-01-02 (06:45 CST): section 16. Review round 7 folded 2027-01-02 (06:52 CST): section 17. Review round 8
folded 2027-01-02 (07:05 CST): section 18. Review round 9 folded 2027-01-02 (07:10 CST): section 19. Review round
10 folded 2027-01-02 (07:20 CST): section 20. Review round 11 folded 2027-01-02 (07:29 CST): section 21. Review round
12 folded 2027-01-02 (07:37 CST): section 22. Review round 13 folded 2027-01-02 (07:51 CST, the fold commit's
time): section 23. Review round 14 folded 2027-01-02 (08:02 CST): section 24. Review round 15 folded 2027-01-02 (08:16 CST): section 25. Review round 16 folded 2027-01-02 (08:28 CST): section 26.
Review round 17 folded 2027-01-02 (09:04 CST): section 27. Corrections from d1's implementation (09:04 CST): section 28.

## 0. The call in one paragraph

d is too big for one PR. It is split into four slices, and this plan designs only **d1** in full. d1 wires the pool
run into backuprun behind the existing switch and behind a CLOSED MEMORY GATE in code, so that with the switch on a
production Mac still runs exactly today's path, while tests reach the whole pool path through a seam. d1 owns the
probe, the run mark, parent 2c, the table readings and load at 2d, the gate and re-gate arithmetic, `input.pool`, the
state write of every pool ending, the compaction before it, and the weekly fall-through in the same tick. The memory
gate FAILS today (part (i) at 1,601.8 MiB by c2c, and at 1,344.0 MiB on M2's first run, from the empty-table
starting state a capped 2d can hand the walk, which the walk then grows, section 6; part (ii) not established and estimated at 1,096.9 to 1,370.4 MiB while
the manifest PUT is in flight), so d1 does not meet it and does not pretend to: the slice that measures and meets
it is d4, and only d4 may open the gate.

## 1. The split

| slice | what | why apart |
|---|---|---|
| **d1** (this plan) | the pool run and its weekly fall-through in backuprun, section 2a to 2e, every ending's state write, compaction at a successful end, the answer the caller sees; pool mode reachable only through a test seam (memory gate closed) | the one coherent unit that can be tested end to end through backuprun with the real takeSnapshot |
| d2 | the stat cache writes of WEEKLY runs with the switch on, with the table compaction after each weekly record, the weekly load's byte cap and the rest of the requirements listed under this table (D2R1 to D2R8) | touches the weekly path's final write, which d1 leaves byte for byte as it is; needs the listing, which backuprun does not hold today |
| d3 | the fill pass (parent 2f, :307-334): the second probe, the fill-done mark, the residual test, a fill budget from `allowance`; parseExtend gains `allowance` (backupupload.js:789-790 parses only `remaining`); storedMatches' excuse (engine.reachable.test.js:28) resolved | needs d2's weekly entries to ever start (parent :160-162), and a relay field no Mac code reads yet |
| d4 | the memory gate (section 6 below): part (i) and part (ii) measured as the gate defines them, the work that brings both under 1 GiB, and the one-line change that opens the gate | the only slice allowed to turn pool mode on; its figures are its evidence |

THE d2 ROW IN FULL (moved under the table in review 10 N4, so the table renders; "section 1's d2 row" elsewhere in
this plan means this list). Each is a requirement on d2's plan:
- D2R1. The stat cache writes of weekly runs with the switch on (parent section 1, STAT CACHE, :152-171 and :179-190:
  advisory, after the final state write, the WEEKLY-TABLE mark, entry building caught).
- D2R2. THE TABLE COMPACTION AFTER EACH WEEKLY RECORD, a fall-through's weekly take included: it is what bounds the
  table's journal between successful pool runs (D12).
- D2R3. A WEEKLY RUN SKIPS ITS TABLE STEP WHILE `rotationOwed` IS SET (review 8 W1: the table is owed a rotation, so a
  weekly load of it only repeats a load the next 2d replaces; the parent's weekly skip list, poolup :185-187, names
  missing, header mismatch and UNKNOWN, and d2 adds `rotationOwed` to it).
- D2R4. THE BYTE CAP ON THE WEEKLY LOAD (review 9 W2): every weekly table load passes `maxBytes: POOL_TABLE_LOAD_MAX`,
  d1's export (4.4), and on `toolarge` the weekly run skips its table step: it writes no table file and no stat
  entries (its WEEKLY-TABLE mark is written and cleared as usual, poolup :183-185; review 12 N3) (a weekly run never
  rotates, poolup :185-187; the next 2d's own capped load throws `toolarge` and owes the rotation, 4.4). d2's
  check: a wrapped loadTable on the weekly path logs `opts.maxBytes === POOL_TABLE_LOAD_MAX`, and a capped arm over a
  real file (`deps.poolTableLoadMax` one byte under it) skips the table step with the backup recorded and the table
  file's bytes unchanged; mutant: the weekly load made without the cap (both arms red).
- D2R5. A WEEKLY RUN NEVER CREATES A TABLE FILE, AND SKIPS A MISSING ONE (review 10 W4). The weekly table step is gated
  by the switch, not the memory gate (the parent's stat cache runs on "EVERY completed run with the switch on, weekly
  runs included", poolup :152), so after d2 a real Mac with `KOSMOS_BACKUP_POOL=1` and the gate closed runs it. It
  stays harmless only because no table file can exist there: only 2d's startTable makes one (4.4 step 3), and 2d never
  runs with the gate closed. So the weekly step never calls startTable and never CREATES a table file: it writes
  (appends or compacts, D2R1 and D2R2) only a file that already exists and reads MATCH, and a missing table skips the
  step (poolup :185-187), and d2 keeps both (review 13 W1: "never writes" would forbid D2R2's compaction, which
  rewrites the file; the gate-closed argument needs only "never creates"). d2's check: switch on (`deps.pool: true`), no
  `deps.poolRun`, no table file: after a weekly run that completes, no table file exists and a wrapped loadTable and
  startTable (through `deps.poolTable`) were never called, and the backup is recorded; mutant: the weekly step starting
  a table on a missing file (red: a file appears). PREMISE (review 11 N2), so the arm cannot pass on a weekly table
  step that never ran: a wrapped readHeader (through `deps.poolTable`, passing through) counts exactly one call for
  the table path in that weekly run, answered `{ exists: false }`; and a CONTROL arm on the same harness, with a
  prepared table file and the block's `tableKeyId` SEEDED to `namingKeyId(block.namingKey)` (review 12 N2: with the
  gate closed only 2d's step 3 writes `tableKeyId`, so an unseeded block reads ADOPT, backuppooltable.js:234-236, not
  MATCH), where the arm first asserts `reading()` answers MATCH, as S11's arms do, shows the wrapped loadTable called once with
  `opts.maxBytes === POOL_TABLE_LOAD_MAX` (D2R4's shape). If d2's step reads the file some other way than
  readHeader, d2 names that call and counts it instead.
- D2R6. Stat entry pruning by the run's listing (`keepPaths`); the seal cap HEAD pass (parent :194-197); the manifest
  COUNTER's undercount under replays (poolseal :302-305, section 12 W2).
- D2R7. THE LABEL OF A WEEKLY RUN'S WEEKLY-TABLE MARK, AND THE SKEW SKIP FOR A RUN THAT DID NOT PROBE (review 11 N3;
  rewritten in review 12 W1 and N1). The parent keys every per-period mark by "the period string from the probe's
  answer, or for a run that could not probe, from its manifest key; never the Mac's clock" (poolup :61-62). A weekly
  run did not probe, so its WEEKLY-TABLE mark (poolup :183-185, the `weeklyTable` field, backupstate.js:293) is keyed
  by ITS MANIFEST KEY'S PERIOD, and d2 follows the parent here, with no departure. What that period is, from the code:
  - A weekly run writes cache entries only when it COMPLETED (poolup :152), and its table step comes after the final
    state write (poolup :180-183), which is in runBackup after backuprun.js:158.
  - A completed weekly take's manifest key is in `ctx.period`: a manifest stored under any other period's key ends
    `newPeriod` with `chargedPeriod` and `ok: false` (backupsnapshot.js:1809), never ok. A weekly UNCHANGED ending
    stores no manifest; it matched the one sealed in the same period (`lastSealed` from `p.sealed` of that `label`'s
    record, backuprun.js:270), so its manifest key's period is that `label` too.
  - `ctx.period` is snapshotStep's `label` for the pass whose answer is the run's answer (backuprun.js:278): the
    clock's label, read once at :206, on the first pass; the relay's `grantedPeriod` on a granted-week SECOND pass
    (:313-314), whose manifest is stored under that period.
  - So THE MARK'S PERIOD IS THAT PASS'S `label`. snapshotStep records it at its break (a run-level `ref.finalPeriod =
    label`, set only when the answer is a completed one), and runBackup's table step reads it from `ref`, since
    `label` is out of scope there. The same `label` keys the weekly-by-choice mark (4.7, D2), so the two marks agree.
  - `chargedPeriod` NEVER names the mark: on a weekly answer it rides only on a failure (:1809), which writes no cache
    entries; on a pool fall-through (:1716) 4.9 moves its count before the fallback, and the mark then follows the
    fallback's own completing pass. periodOf(now()) read at the table step NEVER names it either: past a boundary it
    can name a period whose manifest this run did not store.
  - A LEFTOVER mark turns off weekly table writes "for the rest of its period" (poolup :183-184): the next weekly run
    compares it with ITS OWN `ref.finalPeriod` at its table step, skips the step when they are equal, and otherwise
    writes its own mark over it.
  THE SKEW SKIP (poolup :268-270: a run whose probe period differs from periodOf(now()) "sets NO period mark and skips
  its cache writes") needs a probe, so a weekly run that did not probe cannot apply it, and that part stays a recorded
  departure. Reason: the rule protects the relay-side count and the week's pool run ("one skewed run never costs the
  week"); a weekly run's cache writes are local and advisory and spend no request, and its mark is keyed by the
  period its manifest was stored in, which the relay itself chose, so no period can be charged or lost by it; adding a
  probe to every weekly run is the cost D2 rejected. A run that DID probe and found skew is D2R8's. If d2 finds a
  reason to probe on weekly runs, it follows the parent's rule in full instead and says so. d2's check, through
  runBackup with the wrapped state writes logged and the state read back through readStateAsync after the run:
  - arm 1, the CLOCK CROSSES between the take and the table step: `deps.now` one second before the period's end
    through the take, then stepped past the end before the final state write. The mark's write and its clear both
    name the take's `label`, and no `weeklyTable` is left after the run.
  - arm 2, a GRANTED-WEEK second pass that completes (the first take answers `newPeriod` with a `grantedPeriod` one
    week ahead): the mark's write and clear name the `grantedPeriod`, not the clock's label.
  - arm 3, a first-pass weekly answer carrying `chargedPeriod` the next week (:1809's shape, no `grantedPeriod`): no
    `weeklyTable` write at all and no table call (a wrapped readHeader through `deps.poolTable` counts 0), the
    answer's failure recorded as today.
  - arm 4, a LEFTOVER `weeklyTable` under the run's own period: a wrapped readHeader counts 0 and the backup is
    recorded; the same leftover under the PREVIOUS period: readHeader counts 1 and the mark is rewritten under this
    run's period (the control that the arm can see a step that ran).
  - Premise for every arm: the macRequest log holds no /extend and no pool-head request (the run did not probe).
  - Mutants: the label re-read with periodOf(now()) at the table step (arm 1 red: the write names the next period and
    the read-back mark is left set, or the clear misses it); the first pass's clock label carried instead of the
    completing pass's (arm 2 red); the table step run on any answer, not only a completed one (arm 3 red).
- D2R8. A RUN THAT PROBED AND FOUND SKEW SKIPS ITS WEEKLY CACHE WRITES (review 12 W2). d1's 2c (4.3) answers
  `{ weekly: true, skewed: true }` when the probe admits with a period unlike the clock's label, and snapshotStep then
  sets a run-level `ref.periodSkew = true` (d1, check S3's skew arm). The parent's rule reads in full "this run is
  weekly-mode and sets NO period mark and skips its cache writes (so no WEEKLY-TABLE mark either)" (poolup
  :268-270); d1 carries the first half and the flag, and d2 owns the second half: when `ref.periodSkew` is set, d2's
  weekly cache step writes no stat entries, no WEEKLY-TABLE mark and makes no table call. d2's check, through runBackup
  with `deps.pool: true, deps.poolRun: true`: the probe stubbed through `deps.poolProbe` to admit with a period one
  week from the label, the weekly take completes; a wrapped readHeader (through `deps.poolTable`) counts 0 calls, the
  logged state writes hold no `weeklyTable` and no stat entries, and the backup is recorded. CONTROL on the same
  harness: the probe stubbed to a transient (weekly, no skew, no flag) counts one readHeader call in the weekly step,
  so the arm can see a step that ran. Mutant: the flag ignored by d2's step (red: readHeader counts 1).

Order: d1, then d2 and d3 in either order, then d4 last: d4 is the slice that opens the gate, and opening it before d2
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
| the replay reserve: replayed extend objects, replayed grant objects and bytes | poolup :466-467; poolseal :880-885, :899-901 | d1 (section 4.6, D6), for the POOL run; the weekly fallback's replayed chunk grants are not reserved, a stated residual (D5, section 10 premise 4) |
| the manifest COUNTER's undercount under replays (the relay counts `m:<period>` per granted delivery, the Mac one per ask), beside MANIFEST_RESERVE | poolseal :302-305, :897-898 | d2 (section 12, W2); until then a stated residual, absorbed by ASK_CAP's 10 of 50 as today |
| compaction before the state write that records the manifest, for complete and unchanged | poolseal :608-615; poolunch :307-308, :854-855 | d1 (section 4.8; check S7, its failing-compaction arms too) |
| the period marks for poolLists, abandon, poolOff (a day) and P4's weekly mode; accessFaultSince from access; rotation on moved bucket; sealed dropped on a fall-through with demotions | poolseal :890-892 | d1 (section 4.7) |
| lastSealed passed to a pool run | poolunch :851 | d1 (section 4.5) |
| an unchanged pool ending: clean for accessFaultSince, no failure mark, run mark cleared | poolunch :851-858 | d1 (section 4.7) |
| weekly-by-choice from an unchanged ending in a choice period | poolunch :851-858; poolup :22-23 | d1, on the WEEKLY unchanged ending only (section 4.7's last paragraph, check S15): a POOL unchanged ending in a choice period is unreachable, since 4.2 refuses a pool run in any marked period |
| the bucket set by the first answer carrying a URL under the key, whatever the ending | poolup :60-61 | d1 (section 4.7, every non-rotating row; check S10) |
| a null `pool.bucketPrefix` on an unchanged answer means "no bucket known", never a change; a null never overwrites the block's bucket; the stored pool bucket copied into `input.pool.bucket` | poolunch :345-374, :858-860 | d1 (section 4.5, check S10) |
| the fallback runs after every pool ending but precheck, complete and unchanged, in the same tick, with the same inputs the pre-checks read | poolmode :573-584 (D2), :146-150, :154-156, :170-172 | d1 (section 4.9) |
| a pool `newPeriod` answer: d decides the fallback's period | poolmode :700-702 (D17) | d1 (D3) |
| `pool.measuredStop` never kept; the fallback's stop is the one kept | poolmode :165-172 | d1: backuprun keeps only top-level measuredStop (backuprun.js:292), which a pool answer never carries |
| gate counts concrete, never null | poolmode :634-636 (D11) | d1 (D9) |
| the pass re-gate reads `asked === 0`, never a null remaining, as "the pass sent nothing" | poolmode :709-714 (D18) | d1 (section 4.6): the re-gate closure reads neither `asked` nor `remaining` (the snapshot ignores a re-gate's remaining, backupsnapshot.js:175, :930), so d never treats a null remaining as a figure |
| re-gate rows, not names; every `names` demotion re-prices the WEEKLY cost, allProved decides whether the pool cost rose too | poolmode :720-723, :411-416 | d1 (section 4.6, check S14) |
| worst case counts every extendNames name once, on top of 2e's per-file figure | poolmode :730-735 | d1 (section 4.6) |
| a write that left the pool block out (`poolLeftOut`): the run drops its in-memory block and passes NO poolNamingKey for the rest of the run | poolup :238-242; backupstate.js:487-488 ("that half is backuprun's, slice d") | d1, whenever `poolOn(deps)`, the gate open or CLOSED (section 3's second exception, check S13's no-seam arm; review 6 W2) |
| compaction "in a pool run or a fill every 5 minutes and at the end" | poolup :126-127 | the 5-minute timer in a POOL RUN is DROPPED from d (no slice of d owns it; D4): a pool run compacts at its successful end only (4.8), and d1's PR edits the parent's sentence to say so. The FILL's compaction times are d3's, with the fill (review 6 W3) |
| the table's journal bounded between successful pool runs (a fall-through journals its extend pass's `p` lines, backuppoolextend.js:242, and never compacts, 4.8) | poolup :126-128 and :180-183 (a weekly run compacts only after its record); review 7 W1 | d2 bounds it in normal use (section 1's d2 row); d1 CAPS every 2d load at `POOL_TABLE_LOAD_MAX` bytes, checked from the file's size before the read (review 8 W1), and d2 caps every weekly load at the same figure (review 9 W2, section 1's d2 row), and makes `toolarge` at 2d's load, the cap's included, a rotationOwed source, so a table past the cap heals with one fresh table (4.4, D12, checks S11's `toolarge` and cap arms and S20); d4 sets the cap's figure and measures a load at it (section 6 step 2); d1's PR edits the parent's list at :118-121 to add it, in the same edit as D11's `mismatch` |
| the weekly run at 500,000 files, measured rather than scaled (about 645 MiB scaled; the pool's "about 320 MiB" extra over it rests on that figure) | poolmode :1711, :1792-1793 | d4 (section 6's method, step 5), measured in the same harness and on the same trees as part (i) (review 6 W4) |
| the discounted pre-check (pool only removes cost from today's pre-check) | poolmode :585-594, :724-727 | DROPPED from d (no slice of d owns it): c2c's undiscounted pre-check stands (poolmode D2), and d1's PR edits parent 2e's "the pool only REMOVES cost from it" sentence (poolup :280-283) to say so, in the same edit as the 8 bounds (section 4.6) |
| chargedPeriod handled before the fallback re-reads | poolseal :825-830 (D5) | d1 (section 4.9; check S19, its charged arm) |
| `uploaded`/`reused` on a pool answer ("d owns what a person is shown") | poolseal :819-822 (D9) | d1: left at 0, no reader shows them (section 5) |
| the table d hands in has all twelve methods | poolseal :603-607 | d1: it is the real loadTable/startTable table (check S2) |
| the relay authenticates the account backuprun puts in ctx.member | poolmode :612-615 (D5) | d1 checks the Mac's half (`ctx.org` and `ctx.member` the pair's in the pool take's input, from which takeSnapshot builds poolOwner, backupsnapshot.js:1218; check S2); the relay's half is the drill's |
| a pool `newPeriod` with no `grantedPeriod` (walk-end crossing, backupsnapshot.js:1632; `outlastsChunks`, :1709; a manifest stored under the next period's key, :1714-1716) | poolmode :700-702 | d1 (section 4.9, check S19) |
| readHeader, startTable, loadTable excuses come off; sealCapFor stays | engine.reachable.test.js:24-27 (at the repo root, not under engine/) | d1 removes the three; sealCapFor waits for d2 |
| the check "Two weeks, same files: week 2 uploads no chunk bytes, extends each chunk once in the extend pass, records the list; restore of week 2 byte for byte" | poolup :472-473 | d1 (S7's two-period arm, restore included; review 13 W3) |
| the check "a fallback's final count equals the pool run's requests plus its own" | poolup :509 (Review 23) | d1 (S8's final count arm; review 14 W2) |
| the check "two pool runs in one period over the same tree: the second answers unchanged, uploads nothing, writes its stat entries and leaves the period in pool mode" | poolup :530-532 (Review 30) | d1 (S7's run 2: one file TOUCHED between the runs, a new past mtime over the same content, so run 2 still answers unchanged (the pool hash reads no stat field, backupsnapshot.js:990-992) and its stat entry for that file, read from the table file after run 2, carries the NEW mtime, which only run 2 can have written; no `PUT` in the bucket's `seen` log from run 2's start ("uploads nothing"); run 2's wrapped compact called once; no reason for the label after run 2. Review 15 W1 replaced review 14's proxy) |

THE REST OF THE PARENT'S CHECKS LIST (poolup :471-550, from "## Checks to write" to the line before "## Review log"
at :552), walked in review 14 (W2) to :532 and finished in review 15 (W2) through :550. Each d-side item and where it
lands; an item not named is another slice's (c1 to c3b's own checks: the extend pass, the walk, 412, the pending
manifest, predict and the scan-rules key, and backupstate's parse and write rules). An item d covers only partly says
so in place, "(in part: ...)", naming what holds the rest (review 15 N1).
- Rotation: "after a completed backup in the period the rest are skips": S7's run 2 (unchanged, no grant, no `PUT`).
  "a second key never starts mid-period": S11's rotating arms assert the `weekly: 'failure'` mark and the label in
  `rotations`, and S11's SAME-PERIOD arm runs a second run after a 2d rotation (no probe, one take without `pool`, the
  naming key unchanged); S9's rotate rows assert the same mark for a post-take rotation, and S5 shows a marked label
  never probes (review 15 W4). "a header that does not match the block takes its table reading (MOVED, STRAY or
  MISMATCH)": S11.
- Gate: "a new period gates on the relay's fresh remaining": 4.6 (the gate reads the probe's `remaining`, never a
  stored one), S14, and S15 (poolfake's `extendRemaining` reaches the real gate through the probe). "a Mac upgraded
  mid-period gates on the relay's figure" (in part: it is the same rule, since d1 stores no remaining it could prefer;
  no arm seeds an upgrade). "a second device's spend lowers this Mac's gate" (in part: the Mac's half is the same
  rule; the relay's half, counting another device's spend, is the drill's). "a period that ran weekly stays weekly":
  S5. "a tree that does not fit pool mode runs weekly, exactly today's pre-check, nothing spent on the pool": S15. The
  70 percent known-cost pair: S14's first two arms. "Pool mode is refused unless 8 manifest grant requests remain
  within the 40": S5 (33 and 32).
- "one failed pool run falls through to weekly in the same tick": S8. "an access fault in two periods turns the pool
  off for 7 days": S9's two access arms; its "and says so" is DROPPED for d by D7 (no screen or log says pool-off),
  and d1's PR edits the parent's line to say so.
- "an answer without `remaining` is pool-off": S3. "a probe period unlike periodOf(now()) is weekly" and "a skewed
  probe period sets no period mark": S3's skew arm.
- The leftover mark (kind run marks a reasonless period, kind fill has no effect, consumed once, never an access
  fault): S6's leftover arms. The Re-gate bullet's repeat of it (:538-539): the same S6 arms.
- "a compressed file's SKIPPED entry costs nothing" and "an entry with UNKNOWN names never makes a file cost
  nothing": S14 (a skipped row costs 0; an unpredicted row costs UPPER), with the prediction itself c's.
- Table readings: ADOPT after a crash, a new epoch MOVED and not counted as a rotation (S11's MOVED arm and S9's
  `moved: 'epoch'` arm), MISSING and MISMATCH rotating once at 2d with the weekly backup completing, an UNKNOWN
  reading or a parse throw setting rotationOwed and the next 2d rotating (the rotationOwed arm; the corrupt load), a
  corrupt body recovering, a STRAY file replaced, a member key change rotating at 2d with no table made first, a
  rotation at 2d leaving no run mark and no table, an EIO read owing no rotation (the `io` arm), a MATCH table loaded
  as it is (bytes unchanged): all S11. "a table step past its deadline falls through to weekly and discards nothing":
  S17, with the bytes-unchanged assertion review 14 N5 added. "the seal cap rotates in the next period": d2
  (sealCapFor's excuse stays, above).
- Throws and left-out blocks: "a throw in any pool step before 2d leaves the backup complete in weekly mode" and "a
  throw at the gate clears the run mark and records weekly": S12. "a key field that fails validation on a write
  leaves the block out", "a write that left the block out spends nothing on the pool" and "the snapshot gets no
  poolNamingKey": S13.
- Review 31 (:533-536):
  - "a pool run after a weekly manifest in the same period does not answer unchanged (and the reverse)" (in part: the
    separation is the hash's, c3b's U4 in engine/backupsnapshot-poolmode-10544.test.js, both directions; d's half is
    that backuprun hands `p.sealed` over as `lastSealed` whatever kind of run stored it, S2, and never a hash of its
    own. No d arm runs a real weekly manifest and then a real pool run: the real weekly take cannot be ok on poolfake,
    S15's note).
  - "a pool run with a demoted name, a rotation or a bucket change drops sealed, so its fallback seals": S9's `demoted:
    1` arm, and its `rotate` and `moved: 'bucket'` arms (review 15 W3), each asserting the fallback's input has no
    `lastSealed` and the final record no seeded `sealed`; a 2d rotation: S11's after-rotation arm.
  - "a weekly unchanged ending leaves accessFaultSince set" and "a choice period ... gets its weekly-by-choice mark from
    a later unchanged ending": S15's unchanged arm.
- Re-gate (:537-539): "a coordinator answering `unknown` for every extend name ends the run before any upload and
  the weekly run fits": S7's ALL-UNKNOWN arm (review 15 W2). "a walk demotion past the running charge falls through"
  (in part: S14's end-to-end arm drives the real roomLeft to `budget` at a re-gate over a re-priced figure, and S8
  shows every fall-through runs the fallback; the walk's own demotion and its call to the re-gate are c2c's checks).
  "A new epoch keeps the period's marks": backupstate's (forEpoch, engine/backuppool-state-10544.test.js); d reads the
  marks only after forEpoch, 4.2.
- Probe (:540): "spends nothing": S4. "gives the period": S3's skew and null-period arms, S2's admitting run. "gives
  the lock": not d's. The lock poolup :255-258 means is the MANIFEST lock, "computed from that period by the rule the
  manifest grant uses", which in the code is the snapshot's own `manifestLockAt(tCtx)` (backupsnapshot.js:258,
  :1082), computed from the snapshot's clock, not from anything the probe answers; d1 guarantees only that the
  probe's period equals the clock's label (4.3). (Review 16 N4: this line used to name the pass's extend locks, which
  are another thing.) The parent's "a Sunday test pins it": no c-slice test found pins the pool run's manifest lock
  on a Sunday. The nearest is backupsnapshot.test.js:1323, a weekly take just past Monday with a neighbouring context
  period, which pins manifestLockAt(tCtx) for the weekly index only. So this item is covered by no slice found,
  stated here rather than assumed to be c's, and it has an owner in section 8 (d4, review 17 N1). "each outcome" and
  "the tunnel text stubbed with a control route": S3.
- :541-547: "a run crossing Monday ends as newPeriod": the ending is the snapshot's (c); the fallback's period after
  it is d's, S19. "a lasting access fault falls through to weekly in the same tick": S9's access rows (two takes). "a
  bucket change rotates once, not every period" (in part: S10's `rotate` arm leaves the bucket null and its
  complete arm sets a null bucket from the answer, so the next period learns the new bucket and does not rotate
  again; no arm runs the period after a bucket rotation). "a Mac off six weeks is gated at the full bound": S14's
  NOT-ALL-PROVED arm (review 15 W2: a predicted row with `allProved` false costs 2 x UPPER in worstCase at the gate;
  which locks have lapsed is predict's, c). "one failed pool run makes the rest of the period weekly (P4)": S9 (every
  fall-through row marks the label) with S5 (a marked label never probes), and S9's precheck tooLarge arm runs that
  second run. The rest of :541-547 (two killed runs, a transient HEAD, a Sunday run, a HEAD-proved name, an evicted
  name, the ETag breaker, one upload and one extend per name) is c's. For "a Sunday run" no c-slice test that runs on a
  Sunday was found; the nearest is backupsnapshot-poolmode2-10544.test.js:1108 (floorPrimed, one name PROVED at the
  floor itself), a boundary row, not a Sunday (review 17 N1); its owner is section 8's d4 line.
- The Mutants bullet (:548-550): every named mutant is c's (the walk, 412, the seal, the list); none is d's.
- d2's: "a weekly-only tree has known costs", "a throwing table in a weekly run leaves the backup complete", "a skewed
  run writes no WEEKLY-TABLE mark", "an unchanged weekly run writes its stat entries after its final state write"
  (D2R1, D2R8). d3's: every fill item.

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

  Everything in sections 4 and 5 runs only when `poolRunOn(deps)`, with TWO exceptions:
  - stripState's drop of `pool` (section 5), which always applies: stripState takes no deps, and C33's pool answers
    reach it with no seam (review 5 N7);
  - THE LEFT-OUT DROP (review 6 W2), which applies whenever `poolOn(deps)`, the gate open or closed: when a write at
    backuprun.js:229 answers `poolLeftOut` (backupstate.js:487-489), backuprun sets `pool = null` for that pass and a
    run-level `ref.poolLeftOut = true`, and no later take of the run (the granted-week pass included, which would
    otherwise re-take the block from forEpoch at :226) gets a `poolNamingKey`. The parent gives d this half with no
    gate condition (poolup :238-242: "so a bad in-memory key can never reach" the snapshot; backupstate.js:487-488:
    "that half is backuprun's, slice d"). At ccb15b3dd7 the answer of that write is ignored, so :271 passes the
    left-out block's key, and a key that is not 32 bytes FAILS the weekly take at backupsnapshot.js:1044 ("the pool
    naming key must be a 32-byte Buffer"): a backup lost, on the one pool path a real Mac reaches today (the switch
    set by environment variable, the gate closed). Reachable only through a code bug, since forEpoch always builds
    valid blocks, but it is the backup P4 protects.

  Apart from those two, with the switch on and the gate closed a run does
  exactly what it does at ccb15b3dd7: the slice (i) block is kept and its naming key handed to the snapshot
  (backuprun.js:219-228, :271), and no pool input, no probe, no run mark and no table step happen. C24
  (backuprun.test.js:683-693) and the two slice (i) tests (:450-501) stay green unchanged; C24's title gains "(without
  the test seam)".
- `deps.poolRun` is a test seam in the same family as `deps.pool` (backuprun.js:43-44 lists backuprun's test deps);
  no production caller passes it (personalbackup.js:557 passes ensureMemberKey, pointerName, requireProof and planGb;
  backuptick's startWorld passes none, backuptick.js:417-436, and its hereMode passes only the input, :392; tools/companybackup-run-once-8529.js:30 passes only
  `{ snapshotId }`, review 12 N4).

## 4. The pool run (d1), in the order it happens

All of it lives in a NEW module, `engine/backuppoolswitch.js` (D8), called from backuprun's snapshotStep. backuprun
keeps the orchestration and the state writes; the new module holds the probe, the gate and re-gate factory, and the
pure block transitions (what each ending does to the pool block). What it requires, by part (review 4 N3):
backupupload for askExtend and askPoolHead (the probe); backupsnapshot for the five gate exports (4.6) and periodOf;
backuppoolwalk for periodEndMs (backuppoolwalk.js:80, exported at :400; the breaker test in `rotate`); backupkeys for
newNamingKey and namingKeyId (backupkeys.js:106, :113, exported at :284-285; `rotate`'s new key and the tableKeyId
value); backuppoolextend for roomLeft, which the gate and re-gate closures call (4.6; section 28 d1-1 corrects the
earlier "not backuppoolextend"). Not backuppooltable: every table FILE call is backuprun's, through `deps.poolTable`
(below, D8). It is
not a SCAN_RULES module and backupsnapshot does not require it, so the fresh-process load test
(backupsnapshot-statentries2-10544.test.js) does not change. The SOURCE HASH does change once with d1 (review 4 N4):
d1 edits engine/backupsnapshot.js (the five exports, 4.6), and `backupsnapshot` is in SCAN_RULES_MODULES
(sourcehash.js:18), so scanRulesHash moves and every stat entry written before d1 reads as unpredicted once. Harmless
today: no production run writes stat entries, and no test pins the hash value.

d1 ALSO EDITS `engine/backuppooltable.js` (review 8 W1), a c3 file, named in d1's PR for that reason: loadTable gains
an optional `opts.maxBytes` (4.4, "The byte cap"), and its doc line (backuppooltable.js:42) gains it. The header
comment at :29-30 is edited in the same change (review 9 N1): it says a table too large "fails with 'toolarge' (a
caught failure, owing nothing)", which D12 makes false; it becomes "a table past the caller's byte cap, or too large
for one read or one string, fails with 'toolarge' (the 2d caller sets rotationOwed, poolswitch D12)". backuppooltable
is not in SCAN_RULES_MODULES (sourcehash.js:18), so the source hash does not move for it. THE EXISTING TABLE TESTS STAY
GREEN, and why: every caller today passes no `maxBytes` (the production callers are d1's 2d and d2's weekly load; every test call,
backuppooltable-10544.test.js, backuppoolcap-10544.test.js, backuppoolextend-10544.test.js,
backuppoollist-10544.test.js, backuppooltable-peek-10544.test.js (:86), backuppooltable-set-aside-10544.test.js
(:78, :92, :105) and backupsnapshot-poolmode2-10544.test.js (:1422; review 10 N3), passes none or only `{ deadlineMs, now }`), and an absent or non-finite `maxBytes` reads
as Infinity, exactly as an absent `deadlineMs` does (:774), so the size test is never true on their paths. The one
other change, `toolarge` added to the codes the catch at :786 re-throws as they are, changes no existing path: before
d1 nothing inside that try throws a coded `toolarge` (ERR_FS_FILE_TOO_LARGE is converted by the next line, :787, in
the same catch). The full table suites run unchanged in `yarn test:pre-pr`, and S20's new arms sit in
backuppooltable-10544.test.js beside them.

Who calls what (review 1 N2): backuprun makes every STATE write, and the module makes none. The table FILE calls
(`readHeader`, `reading`, `startTable`, `loadTable`, and `table.compact`) are made by backuprun, through one seam:
- `deps.poolTable`, an object `{ readHeader, reading, startTable, loadTable }`, defaulting to backuppooltable's own
  exports. A test passes a stub or a wrapper (S6, S11, S12, S17). `compact` is reached on the table object itself, so a
  test that wraps `compact` does it on the table its stub loadTable or startTable answers (S7).
- `deps.poolGateFor`, the gate factory, defaulting to the module's `gateFor` (S12 makes it throw; S15 uses the real
  one, driven to go false by a small probe `remaining`).
- `deps.poolProbe` and `deps.poolConsumeLeftover`, defaulting to the module's `probe` and `consumeLeftover`
  (review 2 W6, N6). backuprun reads them from `deps` at the call, never a module export destructured at require time,
  so S12 can make each throw from outside askSigned's own catch.
- `deps.poolRunFlags` (review 12 W2), a test-only OBSERVER: when it is a function, runBackup calls it once, just
  after the final state write (backuprun.js:158, where d2's weekly cache step will sit, whether that write resolves or
  rejects; the :156 return and a throw out of snapshotStep reach neither it nor d2's step), with
  `{ periodSkew: ref.periodSkew === true }`, and ignores what it returns or throws. It carries no `poolLeftOut`
  (review 13 N2): no D2R reads that flag from an observer, and S13 already sees the drop it causes (no
  poolNamingKey in the take), so a field with no reader and no check is left out. It writes nothing and changes no answer; S3's skew arm reads it.
- All five are documented in backuprun's deps list (backuprun.js:43-44), beside `pool`, `poolRun` and
  `poolTableLoadMax` (4.4). No production caller passes any of the eight (review 4 N2; the seventh, review 8 W1; the
  eighth, review 12 W2).

### 4.1 Where it sits in snapshotStep

snapshotStep (backuprun.js:202-320) keeps its loop of two passes (`i`, :211). d1 adds the pool run to the FIRST pass
only (`i === 0`), after today's cap and pacing checks (:244-245) and the device key (:246-247), and before today's take
(:267). So a paced hour still sends nothing (D2), and the pool run is never tried in a granted week's second pass (D3).
The pool run answers one of three things to snapshotStep (review 4 N1):
- `{ final: result }`: its answer is the tick's answer (complete, unchanged, precheck). snapshotStep runs the shared
  bookkeeping (4.9) on it and breaks out of the loop as it does today.
- `{ fellThrough: true }`: the ending's state write is done; snapshotStep re-reads the period record and runs today's
  weekly take, in the same tick (4.9).
- `{ weekly: true }`: every other case (the gate closed, the seam off, a mark, a probe that does not admit, a throw,
  and every 2d ending short of the take: a rotation, a `tableKeyId` write that FAILS, a load that fails). A
  `tableKeyId` write that succeeds goes on to the take (4.4), with `p` still valid, since that write touches only the
  block (review 2 W5). It may have made state writes: none (the gate closed, a mark), one (a pool-off), or more than one
  (2d's run mark, then the rotation or the failure mark that clears it; or three on ADOPT with a failed load: the run
  mark, `tableKeyId`, then the failure mark; review 3 N2). Whenever it made one or more, snapshotStep RE-READS before today's take (4.9,
  "Re-reading after any pool write"), so today's take never runs on a `p`, `cur` or block taken before them. The count
  is of writes ATTEMPTED: a re-read after a write that failed reads `ref.state` as the failed-write rule below left it
  (unchanged for the class that does not clear the run mark, the intended state for the class that does; review 10
  N1) and costs nothing.

WHAT `ref.state` HOLDS AFTER A POOL WRITE THAT FAILS (review 4 W4; the writes named corrected in review 5 W1 and
review 6 W1). Every later write of the run is built from `ref.state`, so a failed pool write must not leave in memory
what it failed to put on disk. The later writes that PERSIST, six, and when each runs (backuprun.js:309, `withRun`
after a take, is in memory only and writes nothing):
- the final write (:158), the only unconditional one. It does not run when `ref.unwritable` is set (:156 returns
  before it) or when snapshotStep throws (runPaired's catch, :168-169);
- the POOL take's own `beforeManifest` reservation (the same closure, 4.5), which the snapshot calls at
  backupsnapshot.js:1691 just before the pool manifest request. It runs only in a pool take, and a pool take runs only
  after a run-mark write that SUCCEEDED (a failed one answers weekly, below, with no 2d and no pool take), so it
  carries step 1's run mark as the disk already holds it and changes nothing for the first class below;
- the fallback's `beforeManifest` reservation (:261-262), only when the fallback sends a manifest request;
- the checkpoint (:282-283), only on a plan run (`deps.planGb`, :195) and only after a batch;
- 4.9's pre-take write, only when the fallback's label is NEW. When it fails it sets `ref.unwritable` (:229-232), so
  :156 then returns and the final write never runs;
- the granted-week SECOND pass's write at :229, after a fall-through or a `{ weekly: true }` whose weekly answer is
  `newPeriod` with a `grantedPeriod` (the loop continues, :313-315). It too sets `ref.unwritable` when it fails, and
  the final write never runs.

writeStateAsync writes through securewrite's atomic write (backupstate.js:422-430, :477), so a rejection leaves the
file as it was. Today's :218-229 set `ref.state` BEFORE the write; the pool writes do not. The rule, in two classes:
- A pool write that does NOT clear the run mark (the run mark itself, 4.4 step 1; the pool-off, 4.3; `tableKeyId`,
  4.4 step 3): the next state is built in a local, and `ref.state` is set to it only after writeStateAsync resolves.
  On a rejection `ref.state` stays as it was before that write, and the step answers as if the write had not been
  made: a failed run-mark write is "a throw before the run mark is written" (4.10: weekly, nothing written, no 2d); a
  failed pool-off write leaves `poolOffUntil` as it was (the next run probes again and tries again); a failed
  `tableKeyId` write is a throw after the run mark (the clearing write below). So a run mark that never reached disk
  can never reach it through any later write above (each is built from `ref.state`), where no ending of this run
  would clear it, and the next run would consume it as a crashed run's and mark the period `failure`.
- A pool write that CLEARS the run mark (every ending write of 4.7 applied at 4.9's fall-through; 2d's rotation; 2d's
  failure mark after a throw or a failed load): `ref.state` is set to the written state whether the write resolves or
  rejects. Its content is what the disk must hold at the end of this run: the run mark cleared, the consequence
  recorded. When it fails, the final write at :158 is the only UNCONDITIONAL next chance to put it there
  (`beforeManifest` and the checkpoint carry it too when they run), and no later write can then leave on disk the run
  mark that step 1 wrote. When the final write does not run (a failed new-label pre-take write, or a failed
  second-pass write at :229, either way :156; a throw out of snapshotStep), or every later write fails, the run mark
  stays on disk and the next run consumes it as `failure`.
  That is what the consequence would have recorded for every fall-through but `choice` (a `choice` period then reads
  `failure`: a cost of one period's weekly-by-choice mark, never a backup). A 2d rotation that never lands is met again
  by the next 2d: its trigger is still on disk (`rotationOwed`) or read again (MISSING, MISMATCH). The rule holds
  against these writes: it never relied on :309, and its one claim about the later writes, that none can put back a
  state the disk refused, holds for each of the six, since every one is built from `ref.state`.
The precheck, complete and unchanged endings make no pool write of their own: the bookkeeping (4.9) sets their block
(a precheck's `weekly: 'failure'` mark included, 4.7, D10) and period record in `ref.state`, and the final write at
:158 puts them on disk, as today's take's are. When that
final write FAILS (review 6 N4), step 1's run mark is still on disk (written at 2d, and carried again by the pool
take's own `beforeManifest` on a complete run). The next run consumes it and marks a COMPLETED period `failure`; the
rest of that period runs weekly (4.2 refuses a marked period) and seals one redundant weekly manifest (the
reservation deleted `sealed`). No backup is lost. Accepted: the state write itself failed, and there is no other
place to record the ending.

### 4.2 2a: the leftover run mark, and the switch-level checks

- At the first state write of the run (backuprun.js:229), when `poolRunOn(deps)` and the block (from forEpoch, :226)
  has `runStarted` non-null, the mark is CONSUMED in that same write (parent 2a, :247-254): kind `run` marks its
  period `weekly: 'failure'` ONLY when that period's mark has no reason yet (a recorded choice is never replaced);
  kind `fill` has no further effect; `runStarted` is set null. It never touches accessFaultSince (parent :250-252).
  The transition is a pure function, `consumeLeftover(block)`, called as `deps.poolConsumeLeftover` (section 4), caught:
  a throw answers `{ weekly: true }` (parent section 2, :234-242: "any throw makes this run weekly-mode"; 4.10 the
  same). The write at :229 then goes ahead with the block exactly as read, its `runStarted` included, so the leftover
  mark stays on disk for the next run to consume, and no probe, no 2d and no new run mark follow (review 3 W2: going on
  would let 2d's step 1 overwrite the crashed run's mark, and its period would never be marked failure). A
  consumeLeftover that throws every run costs every run of the period its pool run, never a backup.
- Then, before the probe, the run is weekly (`{ weekly: true }`, nothing sent, nothing written) when any holds:
  `poolOffUntil` is ahead of `now()`; the label's mark has a `weekly` reason or `poolListsUsedUp`; the write at :229
  answered `poolLeftOut` (backupstate.js:487-489: the block was left out; the drop itself, no in-memory block and NO
  poolNamingKey for the rest of the run, is section 3's second exception and runs whatever the gate, so this
  condition only adds that no probe follows; today's take at :271 then gets no key);
  `p.manifestAsks + 2 * MANIFEST_RESERVE > ASK_CAP` (parent 2c, :273-276: 8 within the 40, backuprun.js:325-326).
  The marks are read under the CLOCK's label here, not the probe's period (D2).

### 4.3 2b: the probe

- `probe(macRequest, { owner: `${pair.org}/${pair.member}`, epoch: String(k.epoch), bucket })` in the new module
  (called as `deps.poolProbe`, inside 4.10's catch; owner checks keys in an answer only, and a probe's answer holds
  none, so no probe body carries it): one
  fresh random 64-hex name (crypto.randomBytes(32)), sent first to /extend with `floorMs: null` (askExtend,
  backupupload.js:797-805; parseExtend refuses any extension in a probe answer, :758-759) and then to the pool-head
  route (askPoolHead, :898-909). Both spend nothing. `bucket` is the block's, wrapped `{ prefix }` or null.
- Outcomes, as parent 2b (:255-267):
  - both ok, the name `unknown` in both, the extend answer's `remaining` with BOTH counts non-null safe integers, and
    its `period` a string: the probe ADMITS, answering `{ period, remaining }` (parseExtend's `period` and
    `remaining`, :789-790). A `period` that is null (absent, or not a string: parseExtend answers null for both, :789)
    is NOT skew (review 13 N1): a missing field says nothing about the relay's clock, so that answer goes to "anything
    else" below (weekly this run, no mark, no `skewed`, no pool-off).
  - pool-off for a day (`poolOffUntil = now + DAY`, in one state write, caught; the run then goes on weekly): the extend
    refusal code `backup_pool_off`; the tunnel's exact text `does not sign POST "/v1/org/backup/extend"`; a 404 with no
    `backup_off` code; the same three for the pool-head route (its route string in place of /extend), and its 409
    `read_needs_escrowd`; an extend answer with `remaining` null or either count null (D9). "remaining null" covers a
    MALFORMED `remaining` too (review 8 N3): remainingOf (backupupload.js:631-635) answers null for an absent one and
    for one that is not an object, or whose count is not null or a non-negative safe integer, so the probe cannot
    tell them apart, and a relay that sends a bad `remaining` turns the pool off for a day, never "a parse failure"
    below (D9).
  - otherEpoch on the extend answer (parseExtend :750-751): weekly this run, no mark, no pool-off; the weekly run meets
    today's otherEpoch itself (parent :260-261, :212-213).
  - anything else (no status, `replayed` twice, any other refusal or a parse failure): weekly this run, no mark
    (P4: "the probe never stops a backup").
- 2c's one probe-dependent rule (parent :268-271), applied only to an admitting answer (so `period` is a string): the
  probe's `period` must EQUAL the clock's label, else the run is
  weekly, writes NO period mark and no run mark. It answers `{ weekly: true, skewed: true }` (review 12 W2), and
  snapshotStep sets a run-level `ref.periodSkew = true` on that answer, which no later pass of the run resets. d1
  reads the flag nowhere: it carries it for d2, whose weekly cache step skips its stat entries and its WEEKLY-TABLE
  mark when it is set (D2R8), the parent's second half of this rule ("and skips its cache writes (so no WEEKLY-TABLE
  mark either)", poolup :268-270). Every other `{ weekly: true }` answer carries no `skewed`.

### 4.4 2d: the run mark, the rotation triggers, the readings, the load

In this order, every step caught in ITS OWN catch (review 4 N8: the reading, the table start and the load each have
one, so S12's per-catch mutants are separate mutants; a throw after the run mark is written clears it and records
`weekly: 'failure'` in one write, parent :236-237, under 4.1's failed-write rule). STEP 2 IS ONE CATCH, the
reading's (review 13 N5): readHeader, reading AND the rotation (the `rotate` call and building its write) sit in it,
so a throw inside `rotate` after the run mark answers as a throwing readHeader does (the run mark cleared with
`weekly: 'failure'`, `rotationOwed` left as it was, so the next 2d rotates). No separate arm or mutant: `rotate` is pure
but for newNamingKey, `crypto.randomBytes(32)` (backupkeys.js:106), which no seam reaches, and a ninth test-only dep
only to make randomBytes throw is not worth its surface; the catch itself is S12's readHeader arm and its mutant, and
the rotation's failed WRITE is S6's rotation arm. THE ROTATION'S writeStateAsync SITS AFTER THAT CATCH (review 14 N3),
under 4.1's clearing rule, so a rejected rotation write never lands in the reading's catch. An implementation that
keeps the write inside the try builds that catch's failure write from `ref.state`, never from the block as read, so
it cannot undo a rotation 4.1 keeps in `ref.state` (S6's rotation-rejected arm asserts the rotated key on disk):
1. The RUN MARK `{ period: label, started: now(), kind: 'run' }` is written (one state write) BEFORE anything else of
   2d (parent :244-246). `t2d = now()` is taken here.
2. ROTATION TRIGGERS, before any reading that makes a table (parent :100-102, :208-210): `rotationOwed` set (it carries
   every source: an UNKNOWN reading taken at parse, backupstate.js:392-400; a member key changed within the epoch,
   :518; a bad field, :305-307), or `readHeader` (backuppooltable.js:197-226, given `{ deadlineMs: t2d + 5 minutes,
   now }`, with `now` the run's own clock, deps.now, the one t2d was read from) plus `reading`
   (:229-240) answering MISSING or MISMATCH. Any one ROTATES: one state write of `rotate(block, { period: label, nowMs:
   now() })`, the module's ONE rotation transition, which 4.7's rotate row uses too (review 3 W1). It sets a new naming
   key (`opts.newKey`, defaulting to backupkeys.newNamingKey, as forEpoch's, backupstate.js:521), bucket null, the
   label into `rotations` (newest 8), `rotationOwed` null, `tableKeyId` KEPT, `runStarted` null, the label `weekly:
   'failure'`, and the 28-DAY BREAKER: `poolOffUntil = nowMs + 28 days` when another rotation in `rotations` is within 8
   periods of the label (4.7's rotate row gives the test). The parent counts a 2d rotation toward the breaker like
   every rotation (poolup :208-210: "like every rotation, that makes the rest of the period weekly, counts toward the
   28-day breaker"), so a Mac that reads MISSING, MISMATCH or a corrupt table every run turns the pool off. In the same
   write the period record's `sealed` is DELETED (parent :26-27: a pool run's write drops `sealed` whenever a
   rotation happened, the same rule as 4.7's rotate row); NO table is made (parent :199-201). The run then goes on as
   today's weekly path in the same tick (`{ weekly: true }`), over the RE-READ period record and block (4.9), so the
   take gets no `lastSealed` and the NEW `poolNamingKey`, and its final write cannot put the old `sealed` back
   (review 1 W1: withRun at backuprun.js:309 rebuilds the period record from whatever `p` it is given).
3. Otherwise the reading:
   - MOVED, FRESH, STRAY: `startTable` (:755-770), then `tableKeyId = namingKeyId(block.namingKey)` in one state write
     (file first, then the key, parent :105-112). The table startTable answers is the one the run uses.
   - ADOPT: `tableKeyId` set (one write), then `loadTable` as MATCH, through the SAME call with the same options
     object, `maxBytes` included (review 9 W2, N3): one load call site serves both readings, so the cap cannot be
     passed on one branch and not the other (S11's ADOPT production arm checks it).
   - MATCH: `loadTable` (:772-824) given `{ deadlineMs: t2d + 5 minutes, now, maxBytes }`, the same `now` (review 3
     W5), and `maxBytes` the byte cap below (review 8 W1). Both
     calls default their clock to Date.now (:197, :773) and check the deadline against it (within(), :159-169, and
     loadTable's re-check, :791), so a deadline taken from deps.now and checked against Date.now would be judged on
     another clock. startTable takes no deadline (:755).
   A load that throws `corrupt` ends the pre-gate stretch weekly with `rotationOwed: true` in the write that records
   the weekly mark (parent :118-121). A load that throws `mismatch` (backuppooltable.js:805) does the same: a header
   that changed between the reading and the load is a MISMATCH the next 2d must act on. This source is a recorded
   departure from the parent's "whole list" (D11, with its parent edit; review 6 N2). A load that throws `toolarge`
   (the file past the byte cap below, or past one string or one read, backuppooltable.js:787, :798) sets it too
   (review 7 W1, D12, a second departure in the same parent edit): no load of that file can ever succeed, so without
   it no compaction and no rotation would ever run again and the pool would stay off on that Mac for good. `io` and `deadline` record
   `weekly: 'failure'` and owe nothing (a read error discards nothing, parent :119-120). So `corrupt`, `mismatch`
   and `toolarge` set rotationOwed, and the other two do not (review 5 N5). A load that throws anything uncoded (a
   TypeError) is handled as `io`.

THE BYTE CAP (review 8 W1, D12). loadTable reads the whole file into one Buffer (:784) and then one string and its
split lines (:798) before it drops the Buffer (:799), so a load holds the Buffer, the string, the split lines and the
parsed Table at once. MEASURED (review 9 W1, synthetic tables in compactNow's line format, the real loadTable): a
226 MiB file (j1, 315,000 x 1) peaked at 597 MiB heap plus external (maxRSS 952 MiB), a 269 MiB file (j3, 169,000 x
3) at 652 MiB (maxRSS 1,041 MiB), so the peak is 2.4 to 2.6 times the file, a SAMPLED figure and so a floor; after
the load and two gc calls about 280 MiB stays held at both trees (283 and 282 MiB), and it is held for the whole
walk. Without a cap, `toolarge` comes only from ERR_FS_FILE_TOO_LARGE (:787, past
2 GiB) or V8's string limit (:798, about 512 MiB on a 64-bit build), so every 2d load on the way there is a peak no
gate measured. So:
- loadTable gains `opts.maxBytes`, a positive safe integer; absent or anything else reads as Infinity. It is checked
  against `st.size` from the lstat loadTable already makes (:781), BEFORE the readFile at :784, COMPARED AS
  `Number(st.size) > maxBytes` (review 10 N5: that lstat is `{ bigint: true }`, so `st.size` is a BigInt, and
  `st.size > BigInt(maxBytes)` would throw a RangeError on Infinity inside the try, read as `io` on every uncapped
  load; `Number()` of a table's size is exact far past any cap), and a file over it
  throws `coded('toolarge', 'the name table is past its load cap')`. The throw sits inside the try at :779-789, so
  `toolarge` is added to the codes the catch at :786 re-throws as they are (else it would read as `io`). After the
  read, `buf.length` is checked against the same cap too, so the cap bounds what was READ, not only what lstat saw:
  nothing appends to the file between the two (no table is open on the path during a load, and refuseUnsettled, :776,
  refuses an unsettled one), so this second check is a backstop that costs one comparison.
- `POOL_TABLE_LOAD_MAX`, a constant in the new module (exported for the checks), is what EVERY production load of the
  table passes (review 9 W2): 2d's MATCH and ADOPT loads in d1 (one call site, above), and the weekly run's load in
  d2 (section 1's d2 row). No production load of the table runs uncapped; only backuppooltable's own tests call it
  without one. A test seam `deps.poolTableLoadMax` (a positive safe integer), documented with the other pool deps
  (backuprun.js:43-44) and passed by no production caller, replaces it at every backuprun load (S11's cap arm; d2's
  weekly arm). Each place the cap applies has its own check: the MATCH load (S11's cap arm and production arm), the
  ADOPT load (S11's ADOPT production arm), the weekly load (d2's arm, section 1), and loadTable itself (S20).
- THE CAP FAILS CLOSED AT backuprun, AND OPEN ONLY INSIDE loadTable (review 10 W3). loadTable reads a bad `maxBytes`
  as Infinity, on purpose, so its own callers are unchanged; so backuprun must never hand it one. backuprun resolves
  the cap once per load, `deps.poolTableLoadMax` when it is present (not undefined), else `POOL_TABLE_LOAD_MAX`, and
  when that value is not a positive safe integer it THROWS, uncoded, inside the load's own catch, before loadTable is
  called: the load is then handled as `io` (4.4 step 3: `weekly: 'failure'`, no rotationOwed, the run mark cleared in
  one write), so nothing is read and the backup runs weekly. Never a fall back to the constant for a bad seam value (a
  test that set a bad seam would then pass on the constant without knowing it). The constant itself is asserted in
  backuppoolswitch-10544.test.js to be a positive safe integer, so an edit in d4 that makes it a string or a fraction
  is red before it ships, and the run-time throw is the second guard. It does NOT catch a unit typo (review 11 W1):
  `256 * 1024` is a positive safe integer too, and no range is asserted, since d4 chooses the figure by measurement
  and a range written now would be a second placeholder; d4's own measured bounds (section 6 step 2) are what catch a
  figure in the wrong unit. Checks: S11's bad-cap arms and the module assertion (section 7).
- D1'S FIGURE: 256 MiB (268,435,456), A PLACEHOLDER (review 9 W1, section 19). Half V8's string limit, so the cap,
  not the string step, is what fires on every 64-bit build; a load at it peaks at no less than about 615 to 665 MiB
  (the measured 2.4 to 2.6 times, a floor). IT IS KNOWN TO BE BELOW A FRESHLY COMPACTED TABLE AT THE j3 TREE (269
  MiB, measured), so on a j3 Mac every 2d after a complete run would end `toolarge` and rotate, and the 28-day breaker
  would turn the pool off; at j1 (226 MiB) it leaves about 30 MiB, under one period's growth. It must not survive d4.
  The figure acts on no real Mac before d4, for two reasons that must both hold (review 10 W4): the gate closes 2d
  (section 3), and only 2d makes a table file (4.4 step 3), so the weekly load d2 adds, which the switch alone
  reaches, finds no table to load and skips (D2R5, section 1). It is kept because its failure, if the gate were
  opened by mistake, is the safe one (pool runs lost, never a backup and never a board crash), where a larger figure
  would put a larger load peak in the board process.
- D4 SETS THE REAL FIGURE (section 6 step 2), between two bounds, which on today's loadTable have CROSSED at j3 by
  the round 9 figures (section 19): the lower is 269 MiB plus growth room, the upper, from the load's own peak alone
  (2.6 times, a floor) under 1,024 MiB before the board's baseline, is about 394 MiB, and three periods of the round 7
  reviewer's unmeasured 47 MiB a period need about 410. So d4's likely work is the load itself (a streamed parse, or a
  smaller line format), then the figure, measured: ABOVE a freshly compacted table at the largest tree
  d4 admits, with room for several periods of fall-through growth (a cap below a compacted table would rotate at every
  2d, and the 28-day breaker would then turn the pool off, costing pool runs, never a backup); and LOW ENOUGH that a 2d
  load at the cap, measured, keeps the pool run under the gate and inside the load's 5-minute deadline.
- WHAT THIS BOUNDS: every capped load's size (2d's in d1, the weekly run's in d2), so its memory, whatever the heap
  limit. Not the FILE's size: a compaction writes what was loaded plus what the run added, so a file can pass the cap
  through a compaction of a table that loaded under it; its memory is bounded by that load plus the run's additions
  (and the additions are the walk's new names, which the cap does not bound: section 6 step 2, review 11 W2),
  and the next load of the file throws `toolarge` and the next 2d owes the rotation. A file over the cap rotates as D12
  designs, deterministically, at the cap rather than at whichever of the heap, the deadline or the string limit comes
  first.
- THE PERSISTENT `deadline` CASE, BOUNDED BY THE CAP, NOT BY A COUNTER. A 2d load that ends `deadline` marks the
  period `failure`, so 4.2 refuses every later pool run of that period: at most ONE load per period, of at most the cap.
  It also runs no pool take, so no extend pass journals anything. It does not follow that the file stops growing
  (review 9 W2, correcting round 8's "which only shrinks it"): d2's weekly runs write each listed file's stat entry
  whole and compact (poolup :175-180), so a compaction can add new files' entries and names and grow the file. What
  bounds memory is the cap on BOTH loads, 2d's and the weekly run's; a file that grows past it makes the next 2d's load
  throw `toolarge`, which owes the rotation, so the persistent-`deadline` case ends at worst in one rotation. And d4 measures a load AT the cap
  inside the deadline (section 6 step 2), so a file under the cap that still misses it means a Mac far slower than
  d4's, where the cost is one bounded load a period and a weekly backup every period: the pool is off on that Mac,
  silently (D7), and no backup is lost. Stated as a residual, not rotated (D12).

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

`gateFor({ remaining })` in the new module answers `{ poolGate, poolRegate }`, two closures over one run's memory.
`maxFile` is the gate view's (`view.maxFile`, backupsnapshot.js:1264, the snapshot's own `deps.maxFile || MAX_FILE`,
:1029), never a figure from backuprun; planGb plays no part, since every figure below is a bound in relay units, not
a plan's average (review 2 N4). Units are the RELAY's (objects, sealed bytes), the same for a plan and a company
(parent :283-286). Per file f of the gate view (view.files[i] with view.predictions[i], backupsnapshot.js:891-893;
rows from predictFiles, backuppoolpredict.js:28, :44-56):
- UPPER(f): objects `chunksMax(f, maxFile)`, bytes `f.size > maxFile ? 0 : sealedMax(2 * f.size) + chunksMax * 4148`
  (the shape of backupsnapshot.js:1137-1140 and :1205). d1 EXPORTS from backupsnapshot the five names the gate needs,
  none in module.exports today (:1909-1915; review 3 N1): chunksMax (:806), sealedMax (:126), entryBytes (:796),
  CHUNK_NAME_LEN (:130) and MAX_KEY_LEN (:132).
- KNOWN(f): a predicted row: `row.chunks` objects and `row.sealedBytes` bytes; a skipped row: 0 and 0; an unpredicted
  row: UPPER(f).
- TWO MANIFEST BOUNDS (review 2 B1), each objects 1 a grant and bytes `sealedMax(1024 + sum over files of
  upperBound-shape with the file's chunk count n and key length L + sum over view.skipped of entryBytes)`:
  upperBound's shape (backupsnapshot.js:807-812) with `n` the row's chunk count when predicted, chunksMax otherwise.
  Never the JSON budget (parent :288-290). They differ only in L:
  - M_pool, the POOL manifest's: L = `view.keyLen`, the pool key's exact length
    (`${org}/${member}/${epoch}/pool/<name>`, backupsnapshot.js:189, :1219).
  - M_weekly, the FALLBACK's manifest: L = MAX_KEY_LEN (:132), as upperBound itself charges (:811). A weekly key's
    fourth segment is the period label (keyProblem, :293-299: "2027-W01" is 8 bytes against "pool"'s 4), and its last
    segment is the relay's, whose length no Mac code fixes; but the snapshot refuses every weekly objects key longer
    than MAX_KEY_LEN, reused from the index (:1100) or newly granted (:1362). So MAX_KEY_LEN bounds every entry the
    fallback's manifest can hold, whatever the relay builds. `view.keyLen` does not: every weekly entry would be at
    least 4 bytes past it, and the per-file fixed slack absorbs that only for files under about 50 + pathJson/4 chunks.
- weeklyCost = sum of KNOWN(f) + **8** x M_weekly (D5: 2 x (MAX_REGRANTS + 1), replays charged twice as on the pool
  side). The per-file part is NOT doubled for the fallback's replayed chunk grants (review 2 W1): a stated residual,
  D5.
- worstCase = sum over files NOT all-proved of UPPER(f), times 2 for the replay reserve (D6); plus
  `2 x view.extendNames.length` objects (every name the pass sends, once, then its replay; this covers all-proved
  files' short names, so an all-proved file adds nothing else, poolmode :730-735); plus one object per listed name
  (the stale re-extend, parent :287-288: the sum of each row's chunk count, or chunksMax unpredicted), times 2
  (replay); plus **8** x M_pool (poolseal :875-879).
- poolGate(view): `{ go: true, worstCase, weeklyCost, remaining }` when worstCase + weeklyCost fit `remaining` in
  both units (parent :299). The comparison, written down (review 16 N2): the closure admits iff
  `roomLeft(remaining, { objects: 0, bytes: 0 }, { objects: 0, bytes: 0 }, worstCase, weeklyCost)` is true
  (backuppoolextend.js:117-123, the same test the snapshot applies at backupsnapshot.js:1274), that is
  `worstCase.x + weeklyCost.x <= remaining.x` for x in objects and bytes, INCLUSIVE in both units. An exact fit
  admits in both; one object less or one byte less refuses (measured against the real module by review 16's
  scratch script). Calling roomLeft, not a hand-written `<=`, is the plan's choice, so the gate and the snapshot
  cannot disagree at the boundary. Else `{ go: false }`, which the snapshot ends `choice` (backupsnapshot.js:894-896), reason
  choice. `remaining` is the probe's, copied.
- poolRegate(view): RE-PRICES BOTH totals (review 1 B1). The snapshot REPLACES the run's limits with the re-gate's
  answer (backupsnapshot.js:1231), so a weeklyCost answered unchanged stays at the gate's stale figure. The two
  demotion kinds mean different things:
  - `kind: 'pass'` (backupsnapshot.js:1302, allProved rows only): the names are the predicted ones, but the relay lost
    them. The file's content is as predicted, so its KNOWN weekly cost still holds. Only the POOL cost rose.
  - `kind: 'names'` (:1563, every predicted row, with `allProved` beside it): the walk read names the prediction did
    not hold, so the file is not what its row said. Its KNOWN weekly figure is no longer a bound (poolmode :411-416:
    "d must re-price it", whatever allProved says).

  The closure keeps, from the gate's view, the path-to-file map, three per-file flags (`weeklyUpper`: the file's
  weekly part is UPPER; `worstUpper`: its pool part is UPPER; `nUpper`: its chunk count in both manifest bounds and the listed-name term
  is chunksMax), and the running sums those flags feed. Among the sums are the two un-sealed inner sums, S_pool of
  M_pool and S_weekly of M_weekly (the same per-file n, with its own L), so each bound's bytes are re-derived as
  `sealedMax(S)` after each change, never added as deltas of sealed sizes. At the gate:
  `weeklyUpper = worstUpper = nUpper` = not predicted, and `worstUpper` is also true for a row that is not all-proved.
  Per demotion entry, in the view's order, each flag is set at most once (so a path reported twice, or as `pass` and
  then `names`, is priced once per flag):
  - `pass`: `worstUpper`.
  - `names`: `weeklyUpper` and `nUpper`, whatever allProved says. When `allProved` is true, `worstUpper` as well (with
    allProved false it is already true).
  - any other kind: `{ go: false }`, as for a path not in the view (code round 1 N5: the snapshot emits only the two
    kinds today, so a kind added later fails closed).

  What setting each flag moves (review 16 N1: one rule per flag, since the two per-file parts do not start from the
  same figure):
  - `weeklyUpper` moves the file's part of weeklyCost from KNOWN(f) to UPPER(f).
  - `worstUpper` moves the file's per-file part of worstCase from 0 to 2 x UPPER(f). It starts at 0, not at KNOWN: an
    all-proved row adds nothing to worstCase's per-file term at the gate (its short names are already in the
    `2 x view.extendNames.length` term), so a `pass` demotion raises worstCase by exactly 2 x UPPER(f), never by
    2 x (UPPER(f) minus KNOWN(f)).
  - `nUpper` moves the file's share of S_pool, of S_weekly and of the listed-name term from the row's chunk count to
    chunksMax.

  So after a `names` demotion:
  - weeklyCost rises by UPPER(f) minus KNOWN(f), plus 8 x the rise in M_weekly;
  - worstCase rises by 2 x (chunksMax minus the row's count) listed-name objects, plus 8 x the rise in M_pool, plus
    (only when allProved) 2 x UPPER(f).

  Both only ever rise: every flag starts false or true and only moves to true, and UPPER is never below KNOWN (the
  per-file move is taken as `max(0, UPPER - KNOWN)` in each unit, so a row claiming more than its upper bound cannot
  lower a total). A demoted path not in the gate's map answers `{ go: false }`: the snapshot ends `regate` and falls
  through, never priced too low. The closure reads neither `view.asked` nor `view.remaining` (review 2 N3): the
  snapshot ignores a re-gate's remaining (answerCopy, backupsnapshot.js:175; doc :930) and the walk's re-gates always
  pass asked 0 (:1453, :1668), so the only use D18 guards, a null remaining read as a figure, cannot happen in d.
  Otherwise the answer is `{ go: true, worstCase, weeklyCost }`, and the snapshot's roomLeft decides
  (backupsnapshot.js:1232, backuppoolextend.js:117-123).
- WHAT THE RE-PRICE BUYS, AND WHAT IT DOES NOT (review 2 W3, section 12). The rise is DETECTED, not RESERVED. A
  re-priced weeklyCost that no longer fits ends the pool run `budget` before it spends more. But the relay's room
  left is then only what the gate reserved for the fallback (weeklyCost at the KNOWN figure) plus what the pool run
  did not spend of its worstCase. The fallback fits only if that unspent reservation covers the rise. When it does
  not, the relay's 429 refuses the fallback, the run answers the weekly fallback's refusal, and that period's backup
  waits: the parent's residual (poolup :297-299), narrowed, not closed (section 10, premise 4). Reserving the rise at
  the first gate was rejected: which files the walk will demote is not known there, so reserving it means pricing
  every predicted file's weekly part at UPPER, which is the upper-bound gate that review 16 found shut most trees out
  (poolup :295-296) and which fails the parent's 70 percent check (poolup :481-482).
- d1's PR edits parent 2e (poolup :286-296) to say 8 manifest bounds and the replay reserve, as poolseal :878 asks.

### 4.7 Every ending, and what its one state write records

Applied by a pure `endedBlock(block, { period, end, answer, nowMs })` in the new module, then written by backuprun
with the answer's withRun (backupstate.js:537-572) in the SAME state write, so a kill between them loses neither
(parent :245-247). Every row clears `runStarted`.

THE POOL OBJECT IS READ GUARDED, ONCE (review 13 N5; review 14 W1): `const ap = answer.pool && typeof answer.pool ===
'object' ? answer.pool : {}`, then `const end = typeof ap.end === 'string' ? ap.end : 'failed'`. EVERY later read of
the pool answer reads `ap`, never `answer.pool`: the bucket rule's `ap.bucketPrefix`, the demoted rule's `ap.demoted`
(both below, and both run on rows a missing `pool` reaches: the bucket rule on every row that does not rotate,
`failed` included, the demoted rule on every fall-through), the row's `ap.moved`, the fallback's period (`ap.grantedPeriod`,
4.9) and 4.9's release rule. endedBlock is GIVEN `ap` (its signature's `answer` is the guarded object, `{ pool: ap }` or `ap` itself,
the implementation's choice, but never the raw `answer.pool`), so no read inside it can meet an undefined `pool`. With
`{}`, `ap.bucketPrefix` is undefined (not a non-empty string: the bucket is left as it is) and `ap.demoted` is
undefined (not above 0: `sealed` is not deleted by that rule). The real takeSnapshot always answers a `pool` (poolAnswer, backupsnapshot.js:241,
supplies `failed` itself when a callee gave none), but backuprun.js:286 replaces a non-object answer with one that has
no `pool`, and any unguarded `answer.pool.<field>` (`end`, `bucketPrefix`, `demoted`) would then throw out of
snapshotStep with no fallback. So a missing one is `failed`: the `every other end` row, a fall-through, with the bucket
and `sealed` left as they are. Check: S9's no-pool arm, one mutant per read.

| pool.end | block | period record (withRun) | then |
|---|---|---|---|
| complete | accessFaultSince null (a clean pool run); the bucket rule below | sealed = the pool hash (:570) | compaction first (4.8); the tick's answer |
| unchanged | accessFaultSince null; the bucket rule below (a null bucketPrefix changes nothing, poolunch :345-358) | sealed kept (:570) | compaction first; the tick's answer |
| precheck | the label `weekly: 'failure'`, UNLESS the answer carries top-level `staleIndex: true`, which records no mark (D10, revised in review 10 W1) | as today (staleIndex drops the index, :542) | the tick's answer, no second listing |
| choice | the label `weekly: 'choice'` | as today | fall through |
| access | label `weekly: 'failure'`; accessFaultSince = now when null; when it is set and its period (periodOf(accessFaultSince)) is EARLIER than the label, poolOffUntil = now + 7 days (parent :358-360) | as today | fall through |
| breaker | failure; poolOffUntil = now + 7 days (parent :221-223) | as today | fall through |
| poolOff | failure; poolOffUntil = now + DAY | as today | fall through |
| poolLists | failure; `poolListsUsedUp: true` | as today | fall through |
| rotate, or moved with `moved: 'bucket'` | ROTATE, through the same `rotate(block, { period, nowMs })` as 4.4 step 2 (review 3 W1): a new naming key, bucket null, label into rotations (newest 8), rotationOwed null, tableKeyId KEPT (so the next 2d reads MOVED, parent :200), failure; if another rotation in `rotations` is within 8 periods of the label (both inside 8 consecutive periods: a periodEndMs difference BELOW 8 x WEEK_MS, so at most 7 weeks, backuppoolwalk.js:80; review 2 N5), poolOffUntil = now + 28 days (parent :224-225) | sealed DELETED | fall through |
| moved with `moved: 'epoch'` | failure only (not a rotation, parent :211-213) | as today | fall through; the fallback's grant meets otherEpoch (poolmode :143-150) |
| newPeriod | failure (recorded under the pool run's label) | as today | fall through in the FALLBACK'S period (4.9: `ap.grantedPeriod` when `end === 'newPeriod'` and it is a string, else `periodOf(now())`; never the top-level `grantedPeriod`, which a pool answer past `past` never carries; D3) |
| every other end (input, predict, gate, deadline, budget, regate, weekly, member, abandon, tooManyPieces, tooLarge, nothing, threw, failed) | failure | as today | fall through |

THE BUCKET RULE, on every row that does not rotate (every row but `rotate` and `moved: 'bucket'`, precheck included):
the block's `bucket` is set from `ap.bucketPrefix` when the block's is null and the answer's is a non-empty
string OF AT MOST 1,024 CHARACTERS, the state file's own test (POOL_CLEAN.bucket, backupstate.js:275); otherwise it is
left as it is (review 1 W3; the length, review 8 N1). Without the length test, a relay-chosen prefix
(`${url.host}${path}`, backupupload.js:313) over 1,024 would be copied, and every write runs poolFieldsForWrite
(backupstate.js:311-323), which turns a field that does not validate into null plus `rotationOwed: true` (:305, :307):
the next 2d would rotate, the next answer would be learned again, and the Mac would rotate and re-send every
breaker window for good. The module names 1,024 beside a comment citing :275, and S10's round trip through the real
write (S9's N2 rule) is what catches the two drifting apart. The answer carries the prefix on every pool ending
(backupsnapshot.js:253), and the snapshot learns it from the first pass or walk answer with a URL (:1284, :1465). So
a `choice`, `regate`, `budget`, transient or abandon ending after a batch named bucket B records B. The next run then
passes `{ prefix: B }`, and a relay that answers with bucket C is seen as a bucket change (parent :60-61). A null
never overwrites, and a non-null prefix never replaces another non-null one: a different bucket is the snapshot's
`moved: 'bucket'` ending, which rotates.

And, on every fall-through row, when `ap.demoted > 0` the period's `sealed` is deleted (P4 :26-29; the count is
extend demotions plus the list's forced and second-stale demotions, poolmode :133-140, poolseal :837-841). A pool
run's period has no reason when it starts (4.2 refuses a marked one), so each ending writes the period's first reason,
and a reason is never moved from failure back to choice (parent :66).

The weekly-by-choice mark (parent :63-66) is set by the WEEKLY run's write, not the pool run's: whenever
`poolRunOn(deps)`, the label's reason is `choice`, and the weekly answer is ok (a stored manifest, or a weekly
unchanged ending). Nothing reads it until d3. A POOL unchanged ending in a choice period cannot happen (4.2 refuses a
pool run in any marked period), so the parent's "unchanged ending in a choice period" is met by the weekly one alone
(poolup :22-23: "whose stored manifest is a weekly one"). A weekly unchanged ending is not a clean POOL run, so it
leaves accessFaultSince as it is (poolup :21-22).

### 4.8 Compaction

Only at `complete` and `unchanged`, before the state write (poolseal :608-615): `table.compact({ evict: { indexCap:
indexCapFor(deps.planGb) }, deadlineMs: now() + 5 min, now })` (backuppooltable.js:52-57, :588). Without keepPaths
(the listing is not in backuprun; d2). Without keepNames: at both ends the names this run relies on are the last
completed manifest's, which compaction never evicts (:55-57). A compaction that throws is caught, and the state write
still goes ahead (D4): the call and its await sit in one try, so a compact that throws synchronously (a wrapper, or a
throw while its arguments are built) is caught like one that rejects (the real compact always answers a promise, :588).
Check: S7's compaction arms (review 5 W2). No compaction on a fall-through: the journal already holds every append (each demote, seal and
proof is flushed as it happens, :45-46), and the only memory-only writes are the successful ends' (setStat,
setManifestNames, :47).

WHAT BOUNDS THE JOURNAL (review 7 W1, D12). A fall-through leaves its appends in the journal, among them one `p` line
per name its extend pass extended (backuppoolextend.js:242, table.prove, backuppooltable.js:489), and in a new period
every predicted PROVED name needs extending again. So a Mac whose pool runs fall through week after week grows the
file by one extend pass a week, and loadTable reads it whole into one Buffer and one string (:772-824). Two things
bound it, and d1 relies on both:
- IN NORMAL USE, d2: the weekly run loads, writes and compacts the table after its record (poolup :126-128,
  :180-183), its load capped at `POOL_TABLE_LOAD_MAX` like 2d's (review 9 W2, section 1's d2 row: on `toolarge` it
  skips its table step), and a fall-through IS a weekly run, so every fall-through's weekly take compacts the journal the pool
  run grew (section 1's d2 row). d4 opens the gate only after d2 (section 1's order), so no real Mac runs pool mode
  without it.
- PAST THE CAP, d1 and d2: every table load, 2d's MATCH and ADOPT (d1) and the weekly run's (d2), is capped at
  `POOL_TABLE_LOAD_MAX` bytes (review 9 W2; each place has its own check, 4.4), so no load reads an uncapped file,
  whichever path reaches it first, a weekly run in a period where 2d does not run included. A weekly compaction can
  still GROW the file (it writes each listed file's stat entry whole, poolup :175-180), so the cap bounds every load,
  not the file. The 2d load is checked from the file's size before the
  read (4.4, "The byte cap"; review 8 W1), and a load that throws `toolarge` (the cap's, or the string limit's) sets
  rotationOwed (4.4), so the next 2d (in the next period: this one is marked `failure`) rotates, the one after it
  reads MOVED and startTable replaces the file with an empty table. A weekly run never rotates (poolup :185-187), and
  while `rotationOwed` is set it skips its table step (section 1's d2 row), so it never loads a file the next 2d
  replaces; it is the pool run's 2d that heals it.
- WHEN d2's COMPACTION KEEPS FAILING (review 8 W1: it is caught and advisory, poolup :175-187), the cap is the only
  bound, and D12's rotation recurs each time the journal regrows past it. At d1's 256 MiB placeholder (review 9 W1,
  correcting round 8's "about five periods from empty"): a rotated table refills to its compacted size at the first
  complete run, so a j1 Mac (226 MiB compacted) passes the cap about one period of the reviewer's unmeasured 47 MiB
  later, and a j3 Mac (269 MiB) is past it at its first compaction; two rotations then fall inside the breaker's 8
  periods and the 28-day breaker turns the pool off. Pool runs lost, never a backup. d4's figure sets how often
  (section 6 step 2), and the placeholder must not survive d4 (4.4).
A compaction that throws `toolarge` at a successful end (its body too large to join, :665) stays caught and owes
nothing (D4): the file it failed to replace is the journal this run just loaded, which the next run loads too.

### 4.9 The fall-through, and the bookkeeping shared by both takes

- The bookkeeping after a take (backuprun.js:286-312: the reservation fallback, `ref.took`, measuredStop, chargedPeriod,
  withRun) becomes one inner function run on the pool answer AND on the weekly answer, so the pool run's requests are
  counted, and moved to the charged week when the relay charged another (poolseal D5, :825-830), before anything else.
  A pool answer carries `chargedPeriod` at the TOP level (it is in POOL_TOP_KEYS, backupsnapshot.js:156), so the
  shared function's test (backuprun.js:297) reads it as it does on a weekly answer. On a fall-through the move runs
  BEFORE the ending's state write, and that write carries it. Check: S19's chargedPeriod arm (review 5 W3).
- On a fall-through ending: that function runs over the pool answer with `endedBlock` applied, the state is WRITTEN
  (one write, caught: a failed write still runs the fallback, which meets the same failure and answers as today; the
  ending stays in `ref.state` either way, 4.1's clearing class, so the final write at :158 carries it to disk, the
  only unconditional next chance, with `beforeManifest` and the checkpoint carrying it when they run; review 5 W1. A
  failed new-label pre-take write, or a failed granted-week second-pass write at :229, returns at :156 without the
  final write, and the next run consumes the mark as `failure`, 4.1),
  then the fallback's period is chosen and everything the take reads is RE-READ (below), never the pool run's copy
  (parent :35-36).
- THE FALLBACK'S PERIOD (review 1 W4; D3): `ap.grantedPeriod` when `end === 'newPeriod'` and
  `typeof ap.grantedPeriod === 'string'` (`ap` and `end` the guarded reads of 4.7; review 14 W1), else `periodOf(now())` read at the fall-through. WHERE IT IS READ
  (review 4 W1): under `pool`, never at the top level. Past `past`, every pool ending but precheck, complete and
  unchanged moves `newPeriod` and `grantedPeriod` under `pool` (poolStopFields, backupsnapshot.js:235; moveAll, :246;
  neither is in POOL_TOP_KEYS, :156), and C33 asserts that shape (`answer.pool.grantedPeriod`, backuprun.test.js:763-764).
  Today's one reader (backuprun.js:313) reads the top level, because it reads weekly answers; a pool-side copy of it
  would read undefined on every real pool answer. For most endings that is the pool run's label. It differs only when a
  boundary passed during the pool run. Three pool `newPeriod` sources carry no `grantedPeriod`: the crossing at the
  walk's end (backupsnapshot.js:1632), `outlastsChunks` (:1709), and a manifest stored under the next period's key
  (:1714-1716, which carries `chargedPeriod` instead). The context check (:1079) is not one in pool mode: it fires
  after `past` is set (:1073) with no `pool` field, so poolAnswer ends it `failed` (:241) (review 2 N1; line corrected in review 3 N3). A fallback kept in the
  old label more than SKEW_MS (:118) past the boundary is refused at :1079 with no `grantedPeriod`, so backuprun.js:313
  does not retry, and that tick has no backup. This is the same choice today's run makes at its start
  (backuprun.js:206). The pool ending's marks stay under the pool run's label, where the pool run ran. When the
  fallback's period is a new label, it gets its slot as the loop's first read does (forPeriod, then withPeriod,
  backuprun.js:213-218), and `label` is set to it, so the granted-week pass (:313-316) compares against it. Then,
  as the loop's first read is followed by its write (:229), the state is WRITTEN before the fallback's take (review 2
  W4), ONLY WHEN THE LABEL CHANGED (review 3 N5: with the same label the fall-through write above already holds the
  slot and its key, so S6's "one write" counts only that write, and "a failed write still runs the fallback" stays
  true for the same label): backuprun.js:21's caller duty, "the period's naming key is written BEFORE the snapshot (withPeriod, then
  writeState), so a run that dies keeps it". Without it a fallback killed after its first chunk batches (before
  beforeManifest, and with no checkpoint unless planGb, :195) loses the new week's naming key, and every chunk it
  stored is unnamed. The write is caught: a failure of THIS write (new label only) answers as :229-232 does
  (`unwritable`, no take). Then the cap
  re-check and the take.
- THE POOL RUN'S MEMORY IS RELEASED BEFORE THE FALLBACK'S TAKE (review 8 W2). The pool run's loaded table (its names
  Map, proofs, seals and stat entries) and the pool answer's top-level `statEntries` (in POOL_TOP_KEYS,
  backupsnapshot.js:156, so a fall-through answer can carry every walked file's entry) are dead once the fall-through
  write is made: nothing after it reads them (no compaction on a fall-through, 4.8). Without a rule they stay
  reachable across the fallback, through the table local, the pool input object and the bookkeeping's `result`, so
  the fallback's peak would be the pool run's table plus the weekly take. The rule: after the fall-through write and
  before the re-read, backuprun sets its table local and its pool-input local to null, and replaces the pool answer it
  still holds with the two fields it reads after that point, `{ end, grantedPeriod: ap.grantedPeriod }` (`ap` and
  `end` the guarded reads of 4.7, review 14 W1; the fallback's period, above), and drops `ap` with it. THE GATE PAIR AND THE
  POOL TAKE'S DEPS ARE DROPPED TOO (review 13 W2): the `{ poolGate, poolRegate }` pair from `deps.poolGateFor`, and
  the deps object handed to the pool take that carries them, are set to null (or never bound past the pool take's
  call) in the same step. The re-gate closure keeps, from the gate's view, a path-to-file map with one entry per file
  of the whole tree (4.6), so a held pair puts that map into the fallback's peak exactly as a held table would. No
  closure, deps object or `ref` field keeps any of the five (the table, the pool input, the pool answer, the gate pair,
  the pool take's deps): the `deps.poolTable` wrapper and the pool take's deps are built per call, and the fallback's
  snapshotDeps (backuprun.js:192-197) never sees them. AS BUILT (section 28 d1-2): the pool run is one function,
  `poolRun`, whose frame returns before the fallback; it returns only `{ fellThrough, end, grantedPeriod }`, so the
  five are that frame's locals and nothing is set to null. Check: S21 (WeakRefs on the table, on the answer's
  `statEntries`, on the gate pair's two closures and on the pool take's deps object, each observed released inside
  the fallback's take after a forced gc), with a mutant per holder. If d2 later reuses the pool run's
  table for the fallback's weekly compaction, that reuse holds it across the take, and d2 re-measures section 6 step
  5 with it held.
- RE-READING AFTER ANY POOL WRITE (review 1 W1, W2): after the fall-through write, and after every `{ weekly: true }`
  answer that made a state write (4.1), snapshotStep sets, before today's take:
  - `p = forPeriod(ref.state, label, ...)` (backupstate.js:492-503);
  - `cur = p`;
  - the in-memory block re-read from ref.state (forEpoch on the written state, or null when the write answered
    poolLeftOut).

  So all three of today's inputs are current:
  - the take's `lastSealed` test (backuprun.js:270);
  - `poolNamingKey` (:271, the rotated key after a rotation);
  - the checkpoint closure (:282, which writes `withRun(ref.state, cur, ...)`).

  `cur !== p` (:288) is then true only after the FALLBACK'S own reservation. Without the reset, a plan run's checkpoint
  would rewrite the period record from the stale `cur`: without the pool run's manifest asks, and with the old
  `sealed`. A kill after it would leave that undercount on disk. `beforeManifest` reads the `p` binding when it is
  called, so it reserves over the re-read record.
- The fallback then re-checks the CAP (:244) on the re-read count and answers overAllowance as today if it
  fails, but does NOT re-check the pacing (:245): the pool run just set `askedAt` (parent :32-34). 2c admitted the pool
  run only with room for both (4.2), and one run RECORDS at most MANIFEST_RESERVE requests (backuprun.js:325; the
  snapshot counts asks, never replayed deliveries, backupsnapshot.js:950-953), so the re-check cannot fail on this
  run's own RECORDED count; it is kept so that no count, from any source, is ever passed. What the relay counts can be
  more: a replayed ask costs the period's 50 two deliveries where the Mac recorded one (poolseal :302-305), so a pool
  run and its fallback can cost up to 4 x MANIFEST_RESERVE = 16 against the 8 recorded (review 2 W2). From 32
  recorded that is at most 48 of 50 in the tick itself; the undercount that builds up over a period is today's
  exposure, absorbed by ASK_CAP's 10 as it is for weekly runs, and counting replays is d2's (section 2, section 8).
- The fallback is today's take, unchanged: same input (index, bucket and `lastSealed` from the re-read `p`, the same
  priorStop, roots, planGb, `ctx.period` the fallback's period), no `pool`, the re-read block's poolNamingKey. Its answer is the tick's answer, with today's granted-week
  pass (:313-316) after it.
- The tick never sees the pool answer on a fall-through. backuptick's tick calls runBackup once and reads only the
  final answer (backuptick.js:209-230), so the fall-through is exempt from the tick's backoff by construction (parent
  :31-32), and backuptick needs no change in d1.

### 4.10 A pool step that throws

Every pool step before and at 2e runs in a catch (parent section 2, :234-242): consuming the leftover, reading the
marks, the probe, 2d, building the gate. THOSE PER-STEP CATCHES ARE THE ONLY ONES (review 6 N1): d1 puts no outer try
around the pool run as a whole. An outer catch would answer as each step's own does (weekly, the run mark cleared
with failure), so no S12 assertion could tell it apart, and S12's per-catch mutants would stay green under it. An
implementation that wants one adds it in its own change, with its own check, and re-aims S12's mutants. A throw before the run mark is written: `{ weekly: true }`, nothing written.
A throw after it: one write clears it and records `weekly: 'failure'`, then the fallback. A pool write that FAILS is
handled by 4.1's failed-write rule (a run-mark write that fails counts as a throw before it). takeSnapshot itself never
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
2. The table LOADED FROM DISK (M2's was primed in memory, c3a3 decisions D5's weakest premise), by a method per part
   (review 2 W9):
   - Part (ii): through backuprun, a SECOND run of the pool path (the first completes and compacts), so d1's 2d loads
     the table. The just-fits trees complete, so the first run exists.
   - Part (i): backuprun cannot reach it. 500,000 x 3 passes MAX_POOL_PER_MANIFEST and never completes (poolup :447),
     and at the real budget it ends `precheck` before the walk (poolseal-c3a3-m2.md, "Reached-where", row (c)), while
     snapshotDeps forwards no maxManifestJson (backuprun.js:192-197). So part (i) is a harness over takeSnapshot with
     the budget raised, as M2's (c) was, labelled "past the real budget" as M2 labelled its own. IT IS MEASURED FROM THE
     TWO STARTING STATES A CAPPED 2d CAN HAND THE WALK (review 10 W2), because every production 2d load is capped (4.4),
     so a table FILE past `POOL_TABLE_LOAD_MAX` is never LOADED at 2d: it throws `toolarge` and rotates. The two:
     (1) AN EMPTY TABLE, as FRESH or MOVED (after a rotation) starts it; and (2) A TABLE LOADED FROM DISK AT EXACTLY
     THE CHOSEN `POOL_TABLE_LOAD_MAX`, through the real loadTable given that cap, built for the same tree (a primed
     run over as much of the tree as fits, compacted, with fall-through `p` lines appended to reach the size, as the
     cap bullet below builds its file). THESE ARE STARTING STATES, NOT THE WALK-END STATE (review 11 W2): the walk
     adds a seal for every new name to the in-memory table as it journals it (`table.addSeal`,
     backuppoolwalk.js:287 and :291, through addSeal :473-480 and applySeal :292-298 onto the Map at backuppooltable.js:265), so from either start
     a walk over 500,000 x 3 holds every one of its names at the walk's end, where part (i) is read. So the part (i)
     harness uses the REAL table from the real loadTable or startTable, with real journal appends to a real file, and
     lets the walk grow it; no stubbed table, no stubbed journal and no table that drops `addSeal`. PREMISE, asserted
     in each arm at the walk's end: `table.names.size` (or `table.counts()`'s `names`) equals the tree's distinct name
     count (about 1.5 million for 500,000 x 3, counted from the tree's builder, not assumed), so a harness whose table
     did not grow cannot pass. Part (i) is the higher of the two walk-ends. The cap bounds what 2d LOADS, not what
     the walk holds: lowering it does not lower part (i)'s walk-end table, only the starting state (and the load peak
     before the walk, part (ii)'s concern). A table file larger than the cap, the compacted 500,000 x 3 table
     included (about 796 MiB, reasoned below), cannot be LOADED at 2d, so no walk STARTS from it and it is not
     measured as a starting state; its names are reached by the walk's own growth, which the premise above pins. c2c's
     1,601.8 MiB started from a table primed in memory, a starting state the capped 2d cannot LOAD, so d4 does not
     re-measure that start; its walk-end table held the tree's names as these arms' will, so it is not dismissed as
     an unreachable figure, and the gap between it and the arms here is for d4 to read, not to assume. M2's raised
     (c) at 1,344.0 MiB is a first run with nothing predicted, state (1)'s nearest measured figure, and already over
     1 GiB.
   - THE CAP (review 8 W1; 4.4, "The byte cap"): d4 sets `POOL_TABLE_LOAD_MAX`'s figure and measures it as part of the
     gate. On part (ii)'s trees, a table file of exactly `POOL_TABLE_LOAD_MAX` bytes (a compacted table with
     fall-through `p` lines appended, as the journal grows in use) is loaded at 2d through backuprun, and the run is
     read as part (ii) is, with the same readings, plus the load's own peak (the sampler of step 3, from loadTable's
     call to its answer) and its wall time. The figure passes when the run stays under 1,024 MiB and the load finishes
     inside a fifth of its 5-minute deadline. d4 also records the size of a freshly compacted table at the largest
     tree it admits, and the figure must be above it with room for several periods of growth (4.4). A figure that
     cannot meet both bounds is a finding for d4's plan, not a reason to keep d1's 256 MiB.
   - WHAT THE ROUND 9 FIGURES MEAN FOR THE TWO PARTS (review 9 W1; 4.4, section 19). MEASURED: a load peaks at 2.4 to
     2.6 times the file (597 MiB for 226, 652 MiB for 269, sampled, so floors), and about 280 MiB of table stays held
     after it, at both just-fits trees. REASONED from those, not measured:
     - Part (ii): the retained table (about 280 MiB) is held through the whole walk, so it is part of the walk-end and
       manifest readings, as it was in M2's primed table; the load's own transient peak (652 MiB at j3 compacted) sits
       before the walk and under M2's 902.4 MiB at the seams, so at the COMPACTED size the load is not the highest
       reading. At the cap it may be: a load at C peaks at no less than about 2.6 C, so at 384 MiB about 1,000 MiB, at
       the gate by itself, and the retained table grows with C into every later seam. So the cap's bound, not the
       compacted load, is what part (ii) must measure, and d4 measures the load at the cap as above.
     - Part (i): the compacted table grows with the names; scaled from j3 (269 MiB for 507,000 names), 500,000 x 3 is
       about 796 MiB, PAST V8's string limit (about 512 MiB), so today's loadTable cannot load it at all (`toolarge`
       at :798, whatever the cap), and its retained table, scaled the same way, would be about 830 MiB alone. That
       file is never LOADED at 2d (the cap refuses it before the walk), so the part (i) method above starts from the
       two loadable states, an empty table and one at the cap, and runs on today's format (review 10 W2); the walk
       then grows the in-memory table toward the tree's full name set (review 11 W2), which the method measures. A streamed
       parse or a smaller line format is what d4 needs only if it wants a cap above today's window (4.4); part (i)
       itself is then met by the walk's own work (below) or by the file-count ceiling below.
3. Readings as M2's (heapUsed + external, each also stated; the two-gc retained readings; the synchronous no-gc peaks at
   the five memoryAt seams), PLUS an IN-FLIGHT reading: a sampler started at upload-before-ask and stopped at
   after-putManifest, reading process.memoryUsage() on a short timer (the PUT awaits the network, so timers run) and
   keeping the maximum; the bucket server in a SEPARATE process (Fold 7's method), so the client's figure counts none
   of the server's received chunks. A control arm shows the sampler sees a 100 MiB Buffer allocated and held during a
   PUT (it must read at least 100 MiB over its baseline).
4. The gate figure is the higher of part (i)'s walk-end and the highest part (ii) reading (seams and in flight), both
   shapes; it passes only under 1,024 MiB. maxRSS is reported beside it (between-seams evidence, never the gate).
   THE COMPACTION PEAK (review 7 N3), also beside it and not the gate (the parent defines the gate as (i) and (ii),
   poolup :450): on part (ii)'s trees, the same sampler from the call of 4.8's `table.compact` to its answer, in the
   same process with the loaded table still held. compactNow builds every line in one array and then one joined string
   (backuppooltable.js:665), so it is a peak after the manifest phase that no seam reads.
5. THE WEEKLY RUN AT 500,000, MEASURED (poolmode :1792-1793, still owed; review 6 W4). The weekly take over part
   (i)'s trees (500,000 x 1, the shape poolmode's table scaled to about 645 MiB, poolmode :1711, and 500,000 x 3), in
   the same harness and with the same readings as part (i), at the manifest (heap + external, as poolmode's column);
   where the real budget refuses a shape before its manifest, the budget is raised and the figure labelled "past the
   real budget", as part (i)'s is.
   It is not the gate: the gate is absolute and reads the pool run alone. It is owed because the pool's "about 320
   MiB" extra over the weekly run rests on the scaled figure, and because a fall-through runs the weekly take in the
   same process right after the pool run, so d4 states both figures side by side. Recorded with the gate figure.
   THE FALL-THROUGH CASE (review 8 W2): also measured, on part (ii)'s trees, the fallback's weekly take in the same
   process right after a pool run that LOADED a table of part (ii)'s size and fell through (a `budget` ending, say),
   through backuprun, with the readings above taken inside the fallback's take. It is measured as d1 ships it, the
   table, the answer's `statEntries` and the gate pair released before the take (4.9), and S21's WeakRef probe is run in the same
   harness first so the figure is known to be of the released case, not the held one.

**How d4 may meet it** (candidates, none measured; d4 picks and measures):
- Part (ii): hand fetch a body it does not copy three times (a ReadableStream over the sealed bytes rather than a
  Buffer: undici's extractBody copies a Buffer body and its stream enqueues another copy, c3a3 Fold 3 "Reasoned from
  the source"); release uploadManifest's own copy before the PUT; stream the manifest build and seal so the JSON
  string and the sealed bytes are never whole at once (poolseal :676-678).
- Part (i): drop prediction rows after the walk reads them and stream the prediction (poolup :462-463).
- If d4 cannot bring (i) under 1 GiB for 500,000 x 3, the alternative it may propose instead of opening the gate for
  every tree is a file-count ceiling, N being the largest tree d4 MEASURED under 1 GiB at both parts. A person never
  sees it (their backup runs weekly). The ceiling must act BEFORE the prediction, not in poolGate (review 1 N5). c2c
  already measured 1,085.2 MiB at the gate for 500,000 files, so a ceiling applied after the listing and the
  prediction would bound nothing in part (i). Two places qualify:
  - a count kept from the last run and read in 4.2;
  - a takeSnapshot input cap checked after the listing and before predictFiles.
  Either is a design change to this plan and needs its own review.

## 7. Checks (d1)

New file `engine/backuprun-poolswitch-10544.test.js` (through backuprun, with `deps.pool: true, deps.poolRun: true`
unless the check says otherwise: poolRunOn also needs poolOn, which reads KOSMOS_BACKUP_POOL when `deps.pool` is
absent, backuprun.js:328, so the switch is never left to the environment; review 2 N2), and `engine/backuppoolswitch-10544.test.js` (the new module's pure parts). The fake relay is
test-support/poolfake-10544.js (its /extend answer carries period and remaining, :190-191; its pool-head route, :142-153; review 5 N1);
the probe's refusals are stubbed macRequest answers. Each check states the PREMISE that shows it reached what it tests;
each has a MUTANT that must turn it red, recorded in `.claude/plans/poolswitch-10544-mutants.md` when the code lands.

- **S1 The memory gate is closed in production.** Switch on (`deps.pool: true`), no `deps.poolRun`: the take gets no
  `pool`, the macRequest log has no /extend and no pool-head request, and the block's runStarted, marks and tableKeyId
  are as before. Premise: `poolNamingKey` IS in the take's input (the switch is on, the slice (i) path ran). Mutant:
  `POOL_MEMORY_GATE_MET = true`: red (a pool input and a probe appear).
- **S2 The seam opens it, and the input is right.** `deps.poolRun: true`, poolfake answering: the take gets `pool` with a
  table carrying all twelve POOL_TABLE_METHODS (backupsnapshot.js:192), `bucket` null for a block with none and
  `{ prefix: 'X' }` for a block with `'X'`, `deadlineMs === started + 10 * 60 * 1000` exactly, with `started` the run
  mark's (review 4 N5: `deps.now` a constant, read from `Date.now()` once at the test's start, so t2d and `started`
  are one reading and poolfake's period still equals the label), `ctx.period`
  the label, `ctx.org` and `ctx.member` the pair's (from which takeSnapshot builds poolOwner, backupsnapshot.js:1218:
  the pin review 1 N3 asked for; no probe body carries an owner, review 2 W8), and `lastSealed` equal to `p.sealed`
  when askedFor matches. Premise: the coordinator log shows exactly one
  /extend with one name and one pool-head with the same name before the first take. Mutants: the bucket passed as the
  plain string: red (the snapshot ends `input`, poolInputProblem :215); 5 minutes in place of 10 in the deadline: red
  (the exact figure).
- **S3 Probe outcomes, one arm each.** backup_pool_off, the tunnel text, a 404 with no code, the pool-head's 409
  read_needs_escrowd, remaining absent, remaining with bytes null, remaining MALFORMED (an objects count of -1, and
  a bytes count that is a string; review 8 N3, D9): poolOffUntil = now + DAY, no run mark, one take
  WITHOUT pool. A transient (no status), replayed twice, another refusal: no poolOffUntil, no mark, one weekly take.
  otherEpoch: no mark, one weekly take. A probe period unlike the label: no mark of any kind, and `deps.poolRunFlags` is called once with `periodSkew: true`
  (review 12 W2); in S2's admitting run (the periods equal) and in the transient arm it is called once with
  `periodSkew: false`, the control that the observer reads the flag and not a constant. A NULL PERIOD (review 13 N1):
  an otherwise admitting /extend answer with `period` left out, and one with `period: 7`: no poolOffUntil, no mark,
  one weekly take, and the observer called once with `periodSkew: false`. CONTROL ROUTE (parent,
  review 1 N7): the tunnel's refusal text naming ANOTHER route (`does not sign POST "/v1/org/backup/grant"`) on the
  /extend answer is NOT pool-off (no poolOffUntil, one weekly take). The same control on the POOL-HEAD answer (the
  tunnel's text naming /extend, not the pool-head route, after an admitting /extend): not pool-off. A 404 CARRYING the
  `backup_off` code, on /extend and on pool-head: not pool-off (review 3 N4). THE TAKE (review 4 W3): a stub
  `deps.takeSnapshot`, as S8's, recording every input and answering a weekly ok for every take without `pool`; no S3
  arm reaches a pool take, and one would be logged. The real weekly take cannot be ok here: the probe's answers are
  stubbed macRequest answers, and on poolfake its grant route reads `body.pool` (poolfake-10544.js:130) while a weekly
  grant body is `{ chunks, nonce }` (backupupload.js:183-185). Premise per arm: the
  stubbed answer was the one given (the macRequest log holds that route, once; twice for the "replayed twice" arm,
  since askSigned retries once on `replayed`, backupupload.js:1062; review 5 N3), and the stub take's log holds one call,
  without `pool`, which it answered. Mutants: a transient read as pool-off
  (transient arm red); the period check dropped (skew arm red); `skewed` dropped from the skew answer, so
  `ref.periodSkew` is never set (skew arm red: the observer reads false); the flag set on every `{ weekly: true }`
  answer (transient arm red: the observer reads true); the string test dropped from the admit rule, so a null
  `period` is admitted and 2c then reads it as unlike the label (both null-period arms red: the observer reads
  true); the tunnel text matched without its route (both
  control arms red); "with no backup_off code" dropped from the 404 rule (both backup_off arms red).
  PROBE'S OWN otherEpoch ANSWER (code round 1 N4; backuppoolswitch-10544.test.js): `probe()` over a stub whose
  /extend answer is in epoch 2 answers exactly `{ otherEpoch: true }` and sends no pool-head; the same stub in epoch 1
  admits (the control). Mutant: otherEpoch answered weekly (red; backuprun treats the two alike, so only this arm sees it).
  NAME UNKNOWN (code round 2 N2; backuppoolswitch-10544.test.js): `probe()` over stubbed `up.askExtend` and
  `up.askPoolHead` (so the parse each does is not in the way): an /extend answer that does not list the probe's name
  unknown answers weekly with its own because and sends no pool-head; a pool-head answer that lists a head for the name
  answers weekly with its own because; both listing it admits (the control). Mutants: either check removed (red).
- **S4 The probe spends nothing** (backuppoolswitch-10544.test.js; review 17 N4). `probe()` alone, twice, over poolfake
  (through backuprun, run 2 would be paced or refused by the mark, 4.2): each probe's calls hold exactly one /extend
  and one pool-head and no grant route; every probe name is unknown, is 64 hex, and the two differ; the bucket's
  `seen` log is empty. Premise: both probes admitted. Mutants: a fixed probe name (red); the probe also asks a pool
  grant for its name (red).
- **S5 What stops a pool run before the probe.** A label marked weekly (either reason), poolListsUsedUp, poolOffUntil
  ahead, and `manifestAsks: 33` (33 + 8 = 41): no probe, one weekly take, which succeeds (33 + 4 is within 40).
  Boundary: `manifestAsks: 32` probes. THE TAKE (review 4 W3): S3's stub take, weekly ok for a take without `pool`;
  "succeeds" means the cap check at backuprun.js:244 let it run and the stub's ok is the tick's answer. Premise: the
  stub take's log holds one call, without `pool`, which it answered. Mutant: `+ MANIFEST_RESERVE` in place of
  `+ 2 * MANIFEST_RESERVE`: the 33 arm red.
  EXPIRED (code round 2 W3): `poolOffUntil` seeded `NOW - 1` and `NOW` each log one /extend and a take with `pool`.
  Mutants: the `> now()` half removed (red: any set value blocks, so one pool-off would be permanent); `>=` in place of
  `>` (red: the `NOW` arm).
- **S6 The run mark.** A WRAPPED readHeader (through `deps.poolTable`, passing through to the real one) reads the state
  file from disk when it is called: it already holds runStarted `{ period: label, kind: 'run' }` (review 5 W4:
  readHeader is the first table call of every 2d without `rotationOwed`, 4.4 step 2, and a fresh harness reaches it,
  since the real readHeader answers `{ exists: false }` for a missing file, backuppooltable.js:205-206, and reading
  then answers FRESH; a stub loadTable would never be called on FRESH, so it could observe nothing). Premise: the
  wrapper was called exactly once, and the reading was FRESH (a wrapped startTable, passing through, was called once). Mutant: the run-mark write moved
  after the reading (or after startTable): red, the file read inside readHeader has no `runStarted`. After a
  fall-through ending, runStarted is null and the label is `weekly: 'failure'` in the SAME file
  version (one write: the test counts writeStateAsync calls between the take and the fallback's take). Leftover: a
  state with runStarted `{ period: P, kind: 'run' }` and no reason for P gets `weekly: 'failure'` for P and runStarted
  null at the first write; with P already `choice` it stays `choice`; kind `fill` adds no mark; accessFaultSince never
  changes. FAILED WRITES (review 4 W4), with writeStateAsync wrapped to reject exactly one call and S3's stub take:
  - the RUN-MARK write rejected: the weekly take runs (one call, without `pool`), no table step is logged, and the
    final state file has `runStarted` null and no reason for the label.
  - 2d's ROTATION write rejected (a `rotationOwed` block): the weekly take runs, and the final state file has
    `runStarted` null, the label `weekly: 'failure'` and the rotated naming key, equal to the take's `poolNamingKey`
    (the rotation stayed in memory and the final write carried it).
  - the POOL-OFF write rejected (review 5 N4; a probe stubbed to answer `backup_pool_off`): the weekly take runs, and
    the final state file has `poolOffUntil` as seeded (null).
  - the `tableKeyId` write rejected (a FRESH reading): the weekly take runs (one call, without `pool`), and the final
    state file has `tableKeyId` as seeded (null), `runStarted` null and the label `weekly: 'failure'` (the failed
    write is a throw after the run mark, 4.1).
  Premise: the wrapper rejected the named call (its log: the call's state carries `runStarted` for the first arm, the
  new naming key for the second, `poolOffUntil` for the third, `tableKeyId` for the fourth) and the later writes
  resolved. Premise: the leftover was on disk before the run
  (read back). Mutants: consumption overwriting a reason (choice arm red); the mark cleared in a second write (the
  write count red); `ref.state` set before the run-mark write (the run-mark arm red: `runStarted` on disk after the
  run); a clearing write dropped from `ref.state` when it fails (the rotation arm red: `runStarted` from step 1 still
  on disk); `ref.state` set before the pool-off write (the pool-off arm red: the final write puts `poolOffUntil` on
  disk); `ref.state` set before the `tableKeyId` write (the `tableKeyId` arm red: the clearing write, built from
  `ref.state`, puts `tableKeyId` on disk).
  THE HEADER READ'S DEADLINE (code round 2 N3): a wrapped readHeader records its options: `deadlineMs` is
  `NOW + 5 minutes` (t2d is the run mark's `now()`) and `now` is the run's own clock. Mutant: readHeader given `{}`
  (red; S17 covers only loadTable's).
- **S7 Complete, then unchanged, end to end.** The real takeSnapshot and poolfake, two small files.
  THE HARNESS (review 1 W5). backuprun passes no `fetch`, `sleep`, `statClock` or `yielder` (backuprun.js:192-197).
  A stat entry is written only when the file's mtime and ctime are RACY_MARGIN_MS before `statClock()`
  (backupsnapshot.js:1427-1428) and a known-secrets tag exists. So:
  - `deps.takeSnapshot` is a WRAPPER over the real takeSnapshot, as C33's poolTaker is (backuprun.test.js:698-718). It
    passes d1's input through unchanged, pool input included, and adds only deps: `statClock: () => Date.now() +
    10_000`, `sleep` resolving at once, and `fetch` pointed at poolfake's bucket.
  - The test calls `setKnownSecrets` first (as C33 does).
  - `compact` is wrapped on the table a `deps.poolTable` wrapper passes through from the real startTable or loadTable.
  - `deps.now` is REAL time, because poolfake's coordinator reads `Date.now()` for its period and locks
    (poolfake-10544.js:123, :136, :190), and a fake clock would fail 4.3's period check. The four hours between the
    runs are made by moving the period's `askedAt` back by PACE_MS in the state file between the runs (read, edit,
    write, read back).
  - The test reads `periodOf(Date.now())` before run 1 and after run 2. If they differ (a Monday 00:00 UTC passed), it
    runs the pair once more, in a fresh pair folder. A boundary cannot pass twice in the seconds the pair takes.

  Run 1: ok, `pool` absent from the answer, period `sealed` equal to the answer's sealedHash, the table file has `m`
  and `s` lines, and the state file was NOT yet showing the new `sealed` when compact ran (the wrapped compact reads
  the state file). BETWEEN THE RUNS (review 15 W1), beside the `askedAt` edit: file A is TOUCHED, its content
  unchanged, with `fs.utimesSync(A, atime, new Date(m1 - 60_000))`, where `m1` is A's mtime in ms read by lstat
  before the touch (a past mtime, so RACY_MARGIN_MS under `statClock` still holds, backupsnapshot.js:1427-1428; the
  touch moves ctime to the present, which `statClock()`'s 10 seconds ahead also clears). A stays unchanged in the
  pool hash: a manifest file entry is `{ path, size, sha256, chunks }` (:1593) and poolContentHash (:990-992) reads no
  mtime, ctime or inode. A is only UNPREDICTED (sameStat, backuppoolpredict.js:39-41, compares mtimeNs), so the walk
  reads it, finds its names PROVED with this period's lock (backuppoolwalk.js:41: listed, nothing spent), pushes a
  fresh entry for it, and run 2 still ends unchanged, where poolStatWrites (:1656) puts that entry in the table. Run
  2: ok and unchanged, zero manifest grant requests, one take call; the bucket's `seen` log, sliced at run 2's start,
  holds NO `PUT` (the parent's "uploads nothing"); the wrapped compact called once in run 2 (the unchanged ending's
  stat entries are memory-only until it runs, 4.8); after it the table file's `s` line for A has `mtimeNs` equal to A's
  lstat `mtimeNs` after the touch (read with `{ bigint: true }`, as a string), and the state file, read back, has no reason for the label (the period stays in pool mode; the parent's Review
  30 check, section 2). Premise: run 1's coordinator log shows /manifest-pool (it reached complete); run 2's shows the
  probe; run 1's wrapper saw `statClock` and the known-secrets tag in force (the `s` lines are its witness); A's `s`
  line after run 1 has an `mtimeNs` UNLIKE the post-touch lstat's (asserted, so the new value can only be run 2's);
  and A's content hash is the same before and after the touch (asserted). Mutants: compaction after the state write
  (the order arm red); lastSealed left out of the pool input (run 2 seals: red); poolStatWrites not called on the
  unchanged path (backupsnapshot.js:1656; red: compaction rewrites A's line from the loaded table, run 1's mtime);
  compaction skipped at `unchanged` (red: compact not called in run 2, and A's line keeps run 1's mtime); `unchanged`
  mapped to failure-only in endedBlock (red: a reason for the label after run 2). The last two are review 15 N2's.

  COMPACTION THAT FAILS (review 5 W2; 4.8, D4). Run 1's harness, in a fresh pair folder, with the wrapped `compact`
  REJECTING (a coded `io` error) in one arm and THROWING synchronously in the other, never calling the real one. In
  each: the answer is ok, the state file's period `sealed` equals the answer's sealedHash, `runStarted` is null, no
  reason is recorded for the label, and the take log holds ONE call (no fallback). Premise: the wrapper was called
  once and rejected, or threw (its counter), and run 1's coordinator log shows /manifest-pool (the run reached
  complete before compaction). Mutants: the catch around compaction removed (both arms red: 4.10 puts no outer try
  around the pool run and compaction is after the take, so the throw leaves snapshotStep and the run answers not ok;
  review 7 N1); the compaction caught with `.catch()` on its promise in place of a try
  around the call (the synchronous arm red, the rejecting arm green).

  TWO PERIODS, SAME FILES (review 13 W3; the parent's "Two weeks, same files", poolup :472-473, which no other slice
  carries and which d1 is the first place to join the real state, table and snapshot across runs). S7's harness, in a
  fresh pair folder, ONE poolfake bucket and ONE coordinator for both runs (its `rows` and the bucket's `stored` carry
  run 1's chunks into run 2). THE CLOCK: `Date.now` is replaced for the arm (restored in a `finally`) by real time
  plus a fixed offset, and `deps.now` is `() => Date.now()`, so the run, the snapshot, `statClock` and poolfake
  (poolfake-10544.js:112, :123, :157, :190, which is not changed) read one clock. Run 1 at the offset that puts the
  clock at TUESDAY 00:00 UTC of the week AFTER the real one (the real period's Monday start plus 8 days), run 2 at
  that plus exactly 7 days. Both are in the future, so the files' mtimes are past RACY_MARGIN_MS under `statClock`;
  each run is 5 days before its period's last day starts, so no late-grant lock (poolfake :52-58) lands a run 1 chunk's lock
  at or past run 2's floor, and no boundary falls inside a run, so this arm needs no rerun rule. A `deps.poolGateFor`
  wrapper passes through to the real `gateFor` and logs, per gate call, counts only: the view's predicted rows, its
  all-proved rows, and `view.extendNames`.
  Run 1: complete, as S7's run 1. Run 2 (the next period, a new label, so no pacing and no `lastSealed`): ok and
  complete; the bucket's `seen` log holds NO `PUT` of a pool chunk key in run 2 (only `RETENTION`); every chunk name
  of run 1's manifest is named in run 2's /extend calls exactly once, the probe's name aside, and each gets exactly one
  `RETENTION` on the bucket; run 2's manifest was stored under the NEW period's key: read from the bucket's `seen`
  log (sliced at run 2's start, since the one bucket serves both runs) as the key of run 2's manifest `PUT`, whose
  segment after the epoch is the period (`${owner}/${epoch}/${period}/manifest-N`, poolfake-10544.js:157, with
  `owner` itself two segments), and checked equal to run 2's label (review 14 N4: the coordinator's `calls` log holds
  `[route, body]` only, :116, so it carries neither the key nor the answers); and its /manifest-pool calls answered ok
  until `recorded` equals the declared `pool_count` (the list recorded), read through a wrapper over poolfake's
  `macRequest` that logs each answer beside its route (poolfake's `lists`, :113, is not returned, and poolfake is not
  changed); the new
  period's `sealed` equals run 2's sealedHash. RESTORE, byte for byte (the parent's last clause, landing here, not in
  the drill or d4): restoreSnapshot (backuprestore.js:156) over the run 2 manifest's stored bytes, with run 2's ctx
  and a fetchChunk reading the bucket's `stored` through the opened manifest's `objects`, as backuprun.test.js:315
  does; `failed` is empty and each file's committed bytes equal its source. Premise: run 2's gate log holds one call
  with both files predicted and all-proved and `extendNames` listing every chunk name once (the extend PASS sent
  them, not the walk), and run 2's 2d read MATCH (a wrapped `reading` through `deps.poolTable`, passing through).
  Mutants: run 1's compaction at `complete` skipped (red: the `s` lines were memory-only, backuppooltable.js:47, so
  run 2's gate log shows no predicted row); 2d's MATCH branch calling startTable in place of loadTable (red: run 2's
  walk meets names the fresh table does not hold, and chunk `PUT`s appear).

  ALL UNKNOWN AT THE PASS (review 15 W2; the parent's Re-gate check, poolup :537: "a coordinator answering `unknown`
  for every extend name ends the run before any upload and the weekly run fits"). The TWO PERIODS harness, one
  bucket and one coordinator, with S15's take wrapper (the real takeSnapshot for a take with `pool`, a stub weekly ok
  for a take without it, since the real weekly take cannot be ok on poolfake) and a `deps.poolGateFor` wrapper
  passing through to the real `gateFor` and logging each gate answer's `go`, `worstCase` and `weeklyCost`. The test
  holds the options object it passed to poolfake's `coordinator`, which reads `o` on every call (poolfake-10544.js:105,
  :186, :191), so it sets fields between the runs with poolfake unchanged. A CONTROL PAIR first, in a fresh pair folder:
  run 1 complete, run 2 in the next period, nothing forgotten; its run-2 gate log gives G, `worstCase + weeklyCost` in
  both units. THE ARM, in another fresh pair folder: run 1 complete; then, before run 2, `o.extendForget` is set to every
  chunk name of run 1's manifest and `o.extendRemaining` to G. Run 2's probe admits (its random name is unknown on any
  coordinator), the gate admits at exactly G (S14's boundary arms, bytes and objects: worstCase + weeklyCost fitting
  `remaining` admits, 4.6's inclusive comparison), the pass answers every name `unknown`, each all-proved row becomes
  a `pass` demotion, the re-gate raises worstCase by 2 x UPPER per row, and the real roomLeft refuses at the PASS
  re-gate (backupsnapshot.js:1232): the pool take ends `budget` with `fallThrough: true`. WHY IT REFUSES (review 16 W1,
  measured by that review's scratch script against the real roomLeft): the pass's `remaining` is G again (poolfake's
  one `extendRemaining` answers the probe and the pass), and lastAt is set to the charge the pass made
  (backupsnapshot.js:1291), so in roomLeft's `R - (charge - A)` the pass's charge CANCELS and R is compared against G
  alone. In BYTES the pass charged nothing, so any rise in worstCase's bytes refuses. In OBJECTS, `max(0, worstCase -
  charge)` gets the pass's charge back, so an objects rise refuses only when it passes that charge (the script
  admitted an objects-only rise of 2 against a charge of 4). The arm therefore rests on the bytes term, which every
  file with content makes non-zero. Asserted (review 16 W1: the ending and its reason moved here from the premises,
  since they are the only lines that tell the design from the mutants):
  - the pool answer's `pool.end` is `budget`, `pool.reason` is `failure`, and `pool.because` is POOL_ROOM_WHY
    (backupsnapshot.js:199), the re-gate's and the walk's roomLeft sentence, not the gate's own `budget` sentence
    (:1274) or the pass-charge one;
  - THE WALK NEVER RAN: run 2's coordinator log (poolfake's `calls`, sliced at run 2's start) holds exactly ONE
    pool-head request (the probe's, 4.3) and exactly TWO /extend requests (the probe's and the pass's; premise: the
    gate view's `extendNames` length, which the poolGateFor wrapper also logs, is at most EXTEND_BATCH (500), backuppoolextend.js:194, so the pass sends one request), and `accessFaultSince` read back from the state file after run 2 is still null. This is
    also what pins the `budget` sentence to the PASS re-gate: the walk's two roomLeft sites (:1450, :1665) give the
    same POOL_ROOM_WHY, but only after the walk has asked for heads;
  - the bucket's `seen` log, sliced at run 2's start, holds NO `PUT`;
  - the take log holds two run-2 calls, the second without `pool` (the cap re-check at backuprun.js:244 let the
    fallback take run), whose stub ok is the tick's answer; the label `weekly: 'failure'`;
  - "AND THE WEEKLY RUN FITS" (review 16 W2; the parent's clause is about the relay's objects and bytes, not the
    grant-request cap at :244, and the fallback is a stub, so only the numbers can show it). Let R be the pass's
    `remaining`, the last /extend answer's `remaining` in the macRequest answer log, and C the pool answer's
    `pool.charge` (poolAnswer puts it there, backupsnapshot.js:253). Asserted: C equals the charge the pass made,
    `{ objects: n, bytes: 0 }` with n the number of names in the pass's /extend request body (so nothing was charged
    after R was read); and R covers the gate log's weeklyCost in BOTH units, `R.x - (C.x - C.x) >= weeklyCost.x`,
    roomLeft's left side with A equal to the charge. That is: when the pool run stopped, the relay's last word still
    held the fallback's whole reservation at the gate's figure. It says nothing about a re-priced weeklyCost, which a
    `pass` demotion never raises (4.6).
  Premise: run 2's gate log in the arm has `go: true` and the same G as the control's (the same tree over the same
  table, asserted equal), and its weeklyCost is non-zero in both units (so the W2 assertion is not met by zero); the
  /extend answers, read through a wrapper over poolfake's `macRequest` logging answers beside routes, name every
  chunk name under `unknown` and none under `extensions`; the re-gate log (the same `deps.poolGateFor` wrapper also
  wraps the `poolRegate` closure it answers, passing through) shows one call, `phase` the pass's, whose worstCase bytes exceed the gate's. Mutants: a `pass` demotion
  not setting `worstUpper` in the re-gate closure; the re-gate closure answering the gate's totals unchanged. For
  both the red is the same, and it is NOT a `PUT` (review 16 W1, reasoned from the source): the re-gate answers the
  gate's figure, roomLeft admits, and the walk runs. Each demoted name keeps its seal (applyDemote moves the proof
  into `seals`, backuppooltable.js:324-330), so the walk HEAD-proves it first (poolfake's pool-head route knows it:
  `extendForget` applies to /extend only), at run 1's lock, which is below run 2's floor, so it goes to `short`; the
  walk re-extends it, poolfake answers `unknown` again, and the name is already in `demotedOnce` (seeded from the
  pass's demotions), so storeBatch ends `access` ("demoted twice in one run", backuppoolwalk.js:189-196). Red lines:
  pool-head count 2 or more, `pool.end` `access`, `accessFaultSince` set.
  THE COMPACTION CALL (code round 1 W2): compactSeam logs the options too. In the complete arm above, `evict.indexCap`
  is the company's cap (`indexCapFor(undefined)`) and `now` is the run's clock. A stub-take complete arm over a
  ticking clock, run with `planGb: 500` (a cap above the company's, asserted) and without one: `evict.indexCap ===
  indexCapFor(planGb)`, `deadlineMs` = the clock's last reading at the call + 5 minutes, `now` the run's clock.
  Mutants: indexCapFor(undefined) in place of the plan's (red); `deadlineMs: Infinity` (red); the deadline from t2d in
  place of the clock at the call (red).
- **S8 The fall-through in the same tick.** A stub take: the pool call answers `ok: false, pool: { end: 'weekly',
  fallThrough: true, reason: 'failure', demoted: 0 }, manifestAsks: 2, askedAt: now`; the weekly call answers ok.
  Two take calls in one runBackup; the second has no `pool`; inside it the state on disk has the pool run's 2 requests
  counted and runStarted null; it is not paced. A second arm seeds `manifestAsks: 32` (32 + 8 admits the pool run)
  and has the stub pool answer report 5 requests (one more than one uploadManifest sends, only to reach the arm): the
  re-read count 37 + 4 = 41 is past ASK_CAP, and the fallback answers `overAllowance` with no second take. Premise:
  the pool call's answer reached backuprun (call 1 logged). CHECKPOINT ARM (review 1 W2): `deps.planGb` set (so the
  checkpoint closure is passed, backuprun.js:195), the pool stub answering 2 requests, and the fallback stub calling
  `deps.checkpoint(new Map(), null)` and then reading the state file before it answers: on disk the period's
  `manifestAsks` still includes the pool run's 2, and `sealed` is absent when the pool answer dropped it. Mutants: the
  fallback uses the pre-pool `p` (the `manifestAsks: 32` arm red; the first arm stays green, since the disk it reads
  inside the weekly take holds the ending write's 2 requests either way; review 11 N1); `cur` not reset to the re-read `p` (checkpoint arm red: the on-disk
  count falls back to the pre-pool figure); the pacing re-checked (the fallback answers paced: red).
  FINAL COUNT ARM (review 14 W2; the parent's "a fallback's final count equals the pool run's requests plus its
  own", poolup :509): a fresh pair folder with the label's `manifestAsks` seeded 0, the pool stub answering S8's
  `weekly` fall-through with `manifestAsks: 2` and an `askedAt`, and the fallback stub answering ok with
  `manifestAsks: 3` and an `askedAt`. After runBackup, the state file read back through the real readStateAsync holds
  `manifestAsks === 5` for the label. Premise: the stub's log holds two takes, the second without `pool`, and inside
  the second the state on disk already holds 2 (the first arm's read, repeated here, so the 5 is the fallback's
  final write over the re-read record and not a sum made elsewhere). Mutant: the final withRun (backuprun.js:309)
  made over the pre-pool `p` while the cap re-check (:244) and `cur` read the re-read one (red: 3, the pool run's 2
  lost). The first arm and the 32 arm stay green on that mutant, which is why this arm exists: S8's other mutant
  changes both uses at once.
  FIRST PASS ONLY (code round 2 W1; 4.1, D3): a `weekly` fall-through, then a fallback answering `{ newPeriod:
  true, grantedPeriod: next }`, then the next week's weekly ok: three takes, exactly one with `pool`, and one /extend
  in all. Mutant: `i === 0 &&` removed (red: the granted week's pass probes again).
- **S9 The ending table (section 4.7), one arm per row.** Stub pool answers for each end, BUILT BY the exported
  `poolAnswer` from a raw answer and the snapshot's pool state shape (:962) with `past: true`, as S19's are (review 6
  N3): so `moved`, `demoted` and `bucketPrefix` sit where the real snapshot puts them, under `pool` (`moved` by
  poolStopFields, backupsnapshot.js:235; `demoted` and `bucketPrefix` from the STATE, `sp.demotedNames.size` and
  `sp.bucketPrefix`, :253, so an arm seeds them there, never in the raw answer), and a mapping that read them from the
  top level would miss, not pass. Assert the block and period
  record after the run, and the take count (1 for complete, unchanged and precheck; 2 otherwise). PRECHECK, TWO ARMS
  (review 10 W1, D10): a precheck answer with `tooLarge: true` (the :1202 kept-stop shape) marks the label `weekly:
  'failure'`, and a SECOND run in the same period (not paced: the precheck sent no manifest request, so `askedAt` stays unset) logs no
  /extend and no pool-head request and one take without `pool`; a precheck answer with `staleIndex: true` records no
  reason for the label and the seeded index is dropped, and a second run in the period probes. Premise: both stub
  answers were built by `poolAnswer` with `pool.end === 'precheck'` and the flag stated at the top level (asserted on
  the built answer), and in the tooLarge arm the first run's macRequest log holds one /extend (it did probe, so the
  second run's silence is the mark's). Mutants: no mark on precheck (the tooLarge arm red: the second run probes);
  the mark written on every precheck, `staleIndex` included (the staleIndex arm red: a reason for the label, and the
  second run does not probe). Includes: access
  in the period of a SEEDED `accessFaultSince` (review 4 N6: two runs cannot reach it, since the first access ending
  marks the label `failure` and 4.2 refuses the second; the arm seeds `accessFaultSince` in the label's period with no
  reason for the label, the state a fill can leave in d3, then runs one access ending: accessFaultSince kept, no
  pool-off) and one seeded in an earlier period (pool-off 7 days); a second rotation
  3 periods after the first (pool-off 28 days); the 28-day breaker's boundary at 7, 8 and 9 periods after the first
  (7 turns the pool off, 8 and 9 do not: "within 8 periods" is both inside 8 consecutive periods, a periodEndMs
  difference below 8 x WEEK_MS, review 2 N5; each arm's premise asserts that difference for its seeded labels);
  `moved: 'epoch'` (no rotation, the key unchanged); `demoted: 1` on a fall-through, with `sealed` seeded and
  `manifestAsks: 0` in the stub answer, so withRun's own drops (a sent request, a stale index or another bucket, backupstate.js:561-566) cannot be
  what deletes it (sealed deleted), and the fallback's input has no `lastSealed`. SEALED ON A ROTATION (review 15 W3;
  4.7's `rotate` / `moved: 'bucket'` row, the parent's Review 31, poolup :533-534): the `rotate` arm and the `moved:
  'bucket'` arm each seed the label's record with `sealed` (64 hex), `askedFor` equal to the run's
  `${epoch}:${memberKeyId}` (backuprun.js:240) and `askedAt` PACE_MS or more before the run's now (so the run is not
  paced, :245, and a kept `sealed` WOULD reach the fallback as `lastSealed`, :270), with `demoted` 0 in the stub's
  snapshot state, `manifestAsks: 0` and no `staleIndex` or top-level `bucket` in the stub answer (so neither the
  demoted rule nor withRun's own drops, backupstate.js:561-566, can be what removes it). The fallback stub answers ok
  with a sealedHash unlike the seeded one. Asserted: the fallback's input has NO `lastSealed`. (Review 16 N3: the
  assertion this arm used to carry, "the final record's `sealed` is the fallback's, never the seeded one", could not
  fail: withRun sets `sealed` from an ok fallback's sealedHash, backupstate.js:570, whatever the ending did. It is
  dropped.) A FAILING-FALLBACK VARIANT of each of the three arms (`rotate`, `moved: 'bucket'` and the `moved:
  'epoch'` control), seeded the same way, whose fallback stub answers `{ ok: false }` with `manifestAsks: 0` and no
  `staleIndex` or `bucket`: withRun then neither sets nor drops `sealed` (:561-570), so the final record holds what
  the ending wrote. Asserted: no `sealed` in the final record for `rotate` and `moved: 'bucket'`, and the seed for
  the `moved: 'epoch'` control. Premise: the state file read back before the run holds the seeded
  `sealed` with `askedFor` and `askedAt` as stated, and a CONTROL (the `moved: 'epoch'` arm, seeded the same way, a
  row that keeps `sealed`) shows the fallback's input DOES carry `lastSealed` equal to the seed, so the assertion can
  see a kept one. Premise per arm: the stub answered that end (its call log). EVERY ROW ROUND-TRIPS
  (review 8 N2): in backuppoolswitch-10544.test.js, each row's `endedBlock` output (and `rotate`'s and
  `consumeLeftover`'s, one row each) is written through the REAL writeStateAsync and read back through the real
  readStateAsync, and the block read back deep-equals the one written, with `rotationOwed` as the row expects (null on
  every row but one that sets it on purpose). poolFieldsForWrite turns any field that does not validate into null
  plus `rotationOwed: true` (backupstate.js:305-307, :323), so an assertion on only the fields a row set can pass
  while the write quietly owes a rotation. Premise: the file was written (its mtime moved) and read back from disk,
  not from memory. Mutant: a row writing `weekly: 'failed'` (outside POOL_WEEKLY, backupstate.js:262): red,
  rotationOwed true and `marks` null after the read. Mutants, one per row
  (review 1 W9):
  - each row that writes more than a failure mark, or other than one (complete, unchanged, choice, access, breaker,
    poolOff, poolLists, rotate and `moved: 'bucket'`): that mapping swapped for failure-only. That row's arm goes red.
    precheck's two arms carry their own two mutants (above), since one of them IS failure-only.
  - each failure-only row (newPeriod, `moved: 'epoch'`, every other end): that mapping swapped for `choice`. That row's
    arm goes red, since it asserts `weekly: 'failure'`.
  - `moved: 'epoch'` mapped to a rotation: the epoch arm goes red.
  - the demoted rule removed (demoted > 0 does not delete `sealed`): the demoted arm goes red.
  - the `rotate` row keeping `sealed` (its period record "as today"): the `rotate` arm goes red (the fallback's input
    carries `lastSealed`; in the failing-fallback variant, the final record holds the seed). The same for the `moved: 'bucket'` row, its own mutant, red on its own arm only, so an
    implementation that maps the two separately cannot drop one (review 15 W3).
  - `rotate` without the `weekly: 'failure'` mark, with endedBlock adding it on the rotate row: S9 stays green, which
    is why S11's rotating arms assert the mark (S11's mutant, review 15 W4).
  NO-POOL ARM (review 13 N5, review 14 W1; 4.7's guarded `ap`): the stub POOL take answers `null`, which
  backuprun.js:286 replaces with `{ ok: false, because }` and no `pool`. The block is seeded with bucket null, so
  a bucket rule that tests the block's bucket before the answer's prefix still reaches its read of
  the answer. Two take calls, the second without `pool` and answered ok; the label `weekly: 'failure'`, `runStarted`
  null, the block's bucket still null, and the tick's answer is the fallback's. Premise: the stub's log holds the pool
  call and its `null` answer, and the seeded block read back before the run has bucket null. Mutants, one per read of
  the pool object, each a single change over otherwise guarded code, and each red the same way (snapshotStep throws:
  one take call, no backup): `answer.pool.end` read unguarded; `answer.pool.bucketPrefix` read unguarded in the
  bucket rule; `answer.pool.demoted` read unguarded in the demoted rule. A SEEDED BUCKET (code round 1 W1): the rotate
  and moved-bucket rows also run over `bucket: 'X'` (premise: read back 'X', and the key rotated), and the bucket is
  null after. Mutant: rotate keeping the bucket (red here and in S11).
  PRECHECK KEEPS SEALED (code round 2 N4; backuppoolswitch-10544.test.js): `endedBlock` with end `precheck` and
  `demoted: 2` answers `deleteSealed: false`; with end `failed` it answers true (the control). No run reaches it (a
  precheck answer carries demoted 0), so it is a stated backstop with its own arm. Mutant: `precheck` dropped from the
  fall-through test (red).
- **S10 The bucket rules.** Every stub answer built by `poolAnswer` as S9's are (review 6 N3). A complete answer with prefix 'P' over a null block bucket sets 'P'; an unchanged answer
  with a null prefix over block 'X' keeps 'X' and keeps `sealed`; a complete answer with prefix 'X' over 'X' changes
  nothing. FALL-THROUGH ARMS (review 1 W3): a `choice`, a `budget` and an `abandon` ending, each with prefix 'B' over
  a null block bucket, set 'B'; a `rotate` ending with prefix 'B' leaves bucket null (the rotation wins); and the NEXT
  run after the `budget` arm, IN THE NEXT PERIOD (review 4 W2: the `budget` ending marks its label `weekly:
  'failure'`, so a next run in the same period is refused at 4.2 and builds no pool input), passes `{ prefix: 'B' }`
  in its pool input and as its probe's `bucket`. That run has `deps.now` one week after the first's, and the probe
  stubbed through `deps.poolProbe` to admit with that run's label, as S19 does (poolfake answers the real clock's
  period, poolfake-10544.js:123, :190). Both runs' probes are so stubbed. Premise: each stub answer carried the prefix
  stated; for the next-period arm, the next run's label differs from the first's and has no reason in the state file
  before it, and forEpoch kept the block (the same epoch and member key: the block's naming key is unchanged between
  the runs), so the bucket was carried rather than re-learned. LENGTH ARMS (review 8 N1): a complete answer with a
  prefix of 1,025 characters over a null block bucket leaves the bucket null, and after the run's write and a read back
  (S9's round trip) `rotationOwed` is null; one of exactly 1,024 characters is copied and reads back as written.
  Premise: the two prefixes' lengths are 1,025 and 1,024 (asserted). Mutants: the block's bucket copied from the answer unconditionally (the null arm red); the bucket recorded
  only on complete (the three fall-through arms red); no length test (the 1,025 arm red: rotationOwed true after the
  read, the bucket null). PRECHECK (code round 1 N1): a precheck answer with `bucketPrefix: 'P'` over a null bucket sets
  'P' (4.7: precheck included). Mutant: the rule skipped on precheck (red).
- **S11 The readings at 2d.** Each reading prepared on disk: FRESH and STRAY and MOVED start a table (the file exists
  before tableKeyId is written: a wrapped startTable reads the state file and finds the OLD tableKeyId); ADOPT sets
  tableKeyId and loads; MATCH loads (the table handed to the take answers `peek` of a name the prepared file holds, and the file's bytes are unchanged before the take); MISSING, MISMATCH and rotationOwed rotate in one write (new naming key, runStarted
  null, no table file made or changed, the label `weekly: 'failure'` and the label in `rotations`, each read back from
  the state file; review 15 W4) and the weekly take runs in the same tick. SAME PERIOD AFTER A 2d ROTATION (review 15
  W4; the parent's "a second key never starts mid-period"): after each of the three rotating arms, a SECOND run in the
  same period, the same `deps.now` (so the same label), with the label's `askedAt`, if the first run's take set one,
  moved back by PACE_MS in the state file (read, edit, write, read back, as S7 does) so the run is not paced, and the
  same probe as the first run's: the macRequest log of the second run holds NO /extend and no pool-head request, S3's
  stub take logs one call without `pool`, and the state file's naming key equals the one the first run's rotation
  wrote. Premise: the first run rotated (its naming key differs from the seeded one) and its probe admitted (its
  macRequest log holds one /extend), so the second run's silence is the mark's, not a refusal of the probe. Mutant:
  `rotate` without the `weekly: 'failure'` mark (all three mark assertions red, and the second run probes and starts
  a table under the new key: red). AFTER A ROTATION (review 1 W1), with
  `sealed` seeded and askedFor matching: the weekly take has NO `lastSealed`, its `poolNamingKey` is the NEW key (the
  one in the state file, not the one read before 2d), and the final state file has no `sealed` from before the run
  (a new one only if that take stored a manifest). A `corrupt` load sets rotationOwed; an `io` load does not. A
  `mismatch` load sets it (review 5 N5): a MATCH prepared on disk, and a wrapped loadTable that rewrites the file's
  header line to another naming key id before calling the real one, which throws `mismatch` (backuppooltable.js:805);
  premise: the wrapper's log holds that code; mutant: `mismatch` handled as `io` (red: no rotationOwed). A `toolarge`
  load sets it (review 7 W1, D12): a MATCH prepared on disk, and a wrapped loadTable that throws an Error coded
  `toolarge` without calling the real one (a file past the string limit is hundreds of MiB, which no test writes);
  after the run the state file has rotationOwed true, `runStarted` null and the label `weekly: 'failure'`, and the
  weekly take ran (S3's stub take, one call without `pool`). Then the NEXT run, in the next period (`deps.now` one
  week on and the probe stubbed through `deps.poolProbe` to admit with that label, as S10's next-period arm), rotates
  at 2d: the state file's naming key differs from the one seeded, rotationOwed is null, and the table file's bytes are
  unchanged (no table made). Premise: the wrapper was called once in the first run and its log holds `toolarge`; the
  reading was MATCH (asserted directly first). Mutant: `toolarge` handled as `io` (red: no rotationOwed, and the next
  run's naming key unchanged). The `io` arm above is its control: same harness, no rotationOwed. THE CAP ARM (review
  8 W1), the `toolarge` arm's twin over a REAL file: a MATCH prepared on disk of N bytes (asserted by lstat), the real
  loadTable through the default seam, and `deps.poolTableLoadMax` set to N - 1. After the run the state file has
  rotationOwed true, `runStarted` null and the label `weekly: 'failure'`, and S3's stub take logged one call without
  `pool`. BOUNDARY: the same file with `deps.poolTableLoadMax` N loads (the take logged WITH `pool`, a `weekly`
  fall-through from S17's stub, and no rotationOwed). PRODUCTION FIGURE: with no `deps.poolTableLoadMax`, a wrapped
  loadTable (passing through) logs `opts.maxBytes === POOL_TABLE_LOAD_MAX`, the module's export. ADOPT PRODUCTION ARM
(review 9 N3, W2): the same with an ADOPT reading prepared on disk (asserted directly first): the wrapped loadTable
logs `opts.maxBytes === POOL_TABLE_LOAD_MAX` on the ADOPT load; mutant: the cap passed on the MATCH branch only (this
arm red: `opts.maxBytes` undefined). Premise: the file's
  size is N, the reading was MATCH (asserted directly first), and in the capped arm `fs.promises.readFile` was NOT
  called for the table file: S11 wraps `fs.promises.readFile` itself in backuprun-poolswitch-10544.test.js to count
  calls for the table path and pass through (the same technique as S20's counter, which lives in another file; there is
  no shared helper; review 10 N6), so the cap, not a read, refused it. Mutants: the cap not passed
  at 2d (the capped arm red: the file loads, the take has `pool`, no rotationOwed); the seam ignored in favour of the
  constant (the capped arm red the same way); the cap passed only when the seam is set (the production arm red:
  `opts.maxBytes` undefined). BAD-CAP ARMS (review 10 W3; 4.4, "The cap fails closed"): the same MATCH file, with
  `deps.poolTableLoadMax` set in turn to `'268435456'`, `268435456.5` (`256 * 2 ** 20 + 0.5`; `256.5 * 2 ** 20` is the
  whole number 268959744, review 11 W1, so the arm writes the literal, and `Number.isSafeInteger(268435456.5)` is
  false, run in node 26.8.1), `0` and `Infinity`: in each, the wrapped
  loadTable was NOT called and the readFile counter is 0, the state file (read back) has the label `weekly: 'failure'`,
  `runStarted` null and rotationOwed null, and S3's stub take logged one call without `pool`. Premise: the same file
  with the seam at N loads (the boundary arm above is its control). Mutant: the resolved cap passed to loadTable
  unchecked (every bad-cap arm red: loadTable reads it as Infinity, the file loads and the take has `pool`). And in
  backuppoolswitch-10544.test.js, `Number.isSafeInteger(POOL_TABLE_LOAD_MAX) && POOL_TABLE_LOAD_MAX > 0`; mutants: the
  constant written as `'268435456'`, and as `268435456.5` (each red; review 11 W1). ROUND TRIP (review 8 N2): every S11 arm's final state is read back through the real readStateAsync, and
  `rotationOwed` is asserted on the read-back block as the arm expects (true only in the corrupt, mismatch, toolarge
  and cap arms; null in every rotating arm and every other), so no arm can pass on fields it set while the write owed
  a rotation it did not. THE
  28-DAY BREAKER AT 2d (review 3 W1): `rotationOwed` set, with `rotations` seeded with a label 7 periods before the
  run's: the rotation's one write sets `poolOffUntil` to the run's now + 28 days; seeded 8 periods before, it leaves
  `poolOffUntil` as seeded (null). The same pair over a MISSING reading. The stubs and wrappers go through
  `deps.poolTable`. Premise: `reading()` over the prepared files answers the reading named (asserted directly first);
  for the breaker arms, the seeded label's periodEndMs difference from the run's label is 7 x WEEK_MS and 8 x WEEK_MS
  (asserted), and the arm rotated (the naming key in the state file changed). Mutants: rotationOwed ignored (red); a
  table started before the rotation (MISSING arm: a file appears, red); today's take run on the `p` and block read
  before 2d (the after-rotation arm red on all three assertions); MATCH calling startTable in place of loadTable, or no call (the MATCH arm red: the prepared name is not in the take's table, or no table is passed); 2d's rotation writing its own field list in place of
  `rotate` (no breaker; both 7-period arms red, the 8-period arms stay green). Code round 1: the MISSING, MISMATCH and
  rotationOwed arms seed `bucket: 'X'` (premise: read back) and assert the bucket null after the rotation (W1). ADOPT
  with an io load: the failure write keeps the tableKeyId written before the load, with runStarted null and the label
  failed (N3; mutant: fail() built from the block as read, red).
  A PERIOD ALREADY ROTATED (code round 2 N4; backuppoolswitch-10544.test.js): `rotate` over `rotations: [L]` in
  L lists L once and sets no `poolOffUntil`; over `rotations: ['2026-W39']` it trips the breaker (the control). No run
  reaches it (a second rotation in a period is stopped by the period's failure mark), so it is a backstop with its own
  arm. Mutant: the `.filter((r) => r !== period)` removed (red: L twice, and the breaker trips on the period itself).
- **S12 Throws never cost the backup.** Each arm throws in BACKUPRUN'S OWN code (review 1 W8). A gate closure that
  throws is caught inside takeSnapshot (raceHook, ending `gate`) and never reaches d's catch, and a null marks field
  reads as no records, so neither is an arm here: the first is S9's `gate` row. The arms:
  - `deps.poolConsumeLeftover` throwing (a leftover mark seeded; review 2 N6);
  - `deps.poolProbe` throwing, outside askSigned (review 2 W6). A SECOND arm, macRequest throwing synchronously on
    /extend, is kept only to assert that it is a transient: askSigned's own catch (backupupload.js:1047) turns it into
    a refusal with no status, so the run is weekly with no mark. It is not a catch arm, and no mutant is aimed at it;
  - `deps.poolTable.readHeader` rejecting with a TypeError;
  - `deps.poolTable.startTable` throwing (a FRESH reading);
  - `deps.poolTable.loadTable` throwing a TypeError (a MATCH prepared on disk; review 7 N2: the load has its own
    catch, 4.4, so it has its own arm and mutant). The run mark is cleared with `weekly: 'failure'` and, the error
    uncoded, no rotationOwed (4.4);
  - `deps.poolGateFor` throwing.

  In every arm the weekly take runs and succeeds: S3's stub take (review 4 W3), weekly ok for a take without `pool`.
  No arm reaches a pool take. Premise per arm, beside the one below: the stub take's log holds one call, without
  `pool`, which it answered. Where the run mark was written first (every arm but the first two),
  it is cleared with `weekly: 'failure'` in one write. Where it was not, nothing pool-side was written. In the
  consumeLeftover arm (review 3 W2): the macRequest log has NO /extend and no pool-head request, and the state file
  after the run still holds the seeded leftover `runStarted` (its period and `started` as seeded) with no reason
  added for its period. Premise per arm: the throw happened (a counter in that stub). Mutants, one per catch: the
  catch around `consumeLeftover`, around the probe, around 2d's reading, around the table start, around the load, and
  around gate building each removed in turn. Each turns its own arm red (the run answers no backup), and only its own. One more,
  for 4.2: after consumeLeftover's catch the run goes on to the probe (the consumeLeftover arm red: a probe is logged,
  and 2d's run mark replaces the leftover on disk).
- **S13 A block left out.** writeStateAsync wrapped to answer `{ poolLeftOut: true }` for the first write (passing
  through to the real write), S3's stub take recording every input. Two arms:
  - SEAM ON (`deps.poolRun: true`): no probe, and the weekly take gets NO poolNamingKey.
  - SWITCH ON, GATE CLOSED (review 6 W2): `deps.pool: true` and no `deps.poolRun`, the path a real Mac with the
    environment variable reaches today: the weekly take gets NO poolNamingKey. A CONTROL on the same harness with the
    wrapper passing the real answer through (no left-out) shows the take DOES get a poolNamingKey, so the assertion can
    see the key.
  - GRANTED WEEK (the gate-closed harness): the stub take answers the first take `newPeriod` with a `grantedPeriod`
    the next week (so the loop continues, backuprun.js:313-315), and the wrapper answers the second pass's write as
    the real one does (no left-out): the second take gets no poolNamingKey either (the run-level flag). Premise: the
    stub's log holds two takes, the second with `ctx.period` the granted week.
  Premise: the wrapper answered left out (its log), and the stub take's log holds the inputs. Mutants: poolLeftOut
  ignored (both arms red: a probe in the seam arm, a poolNamingKey in both); the drop gated on `poolRunOn(deps)` in
  place of `poolOn(deps)` (the gate-closed arm red: a poolNamingKey is passed); the drop kept per pass only, with no
  run-level flag (the granted-week arm red). A POOL WRITE LEFT OUT (d1-7, code round 1 W3): `wrapWrites`' picker sees
  the state, and two arms with the seam on answer `poolLeftOut` on one write only: the run-mark write (writeKeep), and
  the fall-through's ending write (writeClear; premise: the pool take ran with the key, and the picked write cleared
  the run mark with the label failed). The fallback answers a newPeriod with a grantedPeriod, so each arm has two
  takes after it; premise: exactly one write left out. Neither take gets a poolNamingKey. Mutants: writeKeep ignoring
  poolLeftOut (red); writeClear ignoring it (red).
- **S14 The gate arithmetic** (backuppoolswitch-10544.test.js). An all-proved tree whose known cost is 70 percent of
  the byte remaining is admitted; the same tree unpredicted is not (parent :481-482). Boundary arms, each at the exact
  figure where one more object or byte refuses: 8 manifest bounds in both worstCase and weeklyCost; the replay x 2;
  extendNames counted once (plus its replay); a skipped row costs 0; an unpredicted row costs UPPER. NOT ALL PROVED
  (review 15 W2; the parent's "a Mac off six weeks is gated at the full bound", poolup :545, and 2e's "lapsed
  locks ... costs exactly what it costs today", :282-283): a PREDICTED row with `allProved` false adds exactly 2 x
  UPPER(f) to worstCase at the gate and its KNOWN to weeklyCost, against the same row with `allProved` true, which
  adds nothing to worstCase's per-file term. Premise: the row's KNOWN is strictly below UPPER in both units (so KNOWN
  and UPPER cannot be confused). Mutant: `worstUpper` set at the gate only for an unpredicted row (red: worstCase
  short by 2 x UPPER). Re-gate: a demoted
  allProved row raises worstCase by 2 x UPPER. RE-PRICE ARMS (review 1 B1), each over one predicted row whose KNOWN is
  below its UPPER:
  - a `names` demotion with allProved FALSE: weeklyCost rises by exactly UPPER minus KNOWN in both units, plus 8 x the
    rise in M_weekly. worstCase rises only by the listed-name and M_pool terms, never by 2 x UPPER.
  - a `names` demotion with allProved TRUE: both rises.
  - a `pass` demotion: weeklyCost unchanged, worstCase up by 2 x UPPER.
  - the same path as `pass` and then `names`: worstCase's 2 x UPPER counted once, and weeklyCost still raised.
  - the same `names` path twice: the second call changes nothing.
  - a demoted path not in the gate's view: `{ go: false }`.
  - END TO END through the real roomLeft: a tree whose fallback fits `remaining` at the gate's KNOWN figure but not at
    its re-priced one ends `budget` at that re-gate. The arm asserts the `budget` ending only, never that the fallback
    then fits (it need not, 4.6 "What the re-price buys"; review 2 W3).
  - THE FALLBACK'S MANIFEST BOUND (review 2 B1): a tree of predicted rows with chunks, where M_weekly (MAX_KEY_LEN)
    exceeds M_pool (`view.keyLen`) in bytes. weeklyCost equals sum of KNOWN + 8 x M_weekly EXACTLY, and worstCase's
    manifest term is 8 x M_pool exactly. A boundary arm at the figure: `remaining` bytes at worstCase + weeklyCost
    admits, one byte less refuses. Its OBJECTS TWIN (review 16 N2, the exact fit S7's ALL UNKNOWN arm depends on):
    `remaining` at worstCase + weeklyCost in both units admits, and the same with one object less (bytes still
    exact) refuses. Mutants (review 17 N5: the closure writes no comparison of its own, so there is no `<=` to flip):
    the closure's roomLeft call replaced by a hand-written comparison that is strict in bytes (bytes arm red); the
    same, strict in objects only (objects twin red, bytes arm green). After a `names` demotion, the weeklyCost rise's manifest part is 8 x the rise of
    M_weekly, not of M_pool.

  Premise: each arm's inputs compute the stated figure (asserted before the go), and the not-all-proved arm's row has
  KNOWN strictly below UPPER in both units (else the rise is 0 and cannot be seen), and the B1 arm's M_weekly is
  strictly above its M_pool in bytes (else the mutant below cannot show). Mutants: weeklyCost priced with M_pool (the
  B1 arm and its boundary arm red); 4 bounds in place of 8
  (both boundary arms red); no replay double (red); extendNames counted twice (red); weeklyCost unchanged at a re-gate
  (the allProved-false arm and the end-to-end arm red); M_pool or M_weekly not re-derived after a names demotion (the rise arms red by
  the M term); the pass-then-names dedupe dropped (that arm red). Code round 1: a demotion of another kind answers
  `{ go: false }`, with pass and names on the same rig as the control (N5; mutant: the kind ignored, red); a `names`
  demotion of a row whose sealedBytes exceed its UPPER moves weeklyCost by the manifest bound's rise only, never down
  (N2, the `max(0, UPPER - KNOWN)` floor; mutant: the weekly part set to UPPER, red).
- **S15 A go-false gate is choice.** The real takeSnapshot (S7's wrapper) and the REAL gate from `gateFor`, driven to
  go false by a probe `remaining` too small for the tree (poolfake's `extendRemaining` option, poolfake-10544.js:191), with `deps.poolGateFor`
  wrapping the real factory only to count calls (review 1 W6). THE FALLBACK IS A STUB (review 2 W7): poolfake's grant
  route builds its answer from `body.pool` (poolfake-10544.js:130-136), and a weekly grant body is `{ chunks, nonce }`
  (grantBody, backupupload.js:183-185), so the real weekly take cannot be ok on poolfake. S7's wrapper therefore calls
  the real takeSnapshot only for a take whose input carries `pool`, and answers a take without it with a stub weekly
  ok (as S8 does). What is under test, backuprun's weekly-by-choice write, reads only that answer; the real weekly
  take is today's, covered by backuprun.test.js. The label is `weekly: 'choice'`, and the fallback's ok write sets
  `weeklyByChoice: true`. FAILURE ARM (review 5 N6): a period seeded `weekly: 'failure'`, whose only take (4.2
  refuses the pool run) the wrapper answers with a stub weekly ok: `weeklyByChoice` is not set. UNCHANGED ARM (review
  1 W10): a period seeded `weekly: 'choice'` with a weekly `sealed`, askedFor matching and `askedAt` set with it
  (paceOf, backupstate.js:234-236, refuses an askedFor without an askedAt), PACE_MS or more before the run's now, so
  the run is not paced (review 5 N6). 4.2 refuses the pool run, so the only
  take has no `pool`, and the wrapper answers it with a stub weekly `{ ok: true, unchanged: true, sealedHash: <the
  seeded sealed>, ... }` (review 3 W4: the real weekly take decides unchanged only after every chunk not in its index
  is uploaded, backupsnapshot.js:1758-1762, and with no seeded index it would ask poolfake's grant route, which reads
  `body.pool`, poolfake-10544.js:130, and fails; what is under test is backuprun's write over that answer).
  `weeklyByChoice: true` is set, and a seeded `accessFaultSince` stays as it was. Premise: the gate closure was
  called once (the counter), and the pool take's answer was the real snapshot's `choice` ending (its `pool.end`,
  logged by the wrapper); in the unchanged arm, the one take had no `pool`, the stub answered it, zero grant requests
  and no probe were logged. Mutants: choice written as failure (red); weeklyByChoice set only
  from a stored manifest (the unchanged arm red); a weekly unchanged ending clearing accessFaultSince (the unchanged
  arm red); weeklyByChoice set on any ok weekly answer (the failure arm red). Premise for the failure arm: the one
  take had no `pool` and the stub answered it ok.
  GATE CLOSED (code round 2 N1): a choice period, `poolRun` undefined, a weekly ok: `weeklyByChoice` stays null
  (the unchanged arm is the control that the same run with the seam on sets it). Mutant: `poolRunOn(deps) &&`
  removed from the mark's guard (red).
- **S16 The caller's answer.** After S7's run 1, the answer has no `pool`. personalbackup's noteRun is not exported
  (personalbackup.js:884), so it is driven through `runJob` with `opts.runBackup` answering S7's run-1 answer
  (personalbackup.js:548-549; review 1 N7). It writes the same note fields (lastOk set, skippedFiles, no stopped) as
  with a weekly ok of the same tree. Premise: run 1 reached complete (S7's premise), and the weekly comparison's note
  has `skippedFiles` (asserted, so a note without it can be told apart). Mutants: `pool` left out of stripState's drop
  list (red: the answer has a pool); and for the note comparison (review 7 N4), `'complete'` taken out of poolAnswer's
  exemption (backupsnapshot.js:246), so a complete answer's `skippedList` and `skipped`, which are not in
  POOL_TOP_KEYS (:156), move under `pool` and noteRun writes no `skippedFiles` (red: the notes differ). That mutant is
  in c3's code, not d1's: it shows the comparison can fail, and stripState's mutant alone cannot (noteRun writes only
  the fields runFlags picks, so a pool field left on the answer leaves the note as it was).
- **S17 Deadlines.** The real loadTable over a real MATCH table, reached through `deps.poolTable`, with
  `fs.promises.readFile` stubbed for the table file to answer a promise the test holds (review 1 W7). within()
  (backuppooltable.js:159-169) arms its real timer for `deadline - clock()` when it is called, so advancing a fake
  clock inside the read fires nothing, and a stubbed loadTable would ignore deadlines altogether. The test therefore:
  1. moves the fake clock past t2d + 5 minutes;
  2. resolves the held read with the real file's bytes;
  3. expects loadTable's own re-check (`if (clock() > deadline)`, :791) to throw `deadline`.

  Then: weekly, the label `failure`, no rotationOwed, the backup completes, and the table file's bytes are unchanged
  after the run (the parent's "discards nothing", poolup :506; review 14 N5), as S11's MATCH arm asserts, against the
  bytes read before the run (premise: that read returned the prepared MATCH file, non-empty). Mutant: a deadline
  throw from the load answered by starting a fresh table, as STRAY is (red: the file is replaced, its bytes change).
  THE TAKE (review 4 W3): S3's stub take,
  recording every input, weekly ok for a take without `pool`, and a `weekly` fall-through (S8's shape) for a take with
  it; the check asserts ONE take, without `pool`. The fake clock STARTS at the real
  `Date.now()` of the test's start (so the probe's period, from poolfake's real clock, equals the label) and only
  step 1 moves it. Premise: the stubbed read was called for the table file (its counter), the clock was past the
  deadline when it resolved, and the stub take's log holds one call, without `pool`, which it answered. Mutants, each
  red at once with no timeout to wait on, since the load then succeeds, the run goes on as a pool run, and the stub
  take's log holds a take WITH `pool` and a second, weekly one:
  - the load given no deadlineMs;
  - the load given no `now` (review 3 W5): loadTable's re-check then reads Date.now, still within seconds of the
    fake t2d, so below t2d + 5 minutes.
- **S18 Reachability and the existing checks.** engine.reachable.test.js (at the repo root, not under engine/; review 16) passes with the readHeader, startTable and
  loadTable excuses removed; sealCapFor's stays. C24, the slice (i) tests, C33 (backuprun.test.js:726-778, review 5 N2: real pool
  answers through backuprun with `pool: true` and no seam, asserting their shape and take count; without
  `deps.poolRun` backuprun treats them as weekly, and it is the test 4.9's bookkeeping change is most likely to
  touch; review 4 N7) and every #12032 test in backuprun.test.js pass unchanged. Premise: grep shows engine/backuprun.js contains each of the three names. NO MUTANT, and no claim
  that this check proves the calls (review 3 W3): findOrphans counts an export as reached when any other caller
  file's raw text holds the word (engine.reachable.test.js:709; only bin/ files are reduced to code, :727-733), and
  there is no caller map to print. After d1, backuprun names all three in the seam's default object and in its deps comment
  (backuprun.js:43-44), so removing a CALL leaves the check green. The calls are proven elsewhere: loadTable by S11's
  MATCH arm and S17 (their mutant: the call removed, or replaced by startTable), startTable by S11's FRESH, STRAY and
  MOVED arms, readHeader by S11's MISSING and MISMATCH arms.
- **S19 The fallback's period after a boundary** (review 1 W4). `deps.now` starts one minute before a Monday 00:00 UTC
  and is moved SKEW_MS + 1 minute past the boundary inside the pool stub. The probe is STUBBED (`deps.poolProbe`)
  to admit with the label's period, as S3's arms stub it (review 2 N10): poolfake's /extend answers the period of the
  real `Date.now()` (poolfake-10544.js:123, :190), which 4.3's check would refuse under a fake clock. THE POOL STUB'S
  ANSWERS ARE IN THE REAL SHAPE (review 4 W1): built by the exported `poolAnswer` (backupsnapshot.js:1912) from a raw
  `{ ok: false, newPeriod: true, grantedPeriod?, because, pool: { end: 'newPeriod', fallThrough: true, reason:
  'failure' } }` and the snapshot's pool state shape (:962) with `past: true`, so `newPeriod` and `grantedPeriod` sit
  only under `pool`, as C33 asserts (backuprun.test.js:763-764); never a hand-built top-level field. The arms:
  - the pool stub answers `newPeriod` with no `grantedPeriod` (the walk-end crossing's shape). The fallback take's
    `ctx.period` is `periodOf(now())`, the new week; the pool ending's failure mark is under the OLD label; the
    fallback's requests are counted in the new week's slot. NAMING KEY ON DISK (review 2 W4): the fallback stub reads
    the state file before it answers, and finds the new week's slot with its naming key, equal to the `namingKey`
    in the fallback take's input.
  - GRANTED (review 4 W1): `grantedPeriod` set to the new week with NO clock move (the Mac's clock one minute before
    the boundary, the coordinator's ahead within SKEW_MS): the fallback's `ctx.period` is the granted week, not
    `periodOf(now())`. The clock stays put so that the two rules answer differently: with the clock moved, a rule
    that missed `grantedPeriod` would land on the same week and the arm could not see it.
  - CHARGED (review 5 W3; poolseal D5, :825-830): the :1714-1716 shape, built by `poolAnswer` from a raw answer with
    top-level `chargedPeriod` the NEXT week, `manifestAsks: 2` and `askedAt` the run's now, and `pool: { end:
    'newPeriod', fallThrough: true, reason: 'failure', newPeriod: true, grantSpent: true }`; no `grantedPeriod` and
    no clock move, so the fallback runs in the pool run's label. The run's label slot is seeded with `manifestAsks:
    0`. The fallback stub reads the state file before it answers: the charged week's slot holds `manifestAsks: 2`,
    and the run's label slot holds 0.
  - CONTROL: a `weekly` ending with no clock move. The fallback runs in the pool run's label.

  Premise: in the first arm, `periodOf(now())` at the fall-through differs from the label (asserted in the stub); in
  the granted arm, it EQUALS the label and differs from `answer.pool.grantedPeriod`; in both, the stub's answer has
  `pool.grantedPeriod` as stated and no top-level `newPeriod` or `grantedPeriod` (asserted on the built answer). In
  the charged arm: the built answer has TOP-LEVEL `chargedPeriod` (the next week, unlike the label) and `manifestAsks:
  2` (asserted on the built answer: both are in POOL_TOP_KEYS, backupsnapshot.js:156), and `periodOf(now())` at the
  fall-through equals the label (asserted in the stub), so the two slots are different slots.
  Mutants: the fallback kept in the pool run's label. The first arm goes red (its `ctx.period` is the old week, which
  the real snapshot would refuse at backupsnapshot.js:1079 with no `grantedPeriod`). `grantedPeriod` read from the
  TOP level of the answer (as backuprun.js:313 reads a weekly one): the granted arm goes red (undefined, so
  `periodOf(now())`, the old week). The new label's state write removed: the naming-key assertion goes red (the file
  has no slot for the new week). The pool fall-through's ending write made with its own `withRun` over the unmoved
  `p`, bypassing the shared function's chargedPeriod move: the charged arm goes red (the 2 are in the run's slot).
  The move run AFTER the fall-through write: the charged arm goes red too (the file the stub reads has the 2 in the
  run's slot, whatever memory holds afterwards).
  THE NEW WEEK'S PRE-TAKE WRITE FAILS (code round 2 W2; 4.9): the first arm's setup, with the first write naming
  the new week rejected (premise: it is after the ending's write, which holds the OLD label's failure): the answer
  is "could not keep the backup state", one take, and no write after the rejected one. Mutant: that catch not setting
  `unwritable` (red: the final write runs).
- **S20 loadTable's byte cap** (backuppooltable-10544.test.js; review 8 W1). A real table file of N bytes (asserted by
  lstat), `fs.promises.readFile` wrapped to count calls for that path and pass through:
  - `maxBytes: N - 1`: rejects coded `toolarge`, and the readFile counter is 0 (the cap is judged before the read).
  - `maxBytes: N`: loads, with the names the file holds (the boundary).
  - `maxBytes` absent, `null`, `0`, `-1`, `NaN` and `'5'`: each loads, as with no option (absent or anything but a
    positive safe integer is Infinity), so today's callers are unchanged.
  - THE BACKSTOP (review 9 N2): `fs.promises.lstat` wrapped for that path to answer the real stat with `size` N - 2
    (a BigInt, as `{ bigint: true }` answers), and `maxBytes: N - 1`: the lstat check passes, the read returns N
    bytes, and the load rejects coded `toolarge` from the `buf.length` check (the readFile counter is 1). Premise: the
    wrapped lstat was called for the path and the unwrapped arm at the same cap refused before the read (counter 0).
    THE WRAPPER KEEPS THE STAT'S PROTOTYPE (review 16 N5): `Object.assign({}, st, { size })` drops `isFile()`, a
    prototype method, and loadTable would then throw `corrupt` at backuppooltable.js:782 before the cap is read. The
    wrapper answers `Object.assign(Object.create(Object.getPrototypeOf(st)), st, { size: BigInt(N - 2) })`, and the
    premise adds that the wrapped answer's `isFile()` is true. Mutant: the `buf.length` check removed (this arm red:
    the load succeeds).
  Premise: the file is N bytes and the no-option load succeeds on the same file (the control, so a refusal means the
  cap). Mutants: the cap checked after the read (the N - 1 arm red: readFile counter 1); `toolarge` left out of the
  catch's re-throw list at :786 (the N - 1 arm red: the code reads `io`); `>=` in place of `>` (the N arm red); a
  non-number read as 0 (the `'5'` and `null` arms red). (Review 16 N5: this list used to name "the backstop removed"
  again; it is the backstop arm's own `buf.length` mutant, listed once, there.)
- **S21 The pool run's table, answer and gate pair released before the fallback** (backuprun-poolswitch-10544.test.js; review 8
  W2; 4.9). In a child process with `--expose-gc`, as backupsnapshot-poolmode2-10544.test.js runs its memory arm
  (:572), so the forced gc reads one process and no other test's objects. A MATCH prepared on disk; a `deps.poolTable`
  wrapper passing through to the real loadTable that keeps only a `WeakRef` to the table it answers; S3's stub take,
  which answers the POOL take a `weekly` fall-through whose top-level `statEntries` is an array of 10,000 entries
  (built by `poolAnswer`, so it sits where the real snapshot puts it), keeps only a `WeakRef` to that array and logs
  only a flag per call, never the input. THE GATE PAIR (review 13 W2): `deps.poolGateFor` is a wrapper passing
  through to the real `gateFor` that keeps only a `WeakRef` to each of the two closures it answers, and the stub pool
  take, before it answers, calls `deps.poolGate(view)` once with a frozen view in the shape backupsnapshot.js:1264
  builds (10,000 files, each row backuppoolpredict.js:28's UNPREDICTED, so the real gate builds its per-file map), and
  keeps only a `WeakRef` to the deps object it was handed. The WeakRef is on the CLOSURES, not on the view's `files`
  array (the reviewer's example): the closure may keep the file objects, or only figures derived from them, and
  either way what it keeps is reachable only through the closure, so a released closure is a released map whatever
  the implementation stores. Inside the FALLBACK's take, before it answers: two gc calls with a turn
  (setImmediate) between and after each (a WeakRef is held to the end of the job that made it), then every WeakRef's
  `deref()` (the table, `statEntries`, `poolGate`, `poolRegate`, the pool take's deps) must be undefined. CONTROL
  ARMS, same harness: the wrapper also keeps a strong reference to the table, and `deref()` answers the table; and,
  separately, the `poolGateFor` wrapper keeps a strong reference to `poolRegate`, and its `deref()` answers it; so
  the probe can see a held table and a held closure. Premise: the pool take received the wrapped table (its flag)
  and its `deps.poolGate` answered `{ go: ... }` (the gate ran over the view, its flag), the fallback ran (two calls
  logged, the second without `pool`), and each control arm's object was observed held. Mutants (as built, section 28
  d1-2): the table held on `ref` (red: the table's WeakRef still derefs); the pool answer returned whole beside its
  fields (red: the `statEntries` WeakRef still derefs); the gate pair held on `ref` (red: both closures' WeakRefs
  still deref); the pool take's deps object held on `ref` (red: its WeakRef and both closures' still deref). What
  this cannot see: a
  reference held only by V8's own optimisation of a suspended frame would read as held, so a red here is checked by
  hand before it is called a leak (section 18, weakest premise).

Before the review loop, per Baron's rule: `yarn test:pre-pr`, then the loop.

## 8. Not in this slice

- d2: weekly runs' stat cache writes with the switch on, the table compaction after each weekly record (a
  fall-through's weekly take included; it bounds the journal in normal use, D12), the weekly table step skipped while
  `rotationOwed` is set (review 8 W1), the weekly load capped at `POOL_TABLE_LOAD_MAX` and skipped on `toolarge`
  (review 9 W2), the weekly table step never creating a table file and skipping a missing one (D2R5, review 10
  W4), the WEEKLY-TABLE mark and its label rule (D2R7), the skew skip for a run that probed (D2R8; review 13 N4),
  entry pruning by the listing
  (`keepPaths`), the seal cap HEAD pass and its rotationOwed (parent :194-197), sealCapFor's excuse, and counting
  replayed manifest deliveries into manifestAsks for both takes (the manifest COUNTER's undercount, section 2, W2 in
  section 12).
- Reserving the weekly fallback's replayed CHUNK grants (D5): a stated residual, not assigned; it is today's
  exposure for every weekly run.
- d4 (review 17 N1): the pool run's manifest lock on a Sunday (section 2, the parent's "a Sunday test pins it") and a
  pool run on a Sunday (the parent's :541-547). No test found pins either; d4 adds a Sunday arm to its measured run, or
  files a card for it when it lands.
- d3: the fill pass, its second probe and budget, `allowance` in parseExtend, storedMatches' excuse.
- d4: the memory gate measured and met, and the one-line change that opens it.
- Compaction every 5 minutes during a POOL RUN (parent :126-127): DROPPED from d, not deferred (no slice of d owns
  it; review 6 W3). A pool run compacts only at its successful end (D4), and d1's PR edits the parent's sentence to
  say so (section 2's table). The fill's compaction times go with the fill, to d3.
- The discounted pre-check (the pool removing cost from today's pre-check, parent :279-283): DROPPED from d, not
  deferred (no slice of d owns it). c2c's undiscounted pre-check stands (poolmode D2 departure), and d1's PR edits
  parent 2e's sentence to say so (section 2's table).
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
  d2 or d3 may need the probe on weekly runs; they add it then. DEPARTURE, recorded (review 2 N11): the parent keys
  marks by the probe's period, "or for a run that could not probe, from its manifest key; never the Mac's clock"
  (poolup :61-62). The weekly-by-choice mark (4.7) is written by a weekly run that does not probe, under `label`.
  Harmless: that mark is set only on an ok weekly answer, whose manifest was stored in `ctx.period`, which is `label`
  (a manifest under another key ends `newPeriod` with `chargedPeriod`, not ok). That `label` is the completing pass's, so on a
  granted-week second pass it is the relay's `grantedPeriod`, and on a first pass it equals the manifest key's period
  (backupsnapshot.js:1809): the departure is in the words, not the value. d2's WEEKLY-TABLE mark is keyed by the same
  `label` and is not a second departure (D2R7, review 12 W1); the skew skip a weekly run cannot apply is (D2R7).
- **D3. A pool run only in the first pass; the fallback's period is `grantedPeriod`, else the clock's at the
  fall-through** (revised in review 1, W4). The call: when a pool answer has `answer.pool.end === 'newPeriod'` and a
  string `answer.pool.grantedPeriod` (read under `pool`, never at the top level, review 4 W1; read through 4.7's
  guarded `ap`, review 14 W1), the fallback runs in
  that period; otherwise, for every fall-through, in `periodOf(now())` read at the fall-through. That
  is the same rule today's run applies at its start (backuprun.js:206). Rejected, the round-0 call (the fallback
  always in the pool run's label, relying on today's granted-week retry at backuprun.js:313-316): three pool
  `newPeriod` sources carry no `grantedPeriod` (backupsnapshot.js:1632, :1709, :1714-1716). A fallback in the old label
  more than SKEW_MS past the boundary is then refused at :1079 with none either, so no retry runs and that tick has no
  backup. Weakest premise: that the Mac's clock and the coordinator's agree within SKEW_MS at the fall-through. When
  they do not, the fallback's grant is refused with a `grantedPeriod` (:1372), and today's second pass runs in it, as
  for any weekly run.
- **D4. Compaction only at a successful end, and a failed compaction does not stop the state write.** Rejected: a
  5-minute timer during the walk (a compaction queued on the table's path makes peek and statOf throw `busy`,
  backuppooltable.js:48-51, under the walk's own reads); rejected failing the run on a failed compaction (the manifest
  is complete on the relay; a fallback would store a redundant backup, the reason poolseal :616-618 gives). Weakest
  premise: that losing the in-memory stat entries and manifest names after a complete run costs only cost: the next
  run predicts nothing (upper bounds), and may go weekly by choice, never a wrong backup. The 5-minute timer is
  DROPPED for the pool run, not left to a later slice (review 6 W3): d1's PR edits parent :126-127 from "in a pool run
  or a fill every 5 minutes and at the end" to "in a pool run, at its successful end only (poolswitch D4); in a fill
  every 5 minutes and at the end (d3 decides)". What would change my mind: a measurement showing the journal of one
  pool run grows past what a load at the next 2d reads inside its 5-minute deadline. The journal BETWEEN successful
  pool runs (fall-throughs never compact) is bounded by d2's weekly compaction and, past the byte cap, by D12
  (4.8, "What bounds the journal"; review 7 W1).
- **D5. The weekly fallback's cost reserves 8 manifest bounds, each at MAX_KEY_LEN, and its chunk grants once.**
  Rejected: 4 (parent :295-296): the relay charges a replayed manifest ask twice for the fallback too (poolseal
  :895-897). Rejected: the pool key length for the fallback's bound (review 2 B1, 4.6). NOT reserved, and stated
  (review 2 W1): the fallback's replayed CHUNK grants. They go through the same askSigned (askGrant,
  backupupload.js:1070-1071; the replay retry, :1041-1069), and the relay charges a grant per delivery in objects and
  bytes (poolseal :306-310), so a replayed weekly grant can cost twice its KNOWN or UPPER figure. Doubling the per-file
  part was rejected: it would refuse the parent's own check, an all-proved tree at 70 percent of the byte remaining
  (poolup :481-482; 2 x 0.7 is past the whole remaining), and it would reserve for an exposure every weekly run
  already has today, with no pool at all. So when replays land on a period near its figure, the relay's 429 can refuse
  the fallback and that period's backup waits, as it can for today's weekly run. Weakest premise: that replays are
  rare enough (one needs a lost answer) for this to stay a residual; 8 manifest bounds at MAX_KEY_LEN also shut out
  some trees whose fallback fits at 4 at the real key length, where only pool admission is lost, never a backup.
- **D6. The replay reserve doubles every request class in the worst case.** Rejected: one batch's worth (not a bound:
  every request can be replayed once, askSigned, backupupload.js:1041-1069). Weakest premise: a not-all-proved tree is
  admitted only under about a quarter of the remaining; once all-PROVED, its worst case is its extends and the
  manifest, and it fits.
- **D7. Nothing said to the person.** Rejected: the parent's "said once" for pool-off (poolup :223, :360): the backup
  runs weekly either way, and the tick says only what a person must act on (backuptick.js:36-37). Weakest premise: an
  operator cannot tell from any screen that the pool is off; the state file says so (poolOffUntil). d1's PR edits
  the parent's four "said once" texts to match (review 1 N7): :36 ("the rest of the period is weekly-mode, said
  once"), :223 (the circuit breaker), :225 (the 28-day breaker) and :360 (the access rule). Each becomes "recorded in
  the state file, not said (poolswitch D7)", and the parent's "Checks to write" loses any check that asserts a say.
- **D8. A new module for the pool run's parts.** Rejected: growing backuprun (330 lines today) by the probe, the gate and
  the block transitions, which are pure and testable alone. Weakest premise: two modules must agree on when a write
  happens. backuprun owns every STATE write and every table FILE call: readHeader, reading, startTable and loadTable
  through `deps.poolTable`, and `compact` on the table object those answer (section 4; review 2 N7). The module owns
  neither (review 1 N2).
- **D9. A `remaining` with a null count is pool-off for a day.** Rejected: reading null as "no limit" (remainingOf's
  meaning, backupupload.js:629-635): the gate needs concrete counts (poolmode D11), and a relay with #1178 always sends
  both. Weakest premise: a relay that truly has no limit would never run the pool; it would say so by a number.
  The same rule covers a MALFORMED `remaining` (review 8 N3): remainingOf answers null for one that is absent, not an
  object, or has a count that is not null or a non-negative safe integer (backupupload.js:631-635), so a relay that
  sends a bad `remaining` turns the pool off for a day, never "a parse failure: weekly this run" (4.3). Harmless
  (pool runs lost for a day, never a backup); S3's malformed arm pins it, so its "remaining absent" arm is not read
  as the only case.
- **D10. A precheck ending marks its label `weekly: 'failure'`, except a `staleIndex` one** (revised in review 10 W1;
  section 20). In d1 a precheck ending comes AFTER 2d: the probe (two relay requests), the run-mark write, the readings
  and the table load (up to the cap, peaking at 2.4 to 2.6 times it, 4.4) all run before takeSnapshot refuses. An
  unmarked period is never refused at 4.2, so without a mark the next hour pays all of it again, and precheck endings
  are persistent: a plan Mac with a kept stop answers `tooLarge, personActs, stoppedBefore` (backupsnapshot.js:1202)
  for up to STOP_KEPT_MS, 28 days (backuprun.js:199), and the tick does not back off it (backuptick.js:220-221); the
  500,000 x 3 tree ends `precheck` at the real budget every hour it stays that size (section 6 step 2). The mark makes
  that one 2d a period. It costs no backup: the rest of the period runs weekly, and the weekly run refuses the same way
  (poolmode D2), or, if the cause has cleared, backs up weekly. The mark is "failure" because the parent's reasons are
  choice (2e chose weekly) or failure (any other cause; poolup :63), and 2e never ran. THE `staleIndex` EXCEPTION:
  those four index checks (backupsnapshot.js:1094, :1103, :1126, :1130) are the one precheck whose next tick is known to
  differ, since withRun drops the index on it (backupstate.js:542), so marking it would lose the period's pool mode for
  a one-off. Every other precheck (the listing's own fails, :1145; the file count, :1147-1148; overPlan, :1189; the
  kept stop, :1202; the allowance, :1207; the manifest over, :1210) reads the tree, the plan or the kept stop, which the
  next hour reads again. Rejected: the round-0 call, no mark on any precheck (an hourly 2d, with its table load in the
  board process and two relay requests, on exactly the largest trees, for as long as the cause lasts, where today's
  weekly path spends nothing of that). Rejected: no mark with the hourly cost stated as a residual for d4 to measure
  (it measures a cost d1 can remove with one field it already writes). Rejected: marking `staleIndex` too (the period
  loses pool mode for a cause the same tick has already cleared). Rejected: marking only a precheck with `tooLarge`
  (a missing required root fails the listing every hour and carries no flag, so that case would stay hourly). Weakest
  premise: that a non-`staleIndex` precheck
  rarely clears within its period. When it does (a required root that was unmounted, a person who moved files out
  after a stop), the rest of that period runs weekly: a period's pool saving lost, never a backup. A second, older
  premise still stands: that the pre-checks are identical between the two runs (poolmode D2); the fallback is not run
  on a precheck, so a difference would not be seen. What would change my mind: a precheck cause that clears within a
  period often (a listing fail that is usually transient, say), which would join `staleIndex` in the exception.
- **D11. A load that throws `mismatch` sets `rotationOwed`** (review 5 N5, recorded as a departure in review 6 N2).
  The call: 4.4's load errors split as `corrupt` and `mismatch` (set rotationOwed, in the write that records the weekly
  mark; `toolarge` joins them in review 7, D12) against `io` and `deadline` (owe nothing). DEPARTURE: the parent's sources are "the whole list"
  (poolup :118-121), and a header that changed between the reading and the load (backuppooltable.js:805) is not on it
  word for word; the nearest, "a table load whose body fails to PARSE or validate", names the body. Rejected: treating
  `mismatch` as a read error that owes nothing. The next 2d would read the header again and, if it still names another
  key, rotate on MISMATCH anyway, so owing the rotation costs at most one rotation that reading would have made; but a
  header that changed under one run is not a laptop asleep or a busy disk, the parent's reason for owing nothing
  (:119-120). Weakest premise: that `mismatch` at load means the file really changed under the run, not a fault in
  loadTable's own comparison; in that second case every run would rotate, and the 28-day breaker would turn the pool
  off, costing pool runs, never a backup. What would change my mind: a way for loadTable to throw `mismatch` over a
  file whose header `reading` had just read as MATCH with no write between. d1's PR edits the parent's list at
  :118-121 to add "a table load that throws mismatch (the header changed between the reading and the load;
  poolswitch D11)", as D7 does for its texts.
- **D12. A load that throws `toolarge` sets `rotationOwed`, and d2's weekly compaction is what bounds the journal in
  normal use** (review 7 W1; section 17). The call: both. `toolarge` at 2d's load (backuppooltable.js:787, :798) is
  recorded with `weekly: 'failure'` and rotationOwed true in the one write that clears the run mark (4.4), so the next
  2d rotates and the table is started afresh; and d1 states that every fall-through's weekly take compacts the
  journal through d2 (section 1's d2 row, 4.8, section 8), which d4 cannot open the gate without. Rejected: (a) alone,
  because a file already past the limit never loads, so d2's compaction (which loads it first) and every 2d fail on it
  for good, and a weekly run never rotates (poolup :185-187): the pool is off on that Mac with nothing to change it.
  Rejected: (b) alone, because it lets the journal grow to hundreds of MiB before it acts, and a load of that size
  is itself a memory peak the gate never measured; a rotation is also a period's full re-send under the new key, a
  cost d2's compaction avoids. Rejected: starting a fresh table under the SAME key on `toolarge` (no rotation):
  a name is never dropped while it holds seals (poolup section 1: a seal is dropped only on an `unknown` answer), and
  the old table's seals may be objects S3 holds under that key. Rotation is the parent's one way to forget a table.
  DEPARTURE: `toolarge` is not on the parent's "whole list" (:118-121) and is nearer its "read error" (owes nothing)
  than its "fails to parse or validate"; the reason to owe is that, unlike a read error, it cannot pass on a retry.
  d1's PR adds it in the same parent edit as D11's `mismatch`: "a table load that throws toolarge (no later load can
  succeed; poolswitch D12)". Cost: one rotation, so one period re-sends every file and the rotation counts toward the
  28-day breaker. REVISED IN REVIEW 8 (W1; section 18): `toolarge` now fires at a BYTE CAP, `POOL_TABLE_LOAD_MAX`,
  checked from the file's size before loadTable reads it (4.4, "The byte cap"), not at V8's string limit. Round 7's
  weakest premise was that the journal reaches `toolarge` before the heap limit or the deadline, and it was wrong
  about the cost of losing that race: the engine runs backuprun in the BOARD process (backuptick.js:392 requires it
  in-process, with no worker), so an out-of-memory crash at a load near the string limit takes Kosmos itself down, not
  "the run"; no fallback runs in that tick, and the next tick consumes the run mark as `failure`, so every period
  would cost one board crash and one missed hour. The cap removes the race for every load that passes it, which is
  every production load of the table (review 9 W2: 2d's MATCH and ADOPT in d1, the weekly run's in d2; a weekly load
  left uncapped would reach the same crash by the other path): every such load is at most the cap, so its memory is
  bounded whatever the heap, and a file over it rotates deterministically. The persistent-`deadline` case is bounded
  by the same cap and not by a counter (4.4): one load a period of at most the cap, no pool growth while it lasts
  (weekly compactions can grow it, and the capped loads bound that; round 9 W2, review 10 N2), and d4 measures a load
  at the cap inside the deadline. Weakest premise now: that d4 can find a figure
  between its two bounds (4.4: above a compacted table with growth room, below what keeps a load at it under the gate
  and the deadline). What would change my mind: d4 measuring a compacted table at its largest admitted tree whose
  size, with a few periods' growth, needs a cap whose load alone passes the gate; then the table's load itself must
  change (a streamed parse), and that is d4's design, not a larger cap.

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
4. That what the gate reserves for the weekly fallback is enough (restated in review 2, W3, W1 and N9). The gate
   reserves the fallback at its KNOWN figure. The re-gate's re-price (section 4.6) DETECTS a rise in every file the
   walk's names test demotes, which is every kept-stat edit the walk READS, and ends the pool run `budget` before it
   spends more; it does not RESERVE the rise. So the fallback can still cost more than was reserved in five cases:
   (a) a kept-stat edit the walk read, whose rise exceeds what the pool run left unspent of its worstCase;
   (b) a kept-stat edit in a file the walk had not reached when the run ended (a `budget`, transient or other early
   end); (c) a file changed between the pool walk's read and the fallback's; (d) a file NEW between the two listings,
   in neither KNOWN nor UPPER; (e) the fallback's replayed chunk grants (D5). In each, the parent's stated residual
   holds (poolup :297-299): the relay's 429 can refuse the fallback, and that period's backup waits. d1 narrows the
   residual (a read edit now stops further pool spend, so the fallback meets only the rise, never the rise plus more
   pool spend), and does not close it.
5. That MAX_KEY_LEN bounds every objects key of the fallback's manifest (4.6, review 2 B1). It rests on the two
   refusals at backupsnapshot.js:1100 and :1362; a third way for a key into the weekly manifest that skipped both
   would break M_weekly.

## 11. Round 1 calls

Review round 1 (sonnet, blind, on f9919c9004): 1 BLOCKER, 10 WARNING, 0 CONVENTION, 7 NIT. Every finding was read
against the code at the cited lines before it was folded. All eighteen are folded; none is rejected. Where the fold
differs from the suggested fix, or rests on a premise the finding did not state, it is recorded here.
- B1 (weeklyCost not re-priced): folded in 4.6, with arms and mutants in S14. DEPARTURE from the suggested fix: the
  suggestion was to add `UPPER - KNOWN` to weeklyCost as a running delta. The fold keeps per-file flags and the
  un-sealed inner sum of M instead, for two reasons. A names demotion also moves that file's chunk count in the
  manifest bound M and in the listed-name term from the row's count to chunksMax. And sealedMax is applied to the
  WHOLE inner sum (backupsnapshot.js:807-812 shape), so M cannot be raised by adding sealed deltas. The parent's own
  residual (poolup :297-299: "a file edited with its stat kept ... can cost its fallback a little more than known; then the relay's 429 refuses the fallback") is narrowed
  by this, not removed: it still holds for a kept-stat edit the walk did not read (section 10, premise 4).
- W1 (a 2d rotation undone by today's path): folded (4.1, 4.4 step 2, 4.9, S11). The finding's stated harm, that the
  fallback then seals, needs one qualification. A WEEKLY `sealed` is unaffected by a pool key rotation (contentHash
  covers the weekly naming key id, not the pool one, backupsnapshot.js:979-982), so keeping it could not make a
  weekly fallback answer unchanged wrongly. The fold still deletes it, because the parent asks for that (poolup
  :26-27), it is the safe side (one seal), and the stale `p` also carried the old poolNamingKey (:271) and a stale
  `cur`. Those two are real whatever `sealed` holds.
- W2 (`cur` not reset): folded (4.9, S8's checkpoint arm). The arm needs `deps.planGb`, because without it no
  checkpoint closure is passed (backuprun.js:195).
- W3 (bucket only on complete): folded (4.7's bucket rule, S10). precheck is included, and harmless: the snapshot's
  prefix is null on every refusal (backupsnapshot.js:1072-1073).
- W4 (newPeriod with no grantedPeriod): folded (4.9, D3 revised, S19). The rule is applied to EVERY fall-through,
  not only to `newPeriod`, since any long pool run can end past a boundary.
- W5 (S7 cannot pass as written): folded. One departure: the suggestion was "real time plus an offset" for
  `deps.now`. The fold uses real time with `askedAt` moved back on disk, so that poolfake's `Date.now()` period and
  backuprun's label are the same clock.
- W6 (unnamed seams): folded as `deps.poolTable` and `deps.poolGateFor` (section 4), not as module-export patching:
  a deps seam is how backuprun already takes its test doubles (backuprun.js:43-44).
- W7 (S17 contradicts itself): folded as suggested (the fs-level stub, loadTable's re-check at backuppooltable.js:791).
- W8 (two S12 arms cannot fail): folded. The gate-closure throw is covered by S9's `gate` row, which is where it ends.
- W9 (three no-op S9 mutants): folded (swapped for `choice`, plus the demoted mutant, with `manifestAsks: 0` so that
  withRun's own drop cannot stand in for the rule).
- W10 (weekly-by-choice from a pool unchanged ending): folded (section 2's table, 4.7's last paragraph, S15's
  unchanged arm, with accessFaultSince left set).
- NITs: N1 (4.1's write count), N2 (who calls the table functions, section 4 and D8), N3 (S2's owner), N4 (the
  discounted pre-check dropped, section 2 and section 8), N5 (the ceiling before the prediction, section 6), N6 (the
  order, section 1) and N7 (S3's control route, S9's 7/8/9 boundary, S16 through runJob, D7's parent edits) are all
  true and folded.

## 12. Round 2 calls

Review round 2 (opus, blind, on a860ba548b): 1 BLOCKER, 9 WARNING, 0 CONVENTION, 11 NIT. Every finding was read
against the code at the cited lines before it was folded. All twenty-one are folded as true; two Ws (W1, W2) are
folded as stated residuals rather than reserves, for the reasons below.
- B1 (the fallback's manifest bound at the pool key length): folded (4.6, S14's B1 arm and mutant, D5, section 10
  premise 5). Of the two suggested bounds, MAX_KEY_LEN, not `view.keyLen - 4 + label length`. Reason: the label form
  assumes the weekly key's last segment is as long as a pool chunk name, and no Mac code checks that; the relay builds
  it. What the Mac does enforce is MAX_KEY_LEN, on every weekly objects key, reused (backupsnapshot.js:1100) or
  granted (:1362), and upperBound already charges it (:811). It costs some admission near the edge (a larger
  weeklyCost), never a backup.
- W3 (THE OVERCLAIM): the call is to STATE it, not reserve it. 4.6's last sentence is replaced by "What the re-price
  buys, and what it does not", and section 10 premise 4 is rewritten with its five cases. Reason for not reserving
  the rise at the first gate: the gate cannot know which files the walk will demote, so reserving every possible rise
  means pricing every predicted file's weekly part at UPPER. That is the upper-bound gate review 16 rejected because it
  shut most trees out (poolup :295-296), and it fails the parent's 70 percent check (poolup :481-482). S14's end-to-end
  arm asserts `budget` only.
- W1 (the fallback's replayed chunk grants): a stated residual in D5, section 2's table, section 8 and premise 4 (e).
  Not doubled, because doubling the weekly per-file part also fails the 70 percent check (2 x 0.7 of the remaining),
  and because the exposure is today's for every weekly run, pool or not.
- W2 (the manifest counter's undercount): assigned to d2 (section 1, section 2's table, section 8), and 4.9's
  sentence corrected to "RECORDS". Reason: counting replays needs takeSnapshot's ask wrapper (backupsnapshot.js:950-953)
  to count onManifestReplay, and the pool phase's own onManifestReplay (:1697) to chain to it; that changes the
  #12032 count on today's weekly path, which d1 leaves byte for byte as it is (section 3) and d2 already changes.
  Reserving `2 * MANIFEST_RESERVE` more at 2c was rejected: the recorded count does not include replays, so a reserve
  at admission cannot match what is later written. Worst case in one tick: 32 recorded + 16 delivered = 48 of 50.
- W4 (a new label's naming key never written): folded (4.9, S19's naming-key arm and mutant).
- W5 (4.1's `tableKeyId` write): folded (4.1: only a failing write ends weekly).
- W6 (S12's probe arm cannot fail): folded as the `deps.poolProbe` seam (section 4, 4.3, S12); the macRequest-throw arm
  stays as a non-catch transient arm.
- W7 (S15's fallback on poolfake): the fallback is a stub once the pool take has answered (S15). Rejected: a weekly
  grant arm in poolfake, since the check is about backuprun's weekly-by-choice write, not the weekly take, and a
  second fake grant shape is one more thing that can disagree with the relay.
- W8 (S2's owner in probe bodies): dropped from S2; the owner is pinned on the pool take's ctx (section 2, S2).
- W9 (d4's part (i) through backuprun): folded (section 6 step 2: a takeSnapshot harness with the budget raised and
  the table loaded from disk for part (i); backuprun's second run for part (ii)).
- NITs, all true and folded: N1 (the newPeriod sources: :1079 out, :1714-1716 in; 4.9, D3, section 2), N2 (section 7's
  default seam), N3 (the closure reads neither `asked` nor `remaining`; 4.6 and section 2's D18 row), N4 (gateFor takes
  only `remaining`; maxFile from the view), N5 (below 8 x WEEK_MS, at most 7 weeks; S9's arms now 7 off, 8 and 9 not:
  this reverses round 1's N7 reading, which admitted labels 8 weeks apart), N6 (`deps.poolConsumeLeftover`), N7 (D8),
  N8 (S18's premise), N9 (premise 4 (d)), N10 (S19 stubs the probe), N11 (D2's departure).

## 13. Round 3 calls

Review round 3 (sonnet, blind, on 76e9dcb243): 0 BLOCKER, 5 WARNING, 0 CONVENTION, 5 NIT. Every finding was read
against the code at the cited lines before it was folded. All ten are true and folded; none is rejected.
- W1 (the 28-day breaker for a 2d rotation): folded as one `rotate(block, { period, nowMs })` in the module, used by
  4.4 step 2 and by 4.7's rotate row, so the two rotation sites cannot drift (4.4, 4.7). The parent is explicit that a
  2d rotation counts (poolup :208-210). New S11 arms at 7 and 8 periods back, over rotationOwed and over MISSING; the
  mutant (2d writing its own field list) changes behaviour, a missing `poolOffUntil`, not a word.
- W2 (consumeLeftover's throw): folded as the finding says. 4.2 now agrees with 4.10 and parent section 2 (:234-242):
  a throw answers `{ weekly: true }`, the first write keeps the block as read, the leftover mark stays on disk, and
  there is no probe and no 2d, so no new run mark can overwrite it. S12's consumeLeftover arm asserts no /extend, no
  pool-head and the seeded `runStarted` still on disk; the new mutant (going on to the probe after the catch) turns
  exactly that arm red. The cost, stated in 4.2: a consumeLeftover that always throws costs the period its pool runs,
  never a backup.
- W3 (S18's mutant cannot go red): true. findOrphans reads engine caller files as raw text (engine.reachable.test.js:709;
  only bin/ is reduced to code, :727-733), so backuprun's seam default and deps comment keep all three names reached
  whatever the calls do. S18 keeps no mutant and claims no proof of the calls; S11 gains the call mutants (MATCH via
  startTable, or no call) with a `peek` and unchanged-bytes assertion that can see them.
- W4 (S15's unchanged arm on poolfake): folded with the stub, the finding's first option. The seeded-index option
  was rejected: it would seed an index, a bucket and locks in the shape of a real weekly state, one more hand-built
  fixture that can disagree with the real take, to test a write that reads only the answer (the reason round 2 W7 gave).
- W5 (the table calls' clock): folded (4.4: both calls take `{ deadlineMs, now }` with deps.now). S17 gains the
  "`now` not passed" mutant, and its fake clock now starts at the real time, which is what makes that mutant red: a
  fake clock far in the past would make Date.now exceed the deadline and the mutant would stay green.
- NITs, all true and folded: N1 (the five exports, 4.6), N2 (4.1's write count, the ADOPT-then-failed-load path),
  N3 (:241), N4 (S3's backup_off 404 arms and the pool-head control route, with their mutants), N5 (4.9: the pre-take
  write only when the label changed).

## 14. Round 4 calls

Review round 4 (opus, blind, on f5e29f65a6): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 8 NIT. Every finding was read
against the code at the cited lines before it was folded. All twelve are true and folded; none is rejected. Where the
fold goes past or differs from the suggested fix, it is recorded here.
- W1 (where `grantedPeriod` is read): folded in 4.9, the 4.7 newPeriod row and D3 as `answer.pool.end ===
  'newPeriod'` and a string `answer.pool.grantedPeriod`. Confirmed at poolStopFields (backupsnapshot.js:235), moveAll
  (:246) and POOL_TOP_KEYS (:156), and by C33 (backuprun.test.js:763-764). S19's stub answers are built by the
  exported poolAnswer with `past: true` (the pool state shape at :962; `charge` must be a pair, since pairCopy at
  :167 reads `x.objects`). DEPARTURE: the suggested mutant would NOT have gone red on S19's second arm as it stood.
  With the clock moved past the boundary and `grantedPeriod` the new week, a top-level read falls back to
  `periodOf(now())`, which is the same new week. So the granted arm now keeps the clock before the boundary (the
  coordinator ahead), where the two rules answer different weeks, and its premise asserts that they do.
- W2 (S10's next run): folded as suggested, in the next period with `deps.poolProbe` stubbed; both runs' probes are
  stubbed so the pair shares one harness, and the next run also asserts the probe's `bucket`.
- W3 (the take in S3, S5, S12, S17): folded with S3's stub take (weekly ok for a take without `pool`), named in each
  check with a premise from its call log. S17's stub also answers a take WITH `pool` (a `weekly` fall-through) and the
  check asserts one take without it, which is what turns S17's two mutants red once the stub is in place.
- W4 (`ref.state` after a failed pool write): folded in 4.1 as two classes rather than one rule with one exception.
  The finding names the 4.9 ending write as the one exception. The same reasoning holds for every write that CLEARS
  the run mark: 2d's rotation and 2d's failure mark after a throw or a failed load (a failed `tableKeyId` write goes
  there too). If one of those reverted on failure, `ref.state` would hold step 1's run mark, and the final write
  (backuprun.js:158) would keep it on disk: the harm W4 names, reached from the other side. So writes that do not clear
  the mark (run mark, pool-off, `tableKeyId`) adopt only on success; writes that clear it adopt either way. S6 gains
  both arms (run-mark write rejected; rotation write rejected) and one mutant for each class. Today's :218-229 order
  (ref.state set before the write) is left as it is: a failure there answers `unwritable`, and :156 returns before
  the final write.
- NITs, all true and folded: N1 (three things, 4.1), N2 (any of the six, section 4), N3 (the module's requires by
  part, section 4: backuppoolwalk, backupkeys, backupupload and backupsnapshot; backuppooltable and backuppoolextend
  dropped), N4 (the source hash changes once, section 4), N5 (S2's exact deadline and its 5-minute mutant, with a
  constant `deps.now`), N6 (S9 seeds `accessFaultSince`), N7 (C33 in S18), N8 (4.4: each step its own catch).

## 15. Round 5 calls

Review round 5 (sonnet, blind, on a40dd4f024): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 7 NIT. Every finding was read
against the code at the cited lines before it was folded. All eleven are true and folded; none is judged wrong, so
none is rejected. Where the fold goes past or differs from the suggested fix, it is recorded here.
- W1 (:309 is not a write): true, backuprun.js:309 is `withRun` into a local, and :312 only sets `ref.state`. 4.1 now
  lists the four later writes that persist and when each runs, and 4.9's bullet names :158. PAST the suggested fix:
  a throw out of snapshotStep also skips :158 (runPaired's catch, :168-169), named beside `ref.unwritable`. The
  two-class rule was re-checked against the four writes and stands: its support was never :309 itself but that
  every later write is built from `ref.state`, which holds for all four (beforeManifest :261, the checkpoint :282,
  the pre-take write :229, the final write :157-158).
- W2 (a throwing compaction unchecked): folded as two arms on S7's harness, one rejecting and one throwing
  synchronously. The synchronous arm is past the suggested fix: the real compact always answers a promise (:588,
  through `serial`), so a `.catch()` on the promise would pass the rejecting arm and let a synchronous throw from a
  wrapper or a later refactor escape; that is the second mutant, and it changes behaviour (a second take, or no ok).
- W3 (chargedPeriod on a fall-through): folded as S19's charged arm, with the clock kept before the boundary so the
  fallback's slot and the charged slot are different slots (with the clock moved, the fallback would run in the
  charged week and the mutant could land the 2 in the right slot by accident). A second mutant, the move run after
  the fall-through write, is observed from inside the fallback stub.
- W4 (S6's stub loadTable never called): true, loadTable runs only on MATCH and ADOPT. Of the two options, the
  wrapped readHeader, not a seeded MATCH: readHeader runs on every 2d reading without `rotationOwed`, so S6's other
  arms keep their fresh harness, and its mutant moves the run-mark write after the reading. The `rotationOwed` path
  has no table call before its rotation write, so its ordering is pinned only by the write count (the mark, then the
  rotation): a stated gap, harmless since that path makes no table call a crash could repeat.
- NITs, all true and folded: N1 (poolfake :190-191, :142-153), N2 (:726-778), N3 (S3's replayed-twice route count),
  N4 (S6's pool-off and `tableKeyId` rejected-write arms, one mutant each), N5 (4.4's load-error sentence; S11's
  `mismatch` arm), N6 (S15's `askedAt` seed and its named failure arm and mutant), N7 (section 3's exception for
  stripState). On N5, the plan keeps `mismatch` as a rotationOwed source, which the parent's list (poolup :118-121)
  does not name word for word: a header that no longer matches the block is read here as a body that fails to
  validate. It costs at most one rotation the next 2d's own MISMATCH reading would have made anyway.

## 16. Round 6 calls

Review round 6 (opus, blind, on eedcaa843f): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 4 NIT. Every finding was read
against the code at the cited lines before it was folded (backuprun.js:150-175 and :200-320, backupstate.js:480-489,
backupsnapshot.js:150-156, :228-256, :1038-1048 and :1684-1696, poolup :114-130 and :232-246, poolmode :1700-1719
and :1775-1793). All eight are true and folded; none is judged wrong, so none is rejected. Where the fold goes past
or differs from the suggested fix, it is recorded here.
- W1 (4.1's list of later writes): folded as six writes, the pool take's own `beforeManifest` (backupsnapshot.js:1691)
  and the granted-week second pass's write (backuprun.js:229, reached through :313-315) added, and the failed
  second-pass write added to the ways the final write does not run, in 4.1 and in 4.9's bullet. The pool take's
  reservation is stated to run only after a run-mark write that succeeded, so the first class is unaffected.
- W2 (the left-out drop under the seam only): folded as section 3's SECOND exception, under `poolOn(deps)` whatever
  the gate, with a row in section 2's table, 4.2 reworded so its condition only adds "no probe", and S13's
  gate-closed arm, its control, and the `poolRunOn` mutant. PAST the suggested fix: a run-level `ref.poolLeftOut`, so
  the granted-week pass, which re-takes the block from forEpoch (:226), also passes no key. The parent says "for the
  rest of the run" (poolup :238-242), and a per-pass drop would let the second pass hand the same bad key to the
  snapshot. S13 gains a granted-week arm and a per-pass mutant for it.
- W3 (the 5-minute compaction): DROPPED for the pool run, in section 2's table, section 8 and D4, with the parent edit.
  DEPARTURE from the suggested edit text: the parent sentence covers the FILL too ("in a pool run or a fill"), and the
  fill is d3's, so the edit keeps the fill's half ("in a fill every 5 minutes and at the end (d3 decides)") rather
  than dropping it by a slice that does not design the fill. D4 gains what would change the call (a journal that one
  load cannot read inside its deadline), since fall-throughs never compact and the journal grows between successes.
- W4 (the weekly run at 500,000): carried, not dropped. A section 2 row gives it to d4, and section 6's method gains
  step 5: measured in part (i)'s harness, at 500,000 x 1 (poolmode's scaled shape) and x 3, labelled past the real
  budget where needed. The drop option was rejected: the gate is absolute, but the pool's "about 320 MiB" extra rests
  on the scaled figure, and a fall-through runs the weekly take in the same process right after the pool run.
- NITs, all true and folded: N1 (4.10 states the per-step catches are the only ones, and why an outer one would
  mask S12's mutants), N2 (D11, with the parent edit at :118-121, and a pointer from 4.4), N3 (S9 and S10 build their
  answers with `poolAnswer`; S9 also says `demoted` and `bucketPrefix` come from the pool STATE at :253, so an arm
  seeds them there), N4 (4.1's last paragraph: a failed final write after complete or unchanged, its cost and why it
  is accepted).

## 17. Round 7 calls

Review round 7 (sonnet, blind, on 2c41bde261): 0 BLOCKER, 1 WARNING, 0 CONVENTION, 4 NIT. Every finding was read
against the code at the cited lines before it was folded (backuppooltable.js:20-30, :485-492, :640-680 and :772-824,
backuppoolextend.js:236-246, backupsnapshot.js:156 and :228-256, personalbackup.js:616-638, poolup :95-200). All five
are true and folded; none is rejected.
- W1 (D4 leaves the journal unbounded): true. A fall-through's extend pass journals one `p` line per extended name
  (backuppoolextend.js:242, through table.prove, backuppooltable.js:489), a fall-through never compacts (4.8), and
  loadTable's `toolarge` (:787, :798) owed nothing, so a file past the limit would never load again and the pool
  would stay off on that Mac for good. THE CALL: BOTH fixes (D12). (b): `toolarge` at 2d's load sets rotationOwed in
  the write that clears the run mark (4.4), so the next period's 2d rotates and the file is replaced by an empty
  table at the 2d after it. (a): d2's weekly compaction after each weekly record, a fall-through's included, is
  stated as what bounds the journal in normal use (section 1's d2 row, section 2's new row, 4.8's "What bounds the
  journal", section 8, D4). REJECTED: (a) alone (a file already over never loads, so d2's compaction and every 2d
  fail on it, and a weekly run never rotates, poolup :185-187); (b) alone (the journal would grow to hundreds of MiB
  before acting, a load peak no gate measured, and each rotation re-sends a whole period under the new key, which
  d2's compaction avoids); a fresh table under the SAME key (the old seals may be objects S3 holds, and the parent
  drops a seal only on an `unknown` answer). The cost weighed: one rotation, one period's full re-send and one count
  toward the 28-day breaker, against a pool off for good. The parent's rotation sources are "the whole list"
  (:118-121), so this is a second recorded departure, carried into d1's PR in the same parent edit as D11's
  `mismatch`. CHECK: S11's `toolarge` arm (a wrapped loadTable throwing coded `toolarge` over a MATCH; rotationOwed
  set, then the next period's run rotates), with its mutant `toolarge` handled as `io`, which changes behaviour (no
  rotationOwed, and the next run keeps its naming key); S11's `io` arm is the control. A compaction's own `toolarge`
  at a successful end stays caught and owes nothing (4.8): the file it failed to replace is the one this run loaded.
  WEAKEST PREMISE: that a growing journal reaches the string limit before the heap limit or the 5-minute deadline.
  If it does not, D12 never fires and d2's compaction is the only bound (D12). The reviewer's "about 11 weeks at
  315,000 names" is arithmetic, not measured, and this fold does not rest on it.
- N1 (S7's mutant names a catch that does not exist): true. 4.10 puts no outer try around the pool run, and
  compaction is after the take, so with the catch removed the throw leaves snapshotStep. The first alternative is
  deleted.
- N2 (S12 has no arm for the load's catch): true. S12 gains a `deps.poolTable.loadTable` arm (a TypeError over a
  MATCH, which 4.4 now names as handled as `io`) and the load's catch in its per-catch mutant list.
- N3 (the compaction peak unread by d4): true. Section 6 step 4 records it beside the gate figure on part (ii)'s
  trees, not as the gate, since the parent defines the gate as (i) and (ii) (poolup :450).
- N4 (S16's noteRun half cannot fail): true; stripState's mutant leaves the note as it was, since noteRun writes only
  the fields runFlags picks. S16 gains a mutant that changes behaviour: `'complete'` taken out of poolAnswer's
  exemption (backupsnapshot.js:246), which moves `skippedList` and `skipped` (not in POOL_TOP_KEYS, :156) under
  `pool`, so noteRun writes no `skippedFiles`; the premise asserts the weekly note has `skippedFiles`. The mutant is
  in c3's code; it is there to show the comparison can fail, and that is stated.

## 18. Round 8 calls

Review round 8 (opus, blind, on 2728db00c9): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT. Every finding was read
against the code at the cited lines before it was folded (backuppooltable.js:36-60 and :760-826, backupstate.js:260-330
and :593, backupupload.js:631-635, backuprun.js:150-200 and :284-320, backuptick.js:390-393, sourcehash.js:18). All
five are true and folded; none is rejected.
- W1 (D12 fires only near the string limit): true. THE CALL: a BYTE CAP on every 2d load (4.4, "The byte cap").
  loadTable gains `opts.maxBytes`, checked against the lstat size it already takes (:781) before the readFile at
  :784, throwing `toolarge`, with `toolarge` added to the catch's re-throw list at :786; backuprun passes
  `POOL_TABLE_LOAD_MAX` at 2d only. d1's figure is 256 MiB, unmeasured and acting on no real Mac (the gate is
  closed); d4 sets the real figure between two bounds and measures a 2d load at it as part of the gate (section 6
  step 2). D12's crash claim is corrected: an out-of-memory crash takes the board process down (backuptick.js:392
  runs backuprun in-process), not "the run". d2's weekly runs skip their table step while `rotationOwed` is set
  (section 1, 4.8, section 8). backuppooltable.js is named in d1's PR scope (section 4), with why the existing table
  tests stay green (an absent cap is Infinity; the new re-throw code is thrown by nothing that exists). Checks: S11's
  cap arm over a real file with its boundary, production-figure arm and three mutants, and S20 in the table's own
  test file with four mutants. THE PERSISTENT-`deadline` CASE, bounded by the CAP, not by a counter. Why: a 2d load
  that ends `deadline` marks the period `failure` (one load a period) and runs no pool take (no growth), so the cap
  bounds both its memory and the file (corrected in round 9: section 19, W2; the cap bounds loads, not the file), and d4's timed load at the cap makes a persistent miss mean only a Mac far
  slower than d4's; the cost is a weekly backup every period, never a lost one. REJECTED: counting consecutive
  `deadline` misses in the block to set `rotationOwed`. It needs a new field in POOL_FIELDS (backupstate.js:261, a c
  file), with its own cleaner, and by N1 and N2's own mechanism every new field is one more way for a bad value to
  become a silent rotation; and rotating does not cure a slow Mac: the fresh table grows back to the size that missed
  the deadline, so the counter would buy a full re-send every few periods in place of a pool that is simply off.
  REJECTED: the reviewer's other option, stating the persistent-`deadline` case as an unbounded residual, because the
  cap gives the bound for free.
- W2 (the pool run's table held across the fallback): true. THE CALL: 4.9's new bullet. After the fall-through write
  and before the re-read, backuprun nulls its table and pool-input locals and keeps only `{ end, grantedPeriod }` of
  the pool answer, so the table and the answer's `statEntries` are unreachable during the fallback's take. PAST the
  reviewer's "a memory rule, not a test": S21 observes the release, with WeakRefs and a forced gc in a child process
  run with `--expose-gc` (the repo's own method, backupsnapshot-poolmode2-10544.test.js:572), a control arm that holds
  the table and sees it held, and two mutants (the table local kept; the answer kept whole). d4's section 6 step 5
  measures the fall-through case as shipped, released, with S21's probe run in the same harness first. If d2 reuses
  the table for the fallback's compaction, d2 re-measures.
- NITs, all true and folded: N1 (4.7's bucket rule copies only a prefix of at most 1,024 characters, the state
  file's own test at backupstate.js:275; S10's length arms and mutant), N2 (S9's rows, `rotate` and `consumeLeftover`
  round-trip through the real writeStateAsync and readStateAsync with a deep-equality assertion and a `weekly:
  'failed'` mutant; every S11 arm asserts `rotationOwed` on the read-back state), N3 (D9 and 4.3 say a malformed
  `remaining` is pool-off for a day; S3 gains a malformed arm).
- WEAKEST PREMISE OF THIS FOLD: that d4 can find a cap figure between its two bounds. It must be above a freshly
  compacted table at the largest tree d4 admits, with room for several periods of growth, or every 2d rotates and the
  28-day breaker turns the pool off; and low enough that a load at it keeps the run under 1 GiB and inside the
  deadline. Neither bound is measured: no table file size at j1 or j3 is on record (measured in round 9: section 19). If the two cross, the load itself
  must change (a streamed parse), which is d4's design. A second, smaller premise: that S21's WeakRef probe reads a
  released table as released; V8 can keep a dead value reachable from a suspended async frame in ways no code can
  see, so a red S21 is checked by hand before it is called a leak, and a green one is what d4's step 5 relies on.

## 19. Round 9 calls

Review round 9 (sonnet, blind, on 4eb9709bd4): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT. Each was read against the
code before it was folded (backuppooltable.js:25-60 and :772-824; the test files' loadTable calls; poolup :170-190),
and the reviewer's measurement script was read (synthetic tables in compactNow's line format: header, `c` and `p` per
proved name, `s` per file with an 80-character path, `m` per name; the real loadTable in a sandboxed data root). All
five are true and folded; none is rejected.
- W1 (the 256 MiB cap is below a compacted j3 table, and "about 512 MiB" is low): true. THE CALL: d1's constant stays
  at 256 MiB and is stated as a PLACEHOLDER, KNOWN to be below a freshly compacted j3 table and not to survive d4
  (4.4); d4 owns the value. The re-derivation from the measurements (4.4, "D4 sets the real figure"): the lower bound
  is 269 MiB plus growth room; the upper, from the load's own peak (2.4 to 2.6 times the file, a sampled floor) under
  1,024 MiB before the board's baseline and before the walk, is about 394 MiB; three periods of the round 7 reviewer's
  unmeasured 47 MiB a period need about 410. On today's loadTable the window is closed at j3, so no figure d1 could
  write now meets both bounds, and d4's likely work is the load itself (a streamed parse or a smaller line format),
  then a measured figure. "About 512 MiB" is replaced by the measured floor (597 and 652 MiB, maxRSS 952 and 1,041),
  and the retained table (about 280 MiB, held through the walk) is in 4.4 and section 6 step 2. 4.8's "about five
  periods from empty" is corrected (a rotated table refills to its compacted size at its first complete run).
  FOR d4's METHOD (section 6 step 2): part (ii) must measure the load at the cap, not only the compacted load, since a
  load at the cap can be the highest reading by itself; part (i)'s "read back with the real loadTable" (superseded in
  round 10: section 20, W2, which measures the two states a capped 2d can reach) cannot run at
  500,000 x 3 on today's format, whose table scales past the string limit (reasoned, about 796 MiB).
  REJECTED: raising d1's figure to 384 MiB (the reviewer's example). It clears the j3 table by 115 MiB, about two
  periods, but its load peaks at no less than about 1,000 MiB, at the gate by itself, so it fails the upper bound; and
  if the gate were opened by mistake it would put that peak in the board process, where 256 MiB's failure is pool runs
  lost to the breaker, never a backup and never a crash. REJECTED: a figure inside today's narrow window (300 MiB, say):
  31 MiB over j3 is under one period's growth, so it rotates within a period or two like 256 MiB, while reading as a
  derived figure when it is not.
- W2 (the cap only at 2d; "weekly compaction only shrinks it"): true. THE CALL: the cap is on EVERY production load of
  the table: 2d's MATCH and ADOPT loads through one call site in d1 (4.4), and d2's weekly load, which on `toolarge`
  skips its table step (a weekly run never rotates; the next 2d's own capped load owes the rotation). It is in d2's
  row (section 1), section 2's row, 4.4, 4.8, section 8 and D12. "Which only shrinks it" is replaced by the true bound:
  weekly runs write each listed file's stat entry whole and compact, so the file can grow; the cap bounds every LOAD,
  not the file, and a file that grows past it is rotated by the next 2d. Checks, one per place: the MATCH load (S11's
  cap arm and production arm), the ADOPT load (S11's new ADOPT production arm, mutant: the cap on the MATCH branch
  only), the weekly load (d2's arm with its mutant, written into d2's row as a requirement on d2's plan), and loadTable
  itself (S20). REJECTED: having the weekly run set `rotationOwed` on `toolarge`; it saves at most one period, and it
  adds a state write to the weekly path's table step that d2 designs; d2 may revisit it with its own measurement.
- NITs, all true and folded: N1 (the :29-30 comment is edited in the same change; the two missing test files are
  listed, both pass no options, so the conclusion stands), N2 (S20's backstop arm with a wrapped lstat answering a size
  under the cap, and its mutant), N3 (S11's ADOPT production arm, folded with W2).
- WEAKEST PREMISE OF THIS FOLD: that the window is closed, which rests on the load's peak ratio (2.4 to 2.6 times,
  sampled at two sizes on SYNTHETIC tables with 80-character paths and every name proved) carrying to a load at the
  cap and to real tables, and on the unmeasured 47 MiB a period. A real tree with shorter paths, or fewer proved
  names, gives a smaller compacted table and may open a window; a load whose unsampled peak is higher closes it
  further. Either way the placeholder acts on no Mac while the gate is closed (and, after d2, because only 2d makes a table:
  section 20, W4), and d4 measures both bounds before it
  writes a figure; what would change my mind is d4 measuring a compacted table at its largest admitted tree well
  under 300 MiB with a load ratio near 2, in which case a figure in the window exists without changing the load.

## 20. Round 10 calls

Review round 10 (opus, blind, on 12ba2fc09f): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 6 NIT. Each was read against the
code before it was folded (backupsnapshot.js:1015-1030 and every `pre(` site, :1094-1210; listRoots' refusals,
:628-649; backuppooltable.js:772-790; backupstate.js:540-543; backuprun.js:199; backuptick.js:213-219;
backupsnapshot-poolmode2-10544.test.js:1422; poolup :14-70 and :150-190; poolmode D2, :573-594; poolseal :2294-2302 and
the M2 record's "Reached-where"). All ten are true and folded; none is rejected.
- W1 (a precheck ending repeats 2d every hour): true. THE CALL: option (a), narrowed. A precheck ending marks its
  label `weekly: 'failure'`, EXCEPT one whose answer carries top-level `staleIndex: true` (4.7's precheck row, D10
  rewritten, 4.1's last paragraph). The parent allows it: its reasons are choice (2e chose weekly) or failure (any
  other cause, poolup :63), and a precheck never reaches 2e. It costs no backup: the weekly run refuses the same way
  (poolmode D2), or backs up weekly once the cause clears; and no state write, since the mark rides the final write
  like the rest of a precheck ending's bookkeeping. THE EXCEPTION, past the reviewer's fix: `staleIndex` (the four
  index checks, backupsnapshot.js:1094-1130) is the one precheck withRun heals in the same tick (it drops the index,
  backupstate.js:542), so marking it would lose a period's pool mode for a cause already gone. Every other precheck
  reads the tree, the plan or the kept stop again next hour. REJECTED: (b), the hourly cost as a residual for d4 to
  measure, since d1 removes it with one field it already writes; marking `staleIndex` too, for the reason above;
  splitting by `tooLarge` (every persistent refusal but the listing's own fails carries it), because a required root
  that is missing also fails every hour and its answer carries no flag, so the `tooLarge` split would leave exactly
  that case hourly. CHECK: S9's two precheck arms (tooLarge: the label marked and a second run in the period does not
  probe; staleIndex: no mark, the index dropped, a second run probes), each with its mutant (no mark on precheck; the
  mark on every precheck). WEAKEST PREMISE: that a non-`staleIndex` precheck rarely clears within its period. A
  listing fail from a disk that was only unmounted for an hour is the likeliest counter-case; it costs that period's
  pool saving, never a backup, and if it proves common it joins the exception (D10, what would change my mind).
- W2 (d4's part (i) method contradicts itself): true. THE CALL: part (i) is measured at the two states a capped 2d can
  hand the walk, an empty table and a table loaded from disk at exactly `POOL_TABLE_LOAD_MAX`, the higher being part
  (i) (section 6 step 2); the "read back with the real loadTable" sentence is replaced, and the round 9 sub-bullet now
  says the 796 MiB table is unreachable at the walk and keeps the streamed parse only as what a cap above today's
  window needs. Section 0 and section 19's sentence are brought in line. c2c's 1,601.8 MiB is kept as history but
  named as a state the capped 2d cannot produce. REJECTED: keeping the compacted-table method with a streamed parse
  (it measures a table no production walk can be handed). WEAKEST PREMISE: that M2's raised (c) first run (1,344.0
  MiB, nothing predicted) is the empty-table state; the M2 record says "first run", which is reasoned here to mean a
  table holding none of the tree's names, not read off its harness. Part (i) fails at 1 GiB either way, since c2c's
  and M2's figures are both over.
- W3 (a bad cap value fails open): true. THE CALL: backuprun resolves the cap (the seam when present, else the
  constant) and THROWS, uncoded, inside the load's own catch when it is not a positive safe integer, so the load is
  handled as `io` and nothing is read (4.4, "The cap fails closed"); the module test asserts the constant. REJECTED:
  falling back to the constant on a bad seam value, because a test that set a bad seam would then pass on the
  constant without knowing it; REJECTED: making loadTable itself refuse a bad cap, which would change its meaning for
  its own callers and tests (S20 pins that a bad `maxBytes` loads). CHECKS: S11's four bad-cap arms with the
  unchecked-pass-through mutant, and the module assertion with two mutants (a string, a fraction). WEAKEST PREMISE:
  that a bad cap is an edit mistake, never a value someone means; a cap of `Infinity` set on purpose to test an
  uncapped load is refused here, and such a test must call loadTable directly, as S20 does.
- W4 (d2's row rests on an unstated premise): true. The premise is now requirement D2R5 under section 1's table,
  with its own check (switch on, gate closed, no table file: none is made, loadTable and startTable never called) and
  mutant, and 4.4's safety sentence names both halves (the gate closes 2d; only 2d makes a table). WEAKEST PREMISE:
  that nothing outside 2d ever leaves a table file on a switch-on Mac; a Mac that ran a build with the gate open and
  then an older build with it closed would have one, which no release path does before d4 opens the gate for good.
- NITs, all true and folded: N1 (4.1's write count names both failed-write classes), N2 (D12's parenthesis says "no
  pool growth" and points at the weekly growth; section 18's round 8 sentence gains its round 9 correction), N3
  (backupsnapshot-poolmode2-10544.test.js:1422 added to section 4's list; it passes no options, so the conclusion
  stands), N4 (section 1's d2 row is a short cell, and its detail moved under the table as D2R1 to D2R6, so the table
  renders; every "section 1's d2 row" now means that list), N5 (4.4: `Number(st.size) > maxBytes`, since the lstat is
  `{ bigint: true }`), N6 (S11 wraps `fs.promises.readFile` itself in its own file).
- WEAKEST PREMISE OF THIS FOLD: W1's, that a non-`staleIndex` precheck rarely clears inside its period; it is the one
  call here that trades a cost (a period's pool saving) for a cost (an hourly 2d), where the other three only add a
  guard or a method.

## 21. Round 11 calls

Review round 11 (sonnet, blind, on 865c45d30f): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 3 NIT. Each was read against the
code and the plan before it was folded (backuppoolwalk.js:280-295 and :318-323; backuppooltable.js:260-298, :473-480
and :713-722; poolup :264-272; the plan's 4.4, section 6 step 2, S8, S11, D2 and D2R1 to D2R6). All five are true and
folded; none is rejected.
- W1 (`256.5 * 2 ** 20` is a whole number): true, measured in node 26.8.1 in the foreground: `256.5 * 2 ** 20` is
  268959744 and `Number.isSafeInteger` answers true; `268435456.5` (`256 * 2 ** 20 + 0.5`) answers false. THE CALL:
  S11's bad-cap arm and the constant mutant both use the literal `268435456.5`, written as a literal so no arithmetic
  can turn it whole again; 4.4 no longer claims the module assertion catches a unit typo, and says why no range is
  asserted. REJECTED: a range assertion (at least 64 MiB, at most 512 MiB) with a unit-typo mutant, because the real
  figure is d4's to choose by measurement (section 6 step 2) and a range fixed now is a second placeholder d4 would
  have to edit in step with the first; d4's measured lower and upper bounds are what catch a figure in the wrong unit.
  WEAKEST PREMISE: that d4's bounds are checked against the constant as shipped, not against the figure d4 meant to
  write; if d4's plan measures a figure and then types it, a unit typo between the two passes both guards here.
- W2 (the walk grows the table): true. backuppoolwalk.js:287 and :291 journal `table.addSeal` for each name, and
  addSeal (backuppooltable.js:473-480) applies it to the in-memory Map (:265, applySeal :292-298), so the walk-end table
  holds every name walked, whatever the start. THE CALL: section 6 step 2 now names the two states as STARTING states,
  requires the part (i) harness to use the real table and real journal appends and let the walk grow it, and asserts
  at each walk's end that `table.names.size` (or `counts().names`) equals the tree's distinct name count, counted from
  the builder. "Unreachable at the walk" and the sentence dismissing c2c's state are restated as "cannot be LOADED at
  2d"; c2c's figure is kept as a walk-end over the tree's names, not dismissed. 4.4's "WHAT THIS BOUNDS" and section
  0 say the same. REJECTED: keeping round 10's wording with a footnote, because a d4 implementer reading "unreachable"
  could stub the table and under-measure. WEAKEST PREMISE: that the distinct name count is the right premise for
  "the table grew as production's does". A table holding every name but fewer seals per name (a harness that
  skipped the setAside branch, backuppoolwalk.js:288-291) would pass it; d4 may add the `seals` count from `counts()` if its tree
  reaches the full branch.
- N1 (S8's count mutant names the wrong arm): true. The first arm reads the disk inside the weekly take, which the
  ending write filled with the 2 requests either way; the mutant now names the `manifestAsks: 32` arm.
- N2 (D2R5's check can pass on a step that never ran): true. D2R5 gains a premise (a wrapped readHeader counting one
  call answered `{ exists: false }`) and a control arm (a prepared file loads through the capped loadTable on the same
  harness).
- N3 (the parent's skew skip is not handed to d2): true. New D2R7: a recorded departure. A weekly run does not probe
  (D2), keys its WEEKLY-TABLE mark by the clock's label and does not skip on skew, with the reason and a check.
  REJECTED: having d2 probe on weekly runs to detect skew, the per-hour request D2 already rejected. WEAKEST PREMISE:
  that the parent's skip exists only to protect the relay-side count and the week's pool run; if it was also meant
  to keep a cache entry from being recorded under a period the relay will not agree with, that reason is lost here,
  and d2 must read the parent's review 23 and 24 before it takes D2R7 as written.
- WEAKEST PREMISE OF THIS FOLD: W2's, that the distinct name count pins a table that grew as production's does. It is
  the premise that decides whether d4's part (i) figure is honest, and a count of names cannot see a seal shape that
  differs from production's.

## 22. Round 12 calls

Review round 12 (opus, blind, on df19c385ca): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 4 NIT. Each was read against the
code before it was folded (backuprun.js:118, :156-165, :206, :270, :278, :297-314; backupsnapshot.js:850-851, :1716,
:1809; backupstate.js:293; backuppooltable.js:229-238; backuptick.js:392 and :398-402;
tools/companybackup-run-once-8529.js:30; poolup :61-62, :152, :180-185, :268-270). All six are true and folded.
Section 21's N3 line records round 11's call as it was; D2R7 as rewritten here supersedes it.
- W1 (D2R7's premise is false, and its label has two readings): true. A weekly run does see relay periods
  (`chargedPeriod`, :297; `grantedPeriod`, :313-314), and in a granted-week pass "the clock's label" and the pass's
  `label` differ. THE CALL: D2R7 keys the WEEKLY-TABLE mark by the parent's rule, the manifest key's period (poolup
  :61-62), which for every run that writes cache entries (a completed one) is the completing pass's `label`:
  backupsnapshot.js:1809 turns a manifest under any other key into a failure, so a completed manifest is always under
  `ctx.period`, and an unchanged ending matched the one sealed in that `label`'s record. snapshotStep records it as
  `ref.finalPeriod`; `chargedPeriod` never names the mark (it rides only on failures, or on a pool fall-through whose
  count 4.9 moves first); periodOf(now()) at the step never names it. Four arms (clock crossing, granted week,
  chargedPeriod, leftover with its control) and three mutants, each changing behaviour. The D2 departure note says the
  mark is NOT a second departure. REJECTED: the reviewer's fix, the first pass's clock label carried to the step,
  because on a granted-week second pass it names a period whose manifest the run did not store, which is the Mac's
  clock keying a mark where the parent says never; and periodOf(now()) at the step, for the same reason past a
  boundary. WEAKEST PREMISE: that a leftover mark is read back by a run that computes the same `label` for the same
  week. A run whose clock is in week W but whose completing pass was granted in W+1 keys its mark W+1, and the next
  run on a clock still in W compares against W and does not see it; that costs at most one more weekly table step
  (one more possible hang) in W+1, never a backup or a request.
- W2 (a probing run that found skew writes weekly cache entries after d2): true; 4.3 carried only the first half of
  poolup :268-270. THE CALL: the reviewer's (a). 2c answers `{ weekly: true, skewed: true }`, snapshotStep sets
  `ref.periodSkew`, and the new D2R8 has d2's weekly cache step skip its entries, its WEEKLY-TABLE mark and every
  table call when it is set. d1's check is S3's skew arm, read through a new test-only observer
  `deps.poolRunFlags` (called once after the final state write, where d2's step will sit), with two controls
  (equal periods, a transient) and two mutants (the flag never set, the flag set on every weekly answer). d2's check
  counts 0 readHeader calls under skew against a control of 1 on a transient, with the flag-ignored mutant. The
  reviewer's control (equal periods counting 1) is not used: with equal periods the run goes on to 2d and is a pool
  run, so its table calls are 2d's, not the weekly step's. REJECTED: (b), widening D2R7's departure, because the
  flag costs one field on a path d1 already writes and keeps the parent's rule whole, where (b) would depart from a
  rule the plan has no reason to drop. REJECTED too: putting the flag on runBackup's answer, which would put an
  internal flag in front of the caller (section 5 owns what a person is shown). WEAKEST PREMISE: that an observer
  seam is the right way for d1 to prove a flag nothing in d1 reads. The check proves the flag reaches the place d2
  will read it, not that d2 reads it; D2R8's own check is what closes that, and it lands with d2.
- N1 (D2R7's check cannot see the likely defect): true. Folded into D2R7's arm 1: the clock steps past the
  boundary between the take and the table step, the write and the clear name the same label, no `weeklyTable` is left,
  the mutant is the label re-read at the step, and the probe premise reads "the macRequest log".
- N2 (D2R5's control reads ADOPT): true, backuppooltable.js:234-236. The control seeds `tableKeyId` and asserts MATCH
  first.
- N3 (D2R4's "writes nothing for it"): true. Now "no table file and no stat entries", with the WEEKLY-TABLE mark
  written and cleared as usual.
- N4 (the caller list misses one): true, and it missed two: tools/companybackup-run-once-8529.js:30 (the reviewer's)
  and backuptick's hereMode at :392, which passes only the input. Both added. personalMode (:398-402) reaches
  runBackup only through personalbackup.js, already listed.
- WEAKEST PREMISE OF THIS FOLD: W1's, that "completed" is the only kind of weekly run that reaches the table step.
  D2R1 says so (poolup :152, "EVERY completed run"), and the call rests on it: if d2 lets a failed run with
  `chargedPeriod` write its entries, the mark's period would have to come from that key instead, and arm 3 would then
  be the wrong arm.

## 23. Round 13 calls

Review round 13 (sonnet, blind, on 3bf58b6054): 0 BLOCKER, 3 WARNING, 0 CONVENTION, 5 NIT. Each was read against the
code before it was folded (backuprun.js:192-197, :262-290; backupsnapshot.js:156, :223, :228-253, :1225-1264;
backupupload.js:785-790; backupkeys.js:106; backuppoolpredict.js:28; backuprestore.js:156, :222-235;
backuprun.test.js:305-320; poolfake-10544.js:5-32, :46-66, :70-99, :100-197; poolup :472-473). All eight are true;
seven are folded as asked, and N2 is folded by its first option.
- W1 (D2R5 "never writes a table file" forbids D2R2): true. Now "never CREATES a table file; it writes (appends or
  compacts) only a file that already exists and reads MATCH". REJECTED: leaving the words and relying on D2R2's
  precedence, since a d2 author reading D2R5 alone would build a weekly step that never compacts. WEAKEST PREMISE: that
  "reads MATCH" is the right precondition for the weekly write, not only "exists"; an ADOPT reading on the weekly
  path would then skip, which costs one period's weekly entries on a Mac whose block lost `tableKeyId`, never a
  backup. d2 may widen it with a reason.
- W2 (the gate pair and the pool take's deps are not released): true. The re-gate closure keeps a per-file map of the
  whole tree (4.6), and the release rule named three other holders. THE CALL: 4.9's rule drops the pair and the deps
  object too, and names all five holders. S21's stub pool take now calls `deps.poolGate` over a 10,000-file
  unpredicted view, so the real gate builds its map, and WeakRefs sit on the two closures (through a `poolGateFor`
  wrapper) and on the deps object; a second control arm holds `poolRegate` strongly; two mutants (the pair's local
  kept, the deps kept). REJECTED: the reviewer's example of a WeakRef on the view's `files` array, because the
  closure may keep only figures derived from the files, in which case the array is released while the map is held
  and the arm passes on a leak. A WeakRef on the closure sees whatever the closure keeps. WEAKEST PREMISE: that the
  closures are the only holders of the map. If gateFor's implementation parks the map somewhere module-level (a
  cache keyed by run), the closures are released and the map is not; S21 would be green on that leak. The fold
  rules it out in words only (4.6: "two closures over one run's memory"), and the d1 code review must read gateFor
  for a module-level store.
- W3 (the parent's two-week check is carried by no slice): true. THE CALL: d1 carries it, as a two-period arm of S7
  through backuprun, the real takeSnapshot and one poolfake bucket and coordinator across both runs, with restore byte
  for byte in the same arm (restoreSnapshot, as backuprun.test.js:315 already does for a weekly manifest), and a row
  in section 2's table. Why d1 and not later: d1 is the first code that joins the state, the table file and the
  snapshot across runs, and the arm needs nothing d2, d3 or d4 adds (the names come from run 1's compacted `s` lines,
  which d1 writes at `complete`). THE CLOCK: `Date.now` stubbed for the arm to real time plus a fixed offset, run 1 at
  the Tuesday 00:00 UTC of the week after the real one and run 2 exactly 7 days later. Both in the future (so the
  racy margin holds for files made now), both far from the late-grant day (so run 1's locks are short of run 2's
  floor and every name needs the extend pass), and no boundary inside a run (so no rerun rule). REJECTED: (a)
  assigning it to d4 or the drill, because d4 measures memory and the drill the real relay, and neither exercises
  the cross-run join on poolfake; (b) S7's real-clock-plus-askedAt trick from round 1, since a new PERIOD cannot be
  made by editing the state file: poolfake reads the period from `Date.now` (poolfake-10544.js:123); (c) changing
  poolfake to take a clock, since the brief keeps it unchanged and a stub of `Date.now` reaches all its reads.
  WEAKEST PREMISE: that every clock read on the path goes through `Date.now`. A grep of the eight engine modules on the
  path and poolfake found no `new Date()` without an argument and no `performance.now`, but a read elsewhere (a
  dependency, or undici's own timers) that used real time would split the clocks; the arm would then fail loudly (a
  refused link or a wrong period), not pass falsely, so the risk is a red to diagnose, not a false green.
- N1 (a null probe period classed as skew): true, backupupload.js:789. An admit now needs `period` to be a string, a
  null one goes to "anything else" (weekly, no mark, no flag), and 2c applies only to an admitting answer. S3 gains
  two null-period arms (absent, and a number) and a mutant. REJECTED: pool-off for a day, as for a missing
  `remaining` (D9), because a missing `remaining` means the relay cannot price the pool, while a missing `period`
  more likely means an older or malformed answer, and a transient costs one weekly run, where pool-off costs a day.
  WEAKEST PREMISE: that a relay which sends `remaining` but never `period` is rare; if one shipped, every run would be
  weekly with no mark and no signal (D7), so the pool would be silently off on it until the relay is fixed.
- N2 (the observer's `poolLeftOut` has no reader and no check): true. DROPPED from `deps.poolRunFlags`; d1's own
  `ref.poolLeftOut` stays (S13 checks the drop it causes). REJECTED: asserting it in S13, because that would check a
  value nothing reads, and d2 can read `ref.poolLeftOut` itself inside runBackup if it ever needs it (a run with its
  block dropped passes no poolNamingKey, so its answer carries no `statEntries`, backupsnapshot.js:957, and d2's step
  has nothing to write). WEAKEST PREMISE: that d2 needs no observer for it; if d2's check wants one, it adds the field
  with its own check.
- N3 (D3 glued to D2): true. The newline is in.
- N4 (the d2 lists out of step): true. D2R6 moved before D2R7, and section 8's d2 bullet names D2R7's label rule and
  D2R8's skew skip.
- N5 (two post-run-mark steps unguarded): true. (a) 4.4 now says step 2 is ONE catch, the reading's, holding
  readHeader, reading and the rotation, so a throw in `rotate` clears the run mark with failure. NO ARM for it:
  `rotate` is pure but for `crypto.randomBytes(32)`, no seam reaches it, and a ninth test-only dep to make randomBytes
  throw was REJECTED as surface for a case only a broken crypto reaches. (b) 4.7 reads the end guarded, a missing
  `pool` or a non-string `end` as `failed` (fall through), as poolAnswer itself does (backupsnapshot.js:241); 4.9's
  release rule reads through the same guard; S9 gains a no-pool arm (the stub pool take answers `null`) with the
  unguarded read as its mutant. WEAKEST PREMISE: (a)'s, that the rotation sharing the reading's catch is covered by
  S12's readHeader mutant. It is covered only if the implementation really puts `rotate` inside that try; an
  implementation that rotates after the try closes would pass every check, and only the code review would see it.
- WEAKEST PREMISE OF THIS FOLD: W3's, the single `Date.now` clock. It is also the one that changes the most if wrong,
  since the two-period arm is the feature's main claim end to end; but its failure mode is a loud red, and the
  grep is the evidence it rests on.

## 24. Round 14 calls

Review round 14 (opus, blind, on ba1649c0eb): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 5 NIT. Each was read against the
code before it was folded (backuprun.js:240-245, :286, :292-316; backuprun.test.js:760-766; poolfake-10544.js:68-76,
:105-125, :155-176, :196; backuppooltable.js:755-770; poolup :468-532). All seven are true and all seven are folded.
One correction to the finding itself: N4's "third path segment is the period" is the fourth, since `owner` is two
segments (poolfake-10544.js:157); the plan says "the segment after the epoch".
- W1 (the guard covers `end` only): true. On `{ ok: false, because }` (backuprun.js:286) the bucket rule and the
  demoted rule would each throw. THE CALL: 4.7 reads the pool object once, `ap = answer.pool` when it is an object,
  else `{}`, and every read (end, bucketPrefix, demoted, moved, grantedPeriod, the release rule) goes through `ap`;
  endedBlock is given `ap`, never the raw field; D3 and 4.9 say the same. S9's no-pool arm gains the two mutants, and
  seeds the block's bucket null so a bucket rule that tests the block first still reaches its read of the answer.
  REJECTED: a try around endedBlock, because it would hide a real defect in a row's mapping as a `failed` ending that
  no S9 row could tell apart, and 4.10 keeps catches per step on purpose. WEAKEST PREMISE: that the bucket-rule
  mutant goes red only because the arm seeds bucket null. An implementation that reads the answer's prefix only
  when the block's bucket is null is correct either way, but with a non-null seed the mutant would stay green; the
  premise assertion on the seeded null is what keeps the arm armed.
- W2 (the final count check is carried by no arm): true; S8's existing mutant changes both uses of `p` at once.
  THE CALL: S8 gains a final count arm (pool 2, fallback 3, 5 on disk read back), with the split mutant (the final
  withRun at :309 over the pre-pool `p`, red at 3). Section 2 gains that row, a row for the parent's Review 30 check
  (which S7's run 2 now asserts: compact called once in run 2, an `s` line per file, no reason for the label), and
  a walk of the rest of the parent's Checks list naming where each d-side item lands. REJECTED: leaving the walk to
  d2's plan, since d1 is the slice whose checks the parent's d items mostly fall in, and an item missing from the
  walk is now visible as a gap rather than assumed. WEAKEST PREMISE: the Review 30 arm's "writes its stat entries".
  The `s` lines after run 2 already existed from run 1's compaction, so they cannot show that run 2 wrote them; the
  compact call in run 2 is the proxy (4.8: an unchanged ending's entries are memory-only until it). A run 2 that
  compacted an empty change set would pass it. A stronger form (an `s` line whose stat fields changed between the
  runs) needs a file touched between them, which would stop run 2 being unchanged, so it was not taken.
  CORRECTED IN ROUND 15 (section 25, W1): that reason was FALSE. The pool hash reads no stat field
  (backupsnapshot.js:990-992 over entries `{ path, size, sha256, chunks }`, :1593), so a touched file with the same
  content is only unpredicted and run 2 still ends unchanged. S7's run 2 now takes the stronger form.
- N1 (header stops at round 12): true. Round 13's time is its fold commit's (07:51 CST, read from git log); round
  14's from `date` (08:02 CST).
- N2 (C33's line): true, :763 is `end`, :764 is `grantedPeriod`. Fixed in all three places.
- N3 (the rotation write and the reading's catch): true as wording. 4.4 now puts the rotation's writeStateAsync after
  the catch, and, if an implementation keeps it inside, requires the catch's failure write to be built from
  `ref.state`. No new arm: S6's rotation-rejected arm already asserts the rotated key on disk.
- N4 (S7's two facts from a log that lacks them): true. The key comes from the bucket's `seen` PUT, sliced at run
  2's start; `recorded` from a wrapper over `macRequest` that logs answers. REJECTED: adding a `lists` read-back to
  poolfake, since section 7 keeps poolfake unchanged and the wrapper needs no change to it.
- N5 (S17 and "discards nothing"): true. S17 asserts the table file's bytes unchanged against a read before the run,
  with a mutant (a fresh table started on the deadline throw).
- WEAKEST PREMISE OF THIS FOLD: the checks walk in section 2. It maps each parent item to an S check by reading the
  check's text, not by running anything, and several items land on an arm only in part (the relay's half of "a
  second device's spend lowers this Mac's gate" is the drill's; "a second key never starts mid-period" rests on S5's
  marked-label refusal plus S9's mark, not on one arm that tries a second key). A d-side item misfiled as another
  slice's would stay uncovered with no signal, and the next review is the only check on the walk. (Round 15: the walk
  stopped at :532 of a list that runs to :550, which is exactly that failure; it is now finished, and "a second key"
  has its own arm, S11's same-period arm. Section 25.)

## 25. Round 15 calls

Review round 15 (sonnet, blind, on 7b88d1c4ac): 0 BLOCKER, 4 WARNING, 0 CONVENTION, 2 NIT. Each was read against the
code before it was folded (backupsnapshot.js:990-1007, :1415-1437, :1540-1580, :1593, :1646-1662, :1730-1745, :1222-1235,
:1290-1306; backuppoolpredict.js:39-41, :79; backuppoolwalk.js:41; backupstate.js:555-572; backuprun.js:240-309;
poolfake-10544.js:103-116, :180-193; poolup :471-552; the c3b and backupstate test files named below). All six are
true and all six are folded.
- W1 (S7's run 2 cannot show it wrote its stat entries; section 24's reason false): true. The pool hash reads
  `{ path, size, sha256, chunks }` per file and no stat field, and sameStat compares mtimeNs, so a touched file is
  unpredicted, read, proved with this period's lock (nothing spent), and run 2 still ends unchanged with poolStatWrites
  setting its fresh entry. THE CALL: S7 touches file A between the runs to a past mtime (content unchanged), and run 2
  asserts A's `s` line carries the post-touch mtimeNs (with the premise that run 1's line differs), no `PUT` in the
  sliced `seen` log, and compact called once. Mutants added: poolStatWrites not called on the unchanged path,
  compaction skipped at unchanged, unchanged mapped to failure-only. Section 24's sentence is kept and marked
  CORRECTED, so the record of the wrong reason survives. REJECTED: asserting B's `s` line byte for byte; in pool mode
  the walk reads every file, predicted ones included (the names test, :1555-1565), so B also gets a fresh entry with
  equal fields, and its serialised form is not something d1 owns.
- W2 (the walk stopped at :532): true, and it is the failure section 24's own weakest premise named. THE CALL: the
  walk now runs :471-550. New d arms: S7's ALL UNKNOWN AT THE PASS (the parent's :537 Re-gate check: a control pair
  gives G, the gate's worstCase + weeklyCost, and the arm sets poolfake's `extendRemaining` to G and `extendForget` to
  every chunk name through the options object poolfake reads live, so the gate admits, the pass demotes every row, the
  re-gate's 2 x UPPER per row fails roomLeft, the pool run ends `budget` with no `PUT`, and the stub fallback runs);
  S14's NOT ALL PROVED arm (:545's "a Mac off six weeks"); and S9's lastSealed assertion on the demoted arm (:534's
  "so its fallback seals"). Items found to be other slices' are named with their test file (U4 in
  engine/backupsnapshot-poolmode-10544.test.js for the hash separation; engine/backuppool-state-10544.test.js for a
  new epoch's marks). REJECTED: the reviewer's shape for :537 as written ("assert no chunk PUT from the pool take, then
  a second take without pool") on a default `remaining`: with poolfake's default figure the re-gate says go, roomLeft
  admits, and the walk re-uploads the demoted chunks, so "ends the run before any upload" holds only when the
  remaining is tight. The arm pins it at G, read from a control pair, rather than at a hand-computed figure.
  CORRECTED by review 16 W1 (the sentence above is kept so the record of the wrong reason survives): the walk does
  NOT re-upload. Each demoted name keeps its seal, so the walk HEAD-proves it, re-extends it, meets `unknown` again
  and storeBatch ends `access` ("demoted twice in one run", backuppoolwalk.js:189-196), with no `PUT`. So on
  poolfake's default figure "ends the run before any upload" holds too, through the P3 access fault. The G arm is
  still the right shape, for another reason: only a refused re-gate ends the run `budget` with the walk never run,
  which is what the parent's check is about, and the reviewer's shape could not tell that from an `access` ending.
  REJECTED: a d arm for "a pool run after a weekly manifest does not answer unchanged"; the real weekly take cannot be
  ok on poolfake (S15), and the separation is the hash's, which U4 holds in both directions; the walk marks it "in
  part".
- W3 (nothing tests that a post-take rotation deletes `sealed`): true; S9's rotate arms seeded no `sealed`. THE CALL:
  the `rotate` and `moved: 'bucket'` arms seed `sealed` with `askedFor` matching and `askedAt` PACE_MS old, no
  demotion, `manifestAsks: 0`, no `staleIndex` or top-level `bucket`; they assert no `lastSealed` in the fallback's
  input and no seeded `sealed` in the final record. The `moved: 'epoch'` arm, seeded the same way, is the control that
  a kept `sealed` does reach the fallback. One mutant per row.
- W4 (no check that a second key never starts after a 2d rotation): true. THE CALL: S11's three rotating arms assert
  the `weekly: 'failure'` mark and the label in `rotations`, and each gains a second run in the same period, unpaced,
  which must not probe, must take once without `pool`, and must leave the naming key as the rotation wrote it.
  Mutant: `rotate` without the mark. The walk drops its "in part" for this item.
- N1 (partial coverage marked only in section 24): true. The walk marks each partial item "(in part: ...)" in place,
  naming what holds the rest.
- N2 (no mutant for review 14's two run 2 assertions): true; folded into W1's mutants.
- WEAKEST PREMISE OF THIS FOLD: the ALL UNKNOWN arm's claim that the gate admits at exactly G and the pass re-gate
  then refuses. It rests on three readings not run: that the control pair and the arm price run 2 identically (same
  tree, same table, same clock offset; asserted, but only after the fact), that poolfake's one `extendRemaining`
  figure answers both the probe and the pass so roomLeft compares against G with the pass's charge added (CORRECTED
  by review 16 W1, measured: lastAt is set to the charge, backupsnapshot.js:1291, so the pass's charge CANCELS and
  roomLeft compares against G alone; the refusal comes from the bytes term, section 26), and that
  S14's boundary ("worstCase + weeklyCost fitting remaining admits") is inclusive in both units. If roomLeft or the
  gate is strict where the plan reads it as inclusive, the arm's gate says go false and the run ends `choice`, not
  `budget`: the arm's premise (`go: true`, `pool.end === 'budget'`) would then fail loudly rather than pass
  wrongly, which is why the premise asserts the end and not only the absence of a `PUT`. A second, smaller one: W1's
  "proved with this period's lock, nothing spent" for the touched file rests on run 1's locks being at or past run
  2's floor in the same period (backuppoolwalk.js:41); S7's no-`PUT` assertion is what would show it wrong.

## 26. Round 16 calls

Review round 16 (opus, blind, on edee75acb2): 0 BLOCKER, 2 WARNING, 0 CONVENTION, 5 NIT. Each was read against the
code before it was folded (backupsnapshot.js:199, :240-258, :1020, :1222-1235, :1274-1291, :1450, :1665;
backuppoolextend.js:80, :109-123, :194; backuppooltable.js:324-330, :775-790; backuppoolwalk.js:180-215;
backupstate.js:537-572; poolfake-10544.js:100-200; poolup :253-258; backupsnapshot.test.js:1323;
engine.reachable.test.js:22-28), and the reviewer's scratch script (d-plan-round16/fit.js) was run again here with
the same output. All seven are true and all seven are folded.
- W1 (the ALL UNKNOWN arm cannot catch its own mutants; the red path is wrong): true. Under either mutant the walk
  runs, HEAD-proves each demoted name (its seal survives applyDemote), re-extends it, and storeBatch ends `access` on
  "demoted twice in one run", with no `PUT`, a fall-through and the same label. Every asserted line stayed green;
  only the `budget` premise could red. THE CALL: `pool.end` `budget`, `pool.reason` `failure` and `pool.because`
  POOL_ROOM_WHY are now assertions; new assertions that the walk never ran (exactly one pool-head request, exactly two
  /extend requests, `accessFaultSince` still null); both mutants' red rewritten as the `access` path; the reason the
  re-gate refuses restated from the measurement (lastAt equals the charge, so the charge cancels, and the refusal is
  the bytes term's; an objects rise refuses only past the pass's charge). Section 25's REJECTED sentence and its
  weakest premise are kept and marked CORRECTED. REJECTED: asserting only `pool.end === 'budget'` and relying on it
  alone; the walk's two roomLeft sites give the same POOL_ROOM_WHY, so without the pool-head count a design whose
  pass re-gate admitted and whose walk then ran out of room would pass. REJECTED: an `extendForget`-plus-`forget`
  variant (unknown to pool-head too), which would turn the mutants' red into `PUT`s; it changes the scenario only to
  change the red, and the count assertions already make the mutants red without it.
- W2 ("and the weekly run fits" mapped to the grant-request cap): true. THE CALL: the arm asserts from its own
  numbers that the pool answer's `pool.charge` equals the pass's charge (`{ objects: n, bytes: 0 }`, n the pass's
  request names) and that the pass's last `remaining` covers the gate's weeklyCost in both units with A equal to the
  charge. The section 2 walk keeps the item on this arm, not "in part": the fallback is a stub, but the clause is
  about the relay's room at the moment the pool run stopped, which these two assertions measure. REJECTED: running
  the real weekly take for the fallback to show it fits; it cannot be ok on poolfake (S15), and section 7 keeps
  poolfake unchanged.
- N1 (4.6's two figures for a `pass` rise): true. 4.6 now gives one rule per flag: `worstUpper` moves the pool part
  from 0 to 2 x UPPER, never from KNOWN.
- N2 (the gate comparison unwritten; S14's exact fit in bytes only): true. 4.6 states the closure admits iff the
  real roomLeft with zero charge and zero A admits (inclusive, both units), and S14 gains an objects twin with the
  `<` mutant in objects. REJECTED: a hand-written `<=` in the closure; calling roomLeft keeps the gate and the
  snapshot from disagreeing at the boundary.
- N3 (S9's final-record `sealed` assertion cannot fail): true. It is dropped, and each of the three rotation arms
  gains a failing-fallback variant (`{ ok: false }`, `manifestAsks: 0`), in which withRun leaves `sealed` as the
  ending wrote it, so the final record itself can show a kept seal. REJECTED: keeping the old assertion beside the
  new one; a line that cannot fail reads as coverage.
- N4 (the lock item names the wrong owner): true. The walk now names the manifest lock, manifestLockAt(tCtx) from the
  snapshot's own clock, and says that no c-slice test found pins it on a Sunday for a pool run (the nearest is
  backupsnapshot.test.js:1323, weekly only). REJECTED: adding a Sunday arm to d1; the lock is computed inside the
  snapshot from its clock, and a d arm would test c's code through a stub clock that d does not own. The gap is
  stated, not closed.
- N5 (S20's duplicate mutant; the lstat wrapper): true. The duplicate is removed, and the wrapper is specified as a
  copy on the stat's own prototype, with `isFile()` true as a premise.
- NIT (the engine.reachable.test.js path): true. The table row and S18 name it at the repo root.
- WEAKEST PREMISE OF THIS FOLD: that the mutants' red really is the `access` path. It is REASONED from the walk's
  source, not run: it rests on poolfake's pool-head route answering a demoted name as known (only `extendForget` is
  set), on headProof giving it run 1's lock, which must be below run 2's floor so the name reaches `short` and is
  re-extended, and on `demotedOnce` being seeded from the pass's demotions. If any of those reads is wrong, the
  mutants end some other way (a settle and `complete`, say). The arm's new count assertions (one pool-head request,
  two /extend requests) would still go red under any walk at all, so the mutants stay caught; only the written red
  path would be wrong again. A second, smaller one: the W2 assertion is close to true by construction in this arm
  (R is G, and G holds weeklyCost), so it catches a charge after R, not a tight room; a tight-room version would need
  a `remainingSeq` on /extend, which poolfake does not have.

## 27. Round 17 calls

Round 17 (0 BLOCKER, 0 WARNING, 0 CONVENTION, 5 NIT), all true and folded:
- N1 (the Sunday items with no owner): section 2 names backupsnapshot-poolmode2-10544.test.js:1108 as the nearest row
  and says no Sunday test was found; section 8 gives both Sunday items to d4.
- N2 (rounds 16 and 17 in the header): added.
- N3 (D10's line reference): backuptick.js:220-221, where the personActs comment and condition are.
- N4 (S4's harness): `probe()` alone, twice, over poolfake, in backuppoolswitch-10544.test.js, with exact call
  counts, an empty `seen` log and the grant mutant.
- N5 (S14's `<` mutants): written as hand-written comparisons in place of the roomLeft call.

## 28. Corrections from d1's implementation

d1's code and checks showed these places where the plan was wrong against the code or left a choice open. The full
record (the call, what was rejected, the weakest premise) is Baron's poolswitch-decisions.md; each is one line here.
- d1-1: backuppoolswitch requires roomLeft from backuppoolextend (section 4 corrected); 4.6 already said the closure
  calls it.
- d1-2: the memory release (4.9) is the return of one function, `poolRun`, not locals set to null; S21's mutants are
  the holders kept alive (on `ref`, or the whole answer returned). S21 is green with both controls held.
- d1-3: the probe checks remaining, the unknown name and a string period on the /extend answer before it sends
  pool-head; backuprun's admit guard checks the string period again. S3's string-test mutant is two mutants, one per
  site, each with its own arm.
- d1-4: a 404 is "not offered" unless its code is backup_off.
- d1-5: p, cur and the block are re-read after every pool-run attempt that does not end final.
- d1-6: `deps.poolTable` may be partial; it is merged over backuppooltable's exports.
- d1-7: a `poolLeftOut` answer on a pool write sets the run-level flag too; writeKeep then answers false.
- d1-8: S14's end-to-end arm runs the re-gate totals through the real roomLeft; S7's ALL UNKNOWN arm is the whole-run
  version.
- d1-9: S16's weekly comparison is a stub weekly ok with the tree's skip figures (the real weekly take cannot be ok on
  poolfake).
- d1-10: S7's "every chunk name of run 1's manifest" is read from run 1's pool PUT keys.
- d1-11: S6's three "ref.state set before the write" mutants are one (writeKeep); S12's catches and S7's two
  compaction arms each run in one test.
- d1-12: S9's staleIndex seed keys its index entry under the pair's owner (backupstate refuses any other key).
- d1-13: S16 drives runJob through a real personal enroll, so engine/backuprun-poolswitch-10544.test.js joins
  computerprint-5532.test.js's list of test files allowed a fake ioreg dump through `_testRunner`, as
  personalbackup-7404.test.js did (found by pre-pr).
