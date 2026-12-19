# screenwait-11534: a question waiting in an agent's own window shows how long it has waited (kosmos#11534, slice 1)

## Finished looks like (this slice)
A Claude agent stopped on a permission or confirmation question it never reported carries `waitingSince` on its card, so the Tasks page's Needs your decision row says "Waiting for your answer for 1 day" instead of no age.

## Measured before building
- The question already reaches the person's screens: a screen-read needs_you card is in Tasks' Needs your decision (askingWithoutTask) with an Answer button, and the phone is pushed for a permission prompt (status.js near the SELF_EXPIRING_DECLINE reader).
- What was missing is the age: waitingSinceFrom dates only an agent's own report (askedAt), so a question read off the screen carries null and shows no age. Both installs in the card waited a day or two with no age shown.

## Change
- status.js `screenWaitStartFrom(text, now)`: the timestamp of the transcript's last assistant entry that is not a sub-agent's (isSidechain). On the screens a turn ends on (a permission prompt, a question menu, a question at the bottom of the screen) the question follows that entry, and the main thread writes no assistant entry while it waits.
- `screenWaitStart(name, session, now)`: that, over the last 256 KB of the agent's own transcript (transcriptFor), re-read only when the file changes.
- The pane card uses it only when the report gives no start, the card is needs_you, the screen says needs_you this tick, the pane is Claude's (not Codex, Gemini, Grok, Agy or Muse), and the screen is one of those turn-ending screens (because is APPROVAL_WAITING or ASKING_GENERIC, with no reason).
- Review 1 (BLOCKER): the trust and consent dialogs are excluded. A session shows them when it starts, before it writes anything, so its transcript (a stale registry id, or the newest file in the folder) is the previous session's, and the age would run from that session's last reply.

## Why the transcript and not "first seen by the board"
The board's rule (tasks.js waitingSinceOf) is that an age is never shorter than the real wait. A first-seen time resets on every board restart and starts late when the board was down. The last assistant entry is written at or before the question appears, so the age is never short.

## Not in this slice
- Answering a permission question from the phone or another screen. Kosmos deliberately never types into that window (the card says so); letting a remote tap answer it crosses that boundary, which is Josh's ruling, not mine. Parked on the card.
- An age on the agent's own card or tile (the Tasks row already shows it; the Agents page can follow).

## Weakest premise
That the main thread writes no assistant entry while the question waits. If something did, the age would be shorter than the real wait. A sub-agent's own question, with its entries in a separate file, is dated from the main file's Task call: longer than the real wait, never shorter. transcriptFor can also fall back to the newest transcript in the agent's folder (byWorkdir, which checks the folder), which on a folder shared by two agents could be the other's.

## Rejected
- Paneless agents: they have no screen to read a question from, and their questions come from reports, which are already dated.
