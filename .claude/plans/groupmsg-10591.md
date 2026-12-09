# groupmsg-10591 (kosmos#10591): one direct message to a named set of agents

## Finished looks like
An agent runs `kosmos msg leo,raph,april "the 3pm release is held"` (Mac and Windows CLI). The board delivers one
copy to each, all under ONE id (`m<N>`, the group's), and prints one line per recipient (placed, queued, held,
not delivered). `kosmos msg --status m<N>` answers for the group: one line per recipient (read, answered, not yet,
...). `kosmos msg --corrects m<N> "the release is at 4pm"` (no names) reaches the same set, each envelope saying
it corrects m<N>, and is not counted against any pair's hourly limit. Tests pin each, with controls.

## Call made
- The names are one comma-separated argument where the agent name goes. Agent names cannot contain a comma
  (`^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`), so a single name reads exactly as today, and an old board refuses
  `leo,raph` as no agent of that name: it fails closed, never half-delivers.
- The group is recorded as one `kind:'group'` row {id, from, to:[names], text, at, corrects?} and one ordinary
  `kind:'message'` row per recipient carrying `group:<id>`, so every existing reader (pane delivery, held queue,
  per-message status, the thread view) keeps working on the per-recipient rows unchanged.
- "Counted once": the limit is per PAIR (engine/messages.js pairCount), so a group send already costs each pair
  one, the same as one copy each today. Loosening the loop valve for groups is rejected (a coordinator in a loop
  is the case it exists for). What the reports actually spend the limit on is corrections sent again, so a
  correction (`--corrects`) is not counted against any pair.
- Size limit: at most 20 names per send (a group bigger than that is a room's job).

## Rejected
- `@all` or named groups stored on the board: a stored group is a second membership model next to rooms, which
  already have one. The sender names the set each time; a correction reuses the recorded set.
- Exempting groups from the hourly limit: see above.
- Editing the delivered text in place: it is already typed into each pane; a correction is a new line that cites it.

## Weakest premise
That the reports' "per-recipient cap spent on copies" is corrections and repeats, not the first sends. If a
coordinator truly sends 20+ distinct notices an hour to one agent, this does not help them, and the answer is a
room or a higher limit (Settings), not this card.

## Slices
1. Board: engine group send + group row + route accepts a list; Mac CLI comma list; tests.
2. `--status` for a group id; `--corrects`.
3. Windows CLI (tools/windows/kosmos-cli.js) to match; help text and agent instructions (engine/defaults.js).
