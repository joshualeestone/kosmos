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
