# kosmos#9656: a held message says so at once, why and until when; a task reply says whether the answered one is told

## State on main (8a9f76c7b9, read 12-01 17:50)
- #8021 is NOT this: it is the log line for a box that stays full (autohandoff-sweep promptLogLine), not a line to the
  sender. So item 1 is still to build, but much of it exists:
- `kosmos msg` to an agent whose input box holds unsent text ALREADY answers at once: engine/messages.js heldReceipt
  (~2068) builds `held: <name>'s input box holds text not yet sent; Kosmos types it once the box is clear, or, after 2
  hours with the box still full, drops it and tells you` (heldFor 'input'), and install/kosmos ~3228 prints "Held for
  $to: ...; do not re-send." The drop after 2 hours is HELD_TELL_MAX_MS (messages.js ~1516) and its notice exists.
- So what the feedback lacked, measured against the card: (a) a CLOCK time ("kept until 19:47") rather than "after 2
  hours"; (b) since when the box has held text (the chat verdict carries `at`; check whether the box's first-seen time
  is known anywhere, else say "since at least <send time>"); (c) a second line to the sender if still held after 10
  minutes (nothing does this today: find how the drop notice reaches the sender and reuse that path); (d) the other
  senders: a room post (roomhold.noteInput, messages.js ~3665) and a task message: check what each prints at once.
- Item 2 (task reply notifies the one it answers): not read yet. Start at the task-message route and `kosmos task
  msg --in-reply-to` (or whatever the reply flag is) in install/kosmos and the Windows CLI.

## Next
Read (c) and (d) and item 2's route, then decide; write the call, rejected options and weakest premise on the card.
Windows CLI (tools/windows/kosmos-cli.js) prints the same receipts: change both, per the verbs-parity tests.

## Decided (12-01 17:55, card comment 7329789774)
- Item 2: done by #9515 (#9528, #9578, both in the 0.8.41 pin). Not built.
- The 10-minute line exists for `kosmos msg` (#7936 tellHeldStill). Not built again.
- BUILD 1: heldReceipt input case: clock times (found full at, drops at, second line at), roomClock in the stored zone.
  Mac CLI install/kosmos ~3228 and tools/windows/kosmos-cli.js print the engine's words or their own: change both.
- BUILD 2: tellHeldStill prints dropAt as HH:MM (today a raw ISO string).
- BUILD 3: `kosmos post` names a member whose input box held the post (engine: per-member heldFor in the answer;
  messages.js ~3662 already keeps heldUntil[name]). Mac + Windows CLI.
- Rejected: 10-minute lines for room posts and task lines; implicit notice on task replies.

## As built (after 8 review rounds, 12-01 18:15)
- BUILD 1 ships TWO clock times, not three: "found full at HH:MM" and "not before HH:MM" for the drop. The "told again at"
  time was built, then removed in round 7: the sweep skips the 10-minute line when the agent is also out of usage or
  signed out, and on the sender's stall streak, so the receipt cannot promise it. The line itself still comes when it can.
- No clocks at all (the old words) when the drop time has passed, when the found time is on an earlier day in the zone,
  or when the time cannot be read. " tomorrow" is added to a drop time on the next day there.
- BUILD 3's post field is `heldInput` (a list of names), not `heldFor` (msg answers use `heldFor` as a string). The
  line names them and says the post "is not typed there yet; it is in the room meanwhile": it does not promise the
  post is typed later, since a held post can be dropped after 2 hours (staleHeld).
- Deferred: "Everyone else on it has it waiting" reads oddly when every member it reached was held (not false; the held
  line follows). `heldInput` rides the unrecorded answer too, which no CLI prints there (it already names them).
