# holdseen-11611: say whether the person's screen has shown a hold's question (kosmos#11611)

## Why
An agent's feedback (12-20, 0.8.68): a finished item waited two days on one answer through a `--for-you` hold, and
nothing told the agent whether the person had looked at the question. It could not tell "not seen yet" from "seen,
not answered", so it did not know whether to ask again or leave it.

A hold already records when the agent asked and how often, and when the person answered (engine/holdtold.js,
kosmos#8259), but not whether the person's screen ever showed the question. Built tasks have a seen record
(engine/taskseen.js, #6947), but it records only the task's own page, and the hold's question is mostly read on the
task's card in the project's column (kosmos#8137 calls it "the list most people see") or in the Tasks view's row.

## Decided
- **What "shown" means:** the person's page drew the hold's question (its "On hold until you answer" line) on the
  column card, the Tasks row or the task's page, while the tab was visible. It says the question was on their screen,
  never that they read it: nothing here can measure reading, and the holder's words say "shown", never "seen" or "read".
- **Where it is kept:** a new field on the task, `onHoldShownAt` (ISO), set the FIRST time only. It joins
  `HOLD_TOLD_FIELDS` (engine/tasks.js), so it goes wherever the hold's told and answered marks go: the hold or its
  for-you mark is taken off, a new for-you hold is set, or its reason (the question) changes. A view before the
  question was asked therefore can never count, with no set-time field needed.
- **Rejected:** a file per task like taskseen. It cannot be reset when the question changes, and a hold keeps no set
  time to compare a view against. Also rejected: widening taskseen's route, because "seen since built" on the built
  list means the task's page was open, and a card in a column is not that.
- **The route:** `POST /api/project/<id>/task/<n>/hold-shown`, the screen only (`isViaScreen`, as the taskseen route:
  an agent cannot mark its own question shown). It sets the field only while the task is on a for-you hold and the
  field is unset; otherwise it changes nothing and says so. So at most one task write per hold, however often the page
  redraws.
- **The page:** when it draws a for-you hold's question in one of the three places and the tab is visible, it posts
  once per (project, task, question) per page load. A hidden tab posts when it becomes visible, if the question is
  still drawn.
- **The holder sees it:** `kosmos task list` (the held group) and `kosmos task show` add "shown on the person's screen
  <ago>" or "not shown on the person's screen yet". Nothing when the field is absent and the board is older (no
  `onHoldShownAt` key at all), as `seenWords` does for `seenByPerson`. The Windows CLI (tools/windows/kosmos-cli.js)
  gets the same words, kept in step by its parity tests.
- **The person's own screen** shows nothing new: they know they saw it.

## Weakest premise
"Drawn while the tab is visible" counts a card scrolled out of view in a long column as shown. Measuring visibility
per element (IntersectionObserver) was considered and left out of this slice: it adds page work on every column, and
the words already say "shown on the screen", not "read". If agents report "shown" for questions the person never
noticed, that is the next step.

## What would change my mind
If the person mostly answers holds from the phone apps, the phone must post too; this slice is the web page (Mac,
Windows and the far board), where holds are answered today.

## Not in this slice
- Phone apps (iPhone, Android) drawing a hold's question.
- Nudging the holder when a hold stays unshown for days (#11206 asks that for built work).
