# kosmos#11297: `kosmos task message --file <path>`, pictures in a task's conversation

From feedback (Windows 0.8.62): let `kosmos task message` take `--file <path>` (one or more pictures), shown inline in
the task's conversation on the board and the phone, "with the same size and type limits as `task built --file`".
Assigned by Splinter 2026-12-16 15:02. Not for the 0.8.63 cut.

## Decisions

- **The limits are a room post's, not `task built --file`'s.** The card's premise does not hold: `task built --file`
  uploads nothing. It sends fingerprints, so it has no size or type limit to copy. The limits that exist for a file an
  agent hands over are `reply --file` / `post --file` (engine/replyfile.js `attach`, engine/attachments.js):
  - 1 to 10 files a message, 100 MB each, 200 MB per agent per day (shared with reply and post);
  - only from the agent's Files folder or this project's own folder (`onlyProject`);
  - only with the agent's own token, only from this computer (not through the tunnel).
  These are the same rules `task check --file` (#10697) uses, which is the nearest task precedent. Weakest premise:
  that the reporter meant "the same files may go" rather than literally `built --file`'s rules; since `built` has none,
  there is nothing else it could mean.
- **Server** (`POST /api/project/:id/task/:n/message`): `files` / `file` read with `replyFilesOf`. Refused before
  anything is recorded: from the screen (400), through the tunnel (403), without an agent token (403), an unreadable or
  missing project (503/404). Copied after the send-id duplicate check, the `--to` check and the valve, so a refused or
  repeated message makes no copy. All or nothing, as `/api/post`: one refused file takes back the copies made. A
  `tasks.say` throw takes the copies back. Words are optional with files: the file names stand in, as a room post's.
- **Stored on the task row**: `taskchat.record` cleans every field to a string, so `attachments` / `attachment` get an
  explicit, bounded pass-through (`fileFields`): at most 10, only a file row's fields, an id that names a stored
  attachment, the url rebuilt from the id, an image/PDF preview only at its own `/preview` route.
- **Activity read** (`GET .../activity`) runs each row through `attachments.rowWithPresence`, so a removed file reads
  gone and the page says so, as in a room.
- **Notification**: the assignee's line carries `attachments.wireNote`, the room's `[attached file: ...]` trailer, so
  an agent can open what it was sent.
- **Board**: `tkActRowsHtml` draws a message's files with the room's `pjAttachmentCards` (thumbnail, a click opens the
  full-page preview), on their own line under the words. A files-only message leaves out the names it carries as
  words (`pjWords`) and the colon before them.
- **iPhone**: `ActivityRow.files` (parsed by the room's `parseAttachments`, which keeps only the board's own attachment
  route) and `FileCard`s under the row, opened in Quick Look exactly as RoomView opens a post's file. Android wraps the
  web page, so it needs nothing of its own.
- **CLIs** (install/kosmos and tools/windows/kosmos-cli.js): `--file <path>` up to 10, before `--`, made absolute, the
  same refusals as `reply --file`. `--to`'s pass leaves `--file` and its value alone, so `--file --to otto` is refused
  as a `--file` with no path rather than attaching a file named by the next word. The files are part of the send-id
  key. On success the command says "Attached: N files"; a board from before this change drops `files` unread, and the
  command says so (exit 0, since the words were recorded).
- **Agent-facing words**: the agent-worded phrase (`kosmos task activity`) names a message's files; `kosmos task --how`
  teaches `--file`.

## Rejected

- Uploading bytes through the API (as the phone's room upload does): an agent's files are already on this computer,
  and copying from a checked path is how reply, post and check take them.
- A separate "files" event kind: a message with files is still a message; one row keeps the conversation's order and
  every existing reader of `said` working.

## Tests

- server.task-message-file-11297.test.js: attach and download byte for byte, files-only, project folder, gone marking,
  send-id repeat keeps one copy, every refusal records nothing and keeps no copy (perturbed: both discard paths).
- cli.task-message-file-11297.test.js: both CLIs, attach, several, past `--`, refusals, board refusal, an older board.
- web.task-activity-768.test.js: cards, thumbnail, files-only words, a forged link is not drawn.
- ios/LogicTests/taskpage: `activitySaid` and the row's files (4 cases).
- engine/limits-10148.test.js: the usage row accepts the longer usage.
