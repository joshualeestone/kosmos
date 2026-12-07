# kosmos#10276: a task message that timed out can be sent again safely

## Finished looks like

When `kosmos task message <project> <n> "..."` gets no answer from the board, the sender is told plainly that
this computer cannot tell yet whether the words were recorded, and that running the same command again is safe.
Running it again records nothing new if the first try had landed, and says so with the time it was recorded.
The words are in the task once, the assignees were told at most once, and the sender's hourly limit was charged
once.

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
  number, `--to` list, sender or text is another id. Sends it as `send_id`. Removes the kept file only when the
  board answers `ok:true` (recorded now, or a repeat); a refusal keeps it. A kept id is reused for one hour
  (`_msg_send_id` takes an optional age in minutes; a direct message gives none and keeps its day).
  With an id, a timeout or cut answer (curl 18, 28, 52, 56) prints the new sentence and exits 3. A repeat answer
  (`"duplicate":true` anywhere in an `{"ok":true` answer) prints "Your message on task N of P: " and the board's
  sentence, exit 0. With no id (not an installed Kosmos) everything is as before, exit 1 included.
- `tools/windows/kosmos-cli.js`, `taskMessage`: the same with `msgSendId`, the same sentence
  (`TASK_SEND_ID_AGAIN`), exit 3, the same one hour (`msgSendId` takes an optional age, a day by default), and
  the id let go only on `ok:true`. With an id, a cut answer is a "maybe" too (before, only a timeout was). A send
  that never connected (`refused` or `notConnected`) keeps main's words and exit 1.
