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

## Not changed
- The relay. The coordinator still signs the same HEADs.
- Hand-over stays off (KOSMOS_ORG_HANDOVER).
- The signed /handover/have from a real Mac is still owed.

## Checks
- `node --test` on the handoversend, handoverrecv, handoverseal and windows-coupling-audit files: 89 tests, 0 failed.
- Control: main's handoversend.js with the new test file fails, at "b answers 403 ... b leaves the file".
