# tmpslash-9879: test-data-root-1511 passes whatever shape TMPDIR has (kosmos#9879)

## What happened
`tools/test-data-root-1511.sh` failed 4 of its 36 arms on any plain local shell on a Mac. macOS sets TMPDIR with a
trailing slash; the test built its folders as `"${TMPDIR}/test-data-root-1511.X"`, so the path it expected held a
doubled slash, and it compared that as text with the path the product prints, which has one. On 12-04 this made a
stand-in macOS shell run red at command 115 of 176 before the 0.8.45 pin (#9867), and a control on plain main was
needed to separate it from the change.

## Change
One file, the test:
- TMPDIR loses its trailing slashes at the top (a bare `/` is kept), before any folder is made.
- A new arm at the end: no temp path this test made carries a doubled slash.

## The product side, measured
The card asked whether the product should also normalise a doubled slash. It already does: with the doubled-slash
folders, `_kosmos_data_root` printed the path with a single slash (that difference is what failed the arms). Nothing
to change there.

## Tests
- TMPDIR ending in `/`, in no slash, and in `//`: ALL PASS (37 arms), rc 0, each.
- Mutant, the strip loop made a no-op, TMPDIR ending in `/`: 5 FAILED (the four old arms and the new one). Restored.

## Rejected
- Comparing resolved paths in each of the four arms: four edits where one line removes the cause, and the next arm
  written would have the same fault.
- Changing the product to print the path as given: the single slash is the better answer.

## Weakest premise
That CI's TMPDIR has no trailing slash. I did not read its value; the hosted job passes without this change, which
is what I rest on.

## What would change my mind
A runner where TMPDIR is unset and /tmp is not writable; the test would have failed there before this change too.
