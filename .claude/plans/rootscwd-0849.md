# rootscwd-0849: the roots tool reads a relative folder the same wherever it is run from

## What happened
The 0.8.49 staging cut stopped at 18:11 CST on 2026-12-05. One node test was red three times alone:
`tools.print-roots-9942.test.js`, "a relative folder is unresolved, never quiet", which read `shared` where it
expects `undecided`. Every pull request run of the same test is green.

## Cause, reproduced
`untrustedOwn` in `tools/print-roots.js` judged every sandbox folder, relative ones too. A relative one was resolved
against the folder the TOOL runs in. A release tree is built at `<temp>/kosmos-release.<x>`, and a `kosmos-*` entry
directly under the temp folder is the product's own (kosmos#10018). So from a cut, `work/workers` landed inside the
product's temp folder and was flagged. Reproduced on this Mac from a copy of main at such a path: 53 pass, 1 fail.

## Change
- `tools/print-roots.js`: `untrustedOwn` does not judge a folder that is not absolute. The report lists each such
  value itself as unresolved (`own:<variable>` in its cannot-tell list), so the answer is "cannot tell" (exit 2)
  whether or not that variable has a row of its own.
- `tools.print-roots-9942.test.js`: a test that runs the report from a `kosmos-release.*` folder directly under the
  account's temp folder and from the home folder, expects `undecided` from both, and keeps a control: an absolute
  sandbox folder that is the real home is still flagged.

## Safety reading
Before: such a folder answered `shared` (exit 1) or `undecided` (exit 2) depending on where the tool ran. After: always
`undecided`. Neither is "nothing found" (exit 0). Exit 2 is the tool's "could not be decided", which it says is
never permission. One case does read weaker than before: a relative folder that really lands in the real install,
with the tool run from the folder that shows it, read `shared` (exit 1) and now reads `undecided` (exit 2) from
everywhere. That is the price of an answer that does not depend on where the tool is run.

## Review round 1 (opus)
- WARNING fixed: my first form dropped a relative value and relied on its row saying unresolved. Not every sandbox
  variable has a row (on Windows the board's home has none once the folders under it are set), so such a value could
  go from flagged to nothing. The report now adds every relative value to its cannot-tell list itself. Test: the
  Windows case, asked about from here; a mutant without the new entries turns the test red.
- WARNING fixed: the control now asserts the `own:` entry for the absolute folder, which only this check makes.
- NIT fixed: the control runs from the temp tree.
Not measured: the Windows case on a Windows host (it is asked about as Windows from a Mac).

## Measured
- With the change: 55 pass, 0 fail, here and from a copy of the tree under the temp folder.
- Without the change (the test kept): the new test is red, 54 pass, 1 fail.

## Rejected
- Changing only the test (running it from a fixed folder). The tool would still answer by where it is run from.
- Resolving a relative folder against the board's start folder. The tool does not know it; the row says so.

## Weakest premise
That nothing depends on a relative folder being flagged `shared`. The moved-home check beside it is unchanged
and still resolves a relative HOME against the tool's folder; I left it, as a relative HOME is not a case a board runs with.

## Done when
A release cut passes this file in its own tree. Until the re-cut does, this is mechanism built, not measured.

## Review round 2 (sonnet): nothing above NIT
- NIT fixed: the safety reading above said "both refuse"; it now says what exit 2 is and names the one weaker case.
- NIT kept: a relative folder that has a row is listed twice in the cannot-tell list (its row and its own: entry),
  so the count of undecided checks is one higher per such folder. The verdict and exit code do not change.
- NIT kept: the test's sandbox folder is left behind, as the file's other tests leave theirs (the test scope clears it).
