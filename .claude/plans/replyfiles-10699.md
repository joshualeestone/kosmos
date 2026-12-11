# kosmos#10699 part 1: several files in one `kosmos reply` / `kosmos post`

From the 0.8.55 feedback: two pictures for one question become two messages. Part 2 (`--option` answer buttons, decided
on the card 12-10 17:16) is a separate PR after this one.

## Finished looks like
`kosmos reply --file a.png --file b.png "these two"` and `kosmos post --file ... --file ... <project> "..."` send ONE
message carrying both files, drawn together on the board and the iPhone (both already draw a message's `attachments`
list). One `--file` behaves exactly as today. On a board older than this change, the first file goes and the command
says plainly the others did not, so nothing is lost silently.

## Calls
- Body: `file` stays (the first file), and `files` carries the whole list when there are two or more. An older board
  reads `file` only; the new board answers `attachedAll: [names]`, and a command that sent more and gets no
  `attachedAll` says which went and that the rest were not sent.
- Cap: engine/attachments.js MAX_PER_MESSAGE (10), the same cap a person's upload has. The 100 MB per file and the daily
  total stay as they are (engine/replyfile.js).
- All or nothing: every file is checked and copied before the message is kept; if any is refused, the copies already
  made are discarded and nothing is sent, naming the file that was refused.
- Both CLIs (install/kosmos, the Windows kosmos-cli.js) take `--file` repeatedly; the same path twice is refused.
- The board's /api/reply and /api/post take `files`; the cleanup on a failed keep covers every copy.

## Rejected
- Sending only `files`: an older board would ignore it and send the words with no file at all, silently.
- Several messages, one per file: that is today's behaviour, which the feedback asked to end.

## Weakest premise
That the board and the iPhone draw several files on one message well. They draw the list today (a person's upload of
several), but no agent message has carried more than one; the design shots check it.

## What would change it
A reader wanting a different cap for agents than for people.
