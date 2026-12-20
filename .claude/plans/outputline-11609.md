# outputline-11609: `kosmos whats-new` says per release whether a command's existing output changed (kosmos#11609)

## Why
An agent that reads command output (task lists, the room) reads every release's notes to learn one thing: did any
command it parses now print something different? The notes are written for a person, so "no" needs reading them all.

## Done
1. A pool item may carry `output`: the commands whose existing output that change alters, each `kosmos <words>`
   (`["kosmos task list"]`). An EMPTY list is a real answer: the item was checked and changes no command's output.
   The pool check refuses any other shape. notesFor carries it into the build's notes, as it does `restart`.
2. `kosmos whats-new` ends each version's block with one line:
   - `Command output changed, per these notes: kosmos task list (<title>)` for each item that names one, then
     `; the other notes were not checked` when some notes in that version carry no `output`;
   - `Command output changed, per these notes: none` only when EVERY note in that version carries `output` and none names a command;
   - nothing at all when no note in that version carries `output`.
3. `--json` gives the same answer per version in `outputByVersion`, so an agent need not work it out.

## Decided
- "none" is printed only when every note in the version was checked (the card's weakest premise: a "none" nobody
  checked is worse than silence). A version nobody checked prints no line, not "not recorded": every release before
  this one would otherwise carry a line that says nothing to a person.
- No guard that asks for the field on items touching install/kosmos: a guard that guesses would be noisy (the card
  leaves it to whoever builds it, and I leave it out).
- Nothing in the pool is marked here. Marking a release's items is the release writer's call.

## Weakest premise
The line speaks for the notes, not the release: a change that rewords a command's output and has no pool item is not
in it, which is why the line says "per these notes" and docs/releasing.md asks for a note (notesOnly when only an agent
would notice). Beyond that:
That a version's notes in a build are all the notes of that version. notesFor files a note under one version per
platform, and `format` sees whole versions, so it holds; a note held out of a build is not in it, so "none" covers only
what this platform shipped, which is what the reader installed.

## Tests
engine/releasenotes-output-11609.test.js: notesFor carries the field; the three line forms and the mixed case; the pool
check's refusals; `kosmos whats-new` text and --json through install/kosmos; a version with no field prints no line.
