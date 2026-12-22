# packindex-8738: a hand-over pack index across tries

Card: kosmos#8738, item "Whole pack per try". Decision on the card (comment 7966538286, Splinter 14:27 asked for it built
behind KOSMOS_ORG_HANDOVER). Stacked on walkyield-8738 (itself on sessionwhole-8738, PR #11724); rebased onto main
once those merge.

## What changes

- `backupsnapshot.takeSnapshot`: a hand-over takes an index whose every entry is under its own prefix, unlocked, and
  sealed to this pack's member key (`staleIndex` otherwise). A backup's epoch and lock rules move into
  `backupEntryProblem`, asked only of a backup. Unchanged: the bucket check, one key per chunk, one owner.
- `handoversend`: after a failed try, `keepIndex` writes `send-<id>.index.json` (owner-only, `writeSecret` 0600): the
  part key, the company, the try's naming key, the bucket, and every chunk stored by this try and the index it was
  given. The next try of the same part and company reads it in `packAfterTie`: the same naming key (so the same
  content gets the same chunk names), the entries, the bucket. Dropped on success (`dropSend`), on a final failure, on
  `staleIndex`, when a manifest grant was answered (the record is `packed`), on a changed part, and by both sweeps.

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

## Weakest premise

That an object an earlier try stored is still in the store at the next try. Nothing on the coordinator deletes a
hand-over's objects while it is `packing`, but nothing promises it; a missing one makes the receiver refuse the pack
(a chunk with no stored object) and the hand-over ends failed, not retried whole. Would change it: a coordinator rule
that removes objects during `packing`.
