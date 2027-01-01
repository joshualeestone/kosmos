# binjoin-12105: backup stores random-looking binary files again (kosmos#12105)

## Finished looks like
A random-looking non-media binary (encrypted file, blob) of 2 MiB is stored by the backup scan, and a key split by one
control byte inside such bytes is still refused, each proven by a test that fails under the matching mutant.

## Cause
`binaryClean` (engine/backupscan.js) added, for non-media binaries, a view with EVERY non-printable byte deleted. In
random bytes about 38% are printable; deleted down to those, they form runs that long_token fires on (and, measured,
assigned_secret and url_credential too at larger sizes).

## Directions considered
1. Count only key-shaped rules in the joined view, not long_token. Rejected: measured, assigned_secret (2 MiB) and
   url_credential (32 MiB) also fire on the fully-joined view, so it does not fix the class; and it drops the
   long_token-only split key (Azure / SendGrid-style), which the joined view exists to catch.
2. Join only across a LONE non-printable byte (printable on both sides). Chosen.

## Measurements (seeded sha256 stream, scratch script, not committed; the committed test covers 2 MiB)
| size | stored before | stored after |
|---|---|---|
| 0.1 MiB | 18 of 20 | 20 of 20 |
| 2 MiB | 3 of 20 | 20 of 20 |
| 8 MiB | 0 of 10 | 20 of 20 |
| 32 MiB | 0 of 10 | 5 of 5 (6.7 s for all five) |
A 64 MiB NUL-heavy file (1 KiB random then 3 KiB of zeros, repeated, like database pages) is stored in 0.76 s.

Review round 1 changed the first version (join on the raw bytes only, whole string passed to the masker):
- the joined view is also taken from the NUL-removed bytes, so a UTF-16 key split by one control character (a control
  byte next to a NUL, never lone in the raw bytes) is caught as it was before;
- only printable runs of 8 or more from the joined bytes are passed to the masker, not the whole string with its
  high bytes. This also removed the one
  chance assigned_secret refusal the first version had at 8 MiB.

## Weakest premise
Seeded sha256 output stands in for real encrypted/compressed files. Real blobs with more printable structure (database
pages, caches) may still trip the other views; this change only removes the joined view's contribution.

## Residuals (stated, not fixed)
- A key split by two or more adjacent control bytes is caught only by its other views (known form, 8+ run), as before
  the joined view existed.

## Tests
engine/backupscan-randombin-12105.test.js: precondition (token is long_token-only, halves do not fire), six seeds at
2 MiB stored, and the control (whole token, token split by \x01, sk-ant- split at its prefix, inside random bytes)
refused. Mutants: full delete restored fails the stored test; joined view removed fails the control.
Plus every backup*, secretmask*, handoffscan*, dataexport*, sourcehash*, repohistory* suite.
Round 1 added a fourth test: the split token flush against random bytes, split twice (\x01 and \x02), and as UTF-16
split by U+0001. Mutant: dropping the NUL-removed joined view fails only that test (the UTF-16 arm).
