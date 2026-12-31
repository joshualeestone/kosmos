# poolup-10544: the Mac uploads to the chunk pool (kosmos#10544, Mac side, slices ii + iii)

Behind KOSMOS_BACKUP_POOL (off by default; the relay refuses pool fields with `backup_pool_off` while its own switch is
off). Prerequisites, all before this merges: relay#1172 (pool routes, merged), relay#1173 (connector signs /extend and
/manifest-pool, merged), kosmos PR #12031 (Mac restore reads pool keys), kosmos-relay#1174 (Work screen reads pool keys).

## What finished looks like
With the switch on, a week whose files did not change uploads no chunk bytes: it extends the lock on each pooled chunk
it names (one object of allowance, no bytes), uploads only new chunks into the pool, seals a manifest whose every chunk
key is `<org>/<member>/<epoch>/pool/<name>` and whose naming key is the EPOCH's pool naming key, then records the
manifest's pool list in batches. Restore (PR #12031) and Work (relay#1174) read it.

## Decisions (from 10544-slice2-mac-scope.md, kept)
1. ONE slice for the grant `pool` field, the uploads, /extend, manifest `pool_count` and /manifest-pool. Splitting
   uploads from the manifest change would store every chunk twice (weekly copy and pool copy) for a release.
2. A pool manifest never mixes weekly and pool chunks. With the switch on, every chunk is named with the epoch pool key
   and put in the manifest's naming key; the first pool run of an epoch re-uploads everything once (into the pool).
3. Pool index on the Mac: per epoch, name -> { lockedUntilMs, week } of chunks whose object this Mac PROVED: a 200 on
   its PUT, or a 200 on its retention request. Never a row-only fact (review D1: the relay writes the row at grant time,
   before any PUT, so a row is not an object). Capped like the weekly index (MAX_INDEX), evicted oldest-week first.
4. Extends happen PER BATCH DURING THE WALK, while the chunk's plaintext is still in memory (review D: a later pass
   could not upload an `unknown` name without reading a file that may have changed). For each sealed chunk:
   - indexed with a lock at or after this week's manifest lock: reuse, nothing spent;
   - otherwise ASK /extend FIRST (an `unknown` spends nothing; a known name spends one object, no bytes), match each
     extension by its key, never by position, check the key is `<org>/<member>/<ctx.epoch>/pool/<name>`, the answer's
     epoch, the signed headers (exactly content-md5, content-length, host), the `retention` query, and that the body's
     RetainUntilDate equals `retain_until` and is at or after the manifest lock; then SEND the retention request:
     200 = proved (index it), 404 NoSuchKey = upload it, anything else = the uploader's retry rules;
   - `unknown` or 404: grant a `pool` entry (with `chunks: []` when the batch has no weekly chunk) and PUT.
   Each extend's requests last GRANT_SECS (15 min); asking again spends again, so extends are bounded like grants
   (MAX_REGRANTS).
5. Pool keys are the name, not random, so pool uploads get their OWN path in backupupload (parseGrant's repeated-key
   refusal and the random-key 412 argument, backupupload.js:22-31 and :296-313, do not apply): a 412 on a pool PUT means
   an object is there; it counts as stored only after an /extend for that name and a 200 on its retention request. An
   `unknown` or a 404 after a 412 is a refusal, never trusted. (A 412 comes only from this Mac's own earlier run, an
   evicted index entry, or a state file moved from another Mac: the pool naming key is per Mac, review N1.)
6. The manifest PUT must answer 200 before the first /manifest-pool batch. Then batches of at most 900 names (connector's
   64 KiB signed-body cap; 900 x 67 bytes plus key and nonce is about 60.6 KB; a test asserts the largest body fits),
   ONE batch in flight, RESUMED, not restarted: recording is idempotent (INSERT OR IGNORE; a retried batch adds 0), so a
   lost answer retries the same batch. `backup_pool_stale` on a batch: extend every name of that batch (and send the
   retention requests) and retry it once; a second stale ends the run retryLater with the manifest kept for the next
   run to resume. Only a list the relay calls complete makes the run a success. A NEW manifest only when the name
   budget (2 x pool_count + 50,000) cannot fit the rest.
