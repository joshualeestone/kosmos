# kosmos#11877: a hold's date passing is told while the Prompter is off

## Why
The only tell for a held task whose `--until` date (or named task, or event date) has come true is the hold-stale sweep
(engine/holdstale.js, #7180, #10958). Its timer in server.js returned at once unless the Prompter was on. On the fleet Mac
the Prompter reads off (`heartbeat.json` is `""`, off by Josh's 2026-09-03 ruling, #8718), and night-shift prompts there
instead, so no holder was ever told a date had passed: 5 dated holds, 2 passed (12-21, 12-22), 0 told, and no
`hold-stale tell:` line in board.log since 09-28. The instructions Kosmos gives every agent say "When it passes, Kosmos
asks you whether it should still wait." Found by the class check for #11873.

## Change
- `holdstale.forPrompter(items, prompterOn)`: with the Prompter exactly true, every owed item; otherwise only the items
  whose condition came true (`met` set). The posts rule's line still waits for the Prompter.
- server.js: the hold-stale timer no longer returns when the Prompter is off. It reads the Prompter once and passes
  `owed()` through `forPrompter`. Live execution (`nudgeEnabled`) still gates it, before the room log is read.
- With the Prompter off the room log is not read at all (it only counts posts), so a moment of unknown stamps (#7367)
  delays no date-passed line. (Review round 2.)
- The sweep now shares the board's typed-this-minute map (`TELL_TYPED`) with the other tells, reading it and marking
  the owner it typed into. With the Prompter off it runs beside the due-passed tell, which can name the same held task,
  so the two never land back to back. (Review round 2.)

## Decided and rejected
- Rejected: turning the Prompter on for the fleet Mac. That is the person's setting, and night-shift exists because it
  is off.
- Rejected: a separate tell module like repeatdue.js (#8581). The met line, its once-only mark (holdMetTold), its tries
  and its idle wait already exist in holdstale.js; only the gate was wrong.
- Rejected: telling the posts rule's line too. Review 5 of #6209 ruled that nobody asked for it, so it waits for the
  Prompter; that still holds.
- Accepted on purpose (review round 2): on the first minutes after this ships, every hold whose condition is already
  true and was never told is owed at once, however old. Unlike an old due date (duepasttell's RECENT_DAYS), a hold that
  is still on and was never asked about is still worth one line. It is bounded: one line per owner and project, once per
  hold, one owner per minute, counted against Agent Communication's hourly limit. On the fleet Mac that is 2 holds.
- Weakest premise: that a person who turned the Prompter off still wants this line. The holder set the date to be asked
  on, as a reminder (#11037) is, and the reminder tell does not wait for the Prompter either.

## Checks
- engine/holdstale.test.js: forPrompter keeps met items and drops posts items with the Prompter off, keeps all with it on,
  drops posts for undefined or a truthy non-true value; owed() gives a passed date as met (control: a future date is
  owed to nobody); the server source pin now requires the filter and forbids the old early return.
- Mutants, all red: forPrompter returning everything; filtering even with the Prompter on; a truthy check; the old early
  return restored; owed() not filtered.
- The sweep holds an owner another tell typed into 30 s ago and tells it at 61 s (control); the server pins require the
  shared map, the owner's mark in it, and the log read only with the Prompter on. Mutants for each: red.
- Every hold test file (holdevent, holdcond, roomhold-stale, taskactphrase, holdforperson, holdeventdate, holdagain).
