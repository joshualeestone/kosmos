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
Third: the senders Kosmos cannot name (a person at a terminal, or an agent with no token whose pane names no card) still
share one count, and are told so. Several such agents on one busy afternoon could still meet the card's failure among
themselves; agents started by Kosmos carry a token, so this is the rare path.
Fourth: the ceiling for the whole computer is now 500 for each named agent plus 500 unnamed. A process holding the board
token can claim another member's pane and spend that member's count; that needs the board token, which is already
the operator's own trust.
Fifth: the key folds case and spaces at the ends only, where project membership folds through store.safeKey, so
"Mona Lisa" and "mona-lisa" would be two counts. One agent has one board name and cannot rename itself, so a loop
cannot use it.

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
| 2 | Opus | WARNING: #4491 spent the unnamed count, so it could not see the valve moved above membership | FIXED: seeds the outsider's own count; red under that mutant |
| 2 | Opus | WARNING: unnamed senders share one count but were told "this agent" | FIXED: runawayRefusal perAgent 'unnamed', and the --to words; recorded under Weakest premise |
| 2 | Opus | WARNING: nothing pins which key each route uses, or the case fold | FIXED: route and built-mark tests read the count in another case; red under 3 mutants |
| 2 | Opus | NIT: runaway.js doc comment still said all agents together | FIXED |
| 2 | Opus | NIT: the counted form on the --to path did not say whose count | FIXED |
| 2 | Opus | NIT: ceiling is now 500 per named agent; from_pane is advisory | NO CODE: recorded under Weakest premise |
| 2 | Opus | NIT: memory and cost per distinct name | NO CHANGE: bounded by roster size |
| 3 | Sonnet | no BLOCKER, no WARNING | |
| 3 | Sonnet | NIT: the perAgent paragraph split the `what` field list | FIXED |
| 3 | Sonnet | NIT: the unnamed words name "a person at a terminal" on the built-mark path, which a person never reaches | NO CHANGE: true for the count, which a person at a terminal shares; a built mark from an unnamed card is rare |
| 3 | Sonnet | NIT: "sent 1 task messages" at a limit of 1 | NO CHANGE: pre-existing, not this card |
| 3 | Sonnet | NIT: key folds case but not safeKey | NO CODE: recorded under Weakest premise |
| 3 | Sonnet | NIT: the no-argument count getter's other callers unchecked | CHECKED: only the three valve test files call it |
| 3 | Sonnet | claim: the #4491 outsider seed is decorative | REFUTED, MEASURED: with the valve moved above membership, #4491 goes red (round 2 mutant M5) |
| 4 (final, whole branch, no plan file) | Opus | no BLOCKER, no WARNING; three files 6/6, 27/27, 18/18 | |
| 4 | Opus | NIT: a tokenless caller's from_pane picks whose count it spends | NO CODE: the same spoof drained the shared count before; worth a line if the token becomes required |
| 4 | Opus | NIT: the unnamed words' examples are broad | NO CHANGE: read as examples; a change now would reopen the final round |
| 4 | Opus | NIT: "sent 1 task messages" | NO CHANGE: pre-existing |
