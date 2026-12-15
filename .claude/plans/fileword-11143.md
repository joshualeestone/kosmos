# fileword-11143: a file sent with text on stdin and no --stdin says no words went

Card: kosmos#11143 (claimed: renettilley). Found in the review of #11139.

## The defect

`kosmos reply --file report.pdf < words.md` (and `kosmos post --file report.pdf <project> < words.md`) sends the file
and drops the text on stdin without saying so. Text on stdin is read only with `--stdin`, and because a file is
attached the command is not "given no message", so #11139's line is never shown. The sender can believe the words went.

## Base

Built on `pipednoflag-11139` (Raiden, kosmos#11139, dd2b57262), not on main: it adds `_stdin_needs_flag` /
`stdinNeedsFlag`, which this reuses, and it changes the same lines of `cmd_reply` / `cmd_post` and `verbReply` /
`verbPost`. This PR goes in after #11139's and is rebased whenever that branch moves (said on #11139).

## Decisions

- **Say it after the send, in the confirmation, and never look at stdin.** An agent's shell hands over an open, empty
  socket that cannot be told from a pipe without reading it (#9734), so the two lines are written to be true whatever
  stdin held: "No words went with it." then #11139's line naming `--stdin` and the command that sends both.
  Rejected: refusing a file with no words (a file alone is a real use, #6726 "no words needed"), and a bounded read of
  stdin as the community commands do (#9238): it would delay every file send and still cannot be certain.
- **Only when the file went with no words and without --stdin.** `--stdin` always brings words (a blank one is
  refused), so the condition is "a file and no text".
- **Same stream as the confirmation.** Mac `say` is stdout for both. On Windows `stdinNeedsFlag` gains an optional
  `say` (default `ctx.err`, so #11139's refusals are unchanged), and the post lines follow `sayPostFiles`' stream
  (stdout when placed, stderr when not everyone is confirmed).
- **From PowerShell** the second line is #11139's here-string line, not `--stdin`, because a pipe there never arrives.
- Not after a post the room could not record (it is not in the room; that block says what to do instead).

## Tests

`cli.file-nowords-11143.test.js`, both verbs, Mac (sh and zsh: `< file`, heredoc, open empty pipe, /dev/null) and
Windows (pipe, `< file`, null device, PowerShell). CONTROLS: words on the command line get no such line, and the
command the line names sends the words with the file. Proved able to fail: with both helpers emptied all 5 tests red.
