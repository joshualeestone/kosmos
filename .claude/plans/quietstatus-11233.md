# kosmos#11233 slice 3: `kosmos reply --status` says when quiet hours hold

Slice 1 (PR #11239, merged) added when the person usually writes to `kosmos reply --status`. Slice 2 (PR #11243)
added quiet hours: the person's setting, the held phone buzz, and the sentence `kosmos reply` prints when its own push
is the one held. Slice 2's plan left one piece for after slice 1: `--status` saying the hours while they hold, since
both slices touch that route.

## Decisions

- **The line:** while quiet hours hold, `--status` ends with "It is your person's quiet hours until 7am their time: a
  reply sent now reaches their conversation at once, but does not buzz their phone while quiet hours last. Only answers
  wait: a notice that you need them is not held for quiet hours. When quiet hours end, one notification can go, for the newest answer they
  have not answered, or seen on a Mac." The last sentence is shared with slice 2's send-time sentence (`AT_THE_END`),
  so an agent is never told its own reply will buzz at the end (review round 1: "until then" read that way), and it
  says "can go" because a restart during quiet hours, or notices switched off meanwhile, drops it (review round 2).
  The middle sentence keeps an agent from reading the line as "the phone is silent": only replies are held. It does not
  promise that notice buzzes (review round 3): its own switch and cooldown still apply. It
  names the end `endsAt` gives on the person's clock (with minutes when the end is not on the hour), computed once for
  the text and the JSON, on the hold's own clock (`phonenotify.now()`).
  Outside the hours, or with them off, nothing is added, so the status reads exactly as before.
- **JSON:** `quiet` is `{ until: <ISO> }` while they hold, else `null`.
- **A failure** to read the settings costs this line only (tested: the route's test makes the read throw) and reads as no quiet hours, which is what the agent knew
  before this slice. The rest of the status is unaffected.
- **Rejected:** saying whether THIS agent's push is the one held. That is already said once, at send time, by slice 2's
  sentence; at status time the newest held answer can belong to another agent, and the line above is true for every
  agent either way.
- **Not changed:** the agent instructions (the same reason slice 1 gives: they are at the #8735 size ceiling and already
  send an agent to `--status` before a re-ask).

## Also in this branch

Task 78 (Renet's note on #11238): `engine/activehours-11233.test.js`'s unreadable-room-log test passes when run alone.
It now makes the data folder and seeds one room row and one direct message for kim only when they are missing, so the
whole file writes nothing new.

## Files

- engine/quiethours.js: `wordAt` / `endWord` (the end on the person's clock, shared by both sentences) and `quietStatus`.
- server.js: the --status route appends the line and adds `quiet` to the JSON.
- Tests: engine/quiethours-11233.test.js (the sentence, outside and off controls); server.activehours-11233.test.js
  (the route, text and JSON, with outside and off controls).

## Weakest premise

The line says the phone is not buzzed "until then". If phone notices for replies are off, the phone is not buzzed at
all, and the line is still true but says less than it could. Kept, because the agent cannot change that setting and
the line is about timing a re-ask.
