# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

VERSION 5.23 (written whole after nine design reviews, then rounds 10 to 32 edited in place); it replaces versions 1 to 4 (the review log keeps their history).
Three properties carry it:
- P1. A pool manifest names ONLY pool keys.
- P2. An object at a pool key counts only when the Mac KNOWS it holds exactly bytes this Mac sealed: its PUT answered
  200, or a HEAD (after a 412, or HEAD-first on a CANDIDATE) (kosmos-relay#1177) shows an ETag equal to the hex MD5, and a length equal to the size, of
  bytes this Mac sealed for that name. Nothing is ever trusted on a 412 alone. (The grant signs content-md5 and the
  bucket is SSE-S3, so a single-part PUT's ETag is its MD5; the drill confirms it.) Version 4's "accepted residual"
  is withdrawn: review 9 showed the upload key cannot delete a locked object, so trusting a 412 would have given its
  holder a lasting way to break a file.
- P3, stated honestly: per run, a listed chunk costs at most one upload (with today's uploader's same-name regrants on
  expiry, bounded by MAX_REGRANTS) and one extend, with two named exceptions: the stale retry's re-extend (5) and the
  extend of a HEAD-proved name (3); any other further trip for the same name in one run is an access fault. The
  gate (2e) charges every name whose cost it cannot know in advance at today's cost for that file. Per PERIOD, spend
  is gated by the relay's reported remaining allowance (2e, kosmos-relay#1178) before anything is spent.
- P4. THE POOL MAY MAKE A BACKUP CHEAPER, NEVER ABSENT. Every pool failure that is not settled within its run falls
  back to today's weekly path, unchanged in what it spends and what it decides, and needing none of the pool's routes: a failed probe of any kind makes
  that run weekly; an UNCHANGED answer (#12033: ok with unchanged, the walk's contentHash equal to the period's sealed
  one, so no manifest is needed) is a SUCCESSFUL ending for a pool run and a weekly run alike: no fall-through, no
  FAILURE mark, the run mark cleared (review 30). Only a pool run's unchanged ending counts as a clean pool run for
  accessFaultSince; a weekly one leaves it as it is. An unchanged ending in a period whose reason is choice, and whose
  stored manifest is a weekly one, sets the weekly-by-choice mark as a completed weekly backup would (review 31). THE
  HASH SEPARATES THE TWO KINDS (review 31): #12033's contentHash covers the weekly namingKeyId and files[].chunks; a pool
  manifest's hash also covers the POOL naming key id and its pool names, so a pool run never answers unchanged against
  a weekly manifest, nor a weekly run against a pool one; and a pool run's write drops `sealed` whenever a name of the
  run was demoted for any reason (sections 3 and 5), a rotation happened, or the pool bucket changed, as withRun already does for
  staleIndex and a bucket change, so its weekly fall-through never answers unchanged against a manifest that names a
  missing object or another bucket; ONE pool run that
  ends without a completed manifest or an unchanged answer (transient, access, abandon, any cause) FALLS
  THROUGH TO TODAY'S WEEKLY RUN IN THE SAME TICK (exempt from #12032's pacing and from the tick's backoff, since a
  laptop may never wake again that week; #12032 as built, PR #12033, has no such exemption: a run that sent a manifest
  request sets askedAt, so this slice adds an explicit fall-through flag that skips ONLY the 4-hour pacing, never the
  40 cap or the reservation of 4, and only when the count read before the pool run left room for both, 2c; the
  fallback RE-READS the period record (forPeriod on the state after the pool run's own write, never the pool run's
  copy), so its reservation and final write start from a count that includes the pool run's requests, review 23), and the rest of the period is weekly-mode, recorded in the state file, not said (poolswitch D7). Pool mode is admitted
  only when the weekly fallback is guaranteed to fit after it (2e), so the pool's own spend can never cost a period its
  backup. The pool's only stop is today's own (overAllowance), never a stop of its
  own making. The failed pool run's extends and uploads stay spent; 2e reserves room for them before the run starts. Its pending
  manifest, if any, is ABANDONED at the fall-through (no later run would resume it: the rest of the period is weekly);
  its PROVED names stay in the table for the next period (except after a rotation, whose table is replaced at the next MOVED). A FILL pass (2f) is the pool's only work in a period whose
  backup COMPLETED in weekly mode because the gate chose weekly (never after a failed pool run), and only in that
  period's last 24 hours. "Guaranteed to fit" is judged against the REMAINING allowance the relay reports
  (kosmos-relay#1178), never the Mac's own count, so another device on the account or an upgrade mid-period cannot
  make it false; the one residual is two devices running pool runs in the same hour.

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its switch is off).
PREREQUISITES, all before switch-on: relay#1172 and relay#1173 (merged); kosmos PR #12031 and kosmos-relay#1174
(readers); kosmos#12032 (Renet: unchanged skip within one period, 4-hour pacing, manifest-grant-request counter);
kosmos-relay#1175 (a storage-side condition); kosmos-relay#1176 (pool lists charge distinct names);
kosmos-relay#1177 (presigned HEAD for the caller's own pool keys); kosmos-relay#1178 (the remaining period allowance,
and the allowance itself, in the /extend and pool grant answers).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: each chunk is extended (one object, no
bytes) and the manifest names it at its pool key. Restore (#12031) and Work (relay#1174) read it.

## 1. What the Mac keeps
STATE FILE, pool block (every field listed, since writeSteps rebuilds from known fields only): epoch, memberKeyId,
namingKey, namingKeyId, bucket (null until the first answer that carries a URL under this key sets it), TABLE KEY ID (the
namingKeyId the table file was created for, written to the state only AFTER that file exists), and per relay period
(the period string from the probe's answer, or for a run that could not probe, from its manifest key; never the Mac's
clock): rotations, the weekly-mode mark WITH ITS REASON (choice: 2e chose weekly; or failure: any other cause), the
weekly-by-choice mark (this period's backup COMPLETED in weekly mode and the period's weekly-mode reason is choice,
set in the same state write that records the completed manifest, or in the write that records a weekly unchanged ending, which can only have matched a weekly manifest, by the hash separation; a weekly run made weekly only by an earlier run's choice mark,
then interrupted and completed later, still sets it; a reason never moves from failure back to choice), the pool-lists-used-up mark, the
fill-done mark; the POOL-RUN-STARTED mark {period, started, kind: run or fill} (2a; it covers a fill too); the
WEEKLY-TABLE mark {period} (below); ROTATION OWED (true or null, below); plus poolOffUntil and
accessFaultSince (kept across periods, cleared by a clean pool run). Every field is written, explicitly null when unset.
A POOL BLOCK NEVER FAILS A STATE WRITE (review 25: backupstate.js:331 refuses a block that would not read back, and
backuprun.js:225-228 turns that refusal into no backup): writing, a NON-KEY field that does not validate is written
null, ROTATION OWED is set, and the rest of the write goes ahead, while a KEY field that does not validate leaves the
whole block out of the write (never written null); reading, a malformed NON-KEY field reads null rather than dropping
the block (today readState drops a whole unreadable block, backupstate.js:273-274) and sets ROTATION OWED at parse, so
the breakers and the rotation history survive one bad field. A KEY field (epoch, memberKeyId, namingKey, and
namingKeyId, which must match namingKey as poolOf checks today, backupstate.js:205, the check that catches a damaged
key that is still 32 valid bytes; review 27) that does not read is never null in a block: the block is dropped as today, and the dropped block reads as a missing one (review 26: a kept block with a null namingKey
would reach backuprun.js:236 and fail the snapshot at backupsnapshot.js:766, so no backup, which P4 forbids; a dropped
block makes forEpoch build a new one, with a real key, exactly as today). A missing block with a table file present
reads UNKNOWN, not STRAY: ROTATION OWED is set at parse and carried onto the block forEpoch creates; a write that
holds no pool block (backuprun.js:141 before snapshotStep, and :156 when the switch is off) cannot carry it, and the
next parse finds the missing block again and sets it again, so it is not lost. The breakers and history of a dropped block are lost: a cost, never a backup.
NO LEDGER IS KEPT (review 15: another device on the account, or a Mac that upgrades mid-period, spends what a Mac's
own ledger cannot see). The allowance left is read from the relay (kosmos-relay#1178: the probe's /extend answer and
every pool grant answer carry `remaining: {objects, bytes}` and `allowance: {objects, bytes}` for the account and period). Within one run the Mac keeps
a RUNNING CHARGE in memory: every chunk of a grant, every name sent to /extend that it held as PROVED (the relay
charges names its rows had even if they come back `unknown`, and keeps charging a name whose row vanished
mid-request, backup.rs:1607-1608 and :1683-1690, so extend charges are never corrected down), and every manifest
grant's bytes, each added BEFORE its request is sent.
THE TABLE LIVES AT A FIXED PATH per org and member beside the state file (review 21: a downgrade's poolOf and
withPool, backupstate.js:201-206 and :375-377, keep only epoch, memberKeyId and namingKey, so a file name kept in the
block would be lost with everything else). Readings, from the file at that path and the block:
A table is FOR the naming key TABLE KEY ID names (review 22: the readings must say whose table it is). UNKNOWN is
taken WHEN THE STATE FILE IS PARSED (poolOf, every run, before any write: the first write comes early, backuprun.js:141,
:156 and :225, and section 1 has every write put every field in, so by 2d the absence is gone, review 23):
- UNKNOWN: the parsed block lacks any of the new keys (a downgrade rebuilt it; null is not absent), or there is no
  block (never written, or dropped for a bad key field), and a table file is at the path. ROTATION OWED is set in memory at parse time, so every state write of that run that holds a pool block carries it (one
  that holds none leaves the reading to the next parse, which finds it again)
  (that write may have no relay period, so it sets no period mark).
The rest are taken at the start of 2d, AFTER the rotation triggers: ROTATION OWED, MISSING and MISMATCH are judged
first, and once one fires the run rotates and goes on weekly, taking no reading that creates a table (review 25: a
changed member key both sets ROTATION OWED and makes forEpoch's new block read MOVED). Otherwise, in this order:
- MOVED: TABLE KEY ID is NON-NULL and differs from the block's namingKeyId (forEpoch made a new block for a new epoch,
  which copies TABLE KEY ID, or a rotation's state write landed and its table did not). The old table is replaced by
  an empty one for the block's key, then TABLE KEY ID is set: NO rotation, nothing counted (a rotation is counted
  once, in its own state write).
- FRESH: no table file at the path and TABLE KEY ID null or absent (the slice (i) block, or a Mac whose first runs
  wrote marks before any table existed): an empty table is created (file first, then TABLE KEY ID), no rotation.
- ADOPT: a table file whose header matches the block (namingKeyId, epoch, memberKeyId) while TABLE KEY ID is null (a
  crash between creating the file and recording it): TABLE KEY ID is set, no rotation.
- STRAY: a pool block whose TABLE KEY ID is null and a file whose header does not match it (a table no recorded key owns): replaced
  by an empty table for the block's key, then TABLE KEY ID is set, no rotation (as MOVED).
- MISSING (a rotation trigger): TABLE KEY ID equals the block's namingKeyId and no file is at the path.
- MISMATCH (a rotation trigger): TABLE KEY ID equals the block's namingKeyId and the file's header names another key,
  epoch or member.
- MATCH (the ordinary case): TABLE KEY ID equals the block's namingKeyId and the header matches: the table is loaded as
  it is.
ROTATION OWED is a rotation trigger (below), carried out at the start of 2d. Its sources, the whole list: an UNKNOWN
reading; a table load whose body fails to PARSE or validate (not a deadline, and not a read error such as EMFILE or
EIO, which are caught failures: a laptop asleep or a busy disk discards nothing), set in the same write that records
that run's weekly mark, or in a fill, in the write that ends it (which exists even when no run mark was written); a table load that throws
mismatch (the header changed between the reading and the load; poolswitch D11); a table load that throws toolarge, at
the caller's byte cap or past one read or one string (no later load can succeed; poolswitch D12); the seal cap (below); a member key id that differs within an epoch (below); and a pool block
field that does not validate (section 1).
NAME TABLE, its own file (mode 0600; older builds never touch it). A header names its namingKeyId, epoch and
memberKeyId; a header that does not match the state file's block is handled by the table readings above (MOVED, STRAY or MISMATCH), never read as a table. The new key is written to the
state file BEFORE a new table is started. Body: an append-only journal, every append on a fresh line (a torn last line
is dropped; a CANDIDATE append is flushed to disk before its PUT), compacted atomically (temp file, then rename); in a pool run, at its successful end only (poolswitch D4); in a fill every
5 minutes and at the end (d3 decides); BEFORE the state file records the run's completed manifest; in a weekly run only after that
record (below). Per name (raw 32 bytes):
- CANDIDATE { seals: up to 4 of { md5, size, period written } }: a seal is APPENDED just before each PUT of that name
  (never per batch, never replacing an earlier seal, and never twice: a retry or regrant of the same sealed bytes
  adds nothing), since each seal is randomized (backupformat.js:157-159) and any
  earlier one may be the object S3 holds;
- PROVED { md5, size, lock }: P2 holds for that seal. A seal proved by its own PUT's 200 takes that grant's lock; a
  seal proved by a HEAD (which cannot read the lock) takes `retain_until_for(end of the seal's period)`
  (backup.rs:498-500), a safe lower bound, and so is extended whenever that is before this run's manifest lock.
A name is never dropped while it is a CANDIDATE with seals: `unknown` or a missing object turns a PROVED name back into
a CANDIDATE carrying its proved seal.
Also in the table: the STAT CACHE. Per file: path, size, mtime, ctime, inode and the SCAN KEY -> its chunk count, its
sealed bytes, and its pool chunk names, or a SKIPPED verdict (0 objects, 0 bytes). The listing must carry mtime and ctime,
taken at listing time (today it keeps only path, dev, ino and size, backupsnapshot.js:322). The SCAN KEY is a hash of the
root's keepKeys (:1025-1028), the file's lineBlocks flag (root config, :601, which decides SKIPPED or stored,
:1031-1033), maxText, a KNOWN-SECRETS SIGNATURE (an HMAC under the pool block's naming key, poolNamingKey, never the per-period
weekly naming key of backupsnapshot.js:1047, of the set setKnownSecrets holds,
secretmask.js:58-109, which server.js reloads every few minutes, :37785, and which decides what mask withholds; never
a plain digest of secret values; the set can be reloaded between the walk's await pause() turns, so each entry records
the signature in force when that file was masked), and a SCAN RULES HASH: a build-time hash of the source files that decide the stored
bytes (engine/backupscan.js, backuppdf.js, backupoffice.js, backupformat.js, secretmask.js and their helpers, and
backupsnapshot.js itself, which holds keptKeys :378, scanLineBlocks :397, the cut at the last newline :1016-1022 and the
over-twice-size skip :1043; a test lists them and fails when a file that scanFile or those functions reach is missing).
The scan key exists because the chunked plaintext is the redacted copy, not the raw file (:1036-1040); no such version
exists today, so it is new (review 18). An entry whose scan key differs reads as unpredicted (review 17). Cost,
stated: a known-secrets set that changes often unpredicts every entry each time, so such a Mac stays weekly. EVERY completed run with the switch on, weekly runs included, writes each listed
file's entry WHOLE (any write replaces the entry: a new stat or scan key never keeps old names): the chunk count; the
sealed bytes, computed for every piece, reused or not, as 4 + 32 + frameSize(piece.length) + 16 through a helper
exported from backupformat.js (a reused chunk is never sealed, so no seal size is at hand); and its pool names, which
the walk already computes for every piece that reaches chunking when a naming key is set (poolOn and forEpoch,
backuprun.js:219-236; :1049 names each piece before the reuse continue at :1050). Today they go into ONE Set for the run
(backupsnapshot.js:745), which backuprun.js:176 drops: the walk must keep a per-file array beside `names` at :1046-1049;
a file skipped before chunking (:1016-1043) gets none. A
weekly run thus records names it has PREDICTED, never PROVED: a name with no PROVED table entry costs today's cost in
2e and is uploaded by the fill (found while folding review 17: without weekly entries the fill, judged by known cost,
never starts; review 18: an entry must never read as all-PROVED for lack of names). An entry written with no naming key
cannot carry a scan key (its known-secrets signature needs poolNamingKey), so such an entry is UNPREDICTED: upper bound
in both the worst case and the full weekly cost. Entries are recorded only when the signature read before and after
the file's scan is the same (a lineBlocks file is masked block by block with await pause() between, :408). ENTRY
BUILDING IN A WEEKLY RUN IS CAUGHT TOO: a throw while building entries (scan key, signature, seal sizes, the per-file
name arrays) drops the run's entries, never its backup. A deterministic skip verdict writes SKIPPED:
scanFile's (a compressed or refused file, engine/backupscan.js compressed()) and the walk's own (text over maxText,
backupsnapshot.js:1033, MAX_TEXT 4 MiB at :74; a line too long, :405; a redacted copy over twice the size, :1043; a keepKeys file that
could not be read, :1027-1028; a lineBlocks file with no whole line yet, :1020); a transient skip (grew, unreadable)
writes nothing. EVERY STAT CACHE AND TABLE STEP IN A RUN THAT IS WEEKLY BEFORE 2d (switch off, pool off, a failed probe, a period
already weekly) IS ADVISORY AND COMES AFTER THE BACKUP. A run that reaches 2d loads the table for prediction and the
gate under its POOL-RUN-STARTED mark (2a), caught: a throw there makes the run weekly (today's pre-check), a crash is
bounded by that mark (its period goes weekly). A HANG is not (review 21: backuptick.js:189-191 skips every tick while
state.running is true, with no timeout), so every pool and table step is asynchronous, does bounded work per turn
(yielding every few thousand lines or names), and checks a wall-clock DEADLINE (table load and compaction 5 minutes
each, the whole pre-gate stretch 10 minutes); a step past its deadline ends as a caught failure, and the run falls
through to weekly. If 2e then chooses weekly, its ending clears the run mark in the write that records the choice, and
its own later cache writes follow the weekly rule below. Residual, stated: a synchronous infinite loop in that code is
bounded only by an app restart. Such a weekly run keeps its
entries in memory and touches the table (load, write, compaction) only after the state file has recorded its completed
manifest or its unchanged answer (that run's final state write), so no table code can stand between a weekly run and its backup; each step is caught, and on any error the
run skips its cache writes. A WEEKLY-TABLE mark {period} is written before that table step and cleared after it; a
leftover one turns off weekly table writes for the rest of its period (a hang, a crash or a kill there can repeat at
most once a period). A WEEKLY RUN NEVER ROTATES: a missing table, a header mismatch or an UNKNOWN block makes it skip
its cache writes, and the rotation waits for the next run that could be a pool run (P4; tests throw from, and kill
inside, the table in a weekly run, and the backup completes and is recorded). Each compaction keeps stat cache entries
only for paths listed by the run whose entries it is writing (else by the last completed run), so the cache is bounded
by the tree and a pool run's own new files are never pruned. A file listed again with a different stat drops its entry. Also the last completed manifest's distinct names, and the pending manifest (5), which exists only inside
the run that saved it: any pending manifest found at the start of a run is discarded.
Cap at indexCapFor plus the stat cache's names for PROVED entries. Eviction of a PROVED entry KEEPS its seal (about 20
bytes) as a CANDIDATE. A seal is dropped ONLY when /extend or the HEAD route answers `unknown` for its name: the purge
deletes an object before it forgets its row, so no row means no object (backuppool.rs); time alone never drops a seal
(the purge may be a dry run, or keep a chunk behind ladder weeks or a restore hold). Seals have their own cap, four
times indexCapFor; at that cap a HEAD pass over the oldest seals' names drops the `unknown` ones, and if the table is
still at the cap the rest of the period is weekly-mode and ROTATION OWED is set, so the next run that reaches 2d (in
the next period, since this one is weekly) rotates. Eviction picks PROVED entries by OLDEST
lock and never a name of the last completed manifest, the pending manifest, or this run's predictions.
ROTATE: a new naming key, bucket set to null and rotations + 1 in ONE state write. That write also clears the run mark
and records the period's weekly mark (reason failure). It creates NO table: the next run that reaches 2d reads MOVED (or STRAY, after an UNKNOWN rotation)
and starts the empty one, so no table code stands between the weekly path that follows and its backup (review 23). A
rotation found in a pool run's walk ends that run with no manifest and it falls through to weekly in the same tick
(P4); a rotation at the start of 2d does NOT end the run: it goes on as today's weekly path in the same tick. Rotation
happens only when: the member key id differs from the block's within the same epoch (a corrupt block; within an epoch it never changes; it is compared with the STORED block BEFORE forEpoch runs, since forEpoch already makes a new naming key for a changed member key, backupstate.js:366-372, which would otherwise read MOVED and count nothing; review 23; the comparison only SETS ROTATION OWED in memory, kept by every write as an UNKNOWN reading's is, and 2d acts on it like any other, so a weekly run never rotates and no period is needed before the probe, review 24); the table reads MISSING or MISMATCH (above); an answer carrying a URL
(a grant, an extension, or the manifest grant, which answers otherBucket, backupupload.js:605) names another bucket
than the block (checked before anything is recorded; the run ends and the rest of the period is weekly-mode); a HEAD
that ANSWERED 200 with an ETag or length matching none of the name's seals (3); or ROTATION OWED is set (its sources are listed
once, above). MISSING, MISMATCH and ROTATION OWED are acted on AT THE START OF 2d, before the table load,
by any run that reaches 2d (a weekly run never rotates); like every rotation, that makes the rest of the period
weekly, counts toward the 28-day breaker, and clears ROTATION OWED in the same write as the new key. A table load that
throws while parsing sets ROTATION OWED (above), so a corrupt body recovers at the next run that reaches 2d. An EPOCH
that differs from the block is not a rotation: it is today's otherEpoch case (the Mac's key step is stale), handled
as today, and the run is weekly-mode. When the key step moves to a new epoch, forEpoch (backupstate.js:366-372) makes
a new block with a new naming key (copying TABLE KEY ID, so the next 2d reads MOVED and starts the new table): that is not a rotation and does not count
toward the breaker. forEpoch and withPool (backupstate.js:370 and :376 today rebuild even a KEPT block from three
fields) must return a KEPT block (same epoch and member) WHOLE, and give a NEW block every field of the old one except
epoch, memberKeyId, namingKey, namingKeyId and bucket: the marks of EVERY period it holds, at most the last 8 (as the rotation history; older ones are dropped at every write; forEpoch runs before
the probe, so the relay's period is not known there; the run mark and WEEKLY-TABLE mark included, review 25), the rotation history, ROTATION OWED, poolOffUntil, accessFaultSince and TABLE KEY
ID (review 24), since the
relay counts one allowance per account and period, not per epoch (take_quota is keyed by period); the copied block
is written with every field present, so it never reads UNKNOWN. CIRCUIT BREAKER: every PUT 200's ETag is compared with its seal's MD5 (the premise of P2,
checked on every upload, not only by the drill); a mismatch leaves that name a CANDIDATE, ends the run (falling
through to weekly, P4) and turns the pool off for 7 days, recorded in the state file, not said (poolswitch D7). ROTATION
HISTORY keeps the periods of the last 8 periods' rotations; a second rotation within any 8 periods (consecutive ones
included) turns the pool off for 28 days, recorded in the state file, not said (poolswitch D7); the rule is judged only when a rotation happens, never at the gate (churn near the seal cap rotates slowly, and must not recur
unseen). The circuit breaker needs putOne to return the 200's ETag header
(today it cancels the body and returns none, backupupload.js:357). After a
rotation the rest of the period is weekly-mode (P4); the full upload under the new key happens in the next period.
Stated cost: ROTATE makes no table, so the weekly runs after it record no stat entries, and the next period's first 2d
starts from an empty table and gates on upper bounds; a tree too large for that runs weekly and fills. That costs
more and loses no backup (review 24).

