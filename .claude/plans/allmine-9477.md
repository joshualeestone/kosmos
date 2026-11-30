# allmine-9477: `task list --all` is an agent's own projects (kosmos#9477)

## What was wrong
The board already keeps a caller on its agent token ALONE to its projects. An agent that also sends the board token (most do)
was read as the person: every project, with nothing on a row to say it is not a member.

## Finished looks like
- `--all` (Mac, Linux, Windows) from a caller whose own token names it: only the projects it is on. The count line says
  "across N projects you are on", only when the board says it kept them.
- `--every-project` (also `--all --every-project`), with the same --blocked, --built, --state and --stale: every project, each
  row of one the caller is not on ending "(not a member)". Out of place it is refused, never dropped.
- No agent token (a person): unchanged. One that names nobody is refused, as it is alone and for --mine (review 1: it failed
  open). On an agent token alone, --every-project still reads only
  its projects (the board's rule), and the count line says so, and
  a line says the others are not listed (review 2).
- An older board that ignores every=1 is refused, not printed unmarked. A new command's plain --all against an older board
  still prints that board's list, without "you are on" (the two ship together; accepted). Help and `kosmos task --how` say which is which.

## Decided
- In the board, not the CLIs: one rule (tokenOnlyOnProject, every stored record), one place, both commands.
- Not `task files --all` (a check of delivered files, no order=state) and not the Tasks view.
- Rejected: `--all` unchanged plus a marker. The card asks for the safe default, and a marker alone is still read past.
- `--mine` keeps its some-record rule for an id stored twice, so there `--all` can hold less than `--mine`. Rare; left.
- WEAKEST PREMISE: that no coordinator depends on `--all` sweeping projects it is not on. One that does has --every-project.

## Checks
cli.task-list-mine-7992.test.js (three new tests), server.tasks-across-7057.test.js (one) and the files that read these
lists; 11 mutants, each red. Review 3 found a guard I had not run (cli.task-listmarks-render-9203): the new mark's words are
now in markwords.js, so a title carrying them prints quoted, and the fixtures set the field.

## Left
A non-hex agent token is dropped by both commands before the board sees it (existing), so that shell reads as a person's.

## Folded in
engine/fedseal.compare-4658.test.js: 400 draws become 900. The first full validation was green but for that test, by chance
(about 1 run in 1,600); a rerun is a full suite either way.
