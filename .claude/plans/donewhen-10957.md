# donewhen-10957: a new done-when list says what it replaced

Card: kosmos#10957 (split from #10942 item 5). Owner: Renet Tilley.

## Problem

`kosmos task done-when <project> <n> "a" "b"` on a task that already has DIFFERENT checks replaces them all, and
`changeDoneWhen` drops every report made against the old list (correct: a report describes the check it was made
against). Nothing says so: the reply is the same as for a first list, and the activity row records only the new list.
An agent then reports against numbers that now mean other checks.

Already covered, not touched: reporting against a check number the task does not have is refused, and the refusal
lists the checks (kosmos#8828 item 3).

## Decision

Do not refuse. Setting a new list is a legitimate act, and a refusal would break every caller that sets checks twice.
Make it visible instead, in every place the change is read:

1. `engine/tasks.js`: `changeDoneWhen` counts the reports a change drops and passes `(before, dropped)` to
   `recordExtra`. `setDoneWhen` records `replaced` (the old list, as a transcript line) and `dropped` (when non-zero)
   on the `done-when-set` row, and fills `opts.report` with `{ replaced, listed, dropped }` when the caller passes one.
   Only when a whole new list replaces a different non-empty list: a first list, the same list, a clear and a one-check
   change record nothing new.
2. `server.js`: the done-when route passes a report object and adds `replaced`, `replacedListed` and `dropped` to its
   answer when filled. `replacedListed` is `checksListed`'s form (no double quote), so the shell CLI's sed lifts it.
3. `install/kosmos` and `tools/windows/kosmos-cli.js`: one more reply line, "It replaced the checks the task had[, and
   the N report(s) made on them no longer count(s)]: 1. 'a'; 2. 'b'". Never on a clear.
4. The activity sentence, in all three copies (`engine/taskactphrase.js`, `web/index.html` tkActPhrase,
   `ios/Kosmos/TaskPageLogic.swift`): "... set what done means: <new>. It replaced: <old> (N reports on them dropped)".

## Weakest premise

That a reply line is enough for an agent that scripted the call and does not read the reply. What would change it: the
same confusion recurring after this ships; then add a `--replace` flag and refuse a replacement without it.

## Tests

- `engine/tasks.donewhen-replaced-10957.test.js`: report and row contents, the four no-report cases, no report object,
  the engine phrase.
- `server.task-donewhen-5152.test.js`: the route's answer, with the same-list and clear controls.
- `cli.donewhen-replaced-10957.test.js`: both CLIs, 0/1/2 dropped and an ordinary answer, and a clear.
- `web.task-donewhen-5152.test.js` and `ios/LogicTests/taskpage/main.swift`: the page and iPhone sentences.
Each new test was proven red by removing the change it covers.

## Out of scope

Android has no copy of the activity phrase in this repo (no `check-reported` anywhere under `android/`).
The Windows CLI line is display only; Homer is told for review.
