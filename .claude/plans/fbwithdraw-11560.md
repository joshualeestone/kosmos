# fbwithdraw-11560: withdraw one line from a feedback report already sent

Card: kosmos#11560. Ask: an agent that put a line in its product-feedback report it should not have (a detail it
should not share) has no way to take it back once the report is sent; `feedback note` can only add.

## Call

`kosmos feedback withdraw [--date YYYY-MM-DD] <the words the line starts with>`:

- The line is named by its start, within the agent's own section that day (exactly as written, after the line's indent
  and list mark; a line already withdrawn never matches). One match: withdrawn. Several: a line that is exactly the
  words given wins, and every copy of it goes; several copies of one line all go; different lines are refused, and
  listed so the agent can give more words. None: refused, nothing changed.
- The line is replaced, keeping its indent and list mark, by "(a line was withdrawn by the agent, <time> UTC)", so the
  report says honestly that something was taken out and the rest keeps its shape. The words are gone from the file.
- The changed report is sent again. Today's: the withdrawal is recorded as pending in the send state, and while it is,
  a changed report waits 10 minutes after the last send instead of 3 hours, in `sendNow` and on the hourly check alike.
  Inside the 10 minutes the answer is `held` and the hourly check sends it; a failed send is retried the same way. A
  delivery of the report as it is on disk ends the pending mark. So a withdrawal goes out within the hour, and a loop of
  writes and withdrawals still sends at most one report per 10 minutes. An earlier day's is queued for the hourly check,
  as `note` does. The collector
  keeps one report per install per day and replaces the older copy, so the team's copy loses the line too.
- Every outcome ends with one sentence saying what it cannot reach: anything already copied out of a sent report (a copy
  the team downloaded, a card, a summary) is not changed. Every answer that sent nothing also says an earlier copy that
  reached the team still has the line.
- Lines are withdrawn one at a time, and every success says so: a point written over several lines needs one
  withdrawal per line, and `kosmos feedback show` lists the report.

## Where

- `engine/feedback.js`: `withdraw(from, start, date, now)`; only the caller's own section; saved with saveFlushed,
  generated_at and version restamped.
- `engine/feedbacksend.js`: `sendNow(date, now, { withdrawn: true })` lists the day as withdrawn (the 10-minute floor below); WITHDRAW_MESSAGES,
  withdrawMessage, withdrawEarlierDay (shares earlierDay with noteEarlierDay, whose text is unchanged), WITHDRAW_REACH.
- `engine/feedbackverbs.js`: the `withdraw` verb (codes 3 not saved, 4 no report, 5 no words, 6 bad date, 7 no match,
  8 several). The board route runs it for a sandboxed session's own token, as `note`; the route's comment says so.
- `install/kosmos` and `tools/windows/kosmos-cli.js`: the command and its help line.

## Tests

- engine/feedback-withdraw-11560.test.js (the engine), engine/feedbackverbs-withdraw-11560.test.js (codes, printing,
  the send option), feedbacksend.test.js (the 10-minute floor only for a withdrawn day, with the 3-hour control), and both CLIs
  end to end against the real engine: cli.feedback-withdraw-11560.test.js, tools.windows-kosmos-cli-feedback-withdraw-11560.test.js.
- Mutations: the Windows dispatch entry removed, 2 red; the Mac branch renamed, 2 red; the save skipped inside
  withdraw, red in the engine test and both CLI tests.

## Iteration 1 (review)
- The floor: the first version skipped it outright for a withdrawal, which let a loop POST every time. Now the
  10-minute pending-withdrawal floor above; tests for held, the hourly check, a failed send and a withdrawal made while
  a send was in flight. Mutations: each of the three goes red alone.
- Wording: `sent` no longer says the line is gone from the team's side; the answers that sent nothing say an earlier
  copy keeps it; failed, soon and held say "usually within the hour", which the floor now makes true.
- Tests of the real sentences (feedbacksend), the earlier-day path in both CLIs, and the board route.

## Iteration 2 (review)
- The one-line limit is said on every success, not only here.
- An earlier day queued: the answer says the team's copy of that day may still have the line until it goes (the note
  sentence is unchanged).
