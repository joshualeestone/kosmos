# manifestretry-8738: the leaving computer keeps a hand-over manifest and sends it again (kosmos#8738)

## Why (the card's first open item)
The coordinator moves a hand-over to `packed` when it grants the manifest, before the upload. A manifest upload that
then failed could not be finished by a new try (a new naming key gives a new hash; the coordinator re-grants the same
hash only), so the receiving computer ended the hand-over as failed after its hour and the company had to start again.

## What
- engine/backupsnapshot.js: a hand-over pack whose manifest upload failed AFTER its grant was answered
  (grantSpent === true) hands back `resend: { bytes, bucket, chunks }`: the sealed manifest and the stored chunks it
  names. Backups and an unanswered grant are unchanged.
- engine/handoversend.js: such a failure keeps the manifest (send-<id>.manifest, send-<id>.resend.json under
  <store.ROOT>/handover) instead of a final or a new try; a `packed` part with a kept manifest for the same key
  (seal_pub and agents) gets the same bytes again through backupupload.uploadManifest, every SOFT_RETRY_MS, at most
  MAX_RESEND (3) times: inside the receiver's MISSING_GRACE_MS (an hour). A final refusal or the last failed send
  ends it with "the last part of the pack could not be sent", and the receiver ends the hand-over at its hour as
  before. The sweep removes the kept files with the decision file; a changed part drops them.

## Tests
- handoversend-8710.test.js: kept and sent again with the same bytes, bucket, chunks and prefix; the wait; once only;
  the CONTROL without resend sends nothing; MAX_RESEND; a final refusal; another key never gets it (with a same-key
  CONTROL); a restart; the sweep.
- backupsnapshot-handover-8710.test.js: end to end through the real uploaders and a local bucket that refuses the
  manifest, then the same bytes sent again land and the successor opens the whole pack; CONTROL: an unanswered
  manifest grant hands nothing back.
- Perturbations: the sender's save disabled turns its 3 new tests red; the snapshot's resend disabled turns its test red.

## Weakest premise
That a manifest PUT that "failed" did not in fact land: if it did, the second send is answered `present` by the
uploader (ok), so that case also ends right; measured only through the stub's 412 arm, not real S3 (the #8710 drill
covers the 412 on real S3).

## Left on the card
The pack index (whole pack per try) and folderBytes yielding.
