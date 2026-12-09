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
  (seal_pub and agents) in `packed` or `receiving` gets the same bytes again through backupupload.uploadManifest:
  first at the next tick, then every SOFT_RETRY_MS (the last send's time kept on disk, so a restart does not send
  early), for as long as Kosmos+ lists the part, MAX_RESEND (6) as a backstop. The real end is the receiver's
  MISSING_GRACE_MS hour from ITS first look; after it the part is no longer listed. A 412 means the earlier upload
  landed (write-once key, this hash only): done. A final refusal or the backstop ends it with "the last part of the
  pack could not be sent" (kept on disk for the notice across a restart). No resend without a bucket. The sweep
  removes the kept files with the decision file; a changed part drops them.
- kosmos-relay regrant-8738 (must land first): the coordinator re-grants the same manifest in `receiving` too, since
  the successor's first read moves `packed` there whether or not the manifest landed (review 1's BLOCKER).

## Tests
- handoversend-8710.test.js: kept and sent again with the same bytes, bucket, chunks and prefix; the wait; once only;
  the CONTROL without resend sends nothing; MAX_RESEND; a final refusal; another key never gets it (with a same-key
  CONTROL); a restart; the sweep.
- backupsnapshot-handover-8710.test.js: end to end through the real uploaders and a local bucket that refuses the
  manifest, then the same bytes sent again land and the successor opens the whole pack; CONTROL: an unanswered
  manifest grant hands nothing back.
- Perturbations: the sender's save disabled turns its 3 new tests red; the snapshot's resend disabled turns its test red.

## Weakest premise
That the receiver's hour is enough: an upload that takes long to fail leaves fewer sends inside it. And the 412 arm
is measured through a stub only (the #8710 drill measures S3's 412 on a second PUT of the same key).

## Left on the card
The pack index (whole pack per try) and folderBytes yielding.

## Review 1 (Opus): 1 BLOCKER, 3 WARNING, 3 NIT
- [BLOCKER] the successor's first read moves packed to receiving, and the re-grant was packed-only: FIXED, relay regrant-8738 and the sender sends in receiving, first at the next tick.
- [WARNING] a resend after a PUT that did land got 412 and failed: FIXED, httpStatus on the refusal, 412 is done.
- [WARNING] otherBucket returned a resend with no bucket: FIXED, none then, and saveResend checks its fields.
- [WARNING] the 192 MiB manifest was read every tick: FIXED, the record first, the bytes only when due.
- [NIT] the give-up was memory only: FIXED, kept on disk for the notice.
- [NIT] saving blocks the tick: LEFT, once per failed upload, as the snapshot's own writes.
- [NIT] tests did not model the receiver's read: FIXED, receiving and 412 arms.

## Review 2 (Sonnet, both repos): no BLOCKER
- [WARNING] relay test: assert_eq!(bool, false) fails clippy -D warnings: FIXED, codes asserted.
- [WARNING] the sender's 3 sends could fall past the receiver's hour: FIXED, sends while listed, backstop 6.
- [NIT] after-done and other-size arms passed on any non-2xx: FIXED, codes asserted.
- [NIT] retryLater counts toward the backstop: LEFT, the receiver's hour bounds it anyway.
- [NIT] a restart sent at once: FIXED, the last send's time kept on disk.
- [NIT] a due resend delays other parts' packing by one tick: LEFT, one leaving computer has one part in practice.

## Review 3 (Opus, both repos): no BLOCKER; the relay half clean
- [WARNING] with no company here the tick returned before the sweep, so a kept manifest could stay for good: FIXED, swept a day later.
- [WARNING] a manifest whose grant's answer was lost was not kept: FIXED, kept when there is no status and no refusal code.
- [NIT] the 412 arm was stub-only: FIXED, the real uploader's 412 on a second send is asserted.
- [NIT] the 'keyed' control state does not exist; the snapshot control did not check where it failed: FIXED.
- [NIT] deploy order: the relay half must serve first: said in the PR.
- [NIT] a failed metadata write leaves tries unsaved: LEFT, the receiver's hour bounds it.

## Review 4 (Sonnet): no BLOCKER
- [WARNING] a lost grant answer skipped the retryLater wait and MAX_SOFT ceiling (a full repack every tick): FIXED, only a certainly answered grant skips them.
- [WARNING] a manifest kept from an earlier try could be sent after a later try's grant (another hash): FIXED, every new try drops it first.
- [NIT] a kept record had no company: FIXED, it names it and another drops it.
- [NIT] a wrong_state give-up records its own sentence: LEFT, shown only while the part is listed.

## Review 5 (Opus): no BLOCKER
- [WARNING] every failed send counted toward MAX_RESEND, so 90 minutes of network trouble ended a good hand-over: FIXED, retryLater sends have MAX_SOFT in a row (six hours), others MAX_RESEND.
- [WARNING] a gateway 5xx after the coordinator granted was not kept: FIXED, kept on no refusal code and no status or a 5xx.
- [WARNING] the no-company sweep also ran while the company was merely unreadable, deleting a day-old manifest and decision files: FIXED, only kept manifests a week old (KEPT_MAX_MS); decision files stay.
- [NIT] a 429 kept a manifest: FIXED, a 429 is a refusal.
- [NIT] an unsavable count meant no ceiling: FIXED, given up (and a given-up part is skipped in memory, as its files may not go either).
- [NIT] header wording: FIXED.

## Review 6 (Sonnet): no BLOCKER
- [WARNING] an unreadable kept manifest (EIO, EMFILE) was dropped with no notice: FIXED, counted as a failed send and kept; only ENOENT drops it.
- [NIT] a give-up whose files could not be removed was sent again after a restart: FIXED, a recorded final is checked first.
- [NIT] a lost-answer keep had no time on disk, so a restart sent early: FIXED, its time is kept.
- [NIT] the 192 MiB read blocks the tick: LEFT, once per send, as the uploader's own copy.
- [NIT] the 412 arm through the real uploader: already covered in backupsnapshot-handover-8710.test.js (second send, httpStatus 412).

## Review 7 (Opus): no BLOCKER
- [WARNING] a gateway 5xx keeps the manifest but the pack's own wait (RETRY_MS, an hour) held the first send to about the receiver's hour: FIXED, a kept manifest is sent within SOFT_RETRY_MS.
- [NIT] a pack final on the same try (its last attempt) stopped a kept manifest from finishing a packed hand-over: FIXED, only the resend's own give-up (resendFinal) stops it.
- [NIT] a failed removal of an old kept manifest, then a restart, can send it and show a false notice: LEFT, needs two disk errors in a row; the coordinator refuses the other hash, nothing is written.
- [NIT] a kept bytes file that disappears gives no notice on the leaving side: LEFT, the receiver ends it at its hour and the company sees that.

## Review 8 (Sonnet, last under the 8-round cap): no BLOCKER, no WARNING. Converged.
- [NIT] a give-up by a final code shows the generic sentence, not FINAL_CODES': LEFT, the part is then normally no longer listed.
- [NIT] the 192 MiB read blocks the tick: LEFT (as review 6).
- [NIT] the sender's 5xx test fakes the snapshot: covered by backupsnapshot-handover-8710.test.js (504 kept, 429 not).

## Validation
yarn test:pre-pr on 02ebf67983, 16:06 CST: 65 guards, 87 test files, 1137 tests, 0 failures. Perturbations as recorded per round.
