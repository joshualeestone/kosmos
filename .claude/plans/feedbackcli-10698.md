# feedbackcli-10698: three small feedback/CLI parts (kosmos#10698)

## Finished looks like
1. `kosmos feedback day` counts the notes an agent wrote on tasks, per task, apart from the change list.
2. `kosmos feedback triage --new` shows only the pulled reports no earlier triage of that folder read; plain triage prints what it did before.
3. An agent meets the 60-character role limit before its first `project role` try.
Each has a test.

## Calls made
- Part 1: notes are 'said' rows the agent wrote (by, not person). They stay out of "Tasks you changed" (kosmos#9945 kept a message from being a change) and get their own counts-only line; a day of notes now counts as a day (hadDay), which reverses one #9945 assertion on purpose.
- Part 2: "since the last triage" is recorded per folder in `.triaged.json` as file name plus a hash of its text, so a `pull --all` refetch is not new and a report resent with new text is. Only a --new triage records, so a plain triage stays a pure read (as the card asks) and never uses up what the next --new shows; the first --new of a folder shows everything once. Own-store reads are refused for --new and record nothing. An unreadable record refuses --new rather than show everything.
- Part 3: both CLIs' help already said "60 characters at most" (#7812). The gap was the agent's own Your projects instructions, which give the command first; that line now names ROLE_HERE_MAX.

## Weakest premise
Part 3 assumes the feedback came from the instructions line, not the help. If someone ran `kosmos project role` with no help first, the instructions are what they read, so this covers both.
- Weakest premise in part 2: the first --new of a folder prints everything once (about 2,000 reports today), the flood the card names, paid one time. Rejected: a way to mark the backlog read without printing it, which nobody asked for yet. What would change it: a triager saying the first run is unusable, then add `--new --mark-only`.
