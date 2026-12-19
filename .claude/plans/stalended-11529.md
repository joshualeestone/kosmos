# stalended-11529: a late status answer must not end a sign-in that is live now (kosmos#11529)

Stacked on signin-flake-11265 (PR #11530), which added ACCT_FLOW_SEQ.

## Finished looks like
In Settings > Accounts, a status answer asked for before a new start, or before a Stop that another Kosmos window refused, cannot hide the live sign-in's panel or stop its poll. A late "connected" still lands.

## Change
- acctFlowWatch drops an answer whose ACCT_FLOW_SEQ moved while it was out, unless it says connected (#11530 dropped only live-step answers).
- acctAddStart bumps ACCT_FLOW_SEQ before asking the engine, as first run's start bumps FR_CONN_SEQ.

## Why every late answer except connected
A dropped answer costs one poll: the interval keeps running and the next answer, asked after the bump, paints the real state. A late connected is the one answer that must not be lost (a sign-in that finished as Stop was pressed). A late failed or stuck after a Stop or a new start describes a flow that is no longer the one on screen.

## Rejected
- Dropping only idle: a late failed or stuck would end a new sign-in the same way.
- Bumping on every poll, as first run does: also drops out-of-order answers between two polls, which this card does not ask for and no test here pins.

## Weakest premise
That a late connected can never belong to a flow other than the one on screen. Start is disabled while a sign-in is live, and the engine's cancel writes idle, so an old flow's connected after a new start needs a sign-in that connected after it was stopped. Not tested.

## Tests
- web.flowpoll-4275: held idle answer then a new start keeps the panel and the poll; held idle then a refused Stop the same; CONTROL with nothing in between ends the flow; acctAddStart's bump is pinned before its request.
- render-signin-again-11265.js arm 3a6: refused Stop plus a held idle answer keeps the code step and panel, and the next live poll keeps them.
