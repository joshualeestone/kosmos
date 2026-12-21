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
- **The route:** `POST /api/project/<id>/task/<n>/hold-shown` with `{ question }`, the question the page drew; the
  screen only (`isViaScreen`, as the taskseen route: an agent using its token cannot mark its own question shown; a
  tokenless local process that sends a browser's headers can, the same limit the seen route has). It sets the field
  only while the task is on a for-you hold, its question is still the one drawn, and the field is unset; otherwise it
  changes nothing and says so (409 for a changed question, so a tab still showing an old question cannot mark the new
  one shown). It reads before it writes, so at most one task write per hold, however often the page asks.
- **The page:** the three places carry the task and the question as data attributes while the board has no record.
  A sweep every 5 seconds, and when the tab comes back, posts for each one on a visible, focused tab with a layout box. A
  (task, question) the board answered is not sent again for a minute; one still marked after that is a new hold with
  the same words, and is sent again.
- **The holder sees it:** `kosmos task list --blocked` and `kosmos task show` add "its question shown on the person's
  screen at <local time>" or "its question not shown on the person's screen yet". Nothing when the board is older (no
  `onHoldShownAt` key at all; the board sends null for not yet), as `seenWords` does for `seenByPerson`. Both CLIs
  print these lines from engine/tasklist.js, so Windows says the same. The default grouped list does not print it.
- **The person's own screen** shows nothing new: they know they saw it.

## Weakest premise
A visible, focused tab is taken as the question being on the person's screen. A window that has the focus but sits on
a screen that is off, or a person who walked away, still counts; a question read on a second screen while another app
has the focus does not (the safe direction: the agent asks again).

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
