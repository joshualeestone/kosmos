# dayfixfollow-10972: task 63 of Fleet Builders (kosmos#10980's deferred follow-ups)

## Goal
The "fix the title" line kosmos#10972 gives an agent must be safe and clear in every shell it may be run in.

## Done
1. The ready-to-run form names its shells (bash, zsh, PowerShell) and the cmd.exe advice (double quotes in place of the
   single quotes) in its lead words, and kosmos task show in its field label, BEFORE the command, so the line ends
   with the command and pastes whole.
2. `!` is unsafe (cmd.exe delayed expansion expands it inside double quotes): such a title gets the type-it form.
3. A missing or non-slug project id gets the type-it form; the id is never echoed into the placeholder.
4. Kept, with reasons in comments: a webhook task gets no agent fix line even after a person's edit (textByPerson is
   set by a detail-only edit too); task rows keep repeatTitleFix for the page's button.

## Not done (new behaviour, not follow-ups)
- Offering to fix the rule's day (kosmos task repeat --on) beside the title fix.
- A title check on CLI edits.

## Files
engine/taskrepeat.js, engine/tasklist.js, engine/dayfix-10972.test.js, server.task-repeat-4787.test.js,
cli.task-reviewer-4787.test.js.
