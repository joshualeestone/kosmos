# pipednoflag-11139: msg and reply given text on stdin without --stdin say that nothing went

Card: kosmos#11139 (claimed: raiden). From an agent's report: `kosmos msg ... <agent> < file` sent nothing and printed
only the usage, so the agent could believe the message had gone.

## Finished means

- `kosmos msg`, `post` and `reply` given no message say first that nothing was sent (or posted), then the usage, then
  that text on stdin needs `--stdin`, with the command that works. They send nothing and exit 2.
- The same on Windows, where a PowerShell caller is given the here-string instead (piped text never arrives there).
- A test covers each verb with a pipe, a `< file` and a heredoc.

## Decided

- **Refuse, do not read.** An agent's shell can hand over a pipe nobody writes to or closes, so reading without a flag
  could hang a command that returns at once today, and would send text the caller never asked to send.
- **No look at what stdin is** (Liu Kang agreed, 2026-12-14). `post` has worked this way since kosmos#9734, whose review
  found that an agent's open, empty socket cannot be told from a pipe without reading it. So the two new lines always
  show, also for a terminal and /dev/null, and are worded to be true there: they never say that text was found.
  Rejected: showing the last line only for a pipe or a regular file. It misses the socket and makes msg differ from post.
- **`post`'s last line gets the wider wording** (a pipe, a < file or a heredoc), through one helper per command, so the
  three cannot drift. `cli.output-9734.test.js` follows the new words.
- `msg --corrects <id>` names no agent, so it has its own first line and command.
- Weakest part: somebody who only forgot the message sees one line more than they need.

## Changes

1. `install/kosmos`: `_stdin_needs_flag`, used by `cmd_msg`, `cmd_post`, `cmd_reply`; the first line in msg and reply.
   `--help` runs the bare verb, so `_nothing_went` leaves the first line out there (also for post, which said it since #9734).
2. `tools/windows/kosmos-cli.js`: `stdinNeedsFlag` and `msgNothing`; `msg --stdin` with no agent now gives the same
   lines as the Mac (it printed one usage line).
3. `cli.stdin-noflag-11139.test.js`: both commands as processes against a board that counts what is posted to it, under
   sh and zsh (zsh writes a heredoc to a temporary file), with an open empty pipe and /dev/null as well. CONTROL: the
   command each last line names does send the file.

## Not covered

- `reply --file a.pdf < words.md` (and post) has a file, so it is not "given no message": the file goes and the text on
  stdin is dropped without a word, as before: kosmos#11143.
- The command the last line names is the plain form; a caller's other options (--option, --pin, --in-reply-to) are theirs to keep.

## Order with other open PRs

Rebased on main at b1510062c0, which has #11132 (reply --pin). The one conflict was the block for a reply with no words in
install/kosmos: both sides are kept, its usage text and this branch's first and last lines. #11133 is open and changes
the same two files, not these lines.
