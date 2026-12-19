# screenwait-11534: a question waiting in an agent's own window shows how long it has waited (kosmos#11534, slice 1)

## Finished looks like (this slice)
A Claude agent stopped on a permission or confirmation question it never reported carries `waitingSince` on its card, so the Tasks page's Needs your decision row says "Waiting for your answer for 1 day" instead of no age.

## Measured before building
- The question already reaches the person's screens: a screen-read needs_you card is in Tasks' Needs your decision (askingWithoutTask) with an Answer button, and the phone is pushed for a permission prompt (status.js near the SELF_EXPIRING_DECLINE reader).
- What was missing is the age: waitingSinceFrom dates only an agent's own report (askedAt), so a question read off the screen carries null and shows no age. Both installs in the card waited a day or two with no age shown.

## Change
- status.js `screenWaitStartFrom(text, now)`: a permission or question prompt belongs to a tool call the main thread made and has no result for yet. The start is the time of the OLDEST such pending call in the current turn (never later than the prompt, even when calls run side by side). Null unless the newest main-thread entry is a tool call or result, and null when nothing is pending. Sub-agent (isSidechain) and meta (isMeta) entries are skipped.
- `screenWaitStart(name, session, now)`: that, over the last 256 KB of the agent's own transcript, re-read only when the file changes; the map of reads keeps at most 200 files. When the file is longer than that tail, the turn's start (a prompt from the person) must be inside it, or the answer is null: an older pending call could lie before the cut. When the registry names a session, only that session's file is read (transcriptForSession), so a new session with no file yet is never dated from the previous one's; with no registry, the folder (transcriptFor).
- The pane card uses it only when the report gives no start, the card is needs_you, the screen says needs_you this tick, the pane is Claude's (an allow-list: no runner tag or 'claude', and cardRunnerOf says claude), and the screen is worded as a question or an approval (APPROVAL_WAITING or ASKING_GENERIC). The trust and consent dialogs have their own wording, so they are out.
- Review history: 1, trust dialog dated from the previous session (BLOCKER); 2, a picker or prose question shared the wording, so a pending call is now required; 3, parallel calls made the newest-entry rule short (BLOCKER), so the oldest pending call is used, a finished reply ends the turn, and the session's own file is preferred; 4, a cut tail could hide an older pending call, so a tail with no turn start gives no age, and the new-session test now plants the old file where the folder fallback finds it; 5, no short path found; the runner check became an allow-list, the read uses the bytes actually read, and a session's file path is kept instead of searched every tick; 6, meta entries written mid-turn are skipped so they never read as the person's prompt. Deferred there: a Tasks-row integration test (waitingSinceOf reads only card.waitingSince and its rules are covered by status.waitingsince-5942), and capping or labelling a long age (the board's rule is never shorter; longer is accepted and named below); 7, the kept path is used only when the registry names one session, so several ids (an account move) are searched each tick; onestep.js openStep is named as the sibling reader.

## Why the transcript and not "first seen by the board"
The board's rule (tasks.js waitingSinceOf) is that an age is never shorter than the real wait. A first-seen time resets on every board restart and starts late when the board was down. The last assistant entry is written at or before the question appears, so the age is never short.

## Not in this slice
- Answering a permission question from the phone or another screen. Kosmos deliberately never types into that window (the card says so); letting a remote tap answer it crosses that boundary, which is Josh's ruling, not mine. Parked on the card.
- An age on the agent's own card or tile (the Tasks row already shows it; the Agents page can follow).

## Weakest premise
That nothing is written to the main thread while a prompt waits. If something were, the age would be shorter than the real wait. A question asked in prose gets no age in this slice. A second prompt in a serial turn, or a sub-agent's own question, is dated from an earlier call: longer than the real wait, never shorter. Two more cases read long: a long auto-approved call (a two-hour build, or a sub-agent whose own prompt is what the screen shows) dates a later prompt from that call, and a registry entry that still names an old session dates a restarted agent from that session's orphaned call. With no registry, the folder fallback can still pick the previous session's file before a new session writes; a pending call and a newest entry that is a call or result both have to hold for that to show an age. transcriptFor can also fall back to the newest transcript in the agent's folder (byWorkdir, which checks the folder), which on a folder shared by two agents could be the other's.

## Rejected
- Paneless agents: they have no screen to read a question from, and their questions come from reports, which are already dated.

## Known gaps (review 8, at the round cap; each fails toward no age, never a short one)
- A turn that wrote more than 256 KB after the person's prompt (large reads or logs) gives no age, the same as before this change. Walking back in chunks to a larger cap would cover it.
- A held screen reading gives no age for that tick, so the Tasks row's age can blink.
- With no registry, the folder is searched each tick for each waiting Claude agent, as the context ring already does.
- Untested: the kept path with several registry ids (the test sandbox has one config root) and a Tasks-row end-to-end assertion.
