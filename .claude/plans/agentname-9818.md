# agentname-9818: kosmos agent restart takes the name people see

Card: kosmos#9818 (Josh's report, filed by Splinter 12-03 13:18). Owner: Ice Cream Kitty.

## Problem
`kosmos agent restart "Angel"` sent the name as typed; the restart finds the start-up file by its exact lower-case name,
so a capital letter answered "was not started by Kosmos", untrue, and the agent handed the restart to Josh.

## Measured before building
- model (#8666) and account move (#8839) already resolve the name through remove.resolve over the board's cards.
- The pause refusal (worldstarts.js:375) is reached only from an account switch with stored roster names.

## Change
- GET /api/agent/<name>/restart?resolve=1 (server.js): remove.resolve over cardsForResolve. ok+name / ambiguous (both
  named) / found:false ("there is no agent called X on this computer") / readFailed.
- remove.resolve marks `exact` so an agent's own name not on a card (a hidden agent) is not "no agent".
- Both CLIs (install/kosmos, tools/windows/kosmos-cli.js) ask first, then self-check and POST by the resolved name. An
  older board (no ok in the answer): the name goes on as typed.
- POST unchanged: "was not started by Kosmos" for an agent with no start-up file.

Decided: resolve in a GET before the POST, as model and move do. Rejected: resolving inside the POST (the page sends the
stored name; remove's DELETE is not resolved again either). Weakest premise: one caseless or display-name match is acted
on without a "did you mean" confirm beyond the CLI's own confirm prompt.

## Tests
cli.agent-restart-name-9818 (both CLIs), server.agent-restart-name-9818 (the real route).
