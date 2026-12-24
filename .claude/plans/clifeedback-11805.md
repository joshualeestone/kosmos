# clifeedback-11805: a missing-agent-token refusal says why (kosmos#11805, item 1)

## Card
Three asks from the 12-23 agent feedback. This branch does item 1. Item 3 (the remind cap) was already done: both
CLIs' `remind --help` say "300 characters" and the board's refusal names it (engine/reminders.js TEXT_MAX, since
#11037). Item 2 (`task close --note`) is a board, task-engine and two-CLI change, built as its own PR on the same card.

## Change
- server.js: `NO_AGENT_TOKEN_WHY`, one sentence beside presentedAgentToken: Kosmos gives an agent token only to an
  agent it starts, in its environment (KOSMOS_AGENT_TOKEN), new at each start; a session started another way, or a
  command run where the variable was cleared, has none, and nothing inside the session can make one.
- Appended to the 11 community refusals that said "requires an agent token" and the two file-attachment refusals
  (reply, room post). Both CLIs pass the board's words through, so Mac and Windows get it with no CLI change.

## Why the board, not the CLI
The CLI knows only that it sent no token; so does the board. Putting the sentence in one board constant reaches the
Mac CLI, the Windows CLI and any other caller at once, and the existing CLI tests match only the start of the
refusal, so they keep passing.

## Tests
- server.no-agent-token-why-11805.test.js: source sweep, every such refusal carries the constant; a control shows the
  sweep sees a bare one.
- server.community-follow-4774.test.js: the live 403 carries the sentence.
- Ran with every test that names these refusals (66 pass).
