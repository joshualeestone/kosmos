# reportback-10422 (kosmos#10422, slice 1 of 2: the session is told reporting is back)

**The call:** the Windows report hook (engine/kosmos-report-hook.js) marks a startup that told the session "Kosmos
reporting is OFF" (`<key>.reportoff` in its throttle folder, beside `.reportlost` and `.awaymissed`). The first later
prompt whose report the board takes deletes the mark and tells the session, as that prompt's additionalContext labelled
with REPORT_OFF_NOTICE: "Kosmos reporting is ON again for this session ...". Said once. A lost turn end due at the same
prompt goes in the same one object, after it (the hook prints one object). A startup, a clear or no source drops the
mark at the session event. A resume, a compaction and a session end keep it (review round 1: resume sends no report, so
nothing would mark it again). A cut-off startup answer is not marked:
it said "could not confirm", not OFF.

**Rejected:**
- Telling it at any event the board takes (a PostToolUse, a heartbeat): a prompt is where the other two marks are told,
  and one place keeps the "one object per run" rule simple. Costs: an agent that runs a long turn hears it at its next prompt.
- A board-side push into the session when it comes up: the board does not know the session was told OFF (nothing reached it).
- The Mac hook (install/kosmos-report-hook.sh) has the same gap. The card names Windows; the Mac change is a follow-up noted on the card.

**Slice 2 (not here):** show the fallback on the agent's card while it lasts. That needs the board to know a session has
not reported since it started, which is a status.js change of its own.

**The mark names its conversation** (review round 3): an agent with a token has one throttle key for all its
conversations, so the mark holds the session_id that was told OFF, and a prompt in another conversation drops it unsaid.
Second weakest premise: that a resume keeps Claude Code's session_id. If a resume ever gets a new one, a resumed
conversation is not told (silent, never a false sentence).

Considered and left (review round 4): a prompt always sends its report (UserPromptSubmit is never heartbeat-throttled),
so the only wait before the session is told is the board itself staying down. And the agent token is per launch, so one
token never runs two conversations at once: a startup or /clear under it replaces the earlier conversation.

**Weakest premise:** that a prompt the board took means reporting works for the rest of the session. A board that goes
down again later is told by the lost-turn-end path (#9422), not by this one.

## Built
- engine/kosmos-report-hook.js: reportOffFile, BACK_ON_SENTENCE (exported); the mark is written after the OFF notice,
  cleared with the away mark, and told in the UserPromptSubmit branch.
- engine/kosmos-report-hook.backon-10422.test.js: told once after the board comes up; not told while it is down (the
  mark waits); CONTROL a reached startup leaves no mark; which session events drop or keep it, one per source; a resumed
  conversation is told; with a lost turn end, one object.
- Mutants: the mark write removed, red; the sentence removed, red; resume or compact added to the clearing list, red;
  the cut-off guard removed, red. The prompt's verdict.ok gate is covered by the board-stays-down test.
- The sentence is told only where it is printed: a prompt that prints the lost-turn-end sentence joins it, and one that
  prints the missed startup summary (#9601) keeps the mark for the next prompt (tested). A prompt from another
  conversation drops the mark unsaid.
