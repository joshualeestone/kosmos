# windowended-10200: the board says a window's time ran out, never "signed out" (kosmos#10200, board half)

**Finished means:** when the Kosmos+ tunnel answers a script call with 401 `{"signed_out":true,"window_ended":true}`
(a window that the computer switcher opened onto this computer ran out of time, and nobody signed the person out), every
signed-out surface on the board says so: its time ran out, nobody signed you out, your agents are fine, open it again
from Kosmos on this phone or computer or sign in. Without `window_ended` every surface reads exactly as before.

## Why
Josh 12-06 01:08: a window he had opened from his own computer ended at its 24th hour, and the board's banner said
"This phone or computer was signed out of your Kosmos", which he never did. The tunnel half (kosmos-relay branch
peerrenew-10200) renews a window while it is used and sends `window_ended` when one runs out; this half is the words.

## Design
- `relaySignedOut` sets `WINDOW_ENDED` from each signed-out 401 (the latest answer wins, so a later real sign-out is
  never called "nobody signed you out"). The projects read calls it after its generation check.
- `signedOutLead()` / `signedOutLong()` pick the sentence; every painter asks them: the org note, the agent page note
  (its kind tells `relay` from `relay-ended`), the sign-in box, the projects notes, the add-agents box, the member
  picker, the model line and the tile's model line. `staleReadMsg` retires either long sentence whatever the flag is.
- Readers are all gated on `BOARD_SIGNED_OUT`.

## Test
`web.window-ended-10200.test.js`: runs the sentences, the sign-in box and the model lines with the flag set and not;
pins by text the painters that need the DOM; every check has a mutant that turns it red.

## Weakest premise
That the tunnel sends `window_ended` only when nobody signed the person out. That is the relay half's promise (it
re-runs the cutoff, pairing and account checks on the ended window); this page believes it.
