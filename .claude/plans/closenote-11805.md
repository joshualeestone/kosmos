# closenote-11805: `kosmos task close ... --note "<evidence>"` (kosmos#11805 item 2)

## Ask
An agent closing a task wants the close and its evidence recorded in one step, not a close plus a separate
`kosmos task message`.

## Design (decided; reversible in a commit)
- The single-task close route (`POST /api/project/<id>/task/<n>/close`) takes an optional `note` (text).
  It is refused before anything closes when it is not text, blank, or longer than a task message (tasks.MESSAGE_MAX,
  2000). The route reads up to 32 KiB so a long note gets that refusal rather than a cut connection.
- After the close succeeds, the note is recorded with `tasks.say` as an ordinary task message, written by whoever
  closed it (the person from the screen, else the agent its token named). This is the same shape the screen's bulk
  close already uses for its note (/api/tasks/close records a 'said' row after the close).
- A re-close that changes nothing records no note, as the bulk close leaves an already closed task alone; the answer
  carries `noteRecorded:false` and `noteWhy`. A re-close that still records something (what replaced it, not run, no
  longer needed, built subtasks closed) records its note. "Already closed" is read in the same synchronous step as
  the close, so two closes arriving together cannot both read the task open.
- A note that cannot be saved does not undo the close: the answer says `noteRecorded:false`.
- The note is kept in the task's history only. The close tells the task's people as any close does; the note itself
  is not typed to anyone. A process's note counts toward the hourly task message limit (taskMessageRefusal), checked
  before anything closes and answered 429 as the message route answers; the screen's note is the person's, as there. Both
  CLIs say "kept in the task's history", never "sent". Writing another note needs a reopen and a new close, since
  a re-close that changes nothing records none.
- Both CLIs (install/kosmos, tools/windows/kosmos-cli.js): `--note "<evidence>"`, one task only (with --replaced-by,
  --not-run, --no-longer-needed or plain). Taken out of the line once, before every other rule. Refused before
  sending: given twice, no text after it (blank, or another option such as --not-run), several tasks, too long
  (Windows counts the 2000 characters exactly; the Mac refuses only past 12000 bytes, counted in bytes so the locale
  cannot change it, as remind's pre-check does, and leaves the exact limit to the board's refusal, which closes
  nothing). Output names what the board recorded and exits 1 when the
  note was not recorded, with the `kosmos task message` line to send it if `kosmos task show` does not list it
  already. The note's fate is said before a --with-built stop exits. A board older than --note refuses the
  unknown key before closing; both CLIs say so.

## Rejected
- A `note` field on the close's own transcript line (the 'closed' event): would need every renderer (engine,
  web, iPhone, Android) to learn it, and the screen's bulk close already set the message precedent.
- A 300-character cap: the bulk close and task messages use MESSAGE_MAX; one limit for one kind of text.

## Known residual (deliberate)
- The writer is the agent its token named, as the close itself is (#4491 slice 5: this route has never read a pane).
  An agent with no token gets an unnamed note row and shares the unnamed senders' hourly count, where kosmos task
  message would name it by its pane. Every agent Kosmos starts has a token; a pane-identified close is its own card.

## Weakest premise
That an agent reading the thread sees a message right after the close as the close's evidence. The bulk close
relies on the same reading.

## Tests
cli.task-closenote-11805.test.js (both CLIs on a real board, plus a no-note control and the route's non-text
refusal); updated #5313 (send literal) and #4889 (--note was the made-up option there).
