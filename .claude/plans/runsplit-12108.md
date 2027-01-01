# runsplit-12108: binaryClean's runs views must not overflow on one long run (kosmos#12108)

## Finished looks like
A file holding a NUL and one raw printable run longer than 4 MiB is refused as not checked by an explicit length
cap (RUN_TOO_LONG), at the same length on every Node version, without running mask() on it. Callers see what they saw
when main's regex overflowed (scanFile, the PDF and office readers all report not checked). Runs of up to 4 MiB, and
every view main masked whole (the joined views, the PNG text views), are checked as before. Proven by tests that fail
under the {8,} form, with the cap removed, off by one, or returning false instead of throwing.

## Change
- runsOf, and the joined view's runs (from #12107, stacked), match runs as {8} then * instead of {8,}. V8 overflows
  its regex stack on {8,} over one run of 8 MiB or more (measured: 4 MiB fine, 8 MiB RangeError; {8} then * fine on
  a 64 MiB run). The match has to survive the long run for the cap to see it.
- runsOf (the plain, NUL-removed and PNG profile views) throws RUN_TOO_LONG when a run is longer than MAX_RUN (4 MiB).
  A throw, not false: the PDF and office readers map false to "looks like a password or key" and an exception to
  "could not be checked", and main reached them with an exception (review round 7).
- The joined views are NOT capped (review round 7, BLOCKER): their runs include newlines, and a text store with no
  newlines joins into one long line that main masked whole and stored (#12105's 8 MiB store test, which a joined cap
  failed). Capping them would drop files main backed up.
- Rejected, round 1: split on non-printables plus a length filter. It builds every short piece of a random file: a
  64 MiB random JPEG peaked at 1.6 GB and 1.5 s, against 0.57 GB and 0.2 s with match (0.62 GB and 0.25 s with
  {8} then *).
- Rejected, round 6: no cap (rounds 1 to 5 of this branch). Without it a long raw run reaches mask(), whose cost grows
  with the run: measured under the data-export worker's 1 GB cap with a secret held, a single base64-like run ran out
  of memory at 8 MiB and a "word " run at 16 MiB; on the board's own thread (about 4 GB default heap, where the backup
  snapshot scans), one 64 MiB line with a secret held ran out of memory. Main never reached that, because it threw
  first. Turning a refused file into a crash of the board is worse than refusing it.
- engine/secretmask.js: not changed. Three of its regexes (FRAGMENT_RUN, unspaced, wordLike) also throw on one run of
  several MiB; rewriting them made mask() finish at a cost of GBs (reverted in round 3). The joined and PNG text views
  can still hand mask() a long line, as on main. Filed as kosmos#12112.

- The cap covers runsOf's NUL-removed view too: NUL-separated records join there into one run. Main's {8,} overflowed
  on that view as well, so it is the same 4-to-8 MiB trade as a raw run (review round 8), pinned by a test.
- The kosmos#11583 second look (a PDF more than 1,024 bytes in) refused only on a found key, so a RUN_TOO_LONG in an
  early image stopped the read and the file went on to the plain-bytes scan, which cannot see a key in a later
  compressed image (review round 8; reproduced: stored without the fix). It now refuses the file as not checked when
  binaryClean threw during the read, for any reason (round 9: mask() itself can throw on a long joined line). Other
  reader answers that stop short (unreadable text, too big) are kosmos#12113, Renet Tilley's.

- A buffer holding both a too-long raw run and a key throws (not checked) rather than returning false (a key): both
  refuse; only the reason differs.

## Measured at the cap (4 MiB, NUL first, a secret held, 1 GB old-space cap)
| shape | result |
|---|---|
| base64-like | completes (key-shaped, refused), 3.8 s, 1.33 GB peak |
| "word " | completes (stored), 4.6 s, 0.80 GB |
| "a a a " | completes (stored), 6.3 s, 0.95 GB |
| "AAAA" | completes (stored), 2.4 s, 0.74 GB |
| base64-like, 64 MiB | refused by the cap in 0.36 s, 0.52 GB |

## What it gives up
A single raw printable run between 4 MiB and the length at which main's {8,} match overflowed (measured: 4 MiB fine
and 8 MiB overflowing for "word " and "A"; with a secret held, main's refusal of a 6 MiB base64-like run came from the
same place) was checked on main and is now refused. That includes text-like runs and flat-colour image data whose
pixel bytes are all printable (an uncompressed BMP or TIFF, a decoded PDF image, an office media part with a flat
region of about 1.4 to 2.8 million RGB pixels), which now refuse the whole file (review round 10). Measured at 4 MiB,
the base64-like shape peaked at 1.33 GB under the worker's cap; a flat "AAAA" run at 0.74 GB. Not measured between 4
and 8 MiB per shape. The cap trades those files for a fixed limit that cannot crash the board; a bounded mask()
(kosmos#12112) would let it rise.

## Not changed here: the many-lines case (kosmos#12112)
Main already runs mask() over the whole printable text of a binary file made of many short lines, and over the
joined views' long lines, up to the 64 MiB file limit: 64 MiB of text in 81-byte lines with a NUL took 17 s and
3.7 GB on the board heap with no secret held, and ran out of memory with one held. The cap here covers only raw runs,
the one shape main refused; the total-size fix belongs to mask() and is recorded on kosmos#12112.

## Dropped from the card
Item 2 (the #5535 split-key test cannot fail) was wrong as a claim about the TEST: its sk-ant- arm passes without the
joined view, but its password arm fails without it (measured), so the test guards the view. Nothing to change.

## Stacked on
binjoin-12105 (PR #12107, same function). Rebase onto main once it merges.

## Tests
engine/backupscan-runsplit-12108.test.js (about 6 s, 9 tests): one 9 MiB run throws RUN_TOO_LONG and scanFile reports
it as not checked; a clean run of exactly 4 MiB is stored and one byte longer throws; the same in a WAV file (plain
runs view alone, exactly 4 MiB stored as the control); the NUL-removed view (NUL-separated records joining past 4 MiB
throw, under it stored); 3 MiB + lone byte + 3 MiB, one 6 MiB joined run, is stored (joined view uncapped, as on
main); 6 MiB of short lines is stored; the minimum run length, one case per helper, each with a 7-character control;
and a late PDF (past the 1,024-byte window) whose first image is over the cap is refused as not checked, with a
control at the cap where the key in the second image is found.
Mutants, each measured to fail: runsOf back to {8,}; no cap; >= instead of >; the cap returning false instead of
throwing; the joined view at {7}; the second-look refusal removed (the late-PDF test stores the file with the key).

## Weakest premise
That 4 MiB is a safe run length for every shape on the board and in the worker. It is measured for four shapes
under the 1 GB worker cap with a secret held, the worst (base64-like) at 1.33 GB peak RSS, which is over the
nominal 1 GB old-space cap but completed; a shape more costly per byte than base64 could still exhaust the worker at
4 MiB. A lower cap would refuse more files that main checked.