- `engine/tasks.js`: `say()` takes `sendId` and stores it on the row as `send_id` when it is 32 lowercase hex.
  New `saidWithId(projectId, n, sendId, { by, person })`: the first 'said' row on that task with that id from that
  sender, or null. The sender is compared as `say()` stores it (the person, an agent's name, or neither field).
- `server.js`, the task message route: a malformed `send_id` is 400, "send_id must be 32 lowercase hexadecimal
  characters" (the direct message route's words). Once the sender is known and its membership checked, and before
  the `--to` checks, the limit and `tasks.say`: if `tasks.saidWithId` finds the row, it answers 200
  `{ok:true, duplicate:true, at, summary}` with "It had been recorded the first time (<date and time> UTC); it was
  not recorded twice. Kosmos cannot say here who was told. If you meant a new message, run the command once more.",
  tells nobody and counts nothing. Otherwise the id goes into `tasks.say`.
- `server.js`, the task activity route: a row's `send_id` is left out of the answer (the page and other agents
  read that route; the id is its sender's own).
- The unanswered sentence, both CLIs: "Kosmos did not answer in time or the answer was cut off, so this computer
  cannot tell yet whether your words were recorded. Run the same command again: Kosmos keeps one copy, and says
  whether the first one was recorded."
- Tests: `server.task-send-id-10276.test.js` (9), `cli.task-send-id-10276.test.js` (13).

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
- The repeat cannot say who was told, and its sentence says so. The record does not keep delivery outcomes. The
  first try may still be telling people when the repeat arrives. It may also have told nobody: if the board
  stopped (a restart, an update) after recording the words and before telling the first assignee, the words are
  on the task and no assignee was ever told, and the repeat does not tell them either. Telling on a repeat was
  rejected: in the common case it tells everyone twice.
- A new message with the same words inside the hour, after an unanswered send that was not run again: the id is
  still kept, so the board answers "already recorded" and records nothing. The answer says what to do ("If you
  meant a new message, run the command once more", true because the id is let go on that answer). After an hour
  the kept id is not reused, so the same words are a new message with no extra step. The other side of that
  hour: a sender that waits more than an hour before running an unanswered command again records it twice.
- The id is keyed by the text: a sender that changes its words before running the command again sends a new
  message.
- Only an installed Kosmos (a home with `app/`) has an id. A development checkout, or an older CLI, behaves as
  before.
- A sender Kosmos cannot name (no token, no known pane) is matched with other unnamed senders. The id is 32
  random hex characters, so two of them do not meet by chance.
- The kept id file is removed only on an `ok:true` answer. A refusal (400, 403, 429, 503 and the rest) keeps it:
  the board can refuse the second run before it looks for the id, while the first run is on the record, and a
  new id on the third run would record the words twice. Keeping it costs nothing: if no message carries the id,
  the next run is recorded as new. A kept file nobody uses again is not reused after an hour and is left on disk
  (one small file for each such message), as a direct message's is.
- A board that has not been restarted since Kosmos was updated does not know `send_id`. The new CLI then tells
  the sender to run the command again, and the old board records both. On main the words were "check before
  doing it again", so in that window the new words are worse than the old. It ends when the board restarts.
- Review 1 mutations left without a test, each on purpose: an agent's lookup allowed to match the person's row
  (it cannot happen while a person's row has no name on it; the screen test holds the other direction); a row
  of another kind with the id matching (only 'said' rows carry one); curl 28 taken out of the Mac's new arm (a
  real 15 second timeout is not run, it shares the `case` with the cut answer that is).
- The board answers a repeat on the id alone and does not compare the words. Both CLIs key the id by the words,
  so only a hand-made request can send one id with other words.
- The 400 for a malformed `send_id` is the direct message route's sentence and does not end "so that message was
  not recorded". Only a hand-made request can reach it.
- The sender is compared with the name as given, and the record cleans control characters out of a stored name.
  Session names do not hold control characters.
- Mac and Windows still differ where they did on main: with no id an unanswered send is exit 1 on the Mac and
  exit 3 on Windows after a timeout; the new sentence goes to standard output on the Mac and standard error on
  Windows, as each CLI's other "maybe" lines; the Mac's key holds the pane when there is no agent token and the
  Windows key does not, so two callers on Windows with no agent token share a key.
- `--to a --to b` and `--to b --to a` are two ids: a repeat typed in the other order is a new message.

## Weakest premise

That the transcript row is on disk before the slow part starts, so a repeat always finds it. This is read from
the code (`tasks.say` runs before the first awaited delivery, and nothing is awaited between the lookup and the
record, so two copies arriving together cannot both pass). It was not reproduced with a real slow delivery.
Second: the Mac timeout arm was run with a cut answer (curl 52), not a real 15 second timeout (curl 28); both
go through the same `case`. Third: one hour is a judgement. It is long enough for a sender to notice an
unanswered send and run it again, and short enough that the same words later are taken as new.

What would change this: if the person wants a check that sends nothing, add the status verb over `saidWithId`.

## Review 1

A blind review found no blocker, 2 major, 4 minor and 8 small points. Taken: the kept id is let go only on an
`ok:true` answer, on both CLIs (a refusal of the second run used to drop it, so a third run recorded the words
twice); a kept task message id is reused for one hour, not a day, and the repeat's sentence says what to do if
a new message was meant; the sentence also says Kosmos cannot say who was told; on Windows a send that never
connected keeps main's words and exit 1; the Mac knows a repeat by `"duplicate":true` anywhere in the answer;
the unanswered sentence is true for a cut answer too; the activity route no longer returns a message's send id.
New tests hold each of these, and the screen as a sender, and another sender on this computer. What was left,
and why, is under Known and left.

## Validation

After review 1. Each file run by name, as
`( cd <worktree> && AGENT_WORKFORCE_CLAUDE_BIN=/nonexistent/claude node --test <file> )`. 33 files, every one
exit 0:

| file | tests | pass | fail |
|---|---|---|---|
| server.task-send-id-10276.test.js | 9 | 9 | 0 |
| cli.task-send-id-10276.test.js | 13 | 13 | 0 |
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
| cli.task-activity-5874.test.js | 4 | 4 | 0 |
| server.task-activity-5874.test.js | 5 | 5 | 0 |
| server.task-activity-768.test.js | 3 | 3 | 0 |
| web.task-activity-768.test.js | 17 | 17 | 0 |
| cli.busy-health-4466.test.js | 65 | 65 | 0 |

Also `bash -n install/kosmos`, `node --check server.js`, `node --check engine/tasks.js`,
`node --check tools/windows/kosmos-cli.js`: all clean.

Mutations, each applied alone, the named new test file run, the source file restored from a saved copy and
compared byte for byte with it. All 12 went red:

| mutation | test file | result |
|---|---|---|
| server: the repeat branch switched off | server.task-send-id-10276 | 9 tests, 3 fail |
| Mac: the kept file removed on any answer | cli.task-send-id-10276 | 13 tests, 1 fail |
| Windows: the kept file removed on any answer | cli.task-send-id-10276 | 13 tests, 1 fail |
| Windows: the new words for a send that never connected | cli.task-send-id-10276 | 13 tests, 1 fail |
| server: the activity route returns the send id | server.task-send-id-10276 | 9 tests, 1 fail |
| Mac: a task message id reused for a day | cli.task-send-id-10276 | 13 tests, 1 fail |
| Windows: a task message id reused for a day | cli.task-send-id-10276 | 13 tests, 1 fail |
| Mac: a repeat known by the answer's first bytes only | cli.task-send-id-10276 | 13 tests, 1 fail |
| server: a screen repeat looked up as an agent's | server.task-send-id-10276 | 9 tests, 1 fail |
| Mac: the id's key without the token and pane | cli.task-send-id-10276 | 13 tests, 1 fail |
| server: the repeat's sentence without its two new sentences | server.task-send-id-10276 | 9 tests, 1 fail |
| Mac: a direct message's id reused for an hour, not a day | cli.task-send-id-10276 | 13 tests, 1 fail |

Not run: the full suite, and any browser check (no `web/` file changed).

## Review 2 (blind, the whole branch)

0 blocker, 0 major, 1 minor, 5 nit. Converged. No code changed in answer; these are added to what is known and left:

- **A sender named by its pane can be recorded twice (the minor).** An agent with no agent token is named by its
  tmux pane. If that one lookup fails or is slow, the board records the words as from a sender it cannot name, and
  does not refuse. So a first try recorded unnamed and a second try recorded under the agent's name (or the other
  way round) are two rows with one id, after the command said Kosmos keeps one copy. An agent Kosmos started has a
  token and is not affected, and Windows has no pane. This is what main does today; the new part is the promise.
  A fix, if it is seen happening: refuse (503) when a pane was given and could not be read, as the unreadable
  roster already is two lines above; a refusal keeps the id.
- The unanswered arm on the Mac covers curl 18, 28, 52 and 56. Only 52 has a test. The reviewer produced 18, 28
  (a real 15 second timeout) and 52 by hand and each printed the new sentence, ended 3 and kept the id; 56 was not
  produced.
- The hour runs from the FIRST try. A sender that runs the command again at 50 minutes, gets no answer, and runs
  it a third time at 65 minutes sends a new id on the third run.
- The direct message's day is tested only against "more than an hour" (the control file is aged 2 hours). The
  reviewer compared the helper from main and from this branch at eight ages and they agree.
- The header comment in `tools/windows/kosmos-cli.js` that says the Mac ends 1 on a timeout is older than this
  change and was already out of date for `kosmos msg`; left.