- A withdrawal still pending when the day moves on is put on the retried correction queue, not sent once by the
  day-change flush (which is never retried).
- With sending off, the withdrawal is still recorded, so switching it back on sends it after the short wait.
- Mutations: each of the three goes red alone.

## Iteration 3 (review)
- The hourly check itself, at the day change, now puts yesterday's pending withdrawal on the retried queue before any
  send (before, it sent once directly and a failure left the mark stranded). Test drives `sweepTick` with a failing
  first try; the mutation goes red.
- `held` says a send was started, not that a report went (the last attempt may have failed).
- With sending off, today's answer says the changed report goes on a later hourly check once it is switched back on.
- An earlier day with no send record says reports from before that record kept are not listed.
- The usage says the first few words are enough, so the agent need not retype what it is withdrawing.
- Not done: CRLF reports keep a mixed ending on the replaced line (harmless; reports are written LF here).

## Iteration 4 (review)
- The pending mark names one day. A mark for a day before today is moved to the retried correction queue at every
  hourly check (sending on), so a mark left while sending was off for days goes at the first check after it is back
  on. With sending off, a withdrawal for a later day keeps the older mark rather than overwriting it.
- A send that finds the team already has the report as it is on disk clears the mark, so the ordinary 3-hour wait
  comes back.
- Tests for all three; each mutation goes red alone.

## Iteration 5 (review)
- The single pending mark is now a list of days (at most 31, newest kept). A day leaves it only when the team has its
  report as it is on disk (a delivery, a send that finds them up to date, or the queue's delivery). At every hourly
  check with sending on, a listed earlier day not on the correction queue is put back on it, so a withdrawal survives
  an overwrite by a later day, switching sending off and on, and a queue that ran out of tries.
- Matching: a line that is exactly the words given is singled out beside longer lines that start the same, and when
  every match is the same line each copy is withdrawn (the answer says how many). Different lines with one start are
  still refused.
- The "one report per 10 minutes" bound holds once a version was delivered that day; before any delivery the existing
  1-minute retry floor applies, as it always has for writes.

## Iteration 6 (review)
- A withdrawal whose changed report the team already had (an hourly send got there first) left its day listed, because
  the check read the state from before the day was listed. It now clears; test and mutation.
- Known and accepted: the words given to `withdraw` are its arguments (and on the computer, an environment variable for
  the board route), so another process can see them while it runs, and a shell may keep them in its history. The usage
  says the first few words are enough, which keeps that to the line's start.

## Iteration 7 (review)
- An earlier day's withdrawal (`--date`) is listed too, when Kosmos has sent that day, so it gets the same retries:
  queued again after a spent queue or an off/on switch, until delivered. Its sentences say so (off: it goes once sending
  is back on; queued: tried again until it reaches them). A note keeps its own wording.
- Every copy of the exact line goes, even beside a longer line that starts the same.
- A listed day whose report is gone leaves the list; a collector refusing one day for good costs one failed send an
  hour until newer days push it off.
- `sent` says the copy should take the place of theirs (the collector's replacement is best effort).

## Iteration 8 (review, the last under the 8-round usage rule)
- When an exact short line wins over longer lines that start the same, the answer now says how many longer lines were
  kept (never quoting them) and points to `kosmos feedback show`, so a withdrawal of the wrong line is not silent.
  Test with a control; mutation red.
- Not done (NITs): the ordinary write and note `later` sentences say "at most every three hours" also inside a listed
  day's 10-minute window (the report goes sooner, never later); `unsent` names the send when the mark is what failed to
  save; the send-state header table still describes only the 3-hour floor.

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

## After the PR opened (CI)
- CI found the Mac CLI's "did you mean" list for `kosmos feedback` did not name `withdraw` (the Windows CLI's did), so a
  mistyped `withdraw` was never suggested on the Mac. Fixed in install/kosmos. Three tests pinned the old lists (the
  maybe-exit count, the Windows Unknown line, the Mac `_unknown_sub` list) and now include withdraw. All 39 test files
  that name the feedback CLI pass (650, 0 failed).
