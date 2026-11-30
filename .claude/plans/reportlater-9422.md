# reportlater-9422: a turn-end report lost mid-session is told to the agent (kosmos#9422 item 1, slice 2)

Card: kosmos#9422 item 1. Slice 1 (#9439) told the agent when a session's FIRST report fails. A report lost later was
still silent to everyone: the hook sends reports detached, and the one record of a lost turn end was a line in
turn-end-failures.log, which nobody reads in a session.

## Finished looks like
When an agent's turn-end report (Stop -> idle) is lost (the existing kosmos#7977 / #8230 rules: lost after a retry, or
the board too busy), the agent is told once, at its next prompt, as that turn's additionalContext:
"<REPORT_OFF_NOTICE>Your last report to the board, at the end of a turn, did not reach it (<reason>). The board may show
you as still working, or as unknown, until a later report lands. If this keeps happening, tell your person."
Mac hook and Windows hook alike; told once (the mark is removed when told).

## Decided (reversible)
- A mark file per pane/agent beside turn-end-failures.log (<key>.reportlost), written where the note is written, read
  and removed at the next UserPromptSubmit. Rejected: reading the log itself (it is shared by every pane and capped; a
  mark is one agent's and one-shot).
- Only the turn end. Other reports are fire-and-forget by design (the hook never waits on them on the Mac), and the
  turn end is the one whose loss costs most (kosmos#7977's own reasoning).
- Not for a cut-off answer (Windows, kosmos#8233), which may have recorded; not for "Kosmos is not running" (not noted
  either: Kosmos closed), nor a deliberate keep.
- On the prompt that tells it, the file-owner notices wait for the next prompt: a hook prints one JSON object, and
  their throttle is not spent on that turn.
- The Mac hook's JSON escaping is one helper now (json_text), used by say_loudly and this notice.

## Evidence
- report-hook-lost-9422.test.js (the real Mac hook, report-hook-turnend-7977's stand-in CLI): lost twice -> told once
  with the CLI's words; CONTROL a turn end that lands -> nothing; a deliberate keep -> no mark.
- engine/kosmos-report-hook.lost-9422.test.js (main() with stand-in fetches): the same for Windows, and a test that the
  two hooks say the same sentence.
- Mutation: removing the mark write in either hook turns its test red.
- Mac: the two new files, report-hook-turnend-7977, turnend-8230, kosmos-report-hook, away-8548, awaydigest-8548,
  fixture-discipline, engine.reachable (124) and tools/test-report-hook-loud.sh pass.

- Review round 1: the Mac mark is written only while that Stop is still the pane's latest event, and cleared at each
  Stop, SessionStart and SessionEnd (both hooks), so it is never told after a newer report or to the next session;
  the Windows supervisor's in-process idle (noRetry) writes no mark (its runners never run a prompt through the hook);
  a Windows mark that cannot be removed is still told, as on the Mac. The Windows test is in tools/windows-tests.js ALSO,
  so the Windows CI job runs it. New arms: busy (marked at once), a later Stop clears, no TMUX_PANE (no mark), a hostile
  reason (one valid object, sentence whole; dropping json_text turns it red), a new session clears, noRetry (no mark).

- Review round 3: SessionStart clears only a new conversation (startup, clear, or no source; compact and resume keep
  the mark, both hooks); tests for the token gate (busy path: a prompt during the send stops the mark; removing the gate
  turns it red) and for the Mac's SessionStart/SessionEnd clears; the Windows test is pinned in windows-tests-1777's
  onlyByLine so a cleanup cannot drop its ALSO line.

## Weakest premise
That the next prompt comes soon enough to matter. An agent that is idle for hours is told only when it next works;
the card's other ask (show "not reporting" on its card from the board's side) is still open for that case.
