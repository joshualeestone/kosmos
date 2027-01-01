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

Review round 2:
- a key split by one invisible UTF-8 character (2 or 3 bytes: zero-width space, zero-width joiners, word joiner, BOM,
  soft hyphen, the set secretmask strips from text, plus the no-break space) was caught before and missed by the
  lone-byte rule; those byte sequences now join like a lone byte. Random files still store 20 of 20 at 2 and 8 MiB.
- the NUL-removed joined view is skipped when the file holds no NUL (it would repeat the first).

Review round 3:
- the residual sentence in the code comment was too narrow and partly wrong; it is removed from the code and stated,
  measured, above.
- found while measuring its timing nit: a text-heavy store whose records end in lone control bytes joins into ONE run,
  and extracting runs with match(/[...]{8,}/g) overflows the regex stack from 8 MiB, so the file was refused as
  unchecked (main stores it). Runs are now taken with split on non-printable bytes. 64 MiB of such a store: main
  stores in 12.9 s, this branch in 20.3 s (two more views). The existing runsOf has the same overflow for one run of
  8 MiB with no newline; unchanged here, it fails closed.

## Weakest premise
Seeded sha256 output stands in for real encrypted/compressed files. Real blobs with more printable structure (database
pages, caches) may still trip the other views; this change only removes the joined view's contribution.

## Residuals (stated, not fixed)
The delete-everything view on main joined a key across ANY run of non-printable bytes; this one joins only across
one lone byte or one listed invisible character. So these splits are now caught only by the key's other views (its
known form, a run of 8 or more characters):
- two or more adjacent non-printable bytes;
- any other non-ASCII character in UTF-8 (2 or 3 non-printable bytes), visible (an accented letter, an ellipsis) or
  not (U+200E, U+200F, U+202F, U+2028);
- U+FEFF in UTF-16 (FF FE). The other listed invisible characters in UTF-16 are either still joined (U+00AD, U+00A0
  become a lone byte once NULs are removed) or were never joined on main either (U+200B to U+200D and U+2060 leave a
  printable byte behind).
Measured, a long_token-only token split inside a zero-filled blob, main then this branch: U+00AD and U+00A0 in UTF-16
skip on both; U+FEFF in UTF-16 skip then store; U+200B to U+200D and U+2060 in UTF-16 store on both; U+00E9, U+2026,
U+200E and U+202F in UTF-8 skip then store. The first two residuals are unlikely inside a credential; a
long_token-only key split that way is the case that passes.


## Tests
engine/backupscan-randombin-12105.test.js: precondition (token is long_token-only, halves do not fire); six seeds at
2 MiB stored; and controls, inside random bytes, that are refused: the whole token, the token split by \x01, the
sk-ant- key cut into 7-character pieces (no printable run of 8, checked), the token flush against the
random bytes, split twice, as UTF-16 split by U+0001, and split by each listed invisible character. Mutants: full
delete restored fails the stored test; joined views removed fails three control tests.
Plus every backup*, secretmask*, handoffscan*, dataexport*, sourcehash*, repohistory* suite.
Round 1 added a fourth test: the split token flush against random bytes, split twice (\x01 and \x02), and as UTF-16
split by U+0001. Mutant: dropping the NUL-removed joined view fails only that test (the UTF-16 arm).
Round 2: a fifth test splits the token by each invisible character. (Round 2 also re-split the sk-ant- arm so no
piece fired alone; that was not enough, see after round 4.) Mutants: without the invisible-character sequences only that test fails;
without the joined views three tests fail.
Round 3: a sixth test stores an 8 MiB text-heavy store whose records end in lone control bytes; with the match form
restored only that test fails.
After round 4 (found while building kosmos#12108): the sk-ant- arm still did not depend on the joined view. Its three
pieces, each 8 or more characters, reach the plain runs view joined by newlines, and secretmask's split_secret finds the
key there. Measured with the joined views removed: that arm was still refused. It now cuts the key into 7-character
pieces fenced by two NULs, so no plain run sees any of it; measured, refused with the joined views and stored without.
