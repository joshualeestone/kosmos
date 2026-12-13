# kosmos#10725 part 1: the CLIs, task show and the holder read an accepted build as the engine does

## Finished looks like
After the person accepts a repeating task's build (kosmos#10704), `kosmos task list` on both CLIs counts a check report made by
then apart (", N reported before the build was accepted"), `kosmos task show` says so under the check, and the holder's
instructions say "[built and accepted: ... its runs go on ...]" instead of reading as not built. A task never accepted reads
as before. Each with a control.

## Changes
- engine/tasklist.js: `beforeAcceptOf` (the engine's rule, kept here because the CLIs load this file alone) and the show words.
- install/kosmos, tools/windows/kosmos-cli.js: the count, inline as the replaced-file count is.
- engine/projects.js blockBody: the accepted mark, starting with "built" so markwords quotes a title that copies it; only under
  the repeat rule the accept was made under (review 2).
- engine/tasks.js clearBuilt: taking a later mark off drops the accept.

## Not in this part
The kept commit's "Saved as change" row and a later close's closedHow (part 2 of the card).
