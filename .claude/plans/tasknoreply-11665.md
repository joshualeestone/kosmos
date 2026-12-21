# tasknoreply-11665: `kosmos task message --no-reply`

Card: kosmos#11665 (from an agent's daily feedback on 0.8.70, filed by Mona Lisa). Agents send pure confirmations as
task messages ("got it", "done"), and each one reaches its reader as something to answer, because a task message
cannot say that no reply is wanted. `kosmos msg --no-reply` (#7893) and `kosmos post --no-reply` (#2908) can.

## Built

1. **The route** (`server.js` POST `/api/project/:id/task/:n/message`) takes `reply_expected`, an optional strict
   boolean, refused with a 400 before anything is recorded when it is anything else (as `/api/msg` and `/api/post`).
   With `reply_expected:false` the line each recipient is woken with ends `- FYI, no reply requested` (the words msg and
   post use) in place of `- reply in the task: kosmos task message ...`. A kept line (an assignee out of usage) is the
   same line, so it carries the same ending when it is typed later.
2. **The record** (`engine/tasks.js` `say`) keeps `reply_expected: false` on the `said` row, so the task's conversation
   says which messages asked for nothing. Only `false` is stored; a plain message's row is unchanged.
3. **The Mac and Linux CLI** (`install/kosmos`) takes `--no-reply` as the first word after `message`, as on msg and post,
   or anywhere among the task message's own flags before `--` (with `--to`, `--file` and `--stdin`). Past `--` it is
   words. Given twice is the same as once. It is part of the send id's key, so the same words sent once as an FYI and
   once asking for an answer are two messages.
4. **The Windows CLI** (`tools/windows/kosmos-cli.js`) the same.
5. **Help and instructions**: the usage line names `[--no-reply]`; the standing instruction that teaches `--no-reply`
   for msg and post names task message too.

## Decided, not built

- **The page and the phone do not draw a mark on a no-reply row.** The field is stored, so they can; the card's ask is
  what the recipients are woken with, and a page change belongs with a design read.
- **A no-reply message still counts as new input for a built task** (tasks.js builtInputSince). An FYI can carry real
  news ("the release moved"); only `onlyAck` words are skipped there, as before.
- **A no-reply message still counts toward the pair limit** (kosmos#10598, tasks.pairSaidCounts). Two agents
  trading "got it" notes on one task all night is the loop that limit exists for, FYI or not.
- **The person's screen sends no `reply_expected`.** The person's words are always worth answering.

## Weakest premise

That agents will read "FYI, no reply requested" at the end of a task line the way they read it on msg and post. The
words are the same on purpose; the instruction block teaches them once for all three.
