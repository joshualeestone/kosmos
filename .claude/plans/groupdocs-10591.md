# groupdocs-10591 (kosmos#10591 slice 3): the Windows CLI and the help text

Stacked on groupcorrects-10591 (slice 2b, PR #10601), on groupstatus-10591 (2a, #10599), on groupmsg-10591 (1, #10597).

## Finished looks like
A Windows agent can do everything the Mac CLI does for #10591: `kosmos msg leo,raph "..."` sends one message to
each, prints the board's line per agent and exits by the outcome (all 0, some 1, maybe 3, none 1);
`kosmos msg --corrects m40 "..."` sends a correction; `kosmos msg --status <group id>` prints one line per copy.
Both usage lines show the comma list and --corrects. Tests pin each arm against an injected board, with controls.

## Calls made
- The Windows code follows install/kosmos line for line in behaviour and wording: a stray comma around one name is
  that one agent; a list with --in-reply-to is refused; a group or correction with no send id is not asked again
  after a dropped line (a maybe, exit 3); a kept send id lasts 25 minutes for these; neither is kept in the outbox
  on a board serving another Kosmos; an older board's "cannot see an agent by exactly this name" gets the may-be-older
  hint, only for a list; a group answered some, maybe or none keeps its send id (all or refused forgets it), so the same command again is
  the same group.
- "Sending the same command again is safe" prints for a some answer only when a send id is kept, on both CLIs: with
  none, the same command again is a new group, so the line says to send it to the undelivered agents on their own.
- `kosmos msg --help` on Windows prints the --status and --corrects lines after the usage, as the Mac's --help (the
  bare verb) does; a late flag on a correction says it goes before the words (it names no agent), on both CLIs; a
  piped list or correction that is not asked again, or that times out, keeps a copy of the text, as a maybe. Not
  changed: when Windows asks a second time and that fails too, it keeps no copy (the Mac does), as before this branch.
- --status needed no change on Windows: it prints the board's sentence as one string, so the board's own line
  breaks print as lines (the Mac splits them with a heredoc only because `say` indents).
- The usage line reads `<agent>[,<agent>...]` on both CLIs, so the list is discoverable from `kosmos msg` alone;
  engine/limits-10148.test.js's pin on that line accepts the widened form.

## Rejected
- **Documenting "also to" and "corrects" in the agent instructions (engine/defaults.js).** The paragraph was written
  (about 490 characters) and measured: the largest built-in brief (pm) went to 42974 characters against the
  42500 guard (create.brief-size-8735), and without it the headroom is about 25 characters, so no useful sentence
  fits. The envelope words are plain ("also to mara, raph", "corrects m12"), and the usage line now shows both
  commands. Revisit when the brief is trimmed.

## Weakest premise
That an agent reading "corrects m12" in its bracket acts on the new words without being told to in its
instructions. If agents treat a correction as a second, separate request, the instructions need the sentence, and
room for it has to be made elsewhere in the brief first.
