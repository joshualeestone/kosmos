# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

VERSION 3, written whole after seven design reviews. It replaces versions 1 and 2 entirely; the review log at the end
keeps their history (its decision numbers refer to those versions). Nothing below is superseded by anything else.

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its own switch is
off). PREREQUISITES, all before this is switched on anywhere:
- relay#1172 (pool routes) and relay#1173 (connector signs /extend and /manifest-pool), merged;
- kosmos PR #12031 (Mac restore reads pool keys), kosmos-relay#1174 (Work screen reads pool keys);
- kosmos#12032 (Renet: unchanged-tree skip, 4-hour pacing, per-period manifest-grant-request counter);
- kosmos-relay#1175 (a storage-side condition the pool relies on, measured on real S3);
- kosmos-relay#1176 (a period's pool lists charge distinct names, not every manifest's whole count).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: each reused chunk this Mac proved is
extended (one object, no bytes), new chunks go into the pool, and the manifest names every chunk with the epoch's pool
naming key. Restore (#12031) and Work (relay#1174) read it.

## 1. The pool block (in the state file) and the name table (its own file)
Pool block: epoch, memberKeyId, namingKey, namingKeyId, bucket, the name table's file name. A NEW pool naming key (and
an empty name table) whenever: the epoch or member key changes; the name table is missing or unreadable (a rollback to a
build without it); the bucket in a grant or /extend answer differs from the block's bucket (the relay's pool row has no
bucket in it, backuppool.rs:25, so a moved bucket would sign retention against an object that is not there). Old pool
objects then age out under the purge.
Name table: its own file beside the state file, mode 0600, written as an append-only journal (one line per batch's
results, appended after that batch's answers) and compacted every 5 minutes and at the end of a run. It holds, per name
(raw 32 bytes): PROVED {lock, version id from the PUT, kept until kosmos-relay#1175 is settled} | LAPSED (no data) |
BURNED; absence is NEW. It also holds the per-period WEEKLY-PLACED index (name -> weekly key, lock) for BURNED names.
At the end of a run the name table is compacted BEFORE the state file records the run's completed manifest.
Cap: PROVED and BURNED at no less than indexCapFor; LAPSED marks are capped separately and the oldest are dropped
(to NEW) past it. Bad entries are dropped one at a time, never the whole table.

## 2. One chunk name in one run
Every chunk the walk seals is named with the pool naming key. "Lasting refusal" below means 400, 403 or 404 from S3 on
that request. "Transient" means 5xx after putOne's same-URL retries, a timeout, or a lost answer.

| state now | what the run does | outcome |
|---|---|---|
| NEW | pool grant (`pool` entry), PUT to `<org>/<member>/<epoch>/pool/<name>` | 200: PROVED. 412: BURNED, and a weekly upload now (the plaintext is in hand). A request the grant deadline cut off before it was sent (`left`, backupupload.js:503): granted again, same name. Transient or lasting after a send: stays NEW, the run ends retryLater. |
| PROVED, lock at or after this week's manifest lock | nothing | listed at its pool key |
| PROVED with a short lock, or LAPSED | /extend (in calls of at most 500), then EVERY retention request in that answer is sent before anything else happens | 200: PROVED with the new lock. `unknown` from /extend: NEW. Lasting: BURNED. Transient: no change (PROVED keeps its old lock). Any outcome but 200 ends the run retryLater once all that answer's requests are sent, since its plaintext is not kept; the next run handles the name in its new state. |
| BURNED | if the weekly-placed index has it for this period: nothing; else a weekly upload at a random key `<org>/<member>/<epoch>/<period>/<random>`, the weekly 412 rule as today, recorded in the index | listed at its weekly key |

Why this is safe: an object counts only if this Mac's own PUT answered 200 and its lock never lapsed unrenewed, or a
lapsed one is renewed by retention 200 while the relay still has its row (with #1175 nobody else can have written a
newer version). A 412 on a pool key never counts (someone else, or an earlier killed run, may have written it).
Why it cannot loop: every non-200 either changes the name's state (NEW, BURNED) or is transient; transient endings set
the tick's pool backoff (an hour, doubling to 6 hours, cleared by a completed run), and 3 transient endings in a row in
a period make the rest of that period weekly-mode.
A name missing from this run's tree is NOT removed: it keeps its state (a PROVED name lapses on its own and becomes a
LAPSED mark). So a folder that is gone for a while (left out to fit, unmounted, a branch switch) comes back to its own
objects, not to 412s.

## 3. Exact checks on a retention request
The expected XML is built byte for byte from `retain_until` (backup.rs:1508), Mode COMPLIANCE; content-md5 is that
body's MD5; RetainUntilDate at or after this week's manifest lock and within the PUT ceiling (backupupload.js checkOne,
29 to 39 days); the url's host and bucket are the pool block's bucket and its path the exact pool key; the signed
headers exactly content-md5, content-length, host; the query exactly the SigV4 set plus `retention` (no versionId).
Extensions are matched by key, never by position. Each answer's requests live GRANT_SECS.

## 4. The manifest and its pool list
The manifest carries the POOL naming key and its id (restore checks every name against it, backuprestore.js:102-115).
Its pool list and `pool_count` hold only DISTINCT names whose object is at a pool key (the relay counts distinct names,
db.rs:17271); weekly-placed names are ordinary chunks of the grant. The manifest PUT answers 200 before the first
/manifest-pool batch. Before that batch the PENDING MANIFEST is saved: { manifestKey, period, epoch, memberKeyId,
bucket, the distinct pool names from the SEALED manifest, poolCount, lastRecordedBatch }. Batches of at most 900 names
(64 KiB signed-body cap; a test asserts the largest body fits), one in flight; every send is signed again with a fresh
nonce; `replayed` means sign again and send. A resume starts after lastRecordedBatch.
Outcomes of a batch:
- recorded: lastRecordedBatch moves on; complete when the relay counts the list complete.
- `backup_pool_stale`: extend that batch's names, send every retention request, retry the batch once. A name that
  answers `unknown` or a lasting refusal changes state as in section 2 and the pending manifest is ABANDONED; a
  transient answer keeps it pending and ends the run retryLater.
- `backup_pool_budget`, `backup_bad_size`, `backup_bad_hash`: abandon THIS manifest only; the next run seals a new one.
- `backup_pool_off`: abandon, pool-off remembered for a day.
- transient: keep it pending, end the run retryLater.
A pool run resumes a pending manifest before sealing a new one. A pending manifest older than 24 hours is abandoned. It
never blocks a weekly-mode run.

## 5. Mode, cadence and allowance for each run
Kept per coordinator period (in the state file): the spend ledger (objects and bytes granted, read from grant and
/extend answers); #12032's manifest-grant-request counter (counted before sending, shared with the weekly path);
marks: pool lists used up, weekly-mode, transient-ending count; the last completed manifest's tree digest and its spend.
If the current period's ledger is MISSING (a rollback, an older build), it is read as already spent by one weekly-mode
run of the tree's size.
Before the walk, in order:
a. #12032's rules: the unchanged skip (against the last COMPLETED manifest only), the 4-hour pacing, at most 40 grant
   requests a period.
b. Pool-off probe (spends nothing): /extend of one fresh random 64-hex name (answered `unknown`). Pool-off for a day
   only on code `backup_pool_off`, the tunnel's exact refusal `does not sign POST "/v1/org/backup/extend"`
   (crates/tunnel/src/coordinator.rs:882), or a 404 with no `backup_off` code. 5xx, 429, a timeout: retryLater.
   `replayed`: signed again once, then retryLater. Any other refusal (409 org_consent_changed, say) ends the run with
   the reason today's weekly path gives for that code.
c. The estimate of this run's spend: the last completed pool run's objects and bytes in this period, or, with none,
   every chunk treated as NEW: the sum of each file's chunk count, and its bytes.
d. Pool mode if the period is not marked weekly-mode or pool-lists-used-up and ledger + estimate fits the allowance
   (objects and bytes; the allowance is the standard 200,000 objects and 64 GiB, or for a personal account from the
   status answer's backupWeeklyGb, the larger of 200,000 and 1,200 per GB). Else weekly mode if a weekly-sized run
   fits. Else a SKIP: its own result flag (not ok, not a failure, no backoff), said once as "next backup at <time>".
The pre-check inside the snapshot keeps today's bound of one object per listed chunk, plus 10 percent for 412s on NEW
names, which then cost a second grant.
The manifest grant's 429s are told apart by message, never by status alone: pool lists used up marks the period and
the run ends with the delay said (it cannot reseal: reused chunks' plaintext is gone); manifests or bytes are
overAllowance as today.

## 6. Company backups
Same switch and code. A company bucket is pool-off on the relay today (5b handles it). Company runs get the name-table
journal like every run (they have no checkpoint today; backupsnapshot.js:995 is plan-only).

## Weakest premise
That the storage holds a verified object unchanged for its lock (kosmos-relay#1175). Second: that a real tree fits the
cadence: measure the largest real tree's chunk count, and each plan's allowance, before switch-on.

## Order of work
a. backupstate: the pool block, the period entry's new fields, the name-table file (journal, compaction, caps, bad
   entries); writeSteps keeps every new field.
b. backupupload: pool grant entries and pool_uploads (deterministic key check; 412 is BURNED, never "present"), /extend
   and retention with section 3, /manifest-pool batches and their outcomes.
c. backupsnapshot: pool mode (section 2, the manifest of section 4), the pending manifest.
d. backuprun and backuptick: the switch, section 5 (probe, estimate, mode, skip, 429s), the pool backoff.
e. A drill on a staging relay with the pool on (needs-event, not this PR): retention to the same date under
   COMPLIANCE, and what a retention request answers for a missing key.

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each PROVED name once, records the list; restore of
  week 2 byte for byte.
- Every row of section 2's table, both arms; a mixed manifest (pool and weekly keys) restores; the list holds only
  distinct pool-keyed names (two files sharing a chunk count it once).
- A retention 404 for a PROVED name makes it BURNED and the next run completes (the review 7 blocker).
- A changed bucket makes a new naming key; a missing name table makes a new naming key.
- A name absent from one run's tree and back the next is still PROVED (no 412).
- A kill after N batches: the journal keeps every name proved before it.
- BURNED costs bytes once a period, not once a run.
- Pending manifest: a lost answer resumes after lastRecordedBatch; stale; budget abandons only that manifest;
  replayed re-signs; 24 hours; never blocks weekly.
- Probe: spends nothing; each of its outcomes, the tunnel text stubbed from the tunnel with a control on another route.
- Mode: a missing ledger reads as spent; a too-big run skips with nothing spent; 3 transient endings make weekly mode.
- Mutants: success before the last batch; a 412 counted as proved; an extend ANSWER counted as proof (no retention
  200); recording before the manifest PUT's 200; matching extensions by position; a weekly-placed name in the pool
  list; a BURNED name uploaded every run; poolCount counting references.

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
