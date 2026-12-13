# holdevent-10951: a hold can name an outside event it waits for, on its own line

## Why (kosmos#10951, split from #10936 ask 3)
A hold already records and shows a checkable condition (#7180, #7184): another task of the project closing
(`until.task`) or a time (`until.at`). An event outside the project (a PR merging, a release serving, a person's
reply) can only go in the free-text reason, so it does not show as "what this waits for".

## Change
- `tasks.holdUntilOf` accepts a third kind, `{ event: "<words>" }`: one line, whitespace collapsed, 1 to
  HOLD_EVENT_MAX (80) characters. Still exactly one condition per hold.
- `tasks.holdUntilState` returns `kind` ('task' | 'at' | 'event') beside `words` and `met`. An event is never met
  (Kosmos cannot check it) and carries `unchecked: true`.
- `engine/holdstale.js`: an unchecked condition does NOT park the hold (today any unmet condition does, which would
  silence an event hold forever), and is never told as "met". Such a hold is nudged as a hold with no condition.
- `engine/tasklist.js` waitsWords: "waits for <event>" (with the person, when it also waits on them).
- `web/index.html`: the task page reads `u.kind` first. Today it infers the kind from the words, and event text like
  "Dec 20 release" would pass Date.parse and read as a time, or "task #5 is closed" as a task.
- CLIs: `kosmos task hold ... --until-event "<words>"` (Mac `install/kosmos`, Windows `tools/windows/kosmos-cli.js`),
  JSON-escaped with the same helper as `--because`.

- Said in every place that names a hold's condition: the list rows (engine/tasklist.js stateWords and waitsWords, the
  Mac list's inline mark in install/kosmos, the Windows list), and the agent's own held mark (engine/projects.js),
  which says "on hold, waiting for <event>" rather than "until <event>".
- Restating the stored event (tidied the same way) is no change, as for a task or a time, so an agent repeating the
  person's event is not refused as changing their hold.

## Tests
engine/holdevent-10951.test.js (engine, holdstale, list words, held mark, restate); new CLI tests for Mac and Windows
(escaping of quotes, backslashes, $ and backticks); docs/browser-checks/render-holduntil-7184.js gains an arm with
event words that Date.parse accepts ("December 20, 2026"), which must read "Waiting for: ...".

## Not changed
The page's hold form edits only task and time conditions; an event condition set by an agent is kept on Save when the
person did not change the condition (the form resends the stored one, as today).

## Weakest premise
That the report's hold waited on an outside event rather than an unrecorded task or time (the report does not say).
