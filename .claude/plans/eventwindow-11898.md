# eventwindow-11898: an event hold with no time can never be told late; say how to make it so (kosmos#11898)

From feedback on 0.8.78: a task held until an event ("the next walk") stayed on hold after the walk's slot passed, and
nothing said the slot had gone by.

## What is already there (read from main)
- An event hold with a date (`--until-event X --until <date>`, kosmos#10958) is told when the date passes: the web task
  page, the iPhone task page, the activity words, and holdstale's line to the owner (also with the Prompter off, #11877).
- An event hold with no date stores only the words, and #10951 rules that event words are never read as a time.

## What this changes
- install/kosmos and tools/windows/kosmos-cli.js: after an event hold with no date, one more sentence giving the
  command with both, so the event is kept (an `--until` alone replaces it, as holdstale's own line warns):
  kosmos task hold <project-id> <task-number> --until-event "<what it waits for>" --until <a date, or a time with its zone>.
- cli.task-hold-4771.test.js and tools.windows-kosmos-cli-570.test.js assert it, and that a hold with its date does not
  say it (the control). Removing the sentence from the Windows CLI fails its test (measured; the Mac test is the same exact match, not measured).

## Decided (reversible)
- Tell the agent at the moment it sets the hold, rather than read a time out of the words (#10951) or add a window field
  (the date beside the event already is one).
- Weakest premise: the reported hold may have had a date and gone quiet some other way. The board it happened on is not
  this one, so that cannot be checked here.

## Not done
- Holds already set with no date stay as they are; nothing re-reads them.
- The command carries the real project and task number, as the CLIs' assign hint does; the event words and the date
  stay placeholders. It is left out for the person's own hold, which only they can change.
