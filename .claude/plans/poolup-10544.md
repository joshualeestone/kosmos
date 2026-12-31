# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

Version 2 of this plan (after four design reviews): ONE state table replaces the numbered decisions of version 1, which
the review log below keeps as history. Where anything below the table seems to disagree with it, the table wins.

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its own switch is
off). PREREQUISITES, all before this can be switched on anywhere:
- relay#1172 (pool routes, merged), relay#1173 (connector signs /extend and /manifest-pool, merged);
- kosmos PR #12031 (Mac restore reads pool keys) and kosmos-relay#1174 (Work screen reads pool keys);
- kosmos#12032 (the hourly tick can use up the relay's 50 manifests a week);
- kosmos-relay#1175 (a storage-side condition the pool relies on; measured on real S3 before switch-on);
- kosmos-relay#1176 (a period's pool lists charge distinct names, not every manifest's whole count).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: each reused chunk this Mac proved is
extended (one object, no bytes), new chunks go into the pool, and the manifest names every chunk with the epoch's pool
naming key. Restore (#12031) and Work (relay#1174) read it.

## The state of one chunk name (per epoch, kept in the state file)
Every chunk the walk seals is named with the epoch's pool naming key. Where its object sits depends on its state:

| state | meaning | this run, while the plaintext is in memory | object listed at |
|---|---|---|---|
| NEW | never tried by this Mac in this epoch | pool grant (`pool` entry) and PUT to `<org>/<member>/<epoch>/pool/<name>`. 200: PROVED. 412: BURNED, then a weekly upload. | the pool key, or a weekly key if it burned |
| PROVED | this Mac's own pool PUT answered 200 (its version id recorded), and its lock has been extended (retention 200) every week since, before it lapsed | if its lock is at or after this week's manifest lock: nothing. Else /extend (matched by key, rule 1) and send the retention request: 200 stays PROVED with the new lock. A failure while the OLD lock is still in the future (5xx, SlowDown, an expired URL, a lost answer) keeps it PROVED with its old lock; this run places it at a weekly key (one object) and the next run extends again. Only a lock that has passed, or `unknown` from /extend, makes it LAPSED. | the pool key, or a weekly key this run only |
| LAPSED | was PROVED and its lock passed, or /extend said `unknown` | a weekly upload (one object). A pool PUT would succeed only after the purge removed the old object, and a 412 would burn it, so LAPSED goes weekly and returns to NEW when the next epoch starts. Kept in the table like BURNED. | a weekly key |
| BURNED | a pool PUT answered 412 on a name this Mac had not proved (an earlier killed run, or an object it did not write) | never the pool again this epoch: a weekly upload every week, at a random key `<org>/<member>/<epoch>/<period>/<random>`, the weekly 412 rule as today. Kept in a per-period WEEKLY-PLACED index (name -> key, lock) under the POOL naming key, apart from the weekly-mode index, so it is uploaded once a week, not once a run. | a weekly key |

Name states are saved after each batch's 200s, in EVERY kind of run (company runs included), on the same path that
saves `added` today (backuprun.js:257), so a killed or failed run keeps what it proved. Only names whose PUT was in
flight at the kill come back BURNED. Any pool PUT answer other than 200 and 412 (403, 400, expiry; 5xx retried on the
same URL as putOne does) leaves the name NEW and places it at a weekly key this run; the weekly "412 after an attempt
that may have landed counts as present" rule (backupupload.js:363) never applies to a pool key.
The manifest of a pool-mode run carries the POOL naming key and its id (restore checks every chunk name against the
manifest's own namingKey, backuprestore.js:102-115). A new epoch (member key rotation) starts every name at NEW with a new naming key.

## Rules around the table
1. Exact retention check: the expected XML is built byte for byte from `retain_until` (backup.rs:1508), Mode COMPLIANCE;
   content-md5 is that body's MD5; RetainUntilDate at or after this week's manifest lock and within the PUT ceiling
   (backupupload.js checkOne, 29 to 39 days); the url is the run's bucket and the exact pool key; signed headers exactly
   content-md5, content-length, host; the `retention` query present and nothing beyond the SigV4 set and `retention` (no versionId). Extends are bounded like grants (MAX_REGRANTS);
   each answer's requests live GRANT_SECS.
2. The pool list and `pool_count` contain ONLY names whose object is at a pool key. Weekly-placed names are normal
   chunks of the grant and the manifest (the relay counts only pool names, backup.rs:1794 and :1935).
3. The manifest PUT answers 200 before the first /manifest-pool batch. Batches of at most 900 names (64 KiB signed-body
   cap; a test asserts the largest body fits), one in flight. The PENDING MANIFEST is persisted first: { manifestKey,
   period, epoch, memberKeyId, bucket, names (from the SEALED manifest's pool-keyed objects), poolCount }; resume sends
   only that list (recording is idempotent). Success only when the relay counts the list complete. `backup_pool_stale`:
   extend that batch's names (in /extend calls of at most 500), send each retention request, retry once; a name whose
   retention is not 200, or a second stale, abandons the pending manifest. Also abandoned: any refusal that will not
   change (backup_pool_off, backup_bad_hash, any 4xx but stale, 429 and 401 `replayed`), an epoch or member-key change,
   24 hours. Every retry is signed again with a fresh nonce; `replayed` means retry. A pool run RESUMES a pending
   manifest first, before sealing a new one; an abandon for a refusal that will not change makes the rest of the
   period weekly-mode (remembered). A pending manifest never blocks a weekly run.
4. Pool-off probe, spending nothing: the run's first pool call is /extend of one fresh random 64-hex name (answered
   `unknown`). Pool-off is remembered for a day only on code `backup_pool_off` or the tunnel's real refusal text
   `does not sign POST "/v1/org/backup/extend"` (crates/tunnel/src/coordinator.rs:882), or a 404 with no `backup_off`
   code (a coordinator without the pool routes); only a transport failure ends retryLater; anything else is pool-off
   and pauses nothing. A backup_pool_off later in the run ends it retryLater; the next run, remembered, is weekly.
5. Cadence (needs kosmos#12032 and kosmos-relay#1176): (a) no manifest at all when the tree is unchanged since the
   last sealed manifest of the period (#12032); (b) with #1176 a manifest of names already listed this period costs
   nothing more against the pool-list cap, so only new names count; (c) the Mac keeps, per coordinator period, every
   manifest grant REQUEST it sent (counted before sending, up to 4 a run) and stays at or under 40 of the relay's 50,
   spacing runs over the rest of the period when it nears that; (d) the object allowance is checked too: this run's
   extends (PROVED names whose lock is short) plus new and weekly-placed chunks must fit what is left. A run that does
   not fit is a weekly-mode run if the weekly allowance fits, else a SKIP: its own result flag (not ok, not a failure
   taking the tick's backoff), said once as "next backup at <time>". The allowance: the standard 200,000, or for a
   personal account the larger of 200,000 and 1,200 per GB of the status answer's backupWeeklyGb. First-run estimate:
   the sum of each file's chunk count, not the file count. The switch stays off until a measured real tree fits.
6. The manifest grant's 429s are told apart by message, never by status alone: pool lists used up -> no more pool
   manifests this period; manifests or bytes -> overAllowance as today. If at the manifest grant the pool count no longer
   fits, the run ends with the delay said (it cannot reseal with weekly naming: the reused chunks' plaintext is gone);
   the next run, with pool lists remembered as used up for the period, is a weekly-mode run with its own walk and
   allowance check.
7. Pre-check: in pool mode `index` means the names spent this period; the bound is TWO objects and twice the bytes per
   listed chunk (a 412 costs a pool grant and a weekly grant). The pool index and the weekly-placed index get their own
   checks in step c, so backupEntryProblem and keyOf (backupsnapshot.js:818-833) do not drop them as stale. PROVED,
   LAPSED and BURNED entries survive a Monday crossing (newPeriod); the weekly-placed index is per period. The bound stays
   TWO objects a chunk: a NEW name costs a pool grant, plus a weekly grant on a 412; a PROVED name whose extend fails
   costs the extend plus one weekly grant; LAPSED and BURNED cost one weekly grant. The table is capped at no less than
   indexCapFor; bad entries are dropped one at a time, never the whole table (unlike staleIndex today,
   backupsnapshot.js:814); BURNED and LAPSED entries count under the cap and are evicted last.
8. Company backups: same switch and code; a company bucket is pool-off on the relay today (rule 4 handles it).
   Checkpoints (plan runs only, backupsnapshot.js:995) also save the name states.

## Changes from design review 6 (supersede the table and rules above where they differ)
R1. NO "WEEKLY KEY THIS RUN ONLY". The only weekly placements are BURNED names, every one recorded in the per-period
    weekly-placed index. Any other trouble ends the run retryLater and changes no name's state:
    - a pool PUT answering 5xx (after putOne's same-URL retries), 403, 400 or an expired URL: the name stays NEW;
    - an extend or retention request that does not answer 200 while the old lock is still in the future: stays PROVED;
    - a persistent failure on a pending manifest's resume (3 runs in a row): the pending manifest is abandoned.
    No plaintext is held for a fallback (no memory bound needed). A run that ends this way spends at most what it
    spent before the failure.
    Three runs in a row ending on a PERMANENT answer (403 or 400 on a pool PUT or a retention request) make the rest of
    the period weekly-mode, remembered, and the reason said once.
R2. LAPSED (lock passed) is re-provable: /extend, and if the relay answers known, the retention request at 200 makes
    it PROVED again (this Mac's own PUT 200 made it; with kosmos-relay#1175 nobody can have replaced it). /extend
    `unknown` (the row is gone, the purge may have removed the object) makes it NEW. So a Mac off for weeks returns to
    the pool. The check "PROVED -> LAPSED -> PROVED" now matches the table. A stale-path `unknown` makes that name NEW
    and abandons the pending manifest.
R3. The unchanged-tree skip (rule 5a) compares against the last COMPLETED manifest of the period (list complete, or
    PUT 200 when pool_count is 0); an abandoned or failed manifest clears that record.
R4. Eviction REMOVES an entry (back to NEW: the worst case is one 412, then BURNED). At the end of every completed pool
    run, entries for names not in this run's tree are removed. The cap stays at no less than indexCapFor; no state is
    evicted last.
R5. Saving: name states are saved every 20 batches or 5 minutes, whichever comes first, and at the end, in EVERY kind
    of run (company runs get the checkpoint they lack today; backuprun.js:191 and backupsnapshot.js:995 are plan-only),
    so a kill loses at most 5 minutes of proved names (those come back as 412s, then BURNED). Names are stored as raw
    32-byte values in a separate file beside the state file, not in it, written atomically.
R6. A pool naming key whose name table is missing or unreadable is replaced by a NEW pool naming key (new names; the
    old objects age out under the purge). A rollback to a build without the table therefore never burns the tree.
R7. The probe: 5xx, 429 and 401 `replayed` end the run retryLater (normal tick backoff); only rule 4's codes mean
    pool-off.
R8. Pre-check bound, in pool mode: one object per listed chunk (the PROVED extends, the NEW grants, the BURNED weekly
    grants), as today, plus 10 percent for 412s on NEW names, which then cost a second grant. Not doubled. A tree that
    fits today still fits.
R9. Spend ledger (replaces rule 5d): the Mac keeps, per coordinator period, the objects and bytes it was GRANTED (from
    grant and extend answers) and the manifest grant requests sent. A run starts in pool mode only if the ledger plus
    the LAST completed run's spend (objects and bytes) fits the allowance; else weekly-mode if the last weekly-sized
    estimate fits; else a SKIP. The byte allowance is checked as the objects are.
R10. Persisted state, all listed for step a (writeSteps rebuilds the file from known fields only, backupstate.js:333):
    the pool block's epoch, memberKeyId, namingKey, BUCKET, and the name-table file's name; the pending manifest; the
    pool-off-until time; per-period marks (pool lists used up, weekly-mode, permanent-refusal count); the spend ledger
    and manifest request count; the last completed manifest's tree digest.
R11. The PROVED row no longer records a version id (nothing reads it).

## Weakest premise
That the storage holds a verified object unchanged for its lock (kosmos-relay#1175 measures it). Second: that a real
tree fits the cadence: measure the largest real tree's chunk count, and each plan's allowance, before switch-on.

## Order of work
a. backupstate: the name-state table (NEW is absence; PROVED with lock; LAPSED; BURNED) and the per-period
   weekly-placed index; caps and eviction (an evicted PROVED name becomes LAPSED, never NEW); bad data dropped, not
   refused.
b. backupupload: pool grant entries and pool_uploads (deterministic key check), its own 412 path (412 = BURNED), the
   /extend call and the retention request with rule 1, /manifest-pool batches, the refusal codes and texts.
c. backupsnapshot: pool mode (the table, rules 2 and 7), pending manifest (rule 3).
d. backuprun and backuptick: the switch, the probe (rule 4), the cadence and skip (rule 5), the 429s (rule 6).
e. A drill on a staging relay with the pool on (needs-event, not this PR): measure PutObjectRetention to the same date
   under COMPLIANCE, and what a retention request answers for a missing key (403 or 404).

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each PROVED name once, records the list; restore of
  week 2 byte for byte.
- NEW to PROVED; PROVED to LAPSED (lock passed, or a retention that is not 200) to PROVED again.
- A killed run: its names come back BURNED and go to weekly keys; a mixed manifest (pool and weekly keys) restores;
  the pool list holds only pool-keyed names.
- BURNED costs bytes once a week, not once a run (two runs in one period upload it once).
- A lost /manifest-pool answer retries the same batch and completes; backup_pool_stale extends and retries once; a
  pending manifest is abandoned on backup_pool_off and after 24 hours, and never blocks a weekly run.
- The probe spends nothing; pool-off only on its code or the tunnel's exact text (stubbed from the tunnel, with a
  control on another route).
- Cadence: a tree too big for the period's remaining room skips with nothing spent; manifest grant requests stay at
  or under 40.
- Mutants: success before the last batch; trusting a 412 (no BURNED); counting an extend ANSWER as proof (no retention
  200); recording before the manifest PUT's 200; matching extensions by position; listing a weekly-placed name in the
  pool list; a BURNED name uploaded every run.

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
