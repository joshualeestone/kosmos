# closedcheck-10880: a corrected check report on a closed task (#10880 slice 2)

Stacked on closedmark-10880 (PR #10891, slice 1). Card: a check on a closed task cannot be reported again; one stood
"not met" for 24 days after the reason stopped being true, and the only correction was a quieter thread message.

## The call

Let an agent report a done-when check again on a closed task, without reopening it, kept as history: the earlier
report stays on the record and in the activity. Same shape as slice 1's file mark.

- engine/tasks.js setCheckResult gains `closedCheck` (default false). On a closed task:
  - without it, the old 409 ("reopen it first"), so an older CLI is unchanged;
  - with it: only an agent the task was given to (whoOf), or the agent whose report this check carries now, may
    report; any other is refused in its own words;
  - --moved-to is refused (a closed task's unmet part has nowhere left to move from here);
  - a met report may carry a file, as on an open task;
  - the new result keeps the one it replaces in `earlier` (newest first, at most CHECK_EARLIER_KEEP = 5), and says
    `afterClose: true`; the same report again records nothing;
  - the activity records `check-corrected` {check, met, wasMet, how, by, fileId?, fileName?}: "<who> corrected done-when
    check N to met (was not met) after it closed: <how>", in the engine, the page and the iPhone app. A check with no
    earlier report has no wasMet and reads "<who> says done-when check N is met after it closed: <how>" (review 2).
- The open-task path is unchanged: no `earlier`, no new kind.
- server.js check route passes `closedCheck: body.closed_check === true` and answers `checkOnClosed: true`.
- Both CLIs send `closed_check: true` and, on `checkOnClosed`, say the task stays closed, and on `checkKeptEarlier` that the earlier report is kept.

## Rejected

- Reopening and re-closing for the agent: it moves the task and tells people, which the card says is the problem.
- Clearing the old report: the card asks for history.

## Weakest premise

That the reporter rule (holder, or this check's last reporter) is wide enough. A reviewer who reported the check but
holds no part is admitted only through the "last reporter" arm; a second reviewer correcting a first reviewer's report
is refused. What would change it: a card showing a reviewer locked out.

## Review notes
- A reopen clears every check report, the kept earlier ones with them (kosmos#8464: a reopen is new work), so an
  ordinary report on a reopened task never meets a kept history. Keeping it across a reopen would change #8464.
- The web copy of the check-corrected phrase is run against the same fixtures by engine/taskactphrase.test.js.
- A kept report keeps its own moved-to and replaced marks (review 3). A file sent after the close stamps `replaced` on the
  current report only: each kept report already carries the file it was checked on, so none reads against the new one.
- After the close, the same report again records nothing even when a build was accepted (the #10704 fresh-report rule
  is for a next build, and a closed task has none). The board answers checkKeptEarlier only when a report was kept, so
  the CLIs name the history only then (review 4).
- Readers: the kept reports show in the activity and the stored result; task show and the page's check rows do not
  list them yet. That is a later slice of #10880 if a reader needs it.
- An unmet report corrected after the close keeps the move it had (--moved-to is refused there), so the other task's
  "moved here" link stays; corrected to met, the check moved nothing and the link goes (review 6).
