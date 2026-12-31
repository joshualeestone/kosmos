# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

VERSION 4, written whole after eight design reviews. It replaces versions 1 to 3; the review log at the end keeps their
history. WHY A FOURTH VERSION: every round of versions 2 and 3 found new failure paths in two features, a pool run that
also placed some chunks at weekly keys (BURNED), and extends sent during the walk after a chunk's plaintext was gone.
Version 4 has neither. Three properties replace them:
- P1. A pool manifest names ONLY pool keys. Any anomaly a run cannot settle ROTATES the pool naming key; the next run is
  a full upload into the pool under the new key, which costs exactly what a weekly run costs today.
- P2. Every extend happens BEFORE the walk, from the last completed manifest's list, so nothing in the walk waits on a
  chunk whose plaintext is gone.
- P3. So a pool run never spends more objects or bytes than a weekly run of the same tree (a reused chunk costs one
  object and no bytes instead of one object and its bytes). Today's allowance checks stay correct as they are.

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its switch is off).
PREREQUISITES, all before this is switched on anywhere:
- relay#1172 (pool routes) and relay#1173 (connector signs /extend and /manifest-pool), merged;
- kosmos PR #12031 (Mac restore reads pool keys), kosmos-relay#1174 (Work screen reads pool keys);
- kosmos#12032 (Renet: unchanged-tree skip, 4-hour pacing, per-period manifest-grant-request counter);
- kosmos-relay#1175 (a storage-side condition the pool relies on, measured on real S3);
- kosmos-relay#1176 (a period's pool lists charge distinct names, not every manifest's whole count).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: each chunk is extended (one object, no
bytes) and the manifest names it at its pool key. Restore (#12031) and Work (relay#1174) read it.

## 1. What the Mac keeps
In the state file, the POOL BLOCK: epoch, memberKeyId, namingKey, namingKeyId, bucket (set from the first grant or
/extend answer under this key), the name table's file name, and rotationsThisPeriod.
The NAME TABLE, its own file beside the state file (mode 0600; older builds never touch it): an append-only journal,
every append starting on a fresh line (a torn last line is dropped, never joined), compacted every 5 minutes and at the
end of a run, BEFORE the state file records the run's completed manifest. Per name (raw 32 bytes):
- PROVED {lock, version id from the PUT, kept until kosmos-relay#1175 is settled}: this Mac's own pool PUT answered 200;
- INTENT: a pool grant for this name was answered and its PUT sent, with no 200 seen yet (written before the PUT).
Absence means not in the pool. It also holds the per-period SPEND LEDGER (objects and bytes granted, from grant and
/extend answers), the period's transient-ending count, and the last completed manifest's distinct pool names.
Cap at indexCapFor; past it the oldest PROVED entries are dropped (a dropped name is uploaded fresh: see 3, an INTENT-free
412 rotates, so the cap is set at no less than the largest tree the allowance admits).
ROTATE means: a new pool naming key, an empty name table, rotationsThisPeriod + 1, and the run ends (no manifest). A
second rotation in one period instead marks the rest of the period WEEKLY-MODE (today's path). Rotation happens when:
the epoch or member key changes; the name table is missing or unreadable; a grant or /extend answer names another bucket
or epoch than the block (checked on the FIRST answer of the run, before anything is recorded); or 3 below says so.
A new period starts its ledger at zero (the ledger is keyed by the coordinator's period string). A ledger that is
missing for the current period while the table exists cannot happen except by tampering; it is read as spent in full.

## 2. Before the walk: extend what the last manifest used
From the last completed manifest's distinct pool names, those PROVED with a lock before this week's manifest lock are
extended (/extend in calls of at most 500; every retention request of an answer is sent before the next call):
- retention 200 (with every check of section 4): the new lock is journaled.
- /extend `unknown`: the entry is dropped (the purge forgot it; the walk uploads it fresh if it is still in the tree).
- retention answered NoSuchKey: the entry is dropped (same).
- expired, RequestTimeTooSkewed, RequestTimeout, IncompleteBody, 5xx, 429, a timeout, a lost answer: TRANSIENT.
- AccessDenied (not expiry), any other 4xx, a 3xx: an ACCESS fault.
A transient or access fault ends the run retryLater with NOTHING changed for that name (it keeps its old lock), after
the answer's other requests are sent and journaled. Three such endings in one period mark it weekly-mode. /extend
answering 429 `backup_quota` ends the run as today's quota refusals do.
Names the last manifest did not use are never extended (they lapse; a folder that comes back is uploaded fresh, at a
pool PUT that answers 200 once the purge removed the old object, or 412, see 3).

## 3. The walk
Every chunk is named with the pool naming key.
- PROVED with a lock at or after this week's manifest lock: listed at its pool key; nothing spent.
- Otherwise: INTENT journaled, pool grant (`pool` entry), PUT to `<org>/<member>/<epoch>/pool/<name>` with putOne's
  classes (backupupload.js:336-372):
  - stored (200): PROVED.
  - retry: the same URL while the grant lasts, as today; then TRANSIENT (end the run, as in 2).
  - expired: a new grant for the same name, as today's uploader does.
  - 412 on a name with INTENT from an EARLIER run (a killed run's PUT may have landed): /extend that name and send its
    retention request; 200 makes it PROVED (accepted residual below); anything else ROTATES.
  - 412 with no earlier INTENT: ROTATE (an object this Mac never sent is at its key).
  - refused (any other): an ACCESS fault, as in 2.
Accepted residual, stated for the reviewer: a 412 on an earlier-INTENT name is trusted after a retention 200 without
reading the bytes. Only the holder of the upload key could have written that key first (kosmos-relay#1175 closes later
overwrites); if it did, restore's openVerifiedChunk refuses the chunk, so the harm is unavailability, which that holder
can cause anyway by deleting, never a silent wrong file. Without this, every kill would rotate (a full re-upload).

## 4. Exact checks on a retention request
The expected XML is built byte for byte from `retain_until` (backup.rs:1508), Mode COMPLIANCE; content-md5 is that
body's MD5; RetainUntilDate at or after this week's manifest lock and within the PUT ceiling (backupupload.js checkOne,
29 to 39 days); the url's host and bucket are the block's bucket and its path the exact pool key; signed headers exactly
content-md5, content-length, host; the query exactly the SigV4 set plus `retention`. Matched by key, never by position.

## 5. The manifest and its pool list
The manifest carries the POOL naming key and its id (backuprestore.js:102-115). `pool_count` and the list are its
DISTINCT pool names (db.rs:17271). The manifest PUT answers 200 before the first /manifest-pool batch. Before that batch
the PENDING MANIFEST is saved in the name table: { manifestKey, period, epoch, memberKeyId, bucket, the distinct names
of the manifest object this run sealed, poolCount, lastRecordedBatch }. Batches of at most 900 names (64 KiB
signed-body cap; a test asserts the largest fits), one in flight, each signed afresh; `replayed` means sign again and
send. A resume starts after lastRecordedBatch. Outcomes:
- recorded: lastRecordedBatch moves on; COMPLETE when the relay counts the list complete. Only then does the table
  record "last completed manifest" (its names drive section 2 next run, and #12032's unchanged skip).
- `backup_pool_stale`: extend that batch's names (in two /extend calls: 900 > 500), send every retention request,
  retry once. 200 for all: go on. Any name `unknown` or NoSuchKey, or a second stale: ABANDON.
- `backup_pool_budget`, `backup_bad_size`, `backup_bad_hash`: ABANDON (the next run seals a new manifest).
- `backup_pool_off`, or a connector that does not sign /manifest-pool: ABANDON, pool-off for a day.
- `own_lineage`, `org_consent_changed`, `backup_not_member`: ABANDON and end the run with the reason today's weekly
  path gives for that code.
- transient: keep it pending, end the run retryLater (counted as in 2).
ABANDON drops the pending manifest; nothing records it as completed. A pool run resumes a pending manifest before
sealing a new one; one older than 24 hours is abandoned; it never blocks a weekly-mode run.

## 6. Mode for each run, before anything is read or spent
a. #12032's rules: the unchanged skip (against the last COMPLETED manifest), the 4-hour pacing, at most 40 manifest
   grant requests a period.
b. Weekly mode (today's path, unchanged) if: the switch is off; the period is marked weekly-mode; pool-off is
   remembered; or the pool-lists-used-up mark is set.
c. The pool-off probe, spending nothing: /extend of one fresh random 64-hex name (answered `unknown`). Pool-off for a
   day only on code `backup_pool_off`, the tunnel's exact refusal `does not sign POST "/v1/org/backup/extend"`
   (crates/tunnel/src/coordinator.rs:882), or a 404 with no `backup_off` code; that run goes on in weekly mode.
   Transient: retryLater (counted). `replayed`: signed again once. Any other refusal ends the run with today's reason
   for that code.
d. Otherwise pool mode. No separate estimate: by P3 today's pre-check (one object per listed chunk, its bytes, against
   the plan's caps) is an upper bound on a pool run, plus one object per earlier-INTENT name.
The manifest grant's 429s are told apart by message, never by status alone: pool lists used up sets the mark and the
run ends with the delay said (the next run is weekly mode); manifests or bytes are overAllowance as today.

## 7. Company backups
Same switch and code. A company bucket is pool-off on the relay today (6c handles it). Company runs journal the name
table like every run.

## Weakest premise
That the storage holds a verified object unchanged for its lock (kosmos-relay#1175). Second: the accepted residual in 3.
Third: that rotation is rare; if a real fleet rotates weekly, the pool saves nothing and should stay off.

## Order of work
a. backupstate: the pool block; the name table file (journal, fresh-line appends, compaction, cap, ledger, pending
   manifest); writeSteps keeps the pool block.
b. backupupload: pool grant entries and pool_uploads (deterministic key check; 412 handled by section 3, never
   "present"), /extend and retention with section 4, /manifest-pool batches and their outcomes.
c. backupsnapshot: pool mode (sections 2, 3, 5), rotation.
d. backuprun and backuptick: the switch, section 6.
e. A drill on a staging relay with the pool on (needs-event): retention to the same date under COMPLIANCE, and what a
   retention request answers for a missing key.

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each name once before the walk, records the list;
  restore of week 2 byte for byte.
- Every outcome of sections 2, 3 and 5, both arms; a manifest never lists a non-pool key.
- A killed run: its INTENT names answer 412 next run and become PROVED after retention 200; a 412 with no INTENT rotates.
- Rotation: a second one in a period makes weekly mode; a bucket or epoch mismatch on the first answer rotates with
  nothing recorded; a missing name table rotates.
- A retention NoSuchKey drops the entry and the walk uploads it; AccessDenied ends the run with nothing changed; three
  endings make weekly mode.
- A new period's ledger starts at zero (a big tree is not skipped on Monday).
- Pending manifest: resumes after lastRecordedBatch; stale; budget abandons; replayed re-signs; 24 hours; never blocks
  weekly.
- Probe: spends nothing; each outcome; the tunnel text stubbed from the tunnel with a control on another route.
- Mutants: success before the last batch; a 412 trusted with no INTENT; an extend answer counted as proof (no retention
  200); recording before the manifest PUT's 200; matching extensions by position; a weekly key in a pool manifest;
  poolCount counting references; extending names the last manifest did not use.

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
