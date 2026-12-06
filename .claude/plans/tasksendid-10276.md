# kosmos#10276: a task message that timed out can be sent again safely

## Finished looks like

When `kosmos task message <project> <n> "..."` gets no answer from the board, the sender is told plainly that
this computer cannot tell yet whether the words were recorded, and that running the same command again is safe.
Running it again records nothing new if the first try had landed, and says so with the time it was recorded.
The words are in the task once, the assignees were told once, and the sender's hourly limit was charged once.

## What is true on main

- `kosmos task message` posts `{text, from_pane, to?}` to `POST /api/project/<id>/task/<n>/message` with a 15 second
  limit. The board records the words first (`tasks.say`), then tells each assignee one at a time, then answers.
  A limit that runs out while it is telling people gives "timed out, but it was recorded".
- The route has no repeat check and answers no id. The transcript row is `{at, kind:'said', text, by|person}`.
- Mac, on a timeout or cut answer: "Kosmos is running but did not answer in time, so we could not send that
  message. It may still have happened: check before doing it again." and exit 1.
- Windows, on a timeout: "Your message may have been recorded; check the task before sending it again." and exit 3.
- Direct messages already solved this (kosmos#9637): the CLI makes a send id (`_msg_send_id` / `msgSendId`), keeps
  it in a private file until the board answers, and the board keeps one copy for each sender and id.

## The change (per file)

- `install/kosmos`, the `task message` arm: makes a send id with `_msg_send_id`, with
  `task <project> <n> <to list>` in the place a direct message puts its recipient, so another project, task
  number, `--to` list or text is another id. Sends it as `send_id`. Removes the kept file when the board answers.
  With an id, a timeout or cut answer (curl 18, 28, 52, 56) prints the new sentence and exits 3. A repeat answer
  (`"duplicate":true`) prints "Your message on task N of P: " and the board's sentence, exit 0. With no id
  (not an installed Kosmos) everything is as before, exit 1 included.
- `tools/windows/kosmos-cli.js`, `taskMessage`: the same with `msgSendId`, the same sentence
  (`TASK_SEND_ID_AGAIN`), exit 3. With an id, a cut answer is a "maybe" too (before, only a timeout was).
- `engine/tasks.js`: `say()` takes `sendId` and stores it on the row as `send_id` when it is 32 lowercase hex.
  New `saidWithId(projectId, n, sendId, { by, person })`: the first 'said' row on that task with that id from that
  sender, or null. The sender is compared as `say()` stores it (the person, an agent's name, or neither field).
- `server.js`, the task message route: a malformed `send_id` is 400, "send_id must be 32 lowercase hexadecimal
  characters" (the direct message route's words). Once the sender is known and its membership checked, and before
  the `--to` checks, the limit and `tasks.say`: if `tasks.saidWithId` finds the row, it answers 200
  `{ok:true, duplicate:true, at, summary}` with "It had been recorded the first time (<date and time> UTC); it was
  not recorded twice.", tells nobody and counts nothing. Otherwise the id goes into `tasks.say`.
- Tests: `server.task-send-id-10276.test.js` (7), `cli.task-send-id-10276.test.js` (6).

## Rejected

- A new verb or route to check a send id (`task message --status`). The same command again already answers the
  question and needs nothing new to learn. It can be added later over the same lookup.
- Folding by same text inside a time window, as room posts do. A real second "yes" on a task is common, and the
  id is exact where a window is a guess.
- Asking once more inside the CLI, as `kosmos msg` does. A task message can take longer than a direct message
  (it tells each assignee in turn), so a second 15 second wait in the same command would often run out too.
  The sender runs it again when it chooses.
- Putting the repeat check after the `--to` checks. A name that has left the project since the first try would
  then answer "not recorded" for words that were recorded.
- Changing `say_unreached` for every write. Only `task message` has an id to make the new sentence true.

## Known and left

- `task add` is not covered: a timeout there can still make two tasks.
- The repeat cannot say who was told. The record does not keep delivery outcomes, and the first try may still
  be telling people when the repeat arrives.
- The id is keyed by the text: a sender that changes its words before running the command again sends a new
  message.
- Only an installed Kosmos (a home with `app/`) has an id. A development checkout, or an older CLI, behaves as
  before.
- A sender Kosmos cannot name (no token, no known pane) is matched with other unnamed senders. The id is 32
  random hex characters, so two of them do not meet by chance.
- The kept id file is removed on any answer from the board, a refusal included (as `kosmos msg`). A refused
  message was not recorded, so a new id next time is right.
- An older board ignores `send_id` and records a repeat twice, as today.

## Weakest premise

That the transcript row is on disk before the slow part starts, so a repeat always finds it. This is read from
the code (`tasks.say` runs before the first awaited delivery, and nothing is awaited between the lookup and the
record, so two copies arriving together cannot both pass). It was not reproduced with a real slow delivery.
Second: the Mac timeout arm was run with a cut answer (curl 52), not a real 15 second timeout (curl 28); both
go through the same `case`.

What would change this: if the person wants a check that sends nothing, add the status verb over `saidWithId`.

## Validation

Each file run by name, as
`( cd <worktree> && AGENT_WORKFORCE_CLAUDE_BIN=/nonexistent/claude node --test <file> )`:

| file | tests | pass | fail |
|---|---|---|---|
| server.task-send-id-10276.test.js | 7 | 7 | 0 |
| cli.task-send-id-10276.test.js | 6 | 6 | 0 |
| server.task-message-768.test.js | 9 | 9 | 0 |
| server.task-message-summary-4540.test.js | 15 | 15 | 0 |
| server.task-msg-valve-768.test.js | 6 | 6 | 0 |
| cli.task-message-summary-4540.test.js | 2 | 2 | 0 |
| cli.task-message-to-7408.test.js | 18 | 18 | 0 |
| web.task-say-outcome-5842.test.js | 12 | 12 | 0 |
| cli.agent-token-verbs-4491.test.js | 78 | 78 | 0 |
| tools.windows-kosmos-cli-verbs.test.js | 19 | 19 | 0 |
| tools.windows-kosmos-cli-verbs-parity.test.js | 12 | 12 | 0 |
| tools.windows-kosmos-cli-570.test.js | 69 | 69 | 0 |
| tools.windows-kosmos-cli-token-only-4491.test.js | 44 | 44 | 0 |
| tools.windows-kosmos-cli-unknown-flag-4889.test.js | 60 | 60 | 0 |
| tools.windows-kosmos-cli-busy-4466.test.js | 14 | 14 | 0 |
| cli.msg-noprobe-9243.test.js | 3 | 3 | 0 |
| server.msg-status-8961.test.js | 8 | 8 | 0 |
| server.ios-routes-6838.test.js | 5 | 5 | 0 |
| cli.unknown-flag-4889.test.js | 63 | 63 | 0 |
| engine.reachable.test.js | 8 | 8 | 0 |
| engine/tasks.test.js | 31 | 31 | 0 |
| server.holdtold-8259.test.js | 5 | 5 | 0 |
| server.tasks-builtinput-9945.test.js | 8 | 8 | 0 |
| engine/taskchat.progress-4786.test.js | 13 | 13 | 0 |
| fixture-discipline.test.js | 20 | 20 | 0 |
| no-brand-refs-1881.test.js | 4 | 4 | 0 |
| no-name-refs-3071.test.js | 4 | 4 | 0 |
| test-support.tmpscope-first-9104.test.js | 2 | 2 | 0 |

Also `bash -n install/kosmos`, `node --check server.js`, `node --check engine/tasks.js`,
`node --check tools/windows/kosmos-cli.js`: all clean.

Mutation: with the repeat branch in `server.js` switched off (`if (false && saidBefore)`),
`server.task-send-id-10276.test.js` went red, 5 pass and 2 fail (the same-sender arm and the unnamed-sender arm).
`server.js` was then restored from a saved copy and the file passed 7 of 7 again.

Not run: the full suite, `cli.busy-health-4466.test.js`, and any browser check (no `web/` file changed).
