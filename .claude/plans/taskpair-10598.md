# taskpair-10598: a per-pair, per-task cap on task notes (kosmos#10598, item 1 only)

## Why
A user's team (0.8.42/0.8.43, Mac) had two blocked agents on one task wake each other with task notes for about ten
hours, about 155 notes an hour each. Task notes are limited only per agent (#9936, 500 an hour). Measured on a
throwaway board from the served 0.8.54: 20 of 20 alternating notes woke the other, nothing refused or held.

## Scope (Splinter 10:24 and 10:25)
Item 1 only: a per-pair, per-task cap like the direct-message pair cap. Items 2 to 4 (loop detection, card flag,
status-only notes) are dropped. Josh has told the user it is coming.

## Decisions
- The number and the on/off switch are the direct messages' (engine/limits.js caps(): pairPerWindow, on, windowMs),
  so the person has one setting for both. Default 20 an hour.
- Counted from the task's own transcript (taskchat rows kind 'said', by the agent), so it survives a board restart.
  A pair's count is its TURNS on the task in the window (see round 5; it replaced a count of notes). The note being sent is recorded before the check,
  so the cap number is the number typed.
- Past the cap the note is still recorded (the person reads it on the task) and not typed into that recipient; the
  sender's `delivered` entry says why (state could_not). Rejected: refusing the note (loses the person's record);
  one cap per task across all pairs (a busy pair would silence a third assignee).
- Never counted or held: the person's notes (viaScreen), a sender nobody could identify, the limit switched off.
- An unreadable transcript counts 0 (the cap stays open, never shut on a guess).

## Weakest premise
That 20 an hour suits task notes as it does direct messages; a task with real back-and-forth may want more.
The person can raise it with the same setting.

## Tests
server.task-pair-cap-10598.test.js: pair held past the cap both ways; third assignee, the person and another task not
held; limit off not held; pairSaidCount counts only the pair's agent notes in the window. Control: against main's
server.js all three fail ("the note past the limit still woke bob"; measured again after round 3, 0 pass 3 fail). Mutant: with the held branch's `continue` removed, the test fails ("the held note was also delivered to bob").

## Calls made during review (round 1)
- Held notes keep counting. A pair that keeps writing stays held, and reopens an hour after its notes stop. The
  direct messages differ (a refused message is never recorded, so it is not counted); here the note is recorded for
  the person, and a loop that keeps going should stay stopped. That is the case the report describes.
- Not built: a record of the hold that the screens show (one row per pair per window, as the direct messages' valve
  row). That is the card's item 3 (a visible flag), dropped by Splinter 10:24. It would also need a new activity kind
  on the board and on the iPhone (the phone's parity test compares every kind), so it would take a UI-line turn.
  The held notes themselves are on the task. Reopen as its own card if the person needs to see the hold.
- Names are matched by store key (store.safeKey), as the route matches agents, so a paneless agent's notes count.
- The transcript is read once per note, before any delivery is awaited.

## Calls made during review (round 2)
- SUPERSEDED by round 5. (Was: a pair's count is every note either of the two wrote) on the task in the window, whoever else it reached, because
  every note on a task wakes every other assignee. So one agent writing more than the limit into a silent partner
  is held too, as one-way traffic is under the direct messages' pair limit. Weakest premise, with the one above:
  a single busy reporter with a quiet co-assignee is held after 20 notes in an hour; it can still say it in the room
  or raise the limit. The sender's reason says "between you", not that both wrote.
- The reason starts with the recipient's name, so the CLI summary prints it once ("Not told: bob is held on this
  task: ...").
- Left as is: "in the last hour" is written out, as the direct messages' valve writes it for the same window.

## Calls made during review (round 3)
- Not tested, deliberately: a recipient added with --to (it is in the same recipient list and takes the same branch),
  and a paneless sender whose stored name differs from its key (the count folds every name by store.safeKey, the
  key agents are filed under; two different agents cannot share one).

## Calls made during review (round 4)
- Scope, stated: the cap covers agents Kosmos can name (an agent token, or a pane it knows). A caller that claims the
  screen is taken as the person, and one nobody could name is no pair, so neither is counted or held; the same
  posture as the per-agent limit (#9936). The reported incident was two named agents, which this covers.
- Already decided in round 2, not reopened: a pair mostly writing to a third agent can be held after 20 notes.

## Calls made during review (round 5)
- The count is now TURNS, not notes: the pair's notes in order, a run by one of the two counting once. Round 5 showed
  that counting every note held a quiet third assignee in the reported case, both ways (cleo could not wake the
  looping pair, nor they her), the outcome this plan rejected at the start. With turns: two agents answering each other
  count every note (the boundary is unchanged, the 21st note of a ping-pong is held); one agent writing alone, or a
  third agent's one note into the stream, counts a turn or two. A one-way reporter is no longer held (the per-agent
  limit covers it), which also removes round 2's weakest premise.
- Tested: the loop run well past the limit, then cleo writes and is answered, both delivered, and the loop stays held;
  amy writing 23 notes alone is never held. Mutant: counting every note again fails ("cleo could not wake the looping
  pair").
- Deferred, as item 3: a held note is never typed later, and the recipient is not told one was held. The sender is.
