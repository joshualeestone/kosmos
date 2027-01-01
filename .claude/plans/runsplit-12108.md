# runsplit-12108: binaryClean's runs views must not overflow on one long run (kosmos#12108)

## Finished looks like
A file holding a NUL and one printable line of 8 MiB or more is checked (binaryClean returns, does not throw) and
stored, where main throws and refuses it as unchecked; proven by a test that fails under the {8,} form.

## Change
- runsOf, and the joined view's runs (from #12107, stacked), match runs as {8} then * instead of {8,}. V8 overflows
  its regex stack on {8,} over one run of 8 MiB or more (measured: 4 MiB fine, 8 MiB RangeError; {8}* fine on a
  64 MiB run). Same runs: a test compares both forms on mixed input, edges included.
- Rejected: split on non-printables plus a length filter (the first version). It builds every short piece of a random
  file: a 64 MiB random JPEG peaked at 1.6 GB and 1.5 s, against 0.57 GB and 0.2 s with match. {8}* measured
  0.62 GB and 0.25 s. Long non-printable runs are fine with both (16 MiB of zeros after a WAV header, 16 MiB of 0x80,
  64 MiB of zeros: all stored).

- engine/secretmask.js, same class (review round 2): FRAGMENT_RUN ({12,}, runs while the board holds known secrets)
  and unspaced's (?:\S ){8,} (runs always) overflowed on one long run too. Measured on main and on this branch before
  the fix: a NUL plus 9 MiB of "A" with a secret held, and a NUL plus 16 MiB of "a a a ...", both threw and were refused
  as unchecked. Both now use {N} then *; all four cases (with and without a held secret) are checked. A text file
  goes through the same mask(), so this also covers long text lines. The other open quantifier in secretmask
  ([b-df-hj-np-tv-xz]{4,}) runs on single short words.

## Dropped from the card
Item 2 (the #5535 split-key test cannot fail) was wrong as a claim about the TEST: its sk-ant- arm passes without the
joined view, but its password arm fails without it (measured), so the test guards the view. Nothing to change.

## Stacked on
binjoin-12105 (PR #12107, same function). Rebase onto main once it merges.

## Tests
engine/backupscan-runsplit-12108.test.js: a NUL plus one 12 MiB line is checked (binaryClean returns true) and stored;
a key at its end is found (binaryClean returns false, not a throw); {8}* equals {8,} on edge inputs; a 12 MiB spaced
line, and a 12 MiB key-character run with a secret held, are checked. 12 MiB leaves margin over the 8 MiB limit.

## Weakest premise
That V8 keeps handling {8}* without recursion at these sizes. Pinned by the 8 MiB test, which runs in CI on every
change to this file.
