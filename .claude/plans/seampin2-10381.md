# kosmos#10381 follow-up: behavioural arms for the two sibling seams

## Finished looks like
Reverting the copy in engine/codexsession.js or engine/messages.js alone turns a test red that measures memory, not only the source pin in usage-seampin-10381.test.js.

## Change
`engine/seampin-siblings-10381.test.js`: a 23.6 MiB Codex rollout read through `codexsession.read()`, and a 23.6 MiB `messages.jsonl` read through `messages.unreadAll()`; Buffers kept after GC under 4 MiB each.

## Mutants
- codexsession.js old line: red, "still holds 23.6 MiB".
- messages.js old line: red, "still holds 24.6 MiB".

## Weakest premise
That `unreadAll()` reads the log even where the room's seen cursor is absent; measured: the old line goes red through it.

GC: the file forces its own collections (v8.setFlagsFromString('--expose-gc') and vm.runInNewContext('gc')),
so no command-line flag is needed; if gc cannot be had, the run fails loudly rather than passing.
