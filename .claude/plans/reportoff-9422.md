# reportoff-9422: the agent is told when its reporting is off (kosmos#9422 item 1, slice 1)

Card: kosmos#9422 item 1 ("reporting was off and only came back after a restart; nothing in the agent's own view showed
it"). Item 2 shipped in #9430.

## Finished looks like
When a session's first report fails, the AGENT is told, in its own context, the same sentence the person is shown:
"Kosmos reporting is OFF for this session: ...". On the Mac hook (install/kosmos-report-hook.sh) and the Windows hook
(engine/kosmos-report-hook.js) alike. Nothing else changes: still one JSON object, still no away digest with it.

## Cause, measured
- The failure sentence was printed only as a hook `systemMessage`. Measured on this Mac (Claude Code, `claude -p`, a
  throwaway SessionStart hook printing one object with a different marker in each field): the model saw the
  `additionalContext` marker and NOT the `systemMessage` one. Claude Code's hooks reference agrees: additionalContext is
  "added to Claude's context", systemMessage is a "warning message shown to the user".
- So an agent whose reporting was off could never know it from its own view, which is the card's report.

## What changed
- Mac hook say_loudly prints `{"systemMessage": S, "hookSpecificOutput": {"hookEventName": "SessionStart",
  "additionalContext": S}}` (all three of its callers are SessionStart).
- Windows hook: the same for its start-of-session refusal and its "could not confirm" (cut-off) sentence.
- Tests: report-hook-away-8548 and engine/awaydigest-8548 now check the digest's own words are absent (they checked the
  key `hookSpecificOutput`, which the off sentence now uses) and that the agent's sentence equals the person's;
  engine/kosmos-report-hook.test.js the same for the Windows refusal.
- Mutation: both hooks back to systemMessage only turns 3 tests red.

## Not in this slice (next)
- A report that fails LATER in a session is still silent to everyone. Slice 2: tell the agent once, at its next
  UserPromptSubmit, as additionalContext.
- The card showing "not reporting" from the board's side.
- What turned reporting off on the install in the report: needs the agent and day, which the card does not give.

## Weakest premise
The measurement was one `claude -p` run on this Mac's Claude Code. An interactive session or another version could treat
systemMessage differently; if it ever does reach the model, the agent reads the sentence twice, which is harmless.
