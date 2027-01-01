# runsplit-12108: binaryClean's runs views must not overflow on one long run (kosmos#12108)

## Finished looks like
A file holding a NUL and one ordinary printable line of 8 MiB or more (measured up to 64 MiB, see Memory) is checked (binaryClean returns, does not throw) and
stored, where main throws and refuses it as unchecked; proven by a test that fails under the {8,} form.

## Change
- runsOf, and the joined view's runs (from #12107, stacked), match runs as {8} then * instead of {8,}. V8 overflows
  its regex stack on {8,} over one run of 8 MiB or more (measured: 4 MiB fine, 8 MiB RangeError; {8}* fine on a
  64 MiB run). Same runs: the minimum length is pinned by the boundary tests below.
- Rejected: split on non-printables plus a length filter (the first version). It builds every short piece of a random
  file: a 64 MiB random JPEG peaked at 1.6 GB and 1.5 s, against 0.57 GB and 0.2 s with match. {8}* measured
  0.62 GB and 0.25 s. Long non-printable runs are fine with both (16 MiB of zeros after a WAV header, 16 MiB of 0x80,
  64 MiB of zeros: all stored).

- engine/secretmask.js: NOT changed, after two rounds. Three of its regexes (FRAGMENT_RUN {12,} while a secret is
  held, unspaced (?:\S ){8,} always, wordLike's consonant {4,}) also throw on one run of several MiB, as on main. Round 2
  rewrote the first two as {N} then *; round 3 found the third, and measured that finishing is worse than throwing:
  32 MiB of "a a a ..." took 3.8 to 4.4 GB and up to 60 s, and 64 MiB of "A" with a secret held ran out of memory
  under the data-export worker's 1 GB cap (a process crash instead of one refused file). Reverted; those pathological
  files stay refused, as on main. Filed as kosmos#12112 with what a bounded fix needs.

## Dropped from the card
Item 2 (the #5535 split-key test cannot fail) was wrong as a claim about the TEST: its sk-ant- arm passes without the
joined view, but its password arm fails without it (measured), so the test guards the view. Nothing to change.

## Stacked on
binjoin-12105 (PR #12107, same function). Rebase onto main once it merges.

## Tests
engine/backupscan-runsplit-12108.test.js: a NUL plus one 9 MiB line is checked (binaryClean returns true) and stored;
a key at its end is found (binaryClean returns false, not a throw); the same line is checked while a secret is held
(checked held first); and the minimum run length through the product code, one case per helper: a known key cut into
8-character pieces by two-byte gaps in a WAV file (plain runs view only; 7-character pieces stored as the control),
and 4 + lone byte + 4 pieces (joined view only). 9 MiB clears the 8 MiB limit. Mutants, each measured: runsOf back to
{8,} fails the three line tests; runsOf at {9} fails only the WAV case; the joined view at {9} fails only the 4+4 case.

## Memory (review rounds 4 and 5)
The backup snapshot scans on the board's own thread (default heap 4 GB here); the data-export scan runs in a worker
capped at 1 GB. Measured, one line of "word " with a NUL on this branch, against main on the same 64 MiB of text in
81-byte lines with a NUL (which main already scans in full):

| case | main, many lines | this branch, one line |
|---|---|---|
| 64 MiB, board heap, no secret held | checked, 17 s, 3.7 GB | checked, 22 s, 3.7 GB |
| 64 MiB, board heap, a secret held | out of memory | out of memory |
| 32 MiB, 1 GB worker cap, no secret held | | checked, 8 s, 1.25 GB |
| 64 MiB, 1 GB worker cap | out of memory | out of memory |

So one long line now costs what the same bytes in many lines already cost on main, including running the board out
of memory at 64 MiB with a secret held. That limit predates this change and applies to ordinary multi-line files;
bounding it belongs to mask(), not to this view, and is recorded on kosmos#12112. This change adds the single-line
shape to it and in exchange backs up single-line files of 8 MiB and up that main refused.

## Weakest premise
That V8 keeps handling {8} followed by * without recursion at these sizes. Pinned by the 9 MiB tests, which runs in CI on every
change to this file.
