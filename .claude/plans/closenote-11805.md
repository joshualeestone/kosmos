# closenote-11805: `kosmos task close ... --note "<evidence>"` (kosmos#11805 item 2)

## Ask
An agent closing a task wants the close and its evidence recorded in one step, not a close plus a separate
`kosmos task message`.

## Design (decided; reversible in a commit)
- The single-task close route (`POST /api/project/<id>/task/<n>/close`) takes an optional `note` (text).
  It is refused before anything closes when it is not text or longer than a task message (tasks.MESSAGE_MAX, 2000).
- After the close succeeds, the note is recorded with `tasks.say` as an ordinary task message, written by whoever
  closed it (the person from the screen, else the agent its token named). This is the same shape the screen's bulk
  close already uses for its note (/api/tasks/close records a 'said' row after the close).
- A no-op re-close (the task was already closed) records no note, as the bulk close leaves an already closed task
  alone; the answer carries `noteRecorded:false` and `noteWhy`.
- A note that cannot be saved does not undo the close: the answer says `noteRecorded:false`.
- Both CLIs (install/kosmos, tools/windows/kosmos-cli.js): `--note "<evidence>"`, one task only (with --replaced-by,
  --not-run, --no-longer-needed or plain). Taken out of the line once, before every other rule. Refused before
  sending: given twice, no text after it, several tasks. Output names what the board recorded and exits 1 when the
  note was not recorded, with the `kosmos task message` line to send it. A board older than --note refuses the
  unknown key before closing; both CLIs say so.

## Rejected
- A `note` field on the close's own transcript line (the 'closed' event): would need every renderer (engine,
  web, iPhone, Android) to learn it, and the screen's bulk close already set the message precedent.
- A 300-character cap: the bulk close and task messages use MESSAGE_MAX; one limit for one kind of text.

## Weakest premise
That an agent reading the thread sees a message right after the close as the close's evidence. The bulk close
relies on the same reading.

## Tests
cli.task-closenote-11805.test.js (both CLIs on a real board, plus a no-note control and the route's non-text
refusal); updated #5313 (send literal) and #4889 (--note was the made-up option there).
