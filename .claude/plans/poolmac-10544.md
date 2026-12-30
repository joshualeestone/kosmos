# poolmac-10544: chunk pool, Mac side, slice (i): an epoch naming key and pool names, kept but not sent

Card: joshualeestone/kosmos#10544 (umbrella #7404). Relay side is merged (relay#1169, #1171, #1172). Everything here is
behind `KOSMOS_BACKUP_POOL`, off by default; with it off, nothing a backup writes or sends changes.

## Why this slice first
Today every chunk is named with a random per-WEEK naming key (backupstate.js forPeriod), so every chunk is new each week.
The pool needs a name that stays the same across weeks inside one member-key epoch. Before anything is sent to the relay,
the Mac has to keep that key and compute the names, and the state file has to carry them through every read and write.

## Decisions (each with what would change it)
1. One RANDOM naming key per EPOCH, made by the same newNamingKey and stored like today's (the Mac's own 0600 state file).
   Not derived: a derived key needs a secret to derive from and buys nothing, since restore never needs the Mac's copy.
   Changes if: restore has to rebuild names without a manifest (it does not today).
2. A member key never changes inside an epoch (backupmemberkey.js:7-8), and the pool prefix carries the epoch, so a key
   rotation always lands in a new pool. A replaced Mac in the same epoch has no state file, draws a new key, and loses
   dedup once, with no name clash. Changes if: a member key can change inside an epoch.
3. New optional top-level state block `pool: {epoch, memberKeyId, namingKey, namingKeyId}`, with `forEpoch(state,
   epoch, memberKeyId)` beside forPeriod: same epoch and member key resumes it, anything else starts a new key.
   It keeps NO names (review 1): nothing is uploaded to a pool in this slice, so a kept name would read as "already in
   the pool" in slice (ii) and skip an upload; and a set capped per epoch would fill and stop learning. Slice (ii)
   designs the pool index with real upload records (object key, lock, the week it was last seen).
   Omitted when absent, so a state file with the switch off is byte-identical to today's.
4. writeSteps drops unknown fields today (backupstate.js:305), so `pool` is added to readFileSteps and writeSteps, and
   kept when the switch is later turned off. An older build writing the file drops it: dedup lost once, no harm.
5. takeSnapshot computes `chunkName(poolNamingKey, piece)` next to today's name when given a pool key, and returns those
   names separately. The manifest, the grant and `names`/`objects` are unchanged in this slice.
6. Restore is untouched: it verifies every chunk with the manifest's one naming key (backuprestore.js:105-114). Which key
   a pool manifest carries is decided in slice (iii), when pool chunks first appear in a manifest.

## Weakest premise
That the pool's naming key, kept alone, is worth landing before anything uses it. It is: slice (ii) can then start from
a key that has already survived real reads and writes, and with the switch off nothing changes.

## Not in this slice
Grant `pool` field and uploads (ii); /extend and /manifest-pool (iii); restore reads of pool chunks (iv); company backup.
Company runs: the switch is one check in runBackup, so with it on a company run also keeps a pool key and computes pool
names (nothing is sent, so no harm). Slice (ii) must decide, before any upload, whether company backups use the pool
(KOSMOS_BACKUP_POOL is one global switch while company backup is per company). The computed names are for slice (ii)
to consume; until then they cost one extra HMAC per chunk with the switch on.

## Checks
- New tests: forEpoch resume / new-key arms; sync and async read and write keep `pool` (a key, no names); switch off
  writes no `pool`; a real takeSnapshot over the same files in two weeks returns the same pool names under two weekly keys
  (control: the weekly names differ), a one-chunk file's pool name is its HMAC, a 16-byte pool key is refused; the run
  keeps the block on a failed snapshot and when the switch is turned off.
- Every pinned test listed in the scope note still passes; yarn test:pre-pr.
