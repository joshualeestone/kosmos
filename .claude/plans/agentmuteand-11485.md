# agentmuteand-11485: mute one agent's notifications from Android (kosmos#11485 slice 2b)

The server and desktop half (PR #11492) is on main; this branch adds only Android. The iPhone half is PR #11496.

## Finished looks like

On Android, a person can mute and unmute one agent's notifications from that agent's chat, see which agents are
muted in the Agents list, and hear it with TalkBack. A save that fails says why and goes back. The unit tests
pin the parse, the request, the words, the hold against a late poll, and the note that clears itself.

## What it does

- `Agents.Agent.muted` from the row's `notify == "muted"` (the server sends the field only for a muted agent since
  #11492; no field reads as not muted).
- `PUT /api/agent-notify {name, notify: "muted"|"all"}` through the poller's own network and the Mac's cookie.
  A 200 with `ok` and a `muted` list decides the level; anything else counts as not saved.
- An 8 second hold (the desktop's AGENT_MUTE_HOLD_MS, the iPhone's muteHoldSeconds) so a poll already in the air
  does not flip the bell back. Holds are dropped by age on every list read and by the save's own timer.
- Failure words copied from the iPhone (BoardLogic.muteFailure), so the two phones say the same thing.
- A failure note for that agent, shown under the chat's top bar and above the Agents list; tapping clears it, and
  it clears itself once a list shows the level the person asked for (a save that timed out on the phone but landed).

## Placement (decided, reversible)

- **Chat top bar: a bell button before the magnifier.** Android's chat header has no "..." menu (the iPhone's
  place, kosmos#10800), and the desktop's control is a bell in the same header, so a bell there is the nearest
  match. Rejected: a new overflow menu holding one item (an extra tap and a new pattern for one control).
- **Agents list: a small bell-slash after a muted agent's name**, as on the desktop and iPhone; TalkBack hears
  "notifications muted" in the row's label.
- Drawn with Canvas, as the magnifier is: no icon set is bundled.

## Known limits (decided)

- A failure note stays until it is tapped or a later read shows the level the person asked for, even after its cause
  is gone (signed in again, the Mac updated), so it can name a cause that no longer holds. Decided: it records a save
  that did not happen, which is still true, and one tap puts it away; ageing it out could hide a failed save the person
  has not yet seen. A follow-up could clear a signed-out note at the next good list read.

- One set of words the iPhone does not have: a 401, or no session to send, says "This computer has signed you out.
  Sign in again, then try." instead of "try again in a moment", which could not help.

- The bell is 44dp, the same as the magnifier beside it; moving both to 48dp is a change to the top bar, not this card.
- A chat whose agent has left the list shows no bell (nothing to save against); a failure note for it stays in the
  Agents list.
- A save whose caller is cancelled (the activity going away) ends with its outcome unknown: its hold ages out and the
  next read decides.
- The bell's look and its TalkBack words are checked by screenshot and on a device, not by a Compose test.
- A failure note is read by TalkBack through a live region on a container that is always drawn (the note is added
  inside it), the form TalkBack announces dependably; that it is spoken is checked on a device, not by a test.
- A failed save holds the level from before the press for 8 seconds, even if a read in that time shows a level set on
  another device; the next read after the hold decides.
- The failure note shows only on the list itself: while the list cannot be reached it is out of view, and it comes back
  with the list, or has cleared if the list now shows the level asked for.

## Not in this slice

- Phone notifications: Android shows only pushed notices, and the server drops a muted agent's pushes (#11492).

## Weakest premise

That the agents list's reads are the only source of the level. A muted level set on the desktop shows on the phone
at the next read (up to 5 s), which matches the iPhone.

## Verify

- `AgentsMuteTest` (new) for the parse, request, words, hold, failure and self-clearing note, and the poller's save,
  failure and cancelled-save paths; `AgentsLogicTest` and `AgentsPollerTest` still pass unchanged.
- android.yml on the PR builds and runs the unit tests; the bell's look goes to Splinter for Josh as a screenshot
  from a hosted run or the debug fixture, before any merge.
