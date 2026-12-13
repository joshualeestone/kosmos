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

## The page's hold form
The person cannot type an event (agents set them). When one is stored, the Wait-for select shows a disabled
"An outside event" option, so it agrees with the line above it; Save with it unchanged keeps the event, and choosing
"Nothing in particular" clears it while the task stays on hold.

## Review rounds
- Round 1: the hold record now names an event as untilEvent (not until, which both phrase renderers read as a time),
  and the activity line says "waiting for <event>". Deferred: a project whose open tasks all wait on events reads as
  parked (projectview); a hold with no condition reads the same way, and holdstale nudges both alike.
- Round 2: an event may hold no bracket of any kind (NFKC Ps/Pe, < >) and no control character, so it cannot end or
  forge a mark where it is printed (holdsOf reads the line's last mark). The form's select change above. The CLIs'
  help again says a task or time condition is told to the owner.
- Round 3: a test arm for an invisible format character. The projectview point again: filed as #10959.
- Round 4: a hold has one condition, so an event gives up #10496's date to ask again. Decided: keep one condition and
  say the choice in the agents' instructions (an event alone is never asked about again; for a date, give --until and
  put the event in --because). Rejected for now: an event together with a date, which touches every reader again;
  filed as #10958. Weakest premise: that agents read the instructions line and choose the date when it matters.
- Final validation: the #9203 printer guard needed an event fixture, and the phone's activity phrase needed untilEvent
  (the phone parity suite reads the board's own phrases).
- Round 6: the phone's hold line read the condition from its words; it now reads the stored event and says "Waiting for:
  <event>.", never a task or a time. Clearing an event from the phone is #10964 (Save keeps it). The agents' held mark
  quotes the event, so a colon cannot pass for another hold's words. The page adds and removes the event option rather
  than hiding it (Safari shows a hidden option).
- Round 7: the instructions said an event hold is never asked about again; the posts nudge still reaches it. They now say
  Kosmos never says the event has happened and never asks on a date. The projectview point again: #10959 (Mona Lisa).
- Round 8 (the last: the review-loop usage rule caps a loop at 8 rounds without an open BLOCKER): the doc comments of
  holdUntilOf, holdUntilState and holdstale now name the event. Recorded, not changed: the Mac CLI strips control
  characters from every value it sends (_task_check_json, before this change), the Windows CLI does not, so an event
  with one is accepted on the Mac and refused (400) on Windows, as any other field already is; the CLIs echo the event
  as typed, not as tidied; Ps/Pe also covers the low-9 quotation marks, refused as "brackets"; "on hold for <event>"
  wording in the list rows.

## Weakest premise
That the report's hold waited on an outside event rather than an unrecorded task or time (the report does not say).
