# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

Version 2 of this plan (after four design reviews): ONE state table replaces the numbered decisions of version 1, which
the review log below keeps as history. Where anything below the table seems to disagree with it, the table wins.

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its own switch is
off). PREREQUISITES, all before this can be switched on anywhere:
- relay#1172 (pool routes, merged), relay#1173 (connector signs /extend and /manifest-pool, merged);
- kosmos PR #12031 (Mac restore reads pool keys) and kosmos-relay#1174 (Work screen reads pool keys);
- kosmos#12032 (the hourly tick can use up the relay's 50 manifests a week);
- kosmos-relay#1175 (a storage-side condition the pool relies on; measured on real S3 before switch-on).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: each reused chunk this Mac proved is
extended (one object, no bytes), new chunks go into the pool, and the manifest names every chunk with the epoch's pool
naming key. Restore (#12031) and Work (relay#1174) read it.

## The state of one chunk name (per epoch, kept in the state file)
Every chunk the walk seals is named with the epoch's pool naming key. Where its object sits depends on its state:

| state | meaning | this run, while the plaintext is in memory | object listed at |
|---|---|---|---|
| NEW | never tried by this Mac in this epoch | pool grant (`pool` entry) and PUT to `<org>/<member>/<epoch>/pool/<name>`. 200: PROVED. 412: BURNED, then a weekly upload. | the pool key, or a weekly key if it burned |
| PROVED | this Mac's own pool PUT answered 200, and its lock has been extended (retention 200) every week since, before it lapsed | if its lock is at or after this week's manifest lock: nothing. Else /extend (key matched by key, every check of the exact-retention rule below) and send the retention request: 200 stays PROVED; anything else: LAPSED. | the pool key |
| LAPSED | was PROVED, lock passed or an extend failed | pool PUT again. 200: PROVED. 412: BURNED, then a weekly upload. | the pool key, or a weekly key |
| BURNED | a pool PUT answered 412 on a name this Mac had not proved (an earlier killed run, or an object it did not write) | never the pool again this epoch: a weekly upload every week, at a random key `<org>/<member>/<epoch>/<period>/<random>`, the weekly 412 rule as today. Kept in a per-period WEEKLY-PLACED index (name -> key, lock) under the POOL naming key, apart from the weekly-mode index, so it is uploaded once a week, not once a run. | a weekly key |

A killed run's names come back as BURNED (their PUT may have landed), so a kill costs those chunks' bytes once a week
for the rest of the epoch. A new epoch (member key rotation) starts every name at NEW with a new naming key.

## Rules around the table
1. Exact retention check: the expected XML is built byte for byte from `retain_until` (backup.rs:1508), Mode COMPLIANCE;
   content-md5 is that body's MD5; RetainUntilDate at or after this week's manifest lock and within the PUT ceiling
   (backupupload.js checkOne, 29 to 39 days); the url is the run's bucket and the exact pool key; signed headers exactly
   content-md5, content-length, host; the `retention` query present. Extends are bounded like grants (MAX_REGRANTS);
   each answer's requests live GRANT_SECS.
2. The pool list and `pool_count` contain ONLY names whose object is at a pool key. Weekly-placed names are normal
   chunks of the grant and the manifest (the relay counts only pool names, backup.rs:1794 and :1935).
3. The manifest PUT answers 200 before the first /manifest-pool batch. Batches of at most 900 names (64 KiB signed-body
   cap; a test asserts the largest body fits), one in flight. The PENDING MANIFEST is persisted first: { manifestKey,
   period, epoch, memberKeyId, bucket, names (from the SEALED manifest's pool-keyed objects), poolCount }; resume sends
   only that list (recording is idempotent). Success only when the relay counts the list complete. `backup_pool_stale`:
   extend that batch's names (in /extend calls of at most 500), send each retention request, retry once; a name whose
   retention is not 200, or a second stale, abandons the pending manifest. Also abandoned: any refusal that will not
   change (backup_pool_off, backup_bad_hash, any 4xx but stale and 429), an epoch or member-key change, 24 hours.
   A pending manifest never blocks a weekly run.
4. Pool-off probe, spending nothing: the run's first pool call is /extend of one fresh random 64-hex name (answered
   `unknown`). Pool-off is remembered for a day only on code `backup_pool_off` or the tunnel's real refusal text
   `does not sign POST "/v1/org/backup/extend"` (crates/tunnel/src/coordinator.rs:882); anything else ends retryLater
   and pauses nothing. A backup_pool_off later in the run ends it retryLater; the next run, remembered, is weekly.
5. Cadence: the Mac keeps, per coordinator period, every manifest grant REQUEST it sent (counted before sending, up to 4
   a run) and the pool counts it declared. A pool run starts only if (a) declared + the last sealed pool manifest's
   pool-keyed count (first run of an epoch: the weekly index size, or the file count) + one more tree stays under 4
   object allowances, and (b) manifest grant requests stay at or under 40 of the relay's 50. Otherwise the run is a
   SKIP: its own result flag (not ok, not a failure taking the tick's backoff), said once as "next backup at <time>".
   The allowance: the standard 200,000, or for a personal account the larger of 200,000 and 1,200 per GB of the status
   answer's backupWeeklyGb. Example: a 200,000-chunk tree gets 2 pool manifests a week.
6. The manifest grant's 429s are told apart by message, never by status alone: pool lists used up -> no more pool
   manifests this period; manifests or bytes -> overAllowance as today. If at the manifest grant the pool count no longer
   fits, the run ends with the delay said (it cannot reseal with weekly naming: the reused chunks' plaintext is gone);
   the next run, with pool lists remembered as used up for the period, is a weekly-mode run with its own walk and
   allowance check.
7. Pre-check: in pool mode `index` means the names spent this period; the bound is TWO objects and twice the bytes per
   listed chunk (a 412 costs a pool grant and a weekly grant). The pool index and the weekly-placed index get their own
   checks in step c, so backupEntryProblem and keyOf (backupsnapshot.js:818-833) do not drop them as stale. PROVED and
   BURNED entries survive a Monday crossing (newPeriod); the weekly-placed index is per period.
8. Company backups: same switch and code; a company bucket is pool-off on the relay today (rule 4 handles it).
   Checkpoints (plan runs only, backupsnapshot.js:995) also save the name states.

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
