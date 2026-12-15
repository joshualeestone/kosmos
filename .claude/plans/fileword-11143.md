# fileword-11143: a file sent with text on stdin and no --stdin says no words went

Card: kosmos#11143 (claimed: renettilley). Found in the review of #11139.

## The defect

`kosmos reply --file report.pdf < words.md` (and `kosmos post --file report.pdf <project> < words.md`) sends the file
and drops the text on stdin without saying so. Text on stdin is read only with `--stdin`, and because a file is
attached the command is not "given no message", so #11139's line is never shown. The sender can believe the words went.

## Base

Built on `pipednoflag-11139` (Raiden, kosmos#11139, first at dd2b57262, now 5fff0a2e88), not on main: it adds `_stdin_needs_flag` /
`stdinNeedsFlag`, which this reuses, and it changes the same lines of `cmd_reply` / `cmd_post` and `verbReply` /
`verbPost`. This PR goes in after #11139's and is rebased whenever that branch moves (said on #11139).

## Decisions

- **Say it after the send, in the confirmation, and never look at stdin.** An agent's shell hands over an open, empty
  socket that cannot be told from a pipe without reading it (#9734), so the two lines are written to be true whatever
  stdin held: "No words went with it. What you attached has gone, so do not attach it again." then #11139's line naming
  `--stdin` and the command that sends the words ALONE (`kosmos reply --stdin < reply.md`; for a post, with the
  project it went to, `kosmos post --stdin <its id> < message.md`, so the command works as written). Naming `--file` there
  would send the file a second time, and for a post type it again to every member (review round 1).
  Rejected: refusing a file with no words (a file alone is a real use, #6726 "no words needed"), and a bounded read of
  stdin as the community commands do (#9238): it would delay every file send and still cannot be certain.
- **A deliberate file-only send gets the lines too.** The card asks for exactly that, and they are true; nothing can
  tell a deliberate one from a mistaken one without reading stdin.
- **Only when the file went with no words and without --stdin.** `--stdin` always brings words (a blank one is
  refused), so the condition is "a file and no text".
- **Same stream as the confirmation.** Mac `say` is stdout for both. On Windows `stdinNeedsFlag` gains an optional
  `say` (default `ctx.err`, so #11139's refusals are unchanged), and the post lines follow `sayPostFiles`' stream
  (stdout when placed, stderr when not everyone is confirmed).
- **A post not everyone confirmed gets the cause only, and no command.** Its own lines say not to re-post (a repeat
  could reach members twice), so naming `kosmos post --stdin` there would contradict them on one screen (review round
  2). It says: "No words went with it: text on stdin (a pipe, a < file or a heredoc) is read only with --stdin."
- **The cause only, too, wherever not every file is known to have gone**: a reply or post with several files on an
  older board, and a post whose file list Kosmos could not read back. The lines before it say to send those files
  again, so "do not attach it again" would contradict them (review round 3).
  Rejected (round 4): adding "send the words with the files that did not go" there. The line before already says how
  to send those, and whether to combine them is the sender's call.
- **From PowerShell**, after a send, the second line names the words-only command first ("To send the words alone,
  run kosmos reply with no --file."), then #11139's here-string text: that text says "after the command" and names none,
  which reads as the one just run, with --file (review round 5).
- **From PowerShell** the second line is #11139's here-string line, not `--stdin`, because a pipe there never arrives.
- **A reply or post sent with --pin keeps --pin in the command it names** (`kosmos reply --stdin --pin < reply.md`, and `kosmos post
  --stdin --pin decision <its id> < message.md`, the post's found in review round 7; its word is named only when it is one a board can pin by). The board pins a
  file-only reply as the current decision (kosmos#11115, on main since this branch was first built), so without it, following the
  hint would leave the file with no words pinned, and the words not. The lines come before what the pin did, as for a post.
  Weakest premise: somebody who meant to pin the file itself loses that pin if they then follow the hint; it is for words that
  were meant to go, so the words are taken as the decision.
- **The pin is the only option the named command repeats.** A post's `--in-reply-to`, `--new` and `--no-reply` are not (review
  round 8). Without its pin, the file with no words stays up as the room's or the conversation's decision until someone changes
  it; those three shape one message, which the sender is writing anew. Rejected: repeating every option given, which makes the line
  a long command to copy and has to follow each option added later.
- Not after a post the room could not record (it is not in the room; that block says what to do instead). A folded
  duplicate post does get them: the earlier identical post also went with no words.

## Tests

`cli.file-nowords-11143.test.js`: every place a file goes out from (reply with one file, with several all taken, with
several on an older board; post placed, with several all on it, several on an older board, several not confirmed on
it, and a post not everyone confirmed), with the PowerShell wording for both forms, Mac (sh and zsh: `< file`, heredoc, open empty
pipe, /dev/null) and Windows (pipe, `< file`, null device, PowerShell), each checking the stream the confirmation went
to. CONTROLS: words on the command line get no such line, the command the line names sends the words alone, and
`--stdin --file` sends both. Every case checks the exit status (3 when not everyone is confirmed). Proved able to fail: deleting each of the 10 call sites alone, and sending the Windows
not-everyone-confirmed lines to the wrong stream, each turn it red (11 of 11); so does dropping the not-confirmed flag on either CLI (2 of 2), and giving the full hint where some files did not
go, on either CLI, or dropping the PowerShell cause-only wording (7 of 7). With --pin: dropping it from the command
on either CLI, dropping it from the post's command on either CLI,
naming a word no board can pin by on either, and saying the lines after the pin's (7 of 7). These 7 were run on the rebased code; the others before it.
