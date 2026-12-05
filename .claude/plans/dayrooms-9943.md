# dayrooms-9943 (kosmos#9943): `kosmos feedback day` shows room posts and messages with other agents

**Finished looks like:** the day summary an agent reads before its feedback report shows how much it posted in rooms and messaged other agents that day, so a day spent in rooms does not read as nearly empty. No message text in it.

**Measured before:** `engine/feedbackday.js digest` lists the direct conversation with the person, tasks changed, and day notes. `hadDay` (#9033) already reads the message log for room posts and agent messages, to decide whether to ask for a report at all, but `digest` never showed them.

## Change
- `roomActivity(log, names, date, dateKey)`: from `messages.record()`, this agent's `post` rows by project, and its `message` rows sent and received, on that day. Counts only, one per kind and id. Received means another agent wrote it to this agent; a message between two other agents is not counted. A message kept on a usage limit is one `message` row (state held) followed later by a separate `held-delivered` or `held-dropped` row (engine/messages.js); it counts as sent on the day it was written, unless a `held-dropped` row says it never arrived; its recipient receives it on the day of a `held-delivered` row whose state is placed or unconfirmed (typed into its pane, the same test messages.js uses for reached), not before. hadDay follows: a message kept for an agent and not typed yet is not its day. A post the person deleted is not counted: `record()` leaves it out of `rows` (kosmos#7614), as it does for `hadDay`.
- `digest` gains a section after the tasks: `Rooms and other agents today (counts only; read a room with kosmos room <project>):`, then `Room posts: N (project n, ...)` and `Messages with other agents: S sent, R received`. Empty: one line saying none. Unreadable: says Kosmos could not read them, never "none".
- The "Nothing here today, read the day before" pointer now also needs no room or message activity (a room-only day is a day), and an unreadable log suppresses it, as the other readers do.
- `hadDay` now counts through `roomActivity`, so the daily ask and the digest never disagree about a day (a dropped kept message alone is neither). The person's own posts (`operator: true`) never count.
- `readLog` is injectable, like the other readers; the four existing digest callers in tests (three feedbackday files and server.dm-elsewhere-8141) inject an empty log so none reads a store.

## Rejected
- Showing message text or first lines (as the person conversation does). The card says described, not quoted, and the report rules forbid copying names and words.
- Naming the other agents. The report must not carry names; counts are enough to remind the writer.
- Listing each post with its time. A busy room day is dozens of lines; the count per room plus `kosmos room <project>` is enough.

## Weakest premise
That project ids in the digest are acceptable, since the report must not contain project names. The digest already prints project ids for tasks, with the same warning line at its top; this follows it.

## Known cost (accepted, as for the thread)
Rows are matched on the names `recordWho` gives. A paneless token agent's posts are written under its session name, which may not be among them, so its room count can read as none. The thread has the same documented cost (#8141 review); fixing it needs a name map recordWho does not have.

## Tests
`engine/feedbackday-rooms-9943.test.js` (11 tests): counts by room, today only, this agent only; no text or other agent's name in the output (with a control that the rows were read); a kept message counts as sent unless dropped (controls: another message's drop does not hide it; two ids count twice); other spellings of the agent count; messages-only day; unreadable log three ways, never an empty day; a room-only day is not empty (control: an empty day still points back); an asked-for earlier day; the person's posts never count; hadDay agrees with the digest on a dropped message. Mutants, each restored from a copy: counting other agents' posts fails 3; dropping the operator skip fails 1; dropping the held-dropped lookup fails 2; dating a kept message by its writing day fails 1. Dropping the names filter fails none: no caller passes a non-string name, so it is hygiene only.

`engine/feedbackday-rooms-record-9943.test.js` (1 test): the digest with no injected reader, on a log in a sandboxed data folder, so record() itself decides which rows arrive: a malformed post and a deleted one are not counted.

Who writes `message` rows: only send() (engine/messages.js, three appendLog sites), with `from` the sender. So "received" is a message some sender addressed to this agent; Kosmos's own notices are `note` rows and never count. A kept message counts on the day it was written whether or not it was typed yet; only a `held-dropped` row removes it. hadDay now follows the same rule, so a day whose only activity is dropped kept messages is no longer asked for a report: the digest would show it as empty, and asking for a report about it is the empty ask #9033 exists to avoid. Anything unreadable still fails open.

`tools/windows-tests.js` now also lists both new test files, so the Windows run covers the counting and the real reader.

## Cost
`kosmos feedback day` now reads the message log in its own short-lived process, with no warm cache. Measured on this Mac's real log (8 MB, 9,956 rows after filtering): 53 ms for `messages.record()`.

## Validation
Focused (Splinter 11-30): the four feedbackday and feedbacknudge test files (48 tests), and the repo-wide meta tests (288 files that list and read files, plus audits and guards): 0 failures. CI runs the suite.
