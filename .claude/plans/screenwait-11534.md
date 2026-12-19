# screenwait-11534: a question waiting in an agent's own window shows how long it has waited (kosmos#11534, slice 1)

## Finished looks like (this slice)
A Claude agent stopped on a permission or confirmation question it never reported carries `waitingSince` on its card, so the Tasks page's Needs your decision row says "Waiting for your answer for 1 day" instead of no age.

## Measured before building
- The question already reaches the person's screens: a screen-read needs_you card is in Tasks' Needs your decision (askingWithoutTask) with an Answer button, and the phone is pushed for a permission prompt (status.js near the SELF_EXPIRING_DECLINE reader).
- What was missing is the age: waitingSinceFrom dates only an agent's own report (askedAt), so a question read off the screen carries null and shows no age. Both installs in the card waited a day or two with no age shown.

## Change
- status.js `screenWaitStartFrom(text, now)`: a permission or question prompt is a tool call the main thread made with no result yet. When the transcript's newest main-thread turn has such a call pending, the wait began at the newest main-thread entry (that call, or the result of an earlier call in the same turn); otherwise null. Sub-agent (isSidechain) entries are skipped.
- `screenWaitStart(name, session, now)`: that, over the last 256 KB of the agent's own transcript (transcriptFor), re-read only when the file changes; the map of reads keeps at most 200 files.
- The pane card uses it only when the report gives no start, the card is needs_you, the screen says needs_you this tick, the pane is Claude's (not Codex, Gemini, Grok, Agy or Muse), and the screen is not a dialog with a reason.
- Review 1 (BLOCKER): the trust and consent dialogs are excluded. A session shows them before it writes anything, so its transcript is the previous session's.
- Review 2: a menu the person opened (a model picker) and a question asked in prose read in the same words as a question menu. Requiring a pending call keeps both out (no age, rather than a false one), and dating from the newest entry gives a second prompt in one turn its own wait, not the first one's.

## Why the transcript and not "first seen by the board"
The board's rule (tasks.js waitingSinceOf) is that an age is never shorter than the real wait. A first-seen time resets on every board restart and starts late when the board was down. The last assistant entry is written at or before the question appears, so the age is never short.

## Not in this slice
- Answering a permission question from the phone or another screen. Kosmos deliberately never types into that window (the card says so); letting a remote tap answer it crosses that boundary, which is Josh's ruling, not mine. Parked on the card.
- An age on the agent's own card or tile (the Tasks row already shows it; the Agents page can follow).

## Weakest premise
That nothing is written to the main thread while a prompt waits. If something were, the age would be shorter than the real wait. A question asked in prose gets no age in this slice. A sub-agent's own question, with its entries in a separate file, is dated from the main file's Task call: longer than the real wait, never shorter. transcriptFor can also fall back to the newest transcript in the agent's folder (byWorkdir, which checks the folder), which on a folder shared by two agents could be the other's.

## Rejected
- Paneless agents: they have no screen to read a question from, and their questions come from reports, which are already dated.
