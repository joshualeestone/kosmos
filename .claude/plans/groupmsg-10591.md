# groupmsg-10591 (kosmos#10591): one direct message to a named set of agents

## Finished looks like
An agent runs `kosmos msg leo,raph,april "the 3pm release is held"` (Mac and Windows CLI). The board delivers one
copy to each, all under ONE id (`m<N>`, the group's), and prints one line per recipient (placed, queued, held,
not delivered). `kosmos msg --status m<N>` answers for the group: one line per recipient (read, answered, not yet,
...). `kosmos msg --corrects m<N> "the release is at 4pm"` (no names) reaches the same set, each envelope saying
it corrects m<N>, and is not counted against any pair's hourly limit. Tests pin each, with controls.

## This PR is slice 1 only
The board and Mac CLI group send. `--status` for a group, `--corrects`, the Windows CLI and the agent instructions are
slices 2 and 3; the card stays open (the PR says Addresses, not Fixes) until all three are served.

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

## Review iteration 1 calls
- Names are checked against the envelope's own charset (the sender's rule) before anything is written: a name
  holding `]` would otherwise close the bracket inside "also to" and forge a marker in every other copy.
- Names resolve as the router resolves one (case, then display name); the set is kept once per agent, and "also to"
  lists only names that reached an agent of ours, never a name that is no agent.
- Every check that would refuse all copies (sender name, words, marker, document size) runs before the group row.
- The group row stores the masked words (#3769), as each copy does.
- Copies start one per event-loop turn and are delivered at once (#4765's pattern), so a 6-agent group does not
  outlast the CLI's 15 s wait.
- A named agent still starting is waited for (#8658), as for one agent.
- The CLI keeps no group in the outbox (it delivers to one agent each) and its "maybe" line for a group points at
  sending the same command again, not at --status (which finds copies, not groups, until slice 2).
- Left as is: the CLI unescapes only \\" and \\n in the board's lines; the lines carry no other escapes today.

## Review iterations 2 and 3 calls
- The group row keeps every name as typed, a name that is no agent included: it records what was asked. Slice 2's
  --corrects re-resolves each name when it sends (a name that was no agent then is refused again, in its own line).
- Naming yourself adds nobody and does not count toward the two agents.
- The same send id only reuses a group with the same words and names; each copy's send id includes the group's id, so a
  new group never folds into an older group's copy to the same agent.
- A set naming no agent of ours is refused before the row is written. A set whose every pair is at its hourly limit
  still writes the row (each copy is refused in its own line); the limit is per pair and is checked per copy.
- A whole set refused is logged once as a refused event (the every-refusal-is-an-event rule).
- The route waits for starting agents (all at once) only for a set the engine would not refuse at once.
- The CLI keeps the send id when some copies did not go, so the same command again reuses the group and each agent that
  has it is not sent a second copy. After a maybe it says not to send the same command again, and that an agent marked
  not delivered can be sent it on its own.
- Left as is: two spellings of a name that is no agent are two lines in the report (harmless; no copy goes to either).

## Review iterations 4 and 5 calls
- The CLI decodes an escaped backslash before line breaks, so a backslash before n never splits a line.
- Same sender and send id in flight: the second gets the first's answer (GROUPS_IN_FLIGHT). Today the repeat lookup and
  the row's write are one synchronous step, so the map only matters if an await ever lands between them; the test is
  red with such a gap and no map (measured).
- A group copy folds only into the same group's copy: the group id is in the repeat check and the in-flight key, so a
  new group with the same words names every agent it reached in its own record.
- A repeat matches on the names as typed (row.asked), so a name that resolves only on the retry is the same group.
- Each copy starts inside a promise, so a synchronous throw in one copy is that copy's line, never the group's.
- A resolved sessionName outside the envelope charset is never written into "also to".
- Left as is: "also to" lists a resolved agent whose own copy was then held or refused (it names who it was sent to;
  the sender's report says what happened). The setup-guide mask logs once for the group and once per copy.
- The route's group branch is tested in server.groupmsg-10591.test.js (added in iteration 11): the raw answer read
  with the CLI's own patterns, the --in-reply-to refusal and its event, and the starting-agent wait with a control.

## Review iterations 6 and 7 calls
- The in-flight key is the same send (sender, send id, words, names as typed); other words under one send id do not wait.
- The CLI's "may be older" hint only follows the board's no-such-agent refusal.
- A group is reused for 30 minutes (board GROUP_REUSE_MS; the CLI keeps a group's send id as long): the same short words
  to the same agents later are a new message, delivered again.
- A broken copy's line is a fixed sentence; the error goes to the board's log.
- Only a resolved session name must keep to the envelope charset (it is the only name written into "also to"). A typed
  name that is no agent, whatever its characters, gets its own "not delivered" line and never reaches an envelope.

## Review iterations 8 and 9 calls
- The route waits for starting agents for any name (a display name with an apostrophe included), gated only on size.
- The CLI reads a group answer before its generic "error" refusal (a group answer repeats each name, and "error" is a
  possible agent name); tested with a control.
- A group with no send id is never asked again after a timeout (the board could not tell the second ask from a new
  group); it is a maybe, with no id to check. Not tested (it needs a board that hangs past the 15-second limit).
- A reused group's "also to" names the agents its own names reach now.
- The route's --in-reply-to refusal is logged as a refused event, as the engine logs a refused group.
- The engine counts names after removing repeats and yourself; the route's size gate counts the raw list (it only
  decides whether to wait for starting agents).

## Review iterations 10 and 11 calls
- The group row is on no agent's page (messages.list): each agent's page shows its own copy.
- A list over twice GROUP_MAX is refused before any name is looked up; a refused set's logged names are capped.
- The reply flag is part of the same send (in-flight key, reuse match, and the row records replyExpected:false).
- The CLI keeps a group's send id for 25 minutes, under the board's 30, so it never carries an id the board stopped
  reusing. The reuse lookup scans newest first.
- Left as is: the CLI decodes only \\, \" and \n in report lines (a typed name with another JSON
  escape prints garbled in the sender's own terminal, nowhere else). Envelope docs (also to) are slice 3.

## Review iteration 12 calls
- GROUPS_IN_FLIGHT entries hold for SEND_DEDUP_WINDOW_MS at most, as inFlightTwin does (not tested: it needs a copy
  that never settles).
- A group answer whose report the CLI cannot read prints a line saying so (tested, with a control).
- The doc comment says which checks refuse the whole set; a copy refused on its own (its pair's limit) is its own line
  and the row records the group either way.

## Review iteration 13 calls
- The repeat search walks newest first and stops at the first row older than the reuse window.
- A held copy that comes back as a repeat says it was already kept, not that it arrived.
- The route's refused event names the set through the engine's groupNamesForLog (one shape for both).
- A stray comma around one name (leo,) is a message to that one agent, on an older board and a newer one alike.
- The in-flight key drops empty names, as the reuse match does.
- Left as is: after a maybe the CLI says not to send the same command again (more cautious than a timeout's "safe",
  because a copy that was not confirmed may be sitting typed in an input box; the cost is a resend the sender skips).
