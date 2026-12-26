# packindex-8738: a hand-over pack index across tries

> **Superseded on one point (kosmos#8738, 12-26):** a 403 from the store now reads as gone, not unclear. See `forbidgone-8738.md`; what this plan says about a 403 describes the code before that change.

Card: kosmos#8738, item "Whole pack per try". Decision on the card (comment 7966538286, Splinter 14:27 asked for it built
behind KOSMOS_ORG_HANDOVER). Stacked on walkyield-8738 (itself on sessionwhole-8738, PR #11724); rebased onto main
once those merge.

## What changes

- `backupsnapshot.takeSnapshot`: a hand-over takes an index whose every entry is under its own prefix, unlocked, and
  sealed to this pack's member key (`staleIndex` otherwise). A backup's epoch and lock rules move into
  `backupEntryProblem`, asked only of a backup. Unchanged: the bucket check, one key per chunk, one owner.
- `handoversend`: after a failed try, `keepIndex` writes `send-<id>.index.json` (owner-only, `writeSecret` 0600): the
  part key, the company, the member key id, the tick time at the start of the first try that stored chunks (`born`, unchanged by later tries, so no later than the oldest object it names), the try's
  naming key, the bucket, and every chunk stored by this try and the index it was given, each with its sealed size.
  The next try of the same part, company and member key, within a day of `born`, reads it in `packAfterTie`: the same
  naming key (so the same content gets the same chunk names), the entries, the bucket. An index that fails any of
  those is removed as it is read.
- Before a try uses an index, `stillStored` asks the coordinator for one presigned HEAD per reused object
  (`POST /v1/mac/org/handover/have`, the relay half, built separately) and sends a whole HEAD request to each, never a
  range request (a range answers 206 for a missing name). A 200 with the sealed size: kept (keys are random per grant,
  so that key and size are that chunk). A 404: left out and uploaded again. Another length: the index is wrong, the try
  packs whole and the file is removed. Anything else (no route on an older coordinator, a refusal, a 403, a 5xx, no
  answer, the 2-minute limit): the check stops, the try reuses only what it confirmed, and everything else is uploaded
  again. So the board half is safe to ship before the relay half: until the route exists, every try packs whole, as
  today.
- Dropped on success (`dropSend`), on a final failure, on `staleIndex` (and none offered again to that part in this
  run), when a try reached its manifest grant, answered or not (its kept manifest is what is sent again), and by both
  sweeps.

## Rejected

- A coordinator-side reset of `pack_bytes`: it cannot tell a new try from more chunks.
- A naming key derived from the device key: reuses the device key's material, and a rotated key silently voids it.
- An index across hand-overs: another prefix, which the read route refuses.

## Tests

- backupsnapshot-handover-8710: try 1 stores every chunk and is refused at the manifest; try 2 with its index asks
  only the manifest grant, and the pack opens with every file. CONTROL: without the index try 2 asks grants again.
  The refusal cases: another member key, another hand-over's prefix, a locked entry.
- handoversend-8710: index written owner-only from `added`; reused with the same naming key, merged across tries;
  dropped on staleIndex, on success, on a final failure, on an answered manifest grant; another company's ignored.
- Perturbations (each red): no keepIndex, no org check, no drop on final, no drop on manifest, mode not 0600, the old
  blanket refusal in the snapshot.
- handoversend-8710 also: every reused object is HEADed; gone is uploaded again, both present kept, all gone keeps the
  naming key with no index, another length / a 403 / no route packs whole and removes the index; an index for another
  part (seal_pub or agent list), another member key, or older than a day is removed; a stale index is not offered
  again in the run. Perturbations, each red: no HEAD check, a 404 kept, no length check, a 403 accepted, no part-key
  check, no member-key check, no age check, the stale flag ignored.
- Review 2: the check stops at HAVE_TOTAL_MS (2 minutes on its own clock) and packs whole, keeping the index; 8 HEADs at
  once; only another length removes the index (a 403, no route, a 5xx or no answer may pass later); any manifest
  resend drops it, answered or not; an index others can read is removed unread; both sweeps take `.index.json`.
  Perturbations, each red: a lost manifest answer kept, no time limit, dropped on every unclear answer, never dropped,
  no mode check, either sweep without `.index.json`.
- Review 3: a check that stops early (a 403, no route, a 5xx, no answer, the time limit) reuses what it already
  confirmed, object by object, and the rest is uploaded again under the same naming key; the index file keeps every
  entry but those seen gone (404), so unconfirmed ones are checked again next try. Only another length makes the try
  pack whole and removes the file. A file over MAX_INDEX_BYTES is not read. Perturbations, each red: the confirmed
  subset discarded, the file rewritten from the checked subset, a gone entry left in the file.
- Review 4: a 200 with no Content-Length (a proxy that drops it) is unclear, not another length; entries carried from
  the file are kept only when this try's grants name the same bucket; the index is checked and read through one open
  file that follows no link; an index over MAX_INDEX_BYTES is never written. Perturbations, each red: a missing length
  read as another length, entries carried across buckets, the write cap too small, the mode check removed.
- Review 5: readIndex refuses (and removes) an index whose chunk name is not 64 hex or whose object key is not this
  hand-over's prefix plus a plain tail, the coordinator's own rule; HEAD links are https only (no test exception in
  shipped code); a manifest grant refused outright keeps the index (the record still packs); an index shown wrong
  starts this try's index afresh (no old `born` or bucket). Perturbations, each red: no name check, no key check,
  any link scheme accepted.
- Review 6: a HEAD link carrying a user name or password is never fetched; the comments say a size match shows an
  object of that size under a random write-once key, that what an unclear check could not confirm counts against the
  cap again, when `born` starts, and that Windows relies on the folder's access rules. Perturbation, red: links with
  credentials accepted.
- Review 7: a 150-chunk index is asked in two coordinator calls (100 and 50), with at most 8 HEADs in flight, and all
  150 are reused; comments on a throw (the real snapshot never throws), the naming key after a drop, and Windows
  links. Perturbations, each red: no limit on HEADs at once, a batch of 200, a batch loop that skips a key.
- Review 8 (the cap): an index whose every entry was seen gone is removed; a try whose check confirmed nothing still
  rewrites the file under its own bucket; comments on when `born` is taken and on what a stale index costs. Not
  reviewed again (8 rounds, Splinter's cap): the proof says converged: false. Perturbation, red: the all-gone file kept.
- Blind check of review 8's fixes (Splinter, 15:14): one fresh Opus reviewer on f2d264dda2..803f5bd430 only. One
  warning: the file's-bucket fallback had no test. Added the case where a is gone and b answers 403 (nothing
  confirmed; the file keeps b under b1 and loses a); red when the fallback is removed. Three comments now say what
  the code does (when the file is removed, when it is rewritten, born across a bucket change).

## Weakest premise

That an object the HEAD check saw is still there when the successor reads it. The check runs at the start of the try,
and a store's lifecycle rule removes a hand-over's objects after some days (7 on the drill bucket), so an index is
used for at most a day after its first try. Between the HEAD and the receiver's read, only that lifecycle rule could
remove an object, and a day is well inside it. A reused chunk can be up to a day older than a fresh one when the
successor reads it, so the store's lifecycle must exceed a day plus the time a successor may take to read. Would change it: a store whose lifecycle is shorter than a day, or a
coordinator rule that removes objects while a hand-over packs.
