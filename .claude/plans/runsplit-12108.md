# runsplit-12108: binaryClean's runs view must not overflow on one long line (kosmos#12108)

## Finished looks like
A file holding a NUL and one printable line of 8 MiB or more is stored by the backup scan (main refuses it as
unchecked), proven by a test that fails under the match form; and the #5535 split-key arm fails when the joined view
is removed.

## Change
- runsOf in binaryClean takes runs with split on non-printable bytes and a length filter, not match(/[...]{8,}/g),
  which overflows the regex stack on one run from 8 MiB (measured 4 MiB fine, 8 MiB RangeError). Same approach as
  #12107's joined view. The character class is unchanged (printable ASCII and tab; newline still ends a run).
- #5535 test: add an arm splitting sk-ant-api03- from its body and the body again, with a precondition that no piece
  fires alone, so it fails without the joined view (the old arm's 46-character remainder fires long_token alone).

## Stacked on
binjoin-12105 (PR #12107, same function). Rebase onto main once it merges.

## Weakest premise
That split and filter return exactly the runs match returned. Both take maximal runs of the same class; a test
compares them on mixed input.
