# kosmos#12002 follow-ups (review NITs from PR #12006), stacked on oneoffcheck-12002

## Done when
The route comment above POST .../ran says what it does on a task that does not repeat, and the help test fails if
either CLI's `task help` stops printing the #12002 line.

## Done
- server.js: the ran route comment names the check (only unchanged on a one-off, a history line, answered `checked`).
- cli.task-ran-check-12002.test.js: the help test runs `task help` in both CLIs and reads the printed text.
  Red control by hand: with the line taken out of the Windows CLI, the test fails.

## Decided against
- Telling a one-off sent a file without --unchanged about the file rule on the first try. #10979 review 8 decided a
  task that does not repeat gives its own reason first, not the file sentence (server.task-ran-file-10979.test.js:178),
  and that test failed against the change. That rule stands.
- Minute-rule dedup for a check, skipping the project write for a no-id check, "a check counts as activity", and
  --not-run on a checked one-off: left as stated in PR #12006's follow-ups, none is wrong behaviour.
