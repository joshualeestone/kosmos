# bkskip-12032: do not spend a manifest a run when nothing changed; pace grant requests

Card: joshualeestone/kosmos#12032 (assigned by Baron, m19750). Shape approved by Baron (m19752, m19754).

## Measured first
- A second takeSnapshot of an unchanged tree granted a second manifest (manifestsGranted 2, uploaded chunks 0).
- The relay grants 50 manifests a period (backup.rs MEMBER_MANIFESTS_PER_PERIOD) and charges each grant REQUEST;
  one run can send up to 4 (backupupload MAX_REGRANTS 3). Hourly runs spend the 50 by mid-week.

## Shape
- backupsnapshot: contentHash over epoch, member key, naming key id, files, redacted, skipped, skippedNotListed.
  Equal to input.lastSealed (not a hand-over): ok:true, unchanged:true, no seal, no grant. Every answer carries
  manifestAsks (and askedAt when one was sent), counted through backupupload onManifestAsk BEFORE each request.
- backupstate: per period sealed, manifestAsks, askedAt, askedFor ("<epoch>:<memberKeyId>"), validated on read and
  write; withRun adds manifestAsks and sets sealed only on ok && !unchanged.
- backuprun: before the walk, paced:true when manifestAsks >= 40, or when askedFor matches and less than 4 hours
  have passed since askedAt. lastSealed is handed on only when askedFor matches.
- backuptick: paced:true neither backs off nor clears said-once reasons.
- personalbackup noteRun: a paced answer leaves the panel note alone (decided: a paced hour is not a try).

## Disclosed
- The count is written with the run's state write: a process killed mid-run can undercount by at most 4.
- A changed tree waits up to 4 hours for its backup (the weakest premise: that 4 hours suits a busy agent).

## Validation 1 (head 0efd09d67d)
- rc=1: the only reds were tools.print-roots-9942.test.js (34 tests, a file this change does not touch). The same
  file alone passes 63/63 in this worktree and on a main checkout: a suite-load or environment red, not this change.
  Re-checked in the final validation.

## Review log
- R1 (opus): 0 BLOCKER, 3 WARNING, 1 CONVENTION, 4 NIT. All addressed but the hash nit:
  - WARNING the count reached disk only with the run's last write (a kill in the manifest step, or a failed write,
    undercounted up to 4): FIXED, backuprun now writes a reservation (MAX_REGRANTS + 1, with askedAt/askedFor)
    before take(); checkpoints keep it; the run's own write keeps the real count (withRun from `p`). A run that
    dies overcounts and waits (the safe way). The #7746 item 5 checkpoint test counts writes by position: moved by one.
    Mutations: no reservation red; reservation kept through the final write red.
  - WARNING the epoch/member arms failed before any hash (an old-key index is refused): FIXED, fresh stores, assert
    ok, not unchanged, and a manifest stored.
  - WARNING nothing tested takeSnapshot's counter link: FIXED, a test whose uploadManifest calls onManifestAsk 1 and 3
    times, on success and failure (mutation: snapshotInner given deps not d, red).
  - CONVENTION contract headers: FIXED (takeSnapshot input and answers, runBackup flags).
  - NIT tests that could not fail: the last backuprun assert now fails if the reservation is kept (above); the upload
    throwing-counter arm asserts ok === true in a bucket of its own (mutation: no try, red).
  - NIT untested edges: added the cap boundary (39 runs, 40 paced) and a new epoch not paced nor handed the old hash.
  - NIT ASKED_FOR_RE took 15 epoch digits: FIXED to backupupload's EPOCH_ID (16).
  - NIT add the bucket and device key to the hash: DECLINED. An unchanged run uploads no chunk, so state.bucket is
    null and the hash would never match; a new device key does not make the older manifest unreadable (it opens
    with the device key it was sealed under).
