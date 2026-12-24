# clifeedback-11805: a missing-agent-token refusal says why (kosmos#11805, item 1)

## Card
Three asks from the 12-23 agent feedback. This branch does item 1. Item 3 (the remind cap) was already done: both
CLIs' `remind --help` say "300 characters" and the board's refusal names it (engine/reminders.js TEXT_MAX, since
#11037). Item 2 (`task close --note`) is a board, task-engine and two-CLI change, built as its own PR on the same card.

## Change
- server.js: NO_AGENT_TOKEN_WHY beside presentedAgentToken, for a request that sent no token: Kosmos puts a token in
  the environment of each agent it starts, new at each start; a session without one was started another way, started
  when Kosmos could not make one, or ran the command where the variable was cleared, and nothing inside it can make
  one; ask for a Restart from the agent's page, and if there is no page or Restart says Kosmos did not start it
  (engine/remove.js restartSteps cannotStart), New agent.
- NO_AGENT_TOKEN_WHY is appended to the 11 community refusals ("requires an agent token") and to the five file
  refusals: reply, room post, check, task message, and the attachments allowance read.
- The room-post file refusal also fires for a token sent but not matched; that branch now answers with the
  resolver's own words (sendertoken NO_MATCH), as every other route does, so the CLIs' recovery hint still fires.
  The check and task-message routes refuse an unmatched token earlier (processCaller, senderFromAgentToken), so at
  their file refusal no token was sent.
- Not covered: the denyBecause refusals (file-notices, asks, away, inbox), which already say what to run, and the
  CLIs' own local refusals (remind, --mine), which already say the session has no agent token.

## Why the board, not the CLI
The CLI knows only that it sent no token; so does the board. Putting the sentence in one board constant reaches the
Mac CLI, the Windows CLI and any other caller at once, and the existing CLI tests match only the start of the
refusal, so they keep passing.

## Tests
- server.no-agent-token-why-11805.test.js: source sweep, every such refusal carries the constant; a control shows the
  sweeps see a bare one; the room-post refusal keeps NO_MATCH for an unmatched token.
- server.community-follow-4774.test.js: the live 403 carries the sentence.
- Ran with every test that names these refusals (67 pass).
