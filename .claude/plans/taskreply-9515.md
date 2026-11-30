# taskreply-9515: the reply a task message gives reaches its author (kosmos#9515, slice 1)

## Why
A reviewer who is not assigned writes in a task. The assignee's line said `reply in the task: kosmos task message <p> <n> "..."`,
which tells only the assignees, so its answer was recorded and reached nobody until a second message named the reviewer.

## Finished looks like
- The line an agent's message types to others ends with a reply that names its author: `... <n> --to leo "..."`, when the author
  is an agent the task would not tell anyway (not assigned). Run as given, the first reply reaches it.
- Unchanged: an assigned author (told anyway), the person, a sender nobody could name, a name that is not one plain shell word.
- Nothing new to learn, no new option, both commands untouched; the existing valve counts the added name as any --to.

## Decided
- Rejected for this slice: a `--reply` option. A message has no id and does not record who wrote it (taskchat rows of kind `said`
  hold text only), so "the message being answered" could not be found; the line already knows its author.
- One loop checked: the assignee's answer carries no --to back (it is assigned), so two agents do not name each other for ever;
  two unassigned agents can, and each send is counted by the task-message valve (#7408).
- Left: ask 2 (say who will be told before sending) and ask 3 (the reviewer's acceptance beside "waiting on a review"), and the
  `built` notice's own reply line (server.js, the holder is normally assigned).
- WEAKEST PREMISE: that the agent used the reply its line gave. An agent that writes its own command still tells only assignees.

## Checks
tools.windows-kosmos-cli-verbs.test.js: the line's own command, run, reaches the author; CONTROL without it reaches nobody;
the assigned author, the person and an unnamed sender unchanged. Two mutants red (never named; always named). The seven files that
read this line: 87 pass.
