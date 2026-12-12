# filesempty-10921: kosmos task files ends in the same summary line when nothing was checked (kosmos#10921)

Addresses #10921.

## The gap
`kosmos task files` (engine/tasklist.js filesLines, the one copy both CLIs print) ended in a summary line with counts
when something was checked, and in only a sentence ("No built tasks in any project.") when nothing was. A script that
reads the summary line found none and stopped as if the format had changed.

## Decided
- **The card's first ask: the same summary line with zeros.** The sentence for a person stays, first; the summary line
  follows it: "0 built tasks with a delivered file in <project> | across your projects: 0 match, 0 changed, 0 missing."
  It covers all three empty cases (nothing built, built without --file, files since withdrawn), which share one branch.
- **Rejected: `--json`.** A new flag every reading script must adopt, on both CLIs, for one count. It can come later on
  its own card if a script needs the per-file results.
- **Not added to the zero line:** the advice line and "Checked on this computer", which are about files that were opened.
  The words "0 match" say nothing was opened, not that every file matched.

## Tests
- engine/filesempty-10921.test.js: one pattern, written as a script would, reads the summary in both empty cases (one
  project and --all) and, as the control, when a file was checked.
- cli.task-files-8214.test.js: its two pinned empty outputs now include the zero line.
- Mutant: with the new line removed, both empty-case tests fail and the control passes.

## Review 1 (Opus): converged, no BLOCKER or MAJOR
- Confirmed: the zero line matches the non-empty line's wording for one project and --all; the only pins of the old
  output were the two in cli.task-files-8214.test.js; the exit code is unchanged and error paths never reach it.
- Named, not changed (MINOR, older than this): when only closed tasks' files were checked, the line starts
  "N closed task(s) with a delivered file" (#10880's pinned shape), which a pattern for "built tasks" misses.
- Named (NIT): with files, the "built without --file" and "since withdrawn" counts trail the summary line; with none they
  stay on the sentence, so a pattern anchored at "missing.$" reads the zero line but not a line with those trailers.
- Named (NIT): when nothing was checked but older closed tasks were left out, the zero line is followed by the line that
  says how many were not checked.

## Weakest premise
That scripts read the summary line by this shape. The card's report says its scripts looked for the summary line; a
script that matched the exact sentence for the empty case still finds it, since it is kept.
