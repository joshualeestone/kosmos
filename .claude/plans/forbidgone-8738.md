# forbidgone-8738: a store's 403 reads as gone in the hand-over HEAD check (kosmos#8738)

## Why
The hand-over switch-on list had "s3:ListBucket on the live hand-over store key". Without it, S3 answers a HEAD on a
missing object with 403, not 404. `stillStored` read 403 as unclear, which has two effects:
- the check stopped, so only what was already confirmed was reused;
- the missing object's entry stayed in the index, so every later try stopped the check at that same object.

The decision and its weakest premise are on kosmos#8738 (comment 8099645125, 12-26).

## Change
- `engine/handoversend.js` `stillStored`: 403 returns 'gone', like 404. The block comment says why, and the comment's
  list of unclear answers no longer names 403.
- `engine/handoversend-8710.test.js`, the HEAD-check test:
  - the three 403 cases now expect gone: the entry leaves the file, and the same naming key is kept;
  - a new 500 case keeps the unclear path covered: the confirmed entry is reused and the unconfirmed one stays in the
    file.
- The other-bucket test used "every HEAD answers 403" to stand for "nothing confirmed". It now answers 500, so it still
  tests what it names.

## Costs, stated here rather than in the code comment
- A 403 for another reason now reads as gone, so those objects are uploaded again. Examples: a key without
  s3:GetObject, an expired presigned link (5 minutes, coordinator clock), a deny policy.
- If that try also stores nothing, nothing is left to name and the index file goes. Example: an expired key that
  refuses the uploads too. A later try then packs whole, and the old objects count against the pack's cap once more.
- A key without s3:GetObject turns reuse off and nothing on the computer reports it. Neither the hand-over modules nor
  their neighbours log anything, so no log line was added. s3:GetObject is on the switch-on list instead (kosmos#8738).

## Not changed
- The relay. The coordinator still signs the same HEADs. Its `mac_have` and `presign_head` comments still say a 403
  packs whole; that comment fix rides with the next relay change on #8738 (noted on the card).
- Hand-over stays off (KOSMOS_ORG_HANDOVER).
- The signed /handover/have from a real Mac is still owed.

## Checks
- `node --test` on the handoversend, handoverrecv, handoverseal and windows-coupling-audit files: 89 tests, 0 failed.
- Control: main's handoversend.js with the new test file fails, at "b answers 403 ... b leaves the file".
