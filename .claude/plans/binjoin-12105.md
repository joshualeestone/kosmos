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

## Measurements (seeded sha256 stream, scratch script, not committed)
| size | stored before | stored after |
|---|---|---|
| 0.1 MiB, 20 seeds | 18 | 20 |
| 2 MiB, 20 seeds | 3 | 20 |
| 8 MiB, 20 seeds | 0 (of 10) | 19 |
The one refusal left at 8 MiB (seed d, also at 32 MiB as a prefix) is assigned_secret on a chance `Key=` joined with a
short value. Stated residual.

## Weakest premise
Seeded sha256 output stands in for real encrypted/compressed files. Real blobs with more printable structure (database
pages, caches) may still trip the other views; this change only removes the joined view's contribution.

## Residuals (stated, not fixed)
- A key split by two or more adjacent control bytes is caught only by its other views (known form, 8+ run), as before
  the joined view existed.
- Roughly 1 in 20 random files at 8 MiB and up still refused by a chance assignment shape.

## Tests
engine/backupscan-randombin-12105.test.js: precondition (token is long_token-only, halves do not fire), six seeds at
2 MiB stored, and the control (whole token, token split by \x01, sk-ant- split at its prefix, inside random bytes)
refused. Mutants: full delete restored fails the stored test; joined view removed fails the control.
Plus every backup*, secretmask*, handoffscan*, dataexport*, sourcehash*, repohistory* suite.
