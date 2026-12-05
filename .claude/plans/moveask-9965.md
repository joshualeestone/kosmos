# kosmos#9965: an account move asks a session that has answered nothing for its handoff

## What happened (12-04, PigeonPete's own switch; measured from transcripts and the job's run log)
The new Kosmos job started at 12:30:33 with an empty session. At 12:30:55 the move asked that session for its handoff
(#9010). With nothing in context it rebuilt one from the daily note and git state; after the restart the next session was
pointed at it and acted on an older note, running git and a node test in a relay worktree with no message from anyone.

## What changes
- engine/status.js `repliedSinceStart(name, session, startMs)`: true when the newest transcript's newest real reply
  (newestReplyAt) is at or after the session's start, false when before, null when it cannot be told. Claude Code writes
  no transcript before a session's first message, so a fresh session's newest transcript is the previous session's.
- server.js `moveHandoffDeps().ask`: reads the session start first; when the agent is a Claude agent on a Mac or Linux
  pane and the reading is false, it is not asked: "its session had only just started and had answered nothing yet, so it
  had nothing to hand over." Nothing is typed and nothing is pointed at.

## Decisions
- Only a measured false skips. Null (no start, no transcript found, a new file with a prompt and no answer, an
  unreadable file) asks, as before.
- Not on Windows: the supervisor resumes the same conversation there, so a session with no new turn still holds its
  context. Not for other runners: their transcripts are not read here.
- The session's own transcript, not the self-report hook record (selfreport.turnTakenOf): that record loses a turn
  whose report never reached the board, which would skip an agent that had worked.
- Rejected pointing the new session at the agent's last handoff instead: which file is "its" handoff is not known to
  the move, and a stale one is the failure this card is about.

## Weakest premise
That the newest transcript transcriptFor finds is this agent's previous or current session. If it found another
agent's file (the folder rules in transcriptFor), a reply there could read true and the ask goes ahead as today; it
cannot make a skip happen that should not, unless that file's last reply is older than the start.

## Tests
- engine/status.replied-since-9965.test.js (new, 6): fresh, answered, the same-second edge, a prompt with no answer,
  an API error row, no transcript or start.
- server.move-handoff-9010.test.js (3 new): skipped with nothing typed and the start passed through; asked when true,
  null or throwing; asked on Windows and for Codex, skipped on Linux.
- Mutants, all red: never skip, no platform check, no runner check, unknown skips, strict boundary, no file reads
  false, no reply reads false.

## Review ledger
| round | model | finding | outcome |
|---|---|---|---|
| 1 | Sonnet | WARNING: a fresh session busy on its first turn (no reply row yet) could read false and be skipped | FIXED: only an idle card is skipped; test for working and needs_you; red when the idle check is removed |
| 1 | Sonnet | WARNING: "only just started" is false for a session idle for hours | FIXED: "it had answered nothing since its session started" |
| 1 | Sonnet | NIT: no `before` kept on the skip path | FIXED: comment (pickup is never called after asked:false) |
| 1 | Sonnet | NIT: handoffWords prints the why verbatim | NO CHANGE: reads correctly after the rewording |
