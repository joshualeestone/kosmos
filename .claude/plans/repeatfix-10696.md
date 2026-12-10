# kosmos#10696 parts 1 and 2: repeating tasks ask "was this the run?", and say when the title's weekday disagrees

Card: kosmos#10696 (from the 2026-12-10 feedback reports). Owner: Ice Cream Kitty. Beside #10146.

## Scope of this PR

Parts 1 and 2. **Part 3 (a built task keeps repeating) is a second PR on the same card**: it changes markBuilt's refusal
and setRepeat's dropping of a built mark, and a built mark can free a task's holders, which would silence the due-run
nudges. That needs its own reading, and Renet's #10697 is changing markBuilt now.

## Part 1: before a run is called missed, look for it

- `taskrepeat.runPostFor(t, projectId, slot, rows, now)`: the latest room post (kind `post`, the task's own project)
  by a holder of an open part, inside the missed run's window. The window starts at the slot's early window
  (`earlyWindowFor`), never before the last recorded run or the rule's own start, and ends at the next slot or now.
  The post's first attached file is named.
- `repeatdue.owed` and `missedtell.owed` take the room rows (read once, lazily, through `taskrepeat.roomRows()` =
  `messages.record()` rows, when not passed), and put `post` on the item. Their lines then ASK instead of asserting:
  - holder: "no run is recorded for the one due X, but Rex posted m12 with the file f in the room today at 9:40am: was
    that the run? If it was, record it with kosmos task ran <p> <n> --note "the run was m12"; if not, run it now..."
  - reviewer: "... Rex posted m12 ...: was that the run? If it was, ask them to record it with kosmos task ran; if not,
    check whether it ran..."
- The task page (`fieldsOf`, needs `t.projectId`; projects.js now passes it): `repeatRunPost`, `repeatRunPostFrom`,
  `repeatRunPostWhen`, `repeatRunPostFile`, and `repeatRunPostWords`. The web `tskRepeatMissed` says "No run is
  recorded for the one due X; Rex posted m12 in the room today at 9:40am. Was that the run?"
- Kosmos never records the run itself: a post may be about something else, so it asks.

## Part 2: warn when the title and the repeat disagree

- `taskrepeat.titleDayClash(sentence, rule)`: only a WEEKLY rule can disagree (hourly, daily and minutes rules run on
  every day, the named one too). Whole day names only, singular or plural, any case. Several named days agree when one
  is the rule's day. Words: "The title says Monday, but it repeats on Fridays."
- Said once when the rule is saved: the repeat route's answer carries `title_clash` (never on `ran` or `told`), and
  both CLIs (install/kosmos, tools/windows/kosmos-cli.js) print "Check the day: ..." after the rule's line.
- On the task page: `fieldsOf` puts `repeatTitleClash`, and `tskRepeatSentence` says it after the rule.

## Decisions, and their weakest premises

- Weekly only for part 2. Weakest premise: a "Monday report" set to repeat daily may also be a mistake; I read
  "fires on another" as a day the rule never runs on.
- Full day names only. Weakest premise: a title written "Mon report" is not caught; "Sat" and "Sun" are common words.
- Part 1 looks only at the task's own project room and only at holders' posts. A post elsewhere, or by the person,
  is not looked for.
- Not on iPhone in this PR: TasksLogic.swift keeps its "Missed" line (an iPhone UI turn of its own).
- The page row stays red while a run is not recorded, even with the question: someone still has to answer it
  (record the run, or run it). Only the words change.
- Not on a title edit: the title-day words show on the page after an edit, but nothing is printed at edit time.

## Tests (each with a control that must not trigger)

- engine/repeatfix-10696.test.js: window, agent, room, kind, last-run and rule-start controls; both tells ask with a
  post and keep the old words without one; wired through the real room log (no rows passed); part 2's controls (no
  weekday, the rule's day, daily rule, short forms, no repeat); page fields.
- web.task-runpost-10696.test.js: the page's real tskRepeatMissed and tskRepeatSentence.
- server.task-repeat-4787.test.js: through the real server: title_clash on save only, the list's repeatTitleClash,
  and the list naming a post in a missed run's window (control: before it is posted).
- cli.task-reviewer-4787.test.js: both CLIs print the words, and not without them.
