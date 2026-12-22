# tasklong-11689: a task message refused as too long says how to send it anyway

Card: kosmos#11689 (from the feedback of 2026-12-21). Claimed by renettilley.

## The call

When the board refuses a task message for its length, the CLI adds one line under the refusal:

> To send it anyway, save the full text in a file directly in your Files folder (or in the folder of a project you are on) and attach it with --file <path>, with a short summary as the message (with --file the words are optional).

- **Where:** in both CLIs (install/kosmos for Mac and Linux, tools/windows/kosmos-cli.js for Windows), matched on the board's refusal starting "keep the message to". Two board paths give that refusal: engine/tasks.js say() for words alone, and server.js's own check before files are copied. Both start with those words.
- **Rejected: changing the board's refusal.** The board's words can reach the screen and the phone, where a CLI flag means nothing.
- **Rejected: a length check in the CLI before sending.** The board counts characters its own way (trimmed, as JavaScript counts them). A second count in bash could disagree with it and refuse what the board would take.
- **--stdin is not named.** The card asked for it, but --stdin reads the same words under the same 2000-character limit, so naming it as a way round the limit would mislead. It is in the usage line already.

## Tests

In cli.task-message-file-11297.test.js, which already runs every case on the Mac and Windows CLIs against a real board:
- both refusing paths (words alone, and words with a file) carry the line, and nothing is recorded;
- a refusal that is not about length (no such task) does not;
- the two CLIs hold the same words (read from each source).

Mutations: taking the line out of either CLI reds that CLI's test.

## Weakest premise

The match reads the board's wording. If the board's refusal is reworded, the line silently stops. The test drives a real board, so it goes red on that change (the line is what it asserts).
