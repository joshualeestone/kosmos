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
3. Pool index on the Mac: per epoch, name -> { lockedUntilMs, week } of chunks this Mac CONFIRMED uploaded or
   extended. Never a name without an upload or an extend answer behind it (slice i review 1). Capped like the weekly
   index (MAX_INDEX), evicted oldest-week first; an evicted name is simply uploaded again (412 handling below).
4. Each week, before sealing: /extend every pool name the snapshot uses whose lock ends before this week's manifest
   lock (backupsnapshot.js:832 rule: no chunk may unlock before its manifest). A name answered `unknown` is uploaded
   (grant `pool` entry). Extend spends one object each, so the index is what keeps a week cheap.
5. Pool keys are deterministic (the name), unlike weekly keys (random). So the uploader's 412 rule changes for pool
   uploads: a 412 on the FIRST attempt means the object is already there (an earlier run that was killed, or another
   device of this member). It counts as stored only after an /extend answers for that name (the extend proves a row
   exists and sets this week's lock). A 412 whose extend says `unknown` is a refusal, never trusted.
6. Success only after every /manifest-pool batch is recorded (at most about 900 names a batch: the connector's 64 KiB
   signed-body cap; the relay allows 5,000). A part-recorded list is not a backup: the run ends retryLater and the next
   run makes a NEW manifest (the relay's name budget, 2 x pool_count + 50,000, is spent by retries). Restore reviews
   showed why: a manifest naming an unrecorded pool key makes the read route refuse its whole batch.
7. `backup_pool_off` from the relay on any pool call: this run falls back to weekly keys from the start (a fresh
   snapshot with the weekly naming key), and the run says so once. Nothing pooled is half-made.
8. Company backups: same switch, same code path (the member is the company account). No separate scope.

## Weakest premise
That one run can afford an /extend per reused chunk. At the standard 200,000 objects a week this holds for a tree of
up to about 200,000 chunks; past that, decision 4 would spend the allowance on extends. The relay documents the same
limit ("a snapshot of more chunks than the weekly object allowance cannot keep all of them in the pool"). Measure the
largest real tree's chunk count before switching the pool on anywhere.

## Order of work
a. backupstate: pool index (read, write, cap, evict); tests incl. a bad index dropped, not refused.
b. backupupload: grant `pool` entries + `pool_uploads` parse (deterministic key check: the url's path ends with
   `<org>/<member>/<epoch>/pool/<name>`); extendChunks (presigned PutObjectRetention: method, ?retention, Content-MD5
   over the coordinator's XML, lock date = this week's); recordManifestPool batches; refusal codes.
c. backupsnapshot: pool mode (pool naming key for names and manifest; index from the pool block; extend-before-seal).
d. backuprun: wire the switch through, fallback on backup_pool_off, success only after the list is recorded.
e. A drill with the throwaway board once a staging relay has the pool switch on (needs-event, not this PR).

## Checks to write
- Two weeks, same files: week 2 uploads no chunk bytes, extends each name once, records the list; restore of week 2
  through restorefetch byte for byte.
- A killed run (412 on first PUT) recovers through /extend; an `unknown` after a 412 is refused.
- A part-recorded list ends retryLater and the next run seals a new manifest.
- backup_pool_off falls back to weekly with nothing pooled.
- Mutants: success before the last batch; trusting a 412 without extend; mixing a weekly key into a pool manifest.