7. CADENCE AND THE DECLARED LIMIT (review D2): a member's pool manifests of one week may declare at most 4 object
   allowances together (backup.rs POOL_LISTS_PER_ALLOWANCE; 800,000 at the standard 200,000), checked at the manifest
   grant after the run's extends and uploads are spent. So the Mac keeps, in the state file, the pool counts it
   declared this week, and before walking it skips the run (no spend, "next pool backup at <time>") unless
   declared + this tree's chunk estimate + one tree of reserve stays under the limit. That spaces runs by tree size:
   hourly for small trees, daily or less for a 200,000-chunk tree. The allowance comes from the relay (member_caps;
   a personal plan's is its own): until an endpoint reports it, the Mac uses the standard figure and treats a 429
   backup_quota on the manifest grant as "the limit is lower": no new pool manifest until next Monday 00:00 UTC.
8. `backup_pool_off`, or a connector that does not sign /extend (older tunnel, before relay#1173): the run's FIRST pool
   call is an /extend of up to 500 index names (or one name when the index is empty), before any pool grant, so either
   answer shows before anything pooled is spent. Then the run falls back to weekly keys from the start, and the Mac
   remembers that pair as pool-off for a day (as backup_off pauses, backuptick.js:222), so a pool-off company bucket
   (backup.rs:298-300) does not walk twice every hour. A pool-off answer AFTER the manifest was declared: keep the
   manifest, end retryLater, and the next run (now remembered pool-off) backs up weekly.
9. Company backups: same switch, same code path; a company bucket is pool-off on the relay today (decision 8 handles it).
10. Long personal runs: checkpoints save the pool index too (backuprun.js:240-246), and the allowance pre-check (`fits`,
   backupsnapshot.js:857) counts the extends a pool run will spend (unindexed reused names), not only new chunks.

## Weakest premise
That a real tree fits: extends cost one object per reused chunk once a week (an extended lock covers the whole week),
and declarations cost the tree's chunk count per manifest (decision 7). At the standard 200,000 objects a week, a tree
of 200,000 chunks gets one extend pass and about 3 pool manifests a week; a 20,000-chunk tree gets about 30. Measure the
largest real tree's chunk count, and the allowance the relay reports for each plan, before switching the pool on.

## Order of work
a. backupstate: pool index (read, write, cap, evict); tests incl. a bad index dropped, not refused.
b. backupupload: grant `pool` entries + `pool_uploads` parse (deterministic key check: the url's path ends with
   `<org>/<member>/<epoch>/pool/<name>`); extendChunks (presigned PutObjectRetention: method, ?retention, Content-MD5
   over the coordinator's XML, lock date = this week's); recordManifestPool batches; refusal codes.
c. backupsnapshot: pool mode (pool naming key for names and manifest; index from the pool block; extend-before-seal).
d. backuprun: wire the switch through, fallback on backup_pool_off, success only after the list is recorded.
e. Order inside b to d: retention request answers first (b), cadence and resume (c, d) before any run wiring.
f. A drill with the throwaway board once a staging relay has the pool switch on (needs-event, not this PR).

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each name once, records the list; restore of week 2
  through restorefetch byte for byte.
- A killed run (412 on first PUT) recovers through /extend and a 200 retention; an `unknown` or 404 after a 412 is refused.
- A row with no object (grant answered, PUT never sent): extend says known, retention says 404, the chunk is uploaded.
- A lost /manifest-pool answer retries the same batch and completes the same manifest; backup_pool_stale extends and
  retries once.
- Cadence: a tree too big for the week's remaining declared limit skips the run with nothing spent.
- An older connector (no /extend) and backup_pool_off both fall back before any pool grant, remembered for a day.
- backup_pool_off falls back to weekly with nothing pooled.
- Mutants: success before the last batch; counting an extend ANSWER as stored (no retention 200); trusting a 412 without
  extend; recording before the manifest PUT's 200; matching extensions by position; mixing a weekly key into a pool
  manifest.
- Drill (step e) measures two S3 answers: PutObjectRetention to the same date under COMPLIANCE, and a 404 on a missing key.

## Review log
- Design review 1 (opus): 2 BLOCKER, 8 WARNING, 5 NIT, all folded in above. BLOCKER: an /extend answer is not a lock
  (the row precedes the object; the lock moves only on the retention request's 200) -> decision 3, 4, 5. BLOCKER: the
  per-week declared limit (4 allowances) with an hourly tick -> decision 7 (cadence from the tree size, skip with
  nothing spent). WARNINGs: resume instead of a new manifest, backup_pool_stale (6); extends during the walk, extend
  before grant, match by key, full answer checks (4); a pool path apart from random keys (5); pool-off remembered a
  day and an older connector detected before any pool grant (8); checkpoints and the pre-check (10). NITs: no
  cross-device collision (5); body sizes tested (6); manifest 200 before recording (6); drill answers; `chunks: []`.