## 2. Before anything is spent, in order
EVERY POOL STEP BEFORE AND AT 2e IS CAUGHT (review 27 and 28): consuming a leftover run mark, reading poolOffUntil
and the period's marks, the probe, 2d's table step and the gate each run in a catch, and any throw makes this run
weekly-mode (the run's backup goes on as today; a throw there would otherwise reach backuprun.js:166-167, no backup); a
throw after the run mark is written clears it and records weekly, reason failure, in one write. Null period records
read as no records, and a null mark as unset. A state write that left the pool block out (a key field failed
validation, a code bug, since forEpoch always builds valid ones) also left out the run mark and any rotation: the write
returns a poolLeftOut flag, and on it the run drops its in-memory block and passes NO poolNamingKey to the snapshot for
the rest of the run, so a bad in-memory key can never reach backupsnapshot.js:766; it spends nothing on the pool and
goes weekly (review 28 and 29).
a. Weekly mode (today's path, unchanged in what it spends and decides) if the switch is off or poolOffUntil is ahead. A POOL-RUN-STARTED mark
   {period, started, kind: run or fill} is written to the state file ONCE 2c PASSES (after the probe, 2b, which gives the period),
   at the start of 2d, before its rotation triggers and readings, by every run that reaches 2d, and by a fill (kind fill) as 2f says; every ending clears it IN THE SAME STATE WRITE that
   records its consequence (the weekly-mode mark of a fall-through included, so a kill between the two cannot lose
   either). A mark found at the start of a later run (a crash or kill no ending saw; one engine process runs, so it is
   never live, backuptick.js:188-191) is consumed in one state write: its period is marked weekly-mode with reason failure ONLY if the
   period has no reason yet (a recorded choice is never replaced), and the mark is cleared. Only runs that reach 2d, and
   fills, write the mark; a run weekly before 2d never does. It is NOT an
   access fault (review 16: an app update or a shutdown mid-run would otherwise turn the pool off): a crash loop in
   pool code costs at most one run a period, after which the period is weekly, so the backup is never absent and no
   breaker is needed. A leftover mark from a fill (kind fill) is consumed with no further effect: its fill-done mark
   was written before it (2f). Nothing else reads it.
b. The probe, spending nothing, on every run with the switch on (weekly runs included, so each knows its period): /extend of one fresh random 64-hex name (answered `unknown`). Its answer gives the
   PERIOD this run uses everywhere; the marks are keyed by it. Then weekly
   mode if the period is marked weekly-mode or pool-lists-used-up; once a period runs weekly it stays weekly. The
   MANIFEST LOCK is computed from that period by the rule the manifest grant uses (backup.rs:495-497), not from the
   probe's `retain_until` (which /extend computes from now, and which in a week's last 24 hours is next week's,
   backup.rs:482-488 and :1669); a Sunday test pins it. The probe's `epoch` is compared with the block's: a mismatch is today's
   otherEpoch case (one rule, see section 1), never a rotation. Pool-off for a day only on code `backup_pool_off`, the
   tunnel's exact refusal `does not sign POST "/v1/org/backup/extend"` (crates/tunnel/src/coordinator.rs:882), or a
   404 with no `backup_off` code; that run goes on in weekly mode. The probe also asks the HEAD route (#1177) for the
   same random name (answered `unknown`, spends nothing); not offered, a connector that does not sign it, or 409
   `read_needs_escrowd` (the relay holds an org key in process, content.rs:856-859) is pool-off the same way. The
   probe's `remaining` (#1178) is the allowance 2e gates on; an answer without it is pool-off for a day. Anything else (transient, `replayed` after one fresh signature, any other refusal): this run is
   weekly-mode (P4); the probe never stops a backup.
c. #12032's rules, with the probe's period, which must EQUAL periodOf(now()) (#12033 keeps its count in the Mac
   clock's slot, backuprun.js:199-204; if the two differ, near Monday under skew, this run is weekly-mode and sets NO
   period mark and skips its cache writes (so no WEEKLY-TABLE mark either), so one skewed run never costs the week, and the count 2c reads is the one slot #12033 enforces,
   review 23 and 24): the 4-hour pacing, at most 40
   manifest grant requests a period (the unchanged skip within the period is #12033's too, but it is not a pre-check:
   it is decided after the walk, just before the seal, and is a successful ending, P4); pool mode also needs the count plus 2 * (MAX_REGRANTS + 1) = 8
   within the 40 (uploadManifest asks up to MAX_REGRANTS + 1 = 4 grants, backupupload.js:86 and :762; #12033 refuses
   a run when manifestAsks + 4 > 40, and moves a run's count to the relay's next week through chargedPeriod; the
   fallback's re-read sees the count after any such move), so the pool run and its fallback can each use all four.
d. Listing as today. PREDICTION: every listed file whose stat and scan key match the stat cache predicts its cached names (UNKNOWN
   names predict nothing and the file is unpredicted; SKIPPED predicts no chunks).
e. The gate. TODAY'S PRE-CHECK, unchanged, in its own units (for a company, chunksMax and the byte bound,
   backupsnapshot.js:886-919; for a plan, file bytes and average chunk counts, :895), decides as it does today, with
   no pool discount (poolswitch section 2: the discounted pre-check is dropped from d, and c2c's undiscounted
   pre-check stands, poolmode D2). POOL MODE is then decided in the RELAY'S units
   (objects and sealed bytes), the same for a plan and a company: a file's upper bound is chunksMax(f, maxFile)
   objects and sealedMax(2 * size) + chunksMax * 4148 bytes (the shape of backupsnapshot.js:916, used here for both
   kinds; a plan's pre-check uses averages, :889-895, so it is not a bound). The pool run's WORST CASE is: for each
   file, its upper bound if not all PROVED, else one object per short-lock name; plus one object per listed name for
   the stale re-extend (5); plus 8 times the MANIFEST BOUND, 2 x (MAX_REGRANTS + 1), each re-grant charged and each
   replayed delivery charged twice (poolswitch D5, as poolseal :878 asks). The manifest bound is
   worked out from the listing, never the JSON budget (0.8 x 192 MiB for a plan, backupsnapshot.js:96, backupupload.js:82,
   would make four of them about 640 MB), in the shape of today's cost().manifest (:851): 1024 fixed bytes, plus for
   each listed file its entryBytes and the per-chunk key charge for its predicted or upper-bound chunk count, plus the
   entryBytes of every listed skip record (:878, up to MAX_SKIPPED 100000 at :97) and a redaction-record allowance per
   file, all sealed (sealedMax). TODAY'S FULL WEEKLY COST is, per file, its KNOWN cost when
   its stat and scan key match the stat cache (the entry's chunk count in objects and its sealed bytes: chunking is content-defined and a seal's size depends only on its plaintext's length, so a re-seal under a
   week key costs the same), else its upper bound; plus 8 times the same manifest bound, at the weekly key length (the
   relay charges each grant's size, backup.rs:1380-1393, the fallback's uploadManifest may ask four times, and a
   replayed delivery is reserved twice; poolswitch D5 and 4.6). (Review 16: the upper bound alone is about 8 times
   the real chunk count and 2.26 times the bytes, and shut most trees out.) Residual, stated: a file edited with its
   stat kept (already a residual in section 3) can cost its fallback a little more than known; then the relay's 429
   refuses the fallback and that period's backup waits (the one place P4 rests on a residual, stated here). POOL MODE only if: worst case + full weekly cost both fit in the probe's `remaining` (#1178); else weekly
   mode, exactly today's pre-check. So the gate refuses nothing today's pre-check would accept, and a failed pool run
   leaves room for its weekly fallback whenever today's pre-check would accept that fallback; for a tree today's
   pre-check already refuses (a company tree past its bound, :916-918), P4's baseline is that same refusal. A tree too big for both runs weekly, and fills the pool by 2f. Residual,
   stated: a tree whose all-PROVED worst case plus its full weekly cost does not fit the period's whole `allowance`
   (#1178) in objects or bytes never fits pool mode, however much is filled (an extend costs an object, as an upload
   does: roughly, more than half the object allowance in chunks, or more than half the byte allowance); 2f skips such a
   tree, so nothing is uploaded for a pool it can never use.
f. FILL PASS (the bootstrap; review 14 showed weekly runs alone never create a pool object, so without it a tree over
   about half the allowance would never enter the pool). Only when ALL hold: the switch is on and the pool not off; this
   period's backup COMPLETED in weekly mode because 2e chose weekly (never in a period whose pool run failed, and never
   in a period marked weekly for any other reason); the period ends within 24 hours (the probe's period gives its end);
   the period has no fill-done mark (all from the state file, none from the table). Once, after that tick's backup, in
   this order: a SECOND PROBE (the backup has spent since the run's probe), and no fill unless its period equals the
   eligible period (a tick ending past Monday never fills the new period before its backup); then the fill-done mark,
   keyed to that period, in its own state write, so a kill can never repeat the fill; it is written FIRST, before
   anything that touches the table (review 27 and 28: a crash in a table load, the residual test's included, must not
   repeat every tick of the last day; the fill-done mark spends nothing); then the fill judges the rotation triggers as
   2d does (review 26): if ROTATION OWED is set, or the table reads MISSING or MISMATCH, it does not fill (nothing
   spent) and leaves the rotation to the next run that reaches 2d, since a fill under a key that run throws away would
   lock objects nobody can use; otherwise it takes its reading (MATCH, MOVED, FRESH, ADOPT or STRAY) and loads the
   table ONCE; then the residual test on that table (the tree is not one 2e's residual excludes, judged with every
   file's KNOWN cost, after the tick's backup has recorded it; if it is, no fill, nothing spent; review 29: after a
   MOVED, FRESH or STRAY reading the table is empty, so the residual judges with upper bounds and usually says no fill);
   then the run mark (kind fill) before the first spending request (a table parse failure in the fill sets
   ROTATION OWED in the write that ends the fill, since a fill records no weekly mark); then it
   seals and PUTs pool chunks for files that are not all PROVED, in listing order, exactly as the walk's "Otherwise" arm
   (seal journaled, pool grant, PUT, 412 to HEAD, HEAD-first on a CANDIDATE), and writes NO manifest; it writes stat
   cache entries (section 1). Its budget: the second probe's `remaining` minus one eighth of its `allowance` (#1178), in objects and
   bytes, re-read from each pool grant's `remaining`; it stops before any grant that would pass it. Residual, stated: a
   person who changes more than that eighth in the period's last day waits for Monday's backup for the rest, the
   period's backup having already completed. Every fill ending clears its run mark. Inside the fill the walk's
   rules hold: a HEAD 200 matching none of a name's seals rotates (the rotation and its breaker as section 1, and no
   second key in the period, since the next run is the next period's), a PUT 200 ETag mismatch is the circuit breaker,
   an access fault sets accessFaultSince. A transient or a 429 simply ends it. Each later period proves what the fill
   uploaded, so the worst case shrinks until pool mode fits.

## 3. The run
EXTEND PASS (no plaintext needed): predicted names that are PROVED with a lock before this run's manifest lock, in
/extend calls of at most 500; every retention request of an answer is sent (with section 4's checks) before the next:
- retention 200: the new lock is journaled.
- /extend `unknown`, or retention NoSuchKey: the name becomes a CANDIDATE with its proved seal (the walk HEADs it
  first, as any CANDIDATE; for `unknown` that HEAD answers `unknown` and the seal is dropped). A retention 403 AccessDenied on SOME names of an answer while
  others answer 200 is read the same way (S3 refuses a missing key with 403 when the key cannot list the bucket,
  deploy/backup-account-setup.sh policy_doc; the drill confirms); 403 on EVERY name of an answer of two or more, on
  two or more requests that are every request of the pass so far, on the pass's only request, or any 403 in a pass
  that also got NoSuchKey, is an access fault (slice c1). Otherwise a single 403 never ends the pass early.
- transient (putOne's classes, backupupload.js:336-372: expiry, RequestTimeTooSkewed, RequestTimeout, IncompleteBody,
  5xx, 429, a timeout, a lost answer): the run ends and falls through to weekly in the same tick (P4), nothing changed
  for that name.
- an ACCESS fault (AccessDenied not expiry by the rules above: two or more, or the pass's only request; any other
  4xx, a 3xx, a failed section 4 check): the run ends, nothing changed, accessFaultSince is set (if unset).
- /extend 429 `backup_quota`: the pool run ends and falls through to weekly (P4; 2e reserved its room).
RE-GATE after the extend pass: every name it turned back into a CANDIDATE now costs today's cost for its file, and 2e
is computed again with them; if pool mode no longer fits, the run ends before any upload and falls through to weekly
(the extends spent were in the reserved worst case). The walk then keeps a RUNNING CHARGE against the RE-GATED worst case, and ends the run (falling through to weekly) before any grant or extend that would pass it, so a demotion
in the walk can never spend the fallback's room. The running charge includes the manifest phase (section 5's stale
re-extends and the manifest grant), which 2e's worst case reserved; each pool grant's `remaining` (#1178) is compared
too, and a `remaining` below the full weekly cost ends the run and falls through.
Any of these endings makes the rest of the period weekly-mode (P4). THE ACCESS RULE, stated once: accessFaultSince set
in one period and an access fault again in ANY LATER period before a clean pool run (from a pool run or a fill) turns the pool
off for 7 days, recorded in the state file, not said (poolswitch D7). A clean pool run clears accessFaultSince.
WALK (reads every listed file, as today; prediction never replaces reading). For each chunk name:
- PROVED with a lock at or after the manifest lock: listed. Nothing spent.
- PROVED with a shorter lock (predicted wrongly, or a returning chunk): an in-walk extend, batched at most 16 names with
  their sealed bytes held (at most 64 MiB at 4 MiB chunks); outcomes as the extend pass, except `unknown`/NoSuchKey seal and upload from the held bytes.
- A CANDIDATE with seals: HEAD first (free). A match proves it (as below, then extended if short). `unknown` drops the
  seals and goes on as a new name. Any other HEAD answer that is not a 200 (404, or 403, which is what a missing object
  gives a key that cannot list, deploy/backup-account-setup.sh policy_doc) is read as POSSIBLY ABSENT: a new seal and
  PUT, which is safe because the PUT is If-None-Match. If that PUT then answers 412 and the HEAD still answers 403, it
  is an access fault. At 4 seals the oldest is set aside (not dropped) only after a possibly-absent answer, and dropped only once the
  replacing PUT answered 200 or a HEAD settled it; a HEAD 200 is compared against set-aside seals too. HEADs are
  batched (at most 500 names a call), a URL within 60 seconds of its `expires_at` is fetched again before use, and a
  403 counts as possibly absent only from a URL used within its life.
- Otherwise: seal, append the seal {md5, size, period} to the name's CANDIDATE entry (flushed), pool grant (`pool`
  entry), PUT to `<org>/<member>/<epoch>/pool/<name>`:
  - stored (200): PROVED.
  - retry: the same URL while the grant lasts; expired: a new grant for the same name; both as today's uploader.
  - 412, whatever the cause (a lost 200 in this run, a killed earlier run, a returning chunk, a planted object): HEAD
    (#1177), its URL checked like section 4 (https, the block's bucket's S3 host, the exact pool key, method HEAD, the
    query exactly the SigV4 set, no redirect followed). Outcomes:
    - 200 with ETag (quotes stripped) equal to the hex MD5 of ANY of the name's seals, and Content-Length equal to
      that seal's size: PROVED with that seal (then extended if its lock is short).
    - 200 matching none: ROTATE (an object this Mac never sealed is at its key).
    - 403 (the PUT's 412 says the object exists, so a 403 is not "possibly absent" here): an ACCESS fault, as above.
    - anything else (transient, not offered, `unknown` for an object S3 holds): the run ends with the seals
      kept, and by P4 the rest of the period is weekly-mode (not offered also sets pool-off for a day).
  - refused (any other): an ACCESS fault, as above.
Residual, stated: a file edited with its size, mtime, ctime and inode all kept wastes one extend per predicted chunk.
The manifest goes through uploadManifest with the lowest lock of its PROVED names as its floor (backupupload.js:786),
so its lock can never end after a listed chunk's; a period change during the run ends it as newPeriod, as today
(backupsnapshot.js:1109).

## 4. Exact checks on a retention request
The expected XML is built byte for byte from `retain_until` (backup.rs:1508), Mode COMPLIANCE; content-md5 is that
body's MD5; RetainUntilDate at or after this run's manifest lock and within the PUT ceiling (checkOne, 29 to 39 days);
host and bucket are the block's bucket and the path the exact pool key; signed headers exactly content-md5,
content-length, host; the query exactly the SigV4 set plus `retention`. Matched by key, never by position.

## 5. The manifest and its pool list
The manifest carries the pool naming key and its id (backuprestore.js:102-115). `pool_count` and the list are its
DISTINCT pool names (db.rs:17271). The PENDING MANIFEST is saved the moment the manifest PUT answers 200 (it cannot
be re-PUT: its sealed bytes and grant are gone; a kill between the 200 and the save costs one manifest grant, counted
by #12032): { manifestKey, period, epoch, memberKeyId, bucket, names (the distinct names of the manifest object this run sealed; eviction never takes one, slice a3),
poolCount, lastRecordedBatch, the run's stat entries }. Batches of at most 900 names
(64 KiB signed-body cap; a test asserts the largest fits), one in flight, each signed afresh; `replayed`: sign again and
send; a resume starts after lastRecordedBatch. Outcomes:
- recorded: on; COMPLETE when the relay counts the list complete. Only then: the last completed manifest, its names and
  the stat cache are recorded (in the table, then the state file). On an unchanged answer instead: the stat cache alone
  (the last completed manifest stays the earlier one).
- `backup_pool_stale`: extend that batch's names (two /extend calls: 900 > 500), send every retention request, retry
  once. Any name `unknown` or NoSuchKey: it becomes a CANDIDATE with its proved seal and the manifest is ABANDONED;
  a second stale: ABANDON, and that batch's names become CANDIDATES with their seals (the next run HEADs them).
- `backup_pool_budget`, `backup_bad_size`, `backup_bad_hash`: ABANDON.
Every ABANDON, and a transient here, ends the run without a completed manifest, so by P4 the rest of the period is
weekly-mode: an abandon can never repeat hourly until the period's 40 grant requests are gone.
- `backup_pool_off`, or a connector that does not sign /manifest-pool: ABANDON, pool-off for a day.
- `own_lineage`, `org_consent_changed`, `backup_not_member`: ABANDON, end with today's reason for that code.
- transient: the run ends and the pending manifest is abandoned; by P4 the rest of the period is weekly-mode.
A pending manifest is resumed only within the run that saved it (after a `replayed` or a stale retry); every ending
without a completed list abandons it, so nothing waits on it and it never blocks a weekly-mode run.
The manifest grant and the manifest PUT keep today's outcomes (uploadManifest): otherBucket as above (rotation, weekly
for the period); outlastsChunks, unsure, a refused PUT: the run ends as today and, by P4, the period is weekly-mode.
The manifest grant's 429s are told apart by message: pool lists used up marks the period (then weekly); manifests or
bytes are overAllowance as today.

## 6. Company backups
Same switch and code; a company bucket is pool-off on the relay today (2b). Company runs journal like every run.

## Weakest premise
That a single-part PUT's ETag is its MD5 on the real bucket (the drill), and that the storage holds a verified object
unchanged for its lock (#1175). Third: that rotation is rare; if a fleet rotates often, the pool should stay off.

## Order of work
a. backupstate: the pool block's fields; the name table (header, journal, compaction, cap, stat cache, pending).
b. backupupload: pool grants and PUTs (412 to HEAD, never "present"), /extend and retention (section 4), HEAD (#1177),
   /manifest-pool batches and outcomes.
c. backupsnapshot: prediction, extend pass, walk (section 3), manifest (section 5), rotation. Today's keyProblem
   refuses a key whose period segment is not this period: pool keys need their own check (as restore's #12031 did);
   parseGrant reads `uploads` only and refuses a key an earlier grant in the run gave (backupupload.js:314): pool grants
   answer in `pool_uploads`, and a same-name regrant on expiry returns the same pool key, so both need explicit
   handling.
d. backuprun and backuptick: the switch, section 2. d comes after c3b (until c3b a second pool run in a period that
   completed one is refused at input and falls through, sealing one extra weekly manifest). d also owns the stat cache
   writes of WEEKLY runs with the switch on (section 1, STAT CACHE: every completed run writes each listed file's entry
   whole); c3a writes them only on a complete pool list and c3b only on a pool unchanged, and d loads the table they go in.
   Memory gate (Baron 01-01, from c2c M1; restated in c3a, poolseal-10544.md section 8): d may not turn pool mode on
   until the heap is under 1 GiB at BOTH (i) the walk's end on 500,000 files x 3 names (c2c measured 1601.8 MiB there,
   1085.2 at the gate; this tree passes MAX_POOL_PER_MANIFEST and never reaches a manifest) and (ii) the MANIFEST PHASE
   PEAK at the just-fits tree of each shape (1 name a file and 3 names a file, each the largest that reaches a complete
   list under the real plan JSON budget; c3a's M2 names both trees and their figures), the higher of the two, in heap
   used plus external (M2 also reports each apart). Before M2, c3a expected (ii) over 1 GiB (the just-fits trees'
   manifest JSON alone near the 153.6 MiB budget, against c2c's 42 MiB margin at 500,000 files). M2's result beside it
   (code round 5 N3): 902.4 MiB at the seams (j3, heapUsed 586.1 + external 316.3), NOT over 1 GiB there, since the
   just-fits trees stop at 315,000 and 169,000 files and their walk-ends are 620.2 and 532.3 MiB (reasoned from the
   walk-end figures, not measured; poolseal code round 6 W3), so the 42 MiB margin does not apply to them. M2's seams do not read memory while the manifest PUT is in flight, so M2 does not establish
   (ii). In flight, the real fetch holds three copies beside its body (MEASURED at a 100 MiB body, not at the gate
   trees; poolseal-10544.md "M2, measured", code round 5 W1), so five sealed sizes are live in the PUT window
   (sealedP, uploadManifest's copy and those three; reasoned, poolseal code round 6 N1), and j3 is ESTIMATED at 1,096.9 to 1,370.4 MiB then,
   entirely over 1,024, an estimate and not a reading. So streaming the manifest build (or a cut of the same size)
   stays a named prerequisite of d's switch-on until d measures the phase peak while the PUT is in flight, at the
   just-fits trees, and finds it under 1 GiB (poolseal code round 6 N2); d measures it before it relies on (ii) (poolseal-10544.md section 8, code round 4 W1). Restore: kosmos#12129 ("Restore: never pick a pool manifest
   whose pool list is incomplete") is CLOSED (2027-01-02): the relay already lists no part-recorded pool manifest for
   restore, so it does not block d (poolseal-10544.md, "Not in this slice"). Candidates for (i): drop
   rows after the walk reads them, stream the prediction.
   Manifest reserve: the pool run's worst case reserves 8 manifest bounds, not section 2e's 4; d edits 2e with the
   gate (poolseal-10544.md, "Where the parent and the code disagree").
   Replay reserve: the pool run's worst case reserves for replayed extend objects, and replayed grant objects and bytes (a replayed request can
   cost the relay twice; poolseal-10544.md, "Where the parent and the code disagree", review round 14 W1).
e. Drill on a staging relay with the pool on (needs-event): ETag equals content-md5 under SSE-S3; retention to the same
   date under COMPLIANCE; what retention and HEAD answer for a missing key.

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each chunk once in the extend pass, records the list;
  restore of week 2 byte for byte.
- A shrunk tree extends only names of files still listed; a returning chunk (in the table, not predicted) is extended in
  the walk, never rotated.
- 412 cases: a lost 200 in the same run, a killed earlier run (CANDIDATE), a returning PROVED name: each HEAD-matches and
  becomes PROVED; a planted object (ETag mismatch) rotates. A 412 is never trusted without the HEAD.
- Rotation: after a completed backup in the period the rest are skips; a second key never starts mid-period; a header
  that does not match the block takes its table reading (MOVED, STRAY or MISMATCH); a downgraded block reads UNKNOWN at parse.
- Gate: a new period gates on the relay's fresh remaining; a period that ran weekly stays weekly; a tree that does not fit pool mode runs
  weekly, exactly today's pre-check, with nothing spent on the pool. Known-cost gating: an unchanged tree at 70 percent
  of the byte allowance is admitted once all PROVED; the same tree with its upper bound is not.
- Extend-pass outcomes, both arms; one failed pool run falls through to weekly in the same tick (P4); an access fault in two periods turns the pool off
  for 7 days, recorded in the state file (no check of a say: poolswitch D7).
- Pending manifest: saved after its PUT's 200, never before; resumes after lastRecordedBatch within its run; stale with
  an unknown name drops it; budget abandons; replayed re-signs; a transient abandons it and the next run is weekly.
- Fill pass: a tree at 60 percent of the allowance runs weekly in period 1, fills within the budget after it, and runs
  pool mode by a later period; the fill never runs before the period's backup completed, never passes its budget, and
  a fill fault leaves the period's backup and mode untouched.
- Remaining (#1178): a second device's spend lowers this Mac's gate; a Mac upgraded mid-period gates on the relay's
  figure; an answer without `remaining` is pool-off. Fill: writes stat cache entries so the next period predicts them;
  runs only in the last 24 hours of a weekly-by-choice period, never after a failed pool run, once; a fill rotation
  does not start a second key in the period; a fill access fault counts toward the access rule; a killed fill never
  repeats; the fill re-probes after the backup. A leftover mark of kind run, in a period with no reason, makes its
  period weekly; a leftover mark of kind fill has no further effect; either is consumed once and is never an access
  fault. Pool mode is refused unless 8 manifest grant
  requests remain within the 40. A scan-rules change (an app update) makes every entry unpredicted; a weekly-only tree
  has known costs; a weekly-by-choice period interrupted once still fills; a fill whose second probe names the next
  period does nothing.
  An entry with UNKNOWN names never makes a file cost nothing; a weekly run's predicted names cost today's cost; an
  app build whose scanning sources changed unpredicts every entry while one whose sources did not keeps them; a
  compressed file's SKIPPED entry costs nothing; a throwing table in a weekly run leaves the backup complete.
  Table readings: a crash between the new file and TABLE KEY ID ADOPTs it; a new epoch is MOVED, never counted as a
  rotation; MISSING and MISMATCH rotate once at 2d and the tick's weekly backup still completes; an UNKNOWN reading and
  a parse throw set ROTATION OWED and the next run that reaches 2d rotates; a corrupt body recovers; the seal cap rotates
  in the next period; a table step past its deadline falls through to weekly and discards nothing.
  Review 23: a downgraded block reads UNKNOWN at parse and keeps ROTATION OWED through the early writes; a new epoch
  (TABLE KEY ID copied) reads MOVED; a STRAY file is replaced; a member key changed within an epoch rotates and is
  counted; a fallback's final count equals the pool run's requests plus its own; a probe period unlike periodOf(now())
  is weekly; a rotation at 2d leaves no run mark and no new table; a read error (EIO) owes no rotation.
  Review 24: a kept block keeps every field through forEpoch and withPool (ROTATION OWED and bucket included); a new
  epoch's block keeps the period records and TABLE KEY ID; a member key change sets ROTATION OWED and a weekly run
  carries it unrotated; a skewed probe period sets no period mark.
  Review 25: a member key change rotates at 2d with no table made first; a non-key pool field that fails validation is
  written null with ROTATION OWED and the backup completes; a malformed field reads null and the breakers survive; a missing
  block with a table reads UNKNOWN; a new epoch copies every period's records; a skewed run writes no WEEKLY-TABLE mark.
  Review 26: a block with an unreadable namingKey (or epoch, or memberKeyId) is dropped and a weekly run before 2d
  completes its backup; a missing block with a table has ROTATION OWED found again by the parse after the writes at :141
  and :156; a fill with ROTATION OWED, MISSING or MISMATCH spends nothing (its fill-done mark is already written); a fill after a new epoch takes MOVED first; period
  records are capped at 8.
  Review 27: a namingKeyId that does not match namingKey drops the block; a key field that fails validation on a write
  leaves the block out; a throw in any pool step before 2d (a corrupt run mark, a null period record) leaves the backup
  complete in weekly mode; a fill that crashes in its table step does not run again that period; a malformed non-key
  field found at read sets ROTATION OWED.
  Review 28: a fill whose table load crashes runs once (fill-done written before the load); a throw at the gate clears
  the run mark and records weekly; a write that left the block out spends nothing on the pool; a fill's table parse
  failure sets ROTATION OWED in its ending write.
  Review 29: a write that leaves the block out sets poolLeftOut and the snapshot gets no poolNamingKey, so the backup
  completes; the fill loads the table once, after its reading; a MATCH table is loaded as it is.
  Review 30: two pool runs in one period over the same tree: the second answers unchanged, uploads nothing, writes its
  stat entries and leaves the period in pool mode; an unchanged weekly run writes its stat entries after its final
  state write.
  Review 31: a pool run after a weekly manifest in the same period does not answer unchanged (and the reverse); a pool
  run with a demoted name, a rotation or a bucket change drops sealed, so its fallback seals; a weekly unchanged ending
  leaves accessFaultSince set; a choice period whose manifest came from a pre-2d weekly run gets its weekly-by-choice
  mark from a later unchanged ending.
- Re-gate: a coordinator answering `unknown` for every extend name ends the run before any upload and the weekly run
  fits; a walk demotion past the running charge falls through. A leftover pool-run-started mark of kind run, in a
  period with no reason, makes the period weekly. A new epoch keeps the period's marks.
- Probe: spends nothing; gives the period and lock; each outcome; the tunnel text stubbed with a control route.
- Two killed runs on one name (three seals; the HEAD matches the first); a transient HEAD keeps the seals and does not
  rotate; a Sunday run does not re-extend this week's locks; a run crossing Monday ends as newPeriod; a lasting access fault falls through to weekly in the same tick; a bucket change rotates once, not every period.
- A HEAD-proved name from an earlier period is extended before it is listed; an evicted PROVED name keeps its seal and
  its returning chunk HEAD-matches without rotating; a PUT 200 whose ETag is not the seal's MD5 turns the pool off; a
  Mac off six weeks is gated at the full bound; one failed pool run makes the rest of the period weekly (P4); one name makes at most one
  upload and one extend in a run, except P3's two named exceptions.
- Mutants: success before the last batch; a 412 trusted without HEAD; a seal replacing an earlier one; a HEAD-proved
  seal given this run's lock; HEAD accepted on ETag alone (no length); an
  extend answer counted as proof; recording before the manifest PUT's 200; extensions matched by position; a weekly key
  in a pool manifest; poolCount counting references; extending names of files no longer listed.

## Review log
- Design review 1 (opus): 2 BLOCKER, 8 WARNING, 5 NIT, all folded in above. BLOCKER: an /extend answer is not a lock
  (the row precedes the object; the lock moves only on the retention request's 200) -> decision 3, 4, 5. BLOCKER: the
  per-week declared limit (4 allowances) with an hourly tick -> decision 7 (cadence from the tree size, skip with
  nothing spent). WARNINGs: resume instead of a new manifest, backup_pool_stale (6); extends during the walk, extend
  before grant, match by key, full answer checks (4); a pool path apart from random keys (5); pool-off remembered a
  day and an older connector detected before any pool grant (8); checkpoints and the pre-check (10). NITs: no
  cross-device collision (5); body sizes tested (6); manifest 200 before recording (6); drill answers; `chunks: []`.
- Design review 2 (sonnet): 1 BLOCKER (resume had no persisted list) -> 11; 9 WARNING -> 12 to 16 (exact retention
  check, 403 for a missing object, a probe that spends nothing, pool-off only on its exact refusal, a computable
  cadence, counted grant requests, the 50-manifest cap, no global pause on the pool limit, skips said); 2 NIT -> 17.
  The 50-manifest finding applies to today's weekly backups too: carded kosmos#12032 (mine, to measure first).
- Design review 3 (opus): 1 BLOCKER (a planted object at a deterministic pool key would be trusted) -> 18; 6 WARNING
  -> 18 (lapse), 19 (real tunnel text), 20 (429s told apart), 21 (#12032 prerequisite, 40 grant requests a week),
  22 (pending-manifest exits), 23 (pool-mode pre-check and index checks); 7 NIT -> 24.
- Design review 4 (sonnet): 3 BLOCKER, 3 WARNING, 1 NIT -> VERSION 2 (the state table). BLOCKERs: nothing would enter
  the pool as written (NEW now tries the pool); a storage-side condition the pool relies on (carded kosmos-relay#1175,
  now a prerequisite); unproved names had no record, so they would re-upload every run (BURNED and the weekly-placed
  index, pre-check bound of two objects a chunk). WARNINGs: "seal with weekly keys" cannot be built (rule 6 ends the run
  and the next is weekly-mode); pool list holds only pool-keyed names (rule 2); contradictions rewritten as one table.
  NIT: the drill's 403 or 404, step letters.
- Design review 5 (opus) on version 2: 2 BLOCKER, 7 WARNING, 4 NIT. BLOCKERs: a transient extend failure burned
  names for the epoch (PROVED now keeps its old lock and goes weekly for one run; LAPSED goes weekly); the relay's
  pool-list cap charges every manifest's whole count (carded kosmos-relay#1176, prerequisite; cadence rule 5 rewritten
  with #12032's unchanged-tree skip and an object-allowance check). WARNINGs: name states saved every run; the pool
  naming key in the manifest; `replayed` is a retry; resume before sealing; other PUT answers leave NEW; a 404 route
  is pool-off; eviction never loops. NITs: no versionId query; LAPSED survives Monday; chunk-count estimate; the log
  below version 2 names version 1's decision numbers (kept as history).
- Design review 6 (sonnet) on version 2: 2 BLOCKER, 10 WARNING, 2 NIT -> R1 to R11. BLOCKERs: unrecorded "weekly this
  run only" placements could re-upload the tree every run (removed: trouble ends the run, R1); the unchanged-tree skip
  could follow an abandoned manifest (R3). WARNINGs: eviction removes entries (R4); LAPSED re-provable (R2); saving
  in every run kind (R5); a lost table forces a new naming key (R6); probe transients retry (R7); pre-check not
  doubled (R8); a spend ledger (R9); every persisted field listed, bucket included (R10); resume and stale `unknown`
  transitions (R1, R2). NITs: version id dropped (R11); no plaintext held (R1).
- Design review 7 (opus) on version 2 with R1-R11: 1 BLOCKER, 9 WARNING, 7 NIT -> VERSION 3 written whole. BLOCKER: a
  retention 404 on a known name ended every pool run forever (section 2: lasting refusal makes the name BURNED, and
  every non-200 changes state or is a counted transient). WARNINGs: bucket change (section 1, new naming key);
  precedence contradictions (v3 has none); absent names kept, not removed (section 2); journal after each batch
  (section 1); pending manifest resumes after its last recorded batch and budget abandons only that manifest
  (section 4); every retention request in an answer is sent, transient endings counted (section 2); the weekly-placed
  index is in the name table (section 1); a missing ledger reads as spent (section 5). NITs: replayed one way;
  distinct poolCount; `left` regranted; write order and 0600; version id kept for #1175; first-run estimate (5c).
- Design review 8 (sonnet) on version 3: 4 BLOCKER, 5 WARNING, 3 NIT -> VERSION 4 (P1-P3: pool manifests list only
  pool keys, anomalies rotate the naming key, extends before the walk). BLOCKERs: a new week read as a rollback (a new
  period's ledger starts at zero, section 1); ending at each /extend non-200 took 100 runs to converge (unknown and
  NoSuchKey drop the entry and the run goes on, section 2); 400/403/404 burned good names on passing faults (putOne's
  classes: expiry, skew, timeouts are transient; AccessDenied is an access fault that changes nothing); a lasting
  refusal on a NEW PUT ended every run (access faults count toward weekly mode). WARNINGs: estimate after a reset or a
  partial run (no estimate needed, P3); the pre-check plus 10 percent (today's bound plus INTENT names); bucket or epoch
  mid-run (checked on the first answer, rotates); missing outcomes (section 5 lists them); the personal byte cap
  (today's pre-check already applies it, P3). NITs: torn journal line; past-cap PROVED; "from the sealed manifest".
- Design review 9 (opus) on version 4: 4 BLOCKER, 8 WARNING, 1 CONVENTION, 1 NIT -> VERSION 5. BLOCKERs: a 412 in
  the same run rotated, and the accepted residual rested on a false premise (the upload key cannot delete a locked
  object), both answered by P2: every 412 is checked by a HEAD against this Mac's recorded MD5 and size (new
  prerequisite kosmos-relay#1177, carded); a returning chunk rotated (the walk extends table names; only a HEAD
  mismatch rotates); P3 false over a period (the ledger gate in 2e, sticky weekly mode, post-rotation upload deferred
  to the next period, extends only for predicted names of files still listed). WARNINGs: the ledger in the state file
  and read by the gate; header and write order between the files; every field listed and a downgraded block read as
  UNKNOWN; the manifest lock and period from the probe; stale unknown names dropped; the unchanged skip within one
  period; a lasting access fault remembered and said. CONVENTION: P3 restated; SENT written per name before its PUT.
  NIT: pending saved before the manifest PUT; eviction rules; checks added.
- Design review 10 (sonnet) on version 5: 3 BLOCKER, 9 WARNING, 3 NIT, all local; edited in place (version 5.1).
  BLOCKERs: one md5 per name lost the seal S3 held (CANDIDATE keeps up to 4 seals, never dropped on `unknown`); a HEAD
  that never answered rotated (only a 200 mismatch rotates; every other outcome listed); a lasting access fault cost a
  week (one ENDINGS count, three make weekly mode in the same period; partial 403 read as missing). WARNINGs: the
  manifest lock from the period, not /extend's now-based date (Sunday); manifest floor at the lowest PROVED lock and
  newPeriod; pending saved after the PUT's 200 with its stat entries; the gate charges nothing for proved names and
  "weekly fits" is defined with the ledger; the probe runs before the period marks and on weekly runs too; rotation
  clears bucket; after rotation weekly mode if it fits; null versus absent fields; HEAD URL checks. NITs: candidate
  age; atomic compaction and flushed appends; ETag quotes.
- Design review 11 (opus) on 5.1: 2 BLOCKER, 9 WARNING, 4 NIT, edited in place (5.2). BLOCKERs: a HEAD-proved seal's
  lock was unspecified (it takes its own period's lock, a lower bound, so it is extended before listing); eviction
  dropped seals whose objects still exist (seals kept until lock plus purge margin, own cap). WARNINGs: circuit breaker
  (ETag checked on every PUT 200; two rotations in a row turn the pool off); HEAD before a new seal; P3 restated and
  lapsed names charged at the full bound; transient endings no longer count toward weekly mode (backoff instead); one
  upload and one extend per name per run; second stale demotes names; checks list fixed; probe before #12032's rules;
  ledger journaled before acting, counting charged names. NITs: header; probe epoch compared; "in a row" defined;
  in-walk batch 16.
- Design review 12 (sonnet) on 5.2: 4 BLOCKER, 5 WARNING, 4 NIT, edited in place (5.3). The four BLOCKERs shared one
  root (a pool failure could end in no backup), so P4 was added: the pool may make a backup cheaper, never absent; any
  unsettled pool failure falls back to today's weekly path for the rest of the period. BLOCKERs: HEAD 403 read as access
  (now possibly absent, then a safe If-None-Match PUT); a lasting transient stopped weekly backups too (a failed probe
  makes that run weekly; one failed pool run makes the period weekly); the gate used worst-case units and skipped
  ordinary plans (now today's pre-check unchanged, the pool only removing cost); abandons looped (one makes the period
  weekly). WARNINGs: P3 allows today's regrants; seals dropped only on `unknown` (time never drops one); CANDIDATE names
  charged at today's cost; manifest grant and PUT outcomes; an epoch mismatch is today's otherEpoch, not a rotation.
  NITs: 2b; ledger charged before each request; the slice (i) block reads FRESH; keyProblem and parseGrant named.
- Design review 13 (opus) on 5.3: 2 BLOCKER, 8 WARNING, 4 NIT, edited in place (5.4). BLOCKERs: the pool's own spend
  could cost the weekly fallback its room (pool mode admitted only when ledger + pool worst case + full weekly cost
  fit; the ledger holds only pool-specific spend); the fallback waited for a later run (it now runs in the same tick,
  exempt from pacing and backoff). WARNINGs: one epoch rule (otherEpoch; forEpoch's new block is not a rotation);
  seals never duplicated and set aside, not dropped, until settled; HEAD batching and URL life; P3's two exceptions;
  ledger double count and units; checks list updated; a long-window rotation breaker (2 in 8 periods). NITs: P2
  wording; putOne must return the ETag; the free retry of a pending list.
- Design review 14 (sonnet) on 5.4: 1 BLOCKER, 6 WARNING, 1 NIT, edited in place (5.5). BLOCKER: weekly runs create no
  pool object, so a tree over about half the allowance never entered the pool (2f fill pass, after the period's backup
  completes, within the allowance less one eighth). WARNINGs: the free pending-list retry had no runner (dropped: every
  ending abandons it); the ledger had two definitions (one: everything charged this period, manifest bytes included);
  a new epoch lost the period records (forEpoch copies them); extend demotions could pass the reserved worst case
  (re-gate after the extend pass, running charge in the walk); a crash before any ending never counted (pool-run-started
  mark); two overlapping breaker rules (one: a second rotation within 8 periods, 28 days). NIT: the member-key trigger
  means a changed id within one epoch.
- Design review 15 (opus) on 5.5: 1 BLOCKER, 9 WARNING, 9 NIT, edited in place (5.6). BLOCKER: the fill wrote no stat
  cache, so filled files were never predicted and pool mode never came (the fill writes entries). WARNINGs: the fill
  could cost a later same-period backup (only in the period's last 24 hours, weekly-by-choice periods, once); fill
  faults unspecified (walk rules hold, fill-done mark); the run mark needed the period before the probe, was never
  cleared, and named a pid (written after the probe, consumed in one write); the stale re-extend was unbounded (in the
  worst case and running charge); a mid-period upgrade and a second device made the Mac's ledger wrong (NO LEDGER: the
  relay reports the remaining allowance, kosmos-relay#1178, filed tonight); a plan's pre-check is not a bound (one
  upper bound in relay units for both kinds); object-bound trees can never fit (residual, fill skips them); 412 then
  HEAD 403 classified two ways (access fault). NITs: retain_until_for line; P4 and 2f agree; extend charges never
  corrected down; the access rule stated once; pending discarded at run start; 409 read_needs_escrowd is pool-off;
  breaker judged at rotation only; ETag mismatch ends the run; mark and weekly mark in one write.
- Design review 16 (sonnet) on 5.6: 1 BLOCKER, 4 WARNING, 6 NIT, edited in place (5.7). BLOCKER: the upper bound
  (about 8 times the chunks, 2.26 times the bytes) shut most trees out while the fill still uploaded them (known cost
  from the stat cache and recorded seal sizes; the fill skips a tree that can never fit the whole allowance).
  WARNINGs: the field list lacked the run mark and the weekly-by-choice mark (added); the Mac did not know the
  allowance (#1178 returns it too); a killed fill repeated and its budget was stale (fill-done before the first request,
  a second probe); a kill counted as an access fault (a leftover mark only makes the period weekly). NITs: transient
  falls through; CANDIDATE HEAD-first wording; the checks' older text; the access rule spans any later period; the
  running charge uses the re-gated worst case; two manifest grant requests must remain.
- Design review 17 (opus) on 5.7: 1 BLOCKER, 3 WARNING, 2 NIT, edited in place (5.8); it confirmed round 16's premise
  (same boundaries and seal size under a week key: backupformat.js:33-59, :131-154). BLOCKER: a pool run may use 4
  manifest grants, so two left could leave its fallback none (8 must remain; 4 grants' bytes reserved). WARNINGs: an
  app update changes the redacted plaintext with the stat unchanged (scan key in the stat cache); one interrupted
  weekly run lost the fill (the weekly-mode mark carries its reason); the fill's order and period were undefined
  (second probe first, same period, then marks). NITs: a name with no recorded size (counts live in the stat entry);
  P4's baseline for a tree today already refuses. Found while folding: weekly runs never wrote the costs the fill
  needs (every completed run writes count and bytes).
- Design review 18 (sonnet) on 5.8: 1 BLOCKER, 6 WARNING, 2 NIT, edited in place (5.9). BLOCKER: an entry with no pool
  names read as all-PROVED (weekly runs record the names the walk already computes, as PREDICTED; no naming key reads
  UNKNOWN, unpredicted). WARNINGs: old names surviving a new scan key (entries written whole); skipped files charged
  the upper bound forever (SKIPPED entries); no scan-rules version exists (a build-time hash of the deciding sources,
  with a test); the fallback reserved one manifest (four); a leftover mark could erase a choice reason (failure only
  when no reason yet; only pool runs and fills write marks); table code in weekly runs had no P4 rule (advisory,
  caught). NITs: seal size computed from piece length; the listing must carry mtime and ctime.
- Design review 19 (opus) on 5.9: 0 BLOCKER (the first round without one), 5 WARNING, 3 NIT, edited in place (5.10).
  WARNINGs: the scan key missed inputs that decide the stored bytes (lineBlocks flag, maxText, a keyed known-secrets
  signature, backupsnapshot.js in the hashed sources); weekly runs ran table code before their backup was recorded,
  with no crash bound (table steps after the record, a weekly-table mark); a rotation in a weekly run ended its backup
  (weekly runs never rotate); the stat cache was unbounded (pruned to the last listing); four manifests' bytes named no
  figure (a manifest bound from the listing). NITs: pool names are one Set today (a per-file array); UNKNOWN affects
  names only; "unchanged" means in what it spends and decides.
- Design review 20 (sonnet) on 5.10: 0 BLOCKER, 6 WARNING, 1 CONVENTION, 5 NIT, edited in place (5.11). WARNINGs: the
  weekly-table mark was not in the field list (added, with ROTATION OWED and the run mark's kind); a weekly run's state
  write erased an UNKNOWN reading (ROTATION OWED set in the first write); a Mac with marks but no table read as
  "missing" and rotated (missing only when a set file name names an absent file); a gate-chosen weekly run needs the
  table before the gate (the pre-gate load is under the run mark and caught; the after-record rule covers runs weekly
  before 2d); the manifest bound left out skip and redaction records (cost().manifest's shape); the walk's own
  deterministic skips wrote no entry (SKIPPED too). CONVENTION: compaction order scoped by run kind. NITs: poolNamingKey;
  signature per file; the cost sentence moved; prune by the writing run's listing; kind in the field list.
- Design review 21 (opus) on 5.11: 0 BLOCKER, 7 WARNING, 5 NIT, edited in place (5.12). WARNINGs: a downgrade drops a
  table file name kept in the block, so it read FRESH (a fixed table path, TABLE KEY ID written after the file); ROTATION
  OWED had no trigger entry or step (a trigger, carried out at the start of 2d before the table load); the first write
  may have no relay period (ROTATION OWED alone); a hang was not bounded by the run mark (async steps with deadlines;
  a synchronous loop is a stated residual); when the run mark is written contradicted itself (once 2c passes, by every
  run that reaches 2d); a table that throws under a matching header never recovered (reads MISSING); entry building
  in weekly runs had no catch rule (caught, drops entries only). NITs: keepKeys and no-whole-line skips are SKIPPED; the
  signature must match before and after a file's scan; a no-naming-key entry is unpredicted; file before state; an
  owed rotation counts toward the breaker.
- Design review 22 (sonnet) on 5.12: 0 BLOCKER, 5 WARNING, 2 NIT, edited in place (5.13). WARNINGs: a crash between the
  file and TABLE KEY ID matched no reading (ADOPT); a new epoch's leftover table rotated (MOVED: a table is for TABLE KEY
  ID, and a block that moved past it gets an empty table with nothing counted); a parse throw was recorded nowhere
  (ROTATION OWED, a deadline never); the seal cap's rotation had no trigger (ROTATION OWED); a rotation at 2d ended the
  tick with no backup (it goes on weekly in the same tick). NITs: the residual sentence moved; checks for the readings.
- Design review 23 (opus) on 5.13: 0 BLOCKER, 6 WARNING, 2 NIT, edited in place (5.14). WARNINGs: UNKNOWN could not
  fire at 2d (taken at parse, carried in memory); a null TABLE KEY ID hid ADOPT or matched nothing (MOVED needs it
  non-null, forEpoch copies it, STRAY added); a member key change in an epoch was absorbed by MOVED (compared before
  forEpoch); the fall-through reused the pool run's count (re-read); the probe's period and #12033's clock slot could
  differ (must be equal, else weekly); a rotation at 2d left the run mark and made a table before a weekly backup (its
  write clears the mark, MOVED makes the table next run). NITs: the early write lines; a read error owes nothing.
- Design review 24 (sonnet) on 5.14: 0 BLOCKER, 2 WARNING, 3 NIT, edited in place (5.15). WARNINGs: forEpoch and
  withPool rebuild a kept block from three fields and would drop ROTATION OWED and bucket (a kept block is returned
  whole; a new one copies all but the key fields); the member key comparison had no action (it sets ROTATION OWED,
  2d acts). NITs: two older "header mismatch reads empty" lines; the cost after a rotation stated; a skewed run sets no
  period mark.
- Design review 25 (opus) on 5.15: 0 BLOCKER, 3 WARNING, 6 NIT, edited in place (5.16). WARNINGs: ROTATION OWED and
  MOVED both fired at one 2d with no order (rotation triggers first, then no table); a pool block failing validation
  failed the state write and so the backup (a pool block never fails a write; bad field null, ROTATION OWED); "the
  current period" is unknown where forEpoch runs (every period copied). NITs: one list of ROTATION OWED sources; a
  skewed run writes no WEEKLY-TABLE mark; PROVED names survive except after a rotation; lastCompletedPeriod dropped (nothing read it);
  a dropped block reads UNKNOWN and malformed fields read null; a line range.
- Design review 26 (sonnet) on 5.16: 1 BLOCKER, 1 WARNING, 3 NIT, edited in place (5.17). BLOCKER (from round 25's
  change): a malformed namingKey read as null in a kept block would fail every snapshot (backupsnapshot.js:766), so
  key fields are never null: the block is dropped as today and reads as missing. WARNING: the fill judged no rotation
  trigger and took no table reading (it now does both before its mark). NITs: UNKNOWN covers a missing block, its
  flag carried onto forEpoch's block; MOVED or STRAY after an UNKNOWN rotation; period records capped at 8.
- Design review 27 (opus) on 5.17: 0 BLOCKER, 3 WARNING, 3 NIT, edited in place (5.18). Traced every path from a bad
  or missing block to backupsnapshot.js:766: none reaches it. WARNINGs: namingKeyId was not a key field, so poolOf's
  key check was lost (it is one now); pool steps before 2d had no catch rule while nulls became normal (every one is
  caught, nulls read as unset); the fill's table step ran before any mark (fill-done first). NITs: a key field on a
  write leaves the block out; ROTATION OWED carried by writes that hold a block; a read-time bad field sets it.
- Design review 28 (sonnet) on 5.18: 0 BLOCKER, 1 WARNING, 5 NIT, edited in place (5.19). WARNING: the fill's
  residual test read the table (the stat cache) before the fill-done mark (it now follows the mark). NITs: two check
  lines from rounds 25 and 26; the fill's leftover mark is a no-op and the checks say so; "before 2d" includes the
  gate, and a throw there clears the run mark; a fill's parse failure has a write; a write that left the block out
  spends nothing.
- Design review 29 (opus) on 5.19: 0 BLOCKER, 2 WARNING, 3 NIT, edited in place (5.20). WARNINGs: a write that left
  the block out still had the bad key in memory for the snapshot (poolLeftOut drops it, no poolNamingKey); the fill
  loaded the table for its residual test before its reading (reading first, one load, then the residual). NITs: the
  run mark at the start of 2d, before its triggers; a fill's parse failure in its ending write; the MATCH reading.
- Design review 30 (sonnet) on 5.20: 0 BLOCKER, 1 WARNING, 0 NIT, edited in place (5.21). WARNING: #12033's unchanged
  skip ends a run with no manifest after the walk, which P4 read literally as a failed pool run (a weekly re-upload
  of the whole tree and the period marked failure); it is a successful ending for both kinds of run, moved out of the
  2c pre-checks, and its run writes its stat entries.
- Design review 31 (opus) on 5.21: 0 BLOCKER, 3 WARNING, 2 NIT, edited in place (5.22). WARNINGs: the hash did not
  tell a pool manifest from a weekly one, so a fallback could answer unchanged against a manifest naming a missing
  object or another bucket (the hash covers the pool key and names; sealed dropped on a demotion, rotation or bucket
  change); unchanged endings never set the weekly-by-choice mark (they do, in a choice period over a weekly manifest);
  a weekly unchanged ending could clear accessFaultSince (only a pool run's does). NITs: #12033's cap test quoted; the
  recorded outcome names the unchanged case.
- Design review 32 (sonnet) on 5.22: 0 BLOCKER, 0 WARNING, 0 CONVENTION, 2 NIT, both edited in (5.23). CONVERGED:
  the first round with no BLOCKER, WARNING or CONVENTION (rounds 1 to 32, valve 40). Next: build slice by slice from
  this plan, with kosmos-relay#1178 and the #12033 fall-through flag first.
