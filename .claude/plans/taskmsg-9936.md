# kosmos#9936: task replies refused when the shared hourly task-message limit ran out

## What happened (the card, from one day's reports; not reproduced)
Every agent on one computer drew on one hourly count of task messages (500, the #3959 runaway breaker). On a busy
afternoon it ran out twice: task replies were refused for minutes, agents fell back to direct messages, and the task
thread builders read later was left incomplete.

## What changes
- server.js counts agent task messages (and the built-mark lines that go through the same valve) for EACH agent:
  each entry carries the sender's name, folded to lower case, and the limit (AGENT_WORKFORCE_TASK_MSG_CAP, default
  500) is checked against that agent's own entries. A sender Kosmos cannot name counts in one bucket, as one unnamed
  agent, so a tokenless loop is still stopped.
- engine/runaway.js `runawayRefusal` takes `perAgent`, and the words say it: "this agent has sent N task messages in
  the last hour, which is at or over the limit of L an hour for each agent (a safety stop for an agent stuck in a
  loop; other agents are not paused) ... It can send task messages again in about M minutes". The other breakers
  (tasks, projects, parts, built marks) are unchanged, still shared.
- The --to cost message says "for each agent".

## Decisions
- Per agent, not queue-and-deliver-late. A loop is one agent; a per-agent count stops it as before and leaves every
  other agent's replies alone. Rejected late delivery: it would deliver a loop's whole backlog later, and it needs a
  durable queue for a breaker that is in memory on purpose.
- Rejected raising the shared number: any shared number is reachable by enough busy agents, and it still lets one
  loop pause everyone.
- The refusal already said when it frees ("again in about M minutes"); that part of the card was already true.
- The same number, 500 an hour, per agent: one agent writing 500 task messages in an hour is a loop.

## Weakest premise
That one agent never legitimately needs more than 500 task messages an hour. The card's afternoon was many agents
together; nothing in it says one agent came near 500.
Second: the count is keyed on the agent's board name, so an agent renamed mid-loop starts a fresh count. Renaming
an agent takes the person, so a loop cannot do it to itself.

## Tests
server.task-msg-valve-768.test.js: new, one agent at its limit does not pause another, and each is stopped at its own
(red when the count is made shared again). The valve, #7408 and built-mark tests updated to the new words and to spend
the named agent's own count.

Every test that reads the breaker, task messages or built marks: 554 files, 11282 tests, 11048 pass, 2 fail. The two
reds are spreadsheet preview tests (xlsxpreview-8168, xlsxpreview-review-8122) refused by their time budget under load;
the branch touches no spreadsheet code, and both files pass alone (16 and 54).

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: a comment still says the limit is shared by all agents | FIXED |
| 1 | Sonnet | WARNING: an agent renamed mid-loop starts a fresh count | NO CODE: renaming takes the person; recorded under Weakest premise |
| 1 | Sonnet | NIT: the count getter and the no-name test seam count every sender | FIXED (comments say so) |
| 1 | Sonnet | NIT: the perAgent words on the --to paths are covered only by the CLI test | NO CHANGE: cli.task-message-to-7408 covers them, 18/18 |
