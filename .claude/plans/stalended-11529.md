# stalended-11529: a late status answer must not end a sign-in that is live now (kosmos#11529)

Stacked on signin-flake-11265 (PR #11530), which added ACCT_FLOW_SEQ.

## Finished looks like
In Settings > Accounts, a status answer asked for before a new start, or before a Stop that another Kosmos window refused, cannot hide the live sign-in's panel or stop its poll. A late "connected" still lands.

## Change
- Two counters. ACCT_FLOW_SEQ (Stop, from #11530): acctFlowWatch drops an answer asked for before a Stop unless it says connected (#11530 dropped only live-step answers). ACCT_FLOW_START (new): acctAddStart bumps it before asking the engine, and acctFlowWatch drops every answer asked for before it, connected included.
- Why two (review 1, a BLOCKER on one counter): after a new start, a late connected always belongs to the earlier sign-in, which can finish normally with one poll still out. On one shared counter it painted a false Connected over the new sign-in, hid its panel and stopped its poll. First run drops every stale answer, connected included.
- A start bumps twice, before its request and after the answer, as Stop does (review 2): before covers polls asked before the start; after covers any poll asked while the request was out and read after its answer. A poll CAN run with Start enabled (review 3): when a poll paints idle before Stop's own answer returns, the ended paint re-enables Start and the Stop handler then restarts the poll, for about a second. An answer read during the request still paints, and if it ends the flow the start's own acctFlowWatch() restarts the poll. Known gap, not fixed: if that answer is the earlier sign-in's connected, the note says Connected until the new sign-in's own paint, which does not clear it (it needs a poll running with Start enabled, about a second after a Stop). First run bumps after only.

## Why every late answer except connected
A dropped answer costs one poll: the interval keeps running and the next answer, asked after the bump, paints the real state. A late connected is the one answer that must not be lost (a sign-in that finished as Stop was pressed). A late failed or stuck after a Stop or a new start describes a flow that is no longer the one on screen.

## Rejected
- Dropping only idle: a late failed or stuck would end a new sign-in the same way.
- Bumping on every poll, as first run does: also drops out-of-order answers between two polls, which this card does not ask for and no test here pins.

## Weakest premise
That after a Stop, a late connected belongs to the sign-in on screen. The Stop does not start a new sign-in, so the only flow it can describe is the one that was just stopped; after a new start the start counter drops it.

## Tests
- web.flowpoll-4275: the first sign-in ends with a poll out, a new one starts, then the held idle (or connected) answer lands: the new sign-in keeps its panel and poll, and no false Connected; the next tick still paints. A held idle answer after a refused Stop keeps the live sign-in, and the next tick polls again; CONTROL with no Stop ends the flow. acctAddStart bumps ACCT_FLOW_START (not the Stop counter) before its request.
- render-signin-again-11265.js arm 3a6: refused Stop plus a held idle answer keeps the code step and panel, and the next live poll keeps them.
