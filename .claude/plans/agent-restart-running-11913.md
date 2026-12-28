# kosmos#11913: agent restart says what the agent has running, and --yes refuses while something runs

## The call

- Before the confirm, both CLIs (install/kosmos, tools/windows/kosmos-cli.js) print
  "<name> has this running now: <phrases>." from the restart lookup's new `running` field.
- With --yes and anything listed, the restart refuses (exit 1, nothing sent) unless --force is also given.
  Rejected: refusing outright (a wedged agent with a stuck command still needs a restart, the card's own call).
- The list comes from the board's own row, the reading `kosmos agent list` and "How is it going?" use
  (engine/progress.js), never a second reading of the window:
  `backgroundShells` (status.backgroundShellsOf, the footer below the live box, kosmos#8846) and
  `oneStep` (status.oneStepOf, the transcript's open tool call, kosmos#8286; a helper agent is an `Agent`/`Task` step).
- engine/restartrunning.js turns a row into phrases (pure, never throws); server.js cardsForResolve carries them and
  the GET /api/agent/<name>/restart?resolve=1 answer sends them on. No reading (Windows row, remembered reading, older
  board, stopped agent) sends no list, and the CLIs then say nothing and refuse nothing.

## Weakest premise

A helper agent or command started less than onestep.SHOW_MS (5 minutes) ago is not a long step yet, so it is not
listed; a footer off screen reads 0. Both fail toward saying nothing, which is the old behaviour. Lowering the
threshold for the restart lookup alone would need the pane and transcript in the route; left for a follow-up if
feedback shows short helper agents being lost.

## Tests

- cli.agent-restart-running-11913.test.js: both CLIs against a stub board (refusal, --force, empty list, no list,
  control characters, engine phrases). Mutation-proven on each CLI separately.
- server.agent-restart-running-11913.test.js: a real idle screen with "1 shell" in its footer comes back as
  ["1 background command"]; the control screen as []. Mutation-proven.
