# ridenotice-11717: an instructions-changed notice rides on the next line

Card: joshualeestone/kosmos#11717 (feedback 12-22, recurring since 10-30). Owner: Renet Tilley.

## The problem

When Kosmos rewrites a section of a running agent's instructions file, it owes the agent a "read that section again"
notice (engine/instructionreread.js). The re-read pass types that notice into the agent once it is idle, so every
notice is a turn of its own, even when the change gives the agent nothing to do. The agent reads it, finds no task, and
goes idle again.

## The call (written on the card)

Option 1 from the card, with option 3 as the fallback:

- The notice rides at the front of the next line Kosmos types into the agent (a room post, a direct message, a task
  nudge), the way the failover's moved-part note already does (chat.setMovedTell, #5400).
- If no line has carried it 6 hours after the first change it owes (`RIDE_WAIT_MS`, counted from the debt's `at`), the
  pass types it by itself as today. Worst case: one notice of its own per agent per 6 hours, naming every section owed.

Rejected: option 2 (wake only when the change gives work): no section's change is work, and the notice already says it
is not a task; a per-section list of what counts would drift. Option 3 alone still spends a turn per batch.

## Steps

1. instructionreread.js: split passOnce's per-agent block into `gateDebt` (restarted, stood down, unchanged, section
   off), `composeNotice` (changes file and words), `noticeKept` and `noticeLanded`, with no change in behaviour (the 151
   existing tests pass unchanged). passOnce takes `rideMs` and reports a younger debt as `riding`.
2. `rideNote(o, session)` / `rideTold(o, ride, verdict)`: the same pieces for a ride. A `sending` map (a mark per agent, stale after 15 minutes) keeps the pass
   and a ride from telling one agent at once, and keeps the pass's own line from carrying a second copy. A ride records
   no turn of Kosmos's own (recordSent): the turn is the carrying line's.
3. chat.js: `setRereadTell` beside `setMovedTell`; the gates the two notes share become `lineMayCarryNote` (no slash or
   shell command, no menu key, not on a restart's last line, not while capped or asking). A note that would push the
   line over the limit, or a throw, hands the ride back.
4. server.js: `instructionRereadReaders()` is shared by the pass and the ride, so a ride passes the same checks on the
   debt; only the pass is gated on idle and on allowed (live execution, the brake), since a ride wakes nobody. The pass
   gets `rideMs: RIDE_WAIT_MS`.
5. Tests: engine/instructionreread-ride-11717.test.js (pass, ride, chat end to end with scripted tmux); the pass's
   source pin (server.communityturn-4947.test.js) reads the shared readers too.
6. Review 1: the pass re-reads each debt before acting (a ride may have ended or replaced it during an await), and an
   ended debt is matched by `n` and `at`, since one owed afresh restarts at n 1. A ride ends its debt only on PLACED, as
   the moved-part note does.
7. Review 3: an UNCONFIRMED ride keeps the changes file it named (the line likely reached the agent) and drops the
   marks; the pass leaves alone a debt whose notice is riding now; the ride's board readers cache the project records
   for 5 seconds, as the moved-part hook does, since a room post can reach every owed agent at once.

## Weakest premise

An idle agent woken by something other than a Kosmos line (another agent's message from outside Kosmos, a scheduled
tick, its own timer) can act on old instructions for up to 6 hours. Today it is not told while it works either, only
once idle, so this is a longer wait, not a new kind of one. One constant to shorten if a stale section is ever measured
doing harm.

A second, smaller one: a ride ends its debt only on PLACED, so an agent whose lines keep reading UNCONFIRMED is told
again on each line until one reads PLACED (a repeat, never a loss). Each repeat rides a line that was a turn anyway, so
it costs words, not turns. And a line that never settles at all holds the agent's mark for at most 15 minutes
(SENDING_STALE_MS), after which a ride or the pass tells it again. That bound holds for the pass's own line too: a line
of the pass's still waiting in its pane after 15 minutes can be followed by a ride carrying the same notice (a repeat).
A notice composed while a section is held names no changes file and removes the one there, as the pass on main
already does after its own unconfirmed line; the new line names the sections in words, so nothing is lost but the list.

## Done when (from the card)

Measured on a board running the fix: notices typed by themselves (instruction-reread-sent.json) before and after. Before,
on this computer's board: 14 in 24 hours across 11 agents.
