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
  A pair's count is both agents' notes on that task in the window. The note being sent is recorded before the check,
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
server.js all three fail ("the note past the limit still woke bob").
