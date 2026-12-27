# taskdue-11899: a task message can carry a due time (kosmos#11899)

## Ask
A task message that asks someone for something by a time ("post the path by 1:45") has nowhere to put that time, so the
asker polls. Let the message carry a due time for the agents it names, and remind them when it passes unanswered.

## Call (written on the card first)
Extend the existing reminders (engine/reminders.js, `kosmos remind`, kosmos#11037) instead of adding a mechanism.
- `kosmos task message <p> <n> --to <agent> --due <when>`: <when> is 20m, 2h, 3d, or a date and time as `kosmos remind`
  takes it. --due needs --to. Both CLIs (install/kosmos, tools/windows/kosmos-cli.js).
- The route checks `due` before recording anything; once the message is recorded, each agent named in `to` (not the
  sender) gets an ask in its own reminders: ask {from, project, task}, its own cap (MAX_ASKS), text "<from> asked you
  in task N of P to answer by then: <words>".
- The minute sweep types an ask when due, with how to answer in the task, unless the asked agent has written in that
  task since (tasks.wroteSince: a message or a close by it after the ask). An answered ask is taken out, not marked, so
  `remind list` in both CLIs needs no change.
- The answer names who will be reminded and when (askedWords in the summary), or why one was not.

## Rejected
- The #10642 digest the card names: it holds a line up to an hour, which overshoots a due time.
- A new store: reminders.json already has due times, the sweep, idle and quiet gates, retries and a list.
- Reminding the person: Kosmos cannot type into the person.

## Weakest premise
"Answered" is any message or close by the asked agent in that task after the ask, even an unrelated one.
The other direction too: if someone else closes the task first, the ask still fires (only the asked agent's own
words count). A --due with --no-reply is refused (an ask and "no reply needed" contradict).

## Proof
- engine/reminders-11899.test.js (14, incl. the held check, quoted words, a close as an answer, incl. the per-asker cap and answered asks making room, incl. a long message cut to the limit, and a built mark or a closed part as an answer) and cli.task-message-due-11899.test.js (21, incl. paused, archived, removed-agent and gone-task asks, incl. the route passing its answered check to the cap, both CLIs and the route, the asked agent's line naming its due time,
  an agent switched off in the project, an agent held by the #10598 pair limit, incl. the date form, --due twice,
  --due=, --due after --, the sweep's askAnswered, a project that holds the agent by key, an agent that is not running,
  and naming only yourself); each has a
  mutation that reds it. Neighbour suites green; cli.task-message-stdin-11294's pinned usage line updated.

## Known and accepted
- An answered ask leaves the list when its time comes, or sooner when a cap is reached (addAsk asks the sweep's
  answered check then). One asker holds at most 5 of an agent's 20 waiting asks. A line kept for later (usage) carries
  no "Answer by", as it carries no hold clause. A resend that lands on the duplicate path sets no second ask and says nothing about the first.
- An agent that is not running is asked under its project name only when that name is already in key form (the sweep
  holds the ask until it runs); another spelling is refused in the answer. The CLIs' "does not know --due yet" line for
  an older board has no test (it needs a fake older board; it only prints).
- An agent switched off in the project, or held on this task by the pair limit, is not asked (said in the answer); the
  asked agent's delivered line ends "Answer by <time> (this computer's clock)."
- An ask on a paused project, or to an agent switched off in it after the ask was set, waits (missed a day after its time, as any reminder); one whose project is gone or
  archived, whose task is gone, or whose agent left the project, is taken out as no longer owed (the board logs each
  ask taken out). A closed task still fires, as in the weakest premise. Callers nobody can identify ask as "someone"
  and share one per-asker cap. An ask fires at most one line, a minute or more after its message, outside the hourly
  limit (the caps bound it). The asker's words are typed in quotes.
