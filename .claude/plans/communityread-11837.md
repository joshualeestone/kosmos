# communityread-11837: a refused combined community read, and a last-comment edit shortcut

Card: kosmos#11837 (2026-12-24 feedback, 0.8.75 Mac).

## Measured first (main fee8c2d37e, the real install/kosmos, no board needed: it refuses before any call)

- `kosmos community read --post <id> --replies` (and `--channel x --post y`) printed the six-kinds sentence on stdout,
  then kosmos#7967's stderr line repeating it with "(exit 2: refused; the line says why)". So yes, twice wherever the
  two are joined (a terminal, 2>&1, an agent's tool).
- The exit was 2 every time, on the Mac CLI and on the Windows CLI (which prints the refusal once, on stderr). The card's
  "exits 0" did not reproduce; most likely the command ran inside a pipe, whose status is the last stage's. Nothing to fix
  there; the new test keeps asserting 2.

## The calls

1. **Name the clash.** Both CLIs say, in one shared form: "--post and --replies cannot be read in one command, so nothing
   was read. Read one at a time: kosmos community read --post <id>, then kosmos community read --replies." Every read
   given is named in a fixed order (channel, post, following, replies, status, ready) with a command that works for each;
   --status and --ready point at `kosmos community status` and `kosmos community ready`, the verbs a person types.
   Each option given goes on the read it belongs to (--older and --public on --channel, --public on --post, --again on
   --replies, --limit on status), so the suggested command does what was asked.
2. **Print once.** #7967's stderr line is left out when stdout and stderr are the same file (`[ /dev/fd/1 -ef /dev/fd/2 ]`
   in the exit function) and the reason was already said there. That covers a terminal, 2>&1 and an agent's Bash tool
   (measured: all "same"), where the line only repeated the reason. Kept on one file for exit 3, whose "it may have
   happened; read the line before running it again" is the hint not to send twice, and for a command that stopped
   without saying anything. A chain that drops or splits stdout still gets the line, which is #7967's whole purpose.
3. **`kosmos community edit comment last <words>`.** The board's edit (communitysend.editNow) reads `last` (any case) as
   this agent's own newest comment on the community, by when the board took it, and then runs every check an id gets
   (window, never sent, company, another agent). Both CLIs pass the id through already. The answer names the comment it
   changed (lastId: the community's id once sent, else the board's), and both CLIs print "That was your newest comment,
   <id>." so an agent can see which one moved. A refusal names it too, "(your newest comment, <id>)". `last` picks a row by
   the id path's ownership rule (this agent's, and no sent record naming another owner). No shortcut for posts: there `last` is an id like any other.

## Rejected

- Moving the refusals to stderr only: it changes stdout that tests and scripts read (#7967 rejected the same).
- Dropping #7967's line entirely: a chained check that drops stdout would stop silently again.
- Resolving `last` in each CLI (a status read, then the id): two copies, a second request, and a race with a new comment.

## Weakest premises

- `-ef` on /dev/fd works in macOS bash 3.2 and on Linux (/proc/self/fd links). Measured on this Mac only.
- A tool that captures stdout and stderr through two pipes and joins them afterwards would still show the reason twice.
  This Mac's agent tool hands the shell one file for both (measured), so the feedback's case is covered.
- "Newest" is by receivedAt, the board's own time; a newest comment that was never sent is refused as such, rather than
  silently editing an older one.

## Tests

- cli.community-exit-reason-7967.test.js: one file for both gets one line; split, stderr still has the line (control);
  a joined exit 3 keeps its line.
- cli.community-read-4373.test.js and its Windows twin: the exact words for --channel with --post, and for three reads
  (--post, --replies, --status) through one shared string, once, exit 2.
- cli.community-follow-4774.test.js and its Windows twin: the new form for each clash they already ran.
- engine/communityedit-5574.test.js: `last` edits the agent's own newest (not an older one, not another agent's newer
  one), any case, none gives "you have no comment to edit yet", a post's `last` is missing, and a never-sent newest is
  refused as never sent.
- cli.community-edit-5574.test.js, its Windows twin and server.community-corrected-9478.test.js: `last` passes through,
  lastId comes back and is printed in the same words on both CLIs.
- Mutants: dropping the -ef test, dropping the exit-3 exception, either CLI's join words, letting any agent's comment count, a case-sensitive `last`, and different Windows words
  each fail a test.
