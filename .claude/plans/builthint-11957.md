# builthint-11957: the `task built` --waiting hint, once a day per agent

Card: kosmos#11957 (from a feedback report on 0.8.79).

## Problem

`kosmos task built` ends with "To show the person what it waits on, mark it with --waiting person, review or release
(kosmos task --how)." whenever the mark changed the task, the task waits on nothing named, and the board keeps
--waiting. An agent that marks many tasks built in a day reads it after every call, and it buries the line that
matters (what was marked).

## Decision

Show the line at most once a day per agent, decided by `engine/howhint.js`, which already keys "once per agent" hints
on the agent's own name (KOSMOS_AGENT_SESSION, or the name its launch token was minted for) and keeps one empty mark
file per agent and command in the data folder's `how-hints/`.

- New `onceToday(name, opts)` in howhint.js: true when this call should show the line. The mark is
  `<agent key>-<name>-<YYYYMMDD>` (the computer's local date), made with `wx`, so exactly one call per agent per day
  gets true even when two run at once. Making a mark removes every agent's marks for that name dated before that day
  (never a later date), which also clears marks left by launches whose token named nobody (prune does not cap those).
- Fails OPEN: when it cannot tell who is calling or cannot keep a mark (a person in their own Terminal, a test
  process, a data folder under the temp folder, a sandbox that cannot write), it returns true. That is today's
  behaviour, so nothing is lost where the record cannot be kept. (howhint's guide pointer fails closed instead: a
  pointer to a guide is extra; this line is the only place --waiting is named when the mark is made.)
- Both CLIs ask it: install/kosmos through `node howhint.js --once-today task-built-waiting` (prints 1 to show), the
  Windows CLI through `ctx.engine('howhint').onceToday(...)`. The existing conditions for the line are unchanged and
  are checked first, so the module is asked only when the line would print.

## Rejected

- Once per session (pane): a restart would show it again, and the agent key already survives restarts.
- Once ever: an agent that forgot it a week later never sees it again; the card asks for once a day.
- Dropping the line: it is the only place --waiting is named at the moment of marking (#8934).

## Weakest premise

That "a day" on the computer's local clock is the right window. An agent working across midnight sees it twice in
one sitting, and agents on one computer whose local dates differ (a TZ set for one process) can each remove the
other's earlier-dated mark, so at most one extra showing per agent per day. Cheap to change (the date string is the
only window).

## Tests

- engine/howhint.test.js style: onceToday true then false for one agent on one day; true again on the next day
  (injected clock); true for a second agent; fails open with no agent and in a test process without
  KOSMOS_HOWHINT_ROOT; old dated mark removed.
- CLI: install/kosmos with a KOSMOS_HOWHINT_ROOT shows the line on the first built and not the second; the
  existing server.builtwaiting-8934.test.js assertions keep passing (they run without a kept record, so fail open).
