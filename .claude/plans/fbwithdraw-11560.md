# fbwithdraw-11560: withdraw one line from a feedback report already sent

Card: kosmos#11560. Ask: an agent that put a line in its product-feedback report it should not have (a detail it
should not share) has no way to take it back once the report is sent; `feedback note` can only add.

## Call

`kosmos feedback withdraw [--date YYYY-MM-DD] <the words the line starts with>`:

- The line is named by its start, and must be the only line in the agent's own section that day that starts so
  (exactly as written, after the line's indent and list mark; a line already withdrawn never matches). None: refused, nothing changed. Several: refused, and the matching lines are listed so
  the agent can give more words.
- The line is replaced, keeping its indent and list mark, by "(a line was withdrawn by the agent, <time> UTC)", so the
  report says honestly that something was taken out and the rest keeps its shape. The words are gone from the file.
- The changed report is sent again: today's at once, skipping the 3-hour floor for a changed report (a withdrawal is
  exactly the change that should not wait), an earlier day's queued for the hourly check, as `note` does. The collector
  keeps one report per install per day and replaces the older copy, so the team's copy loses the line too.
- Every outcome ends with one sentence saying what it cannot reach: anything already copied out of a sent report (a
  card, a summary) is not changed.

## Where

- `engine/feedback.js`: `withdraw(from, start, date, now)`; only the caller's own section; saved with saveFlushed,
  generated_at and version restamped.
- `engine/feedbacksend.js`: `sendNow(date, now, { withdrawn: true })` skips the floor; WITHDRAW_MESSAGES,
  withdrawMessage, withdrawEarlierDay (shares earlierDay with noteEarlierDay, whose text is unchanged), WITHDRAW_REACH.
- `engine/feedbackverbs.js`: the `withdraw` verb (codes 3 not saved, 4 no report, 5 no words, 6 bad date, 7 no match,
  8 several), in WRITES, so a sandboxed session runs it through the board for its own token as with `note`.
- `install/kosmos` and `tools/windows/kosmos-cli.js`: the command and its help line.

## Tests

- engine/feedback-withdraw-11560.test.js (the engine), engine/feedbackverbs-withdraw-11560.test.js (codes, printing,
  the send option), feedbacksend.test.js (the floor is skipped only for a withdrawal, with a control), and both CLIs
  end to end against the real engine: cli.feedback-withdraw-11560.test.js, tools.windows-kosmos-cli-feedback-withdraw-11560.test.js.
- Mutations: the Windows dispatch entry removed, 2 red; the Mac branch renamed, 2 red; the save skipped inside
  withdraw, red in the engine test and both CLI tests.

## Rejected

- Matching by line number: the agent does not see numbers in `feedback show`, and a number goes stale between reading
  and withdrawing.
- Deleting the line silently: the team would not know the report changed, and a later reader of a summary made from the
  old copy could not tell why the two differ.
- Asking the collector to delete a report: it already replaces same-day copies, so the re-send does it with no new
  endpoint.

## Weakest premise

The team's copy is replaced only when the re-send arrives; the collector deletes older same-day copies best effort.
Until then, and for anything already copied out, the line still exists. The reach sentence says so rather than
promising more.
