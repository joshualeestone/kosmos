# signinend-9977: `kosmos agent list` says when an agent's sign-in ends

Card: kosmos#9977. Written 2026-12-04 21:20 CST.

## Problem (measured 12-04 on the second fleet Mac)
An agent's pane read "Your login expires in 1 day". `kosmos agent list` in the same minute showed it idle with its model
and nothing else. The board's own login notice (#3532, status `loginAdvisories`) DID carry it: its board log reads
"expires in 5 days" on 11-29 and steps down to "expires today" on 12-04 11:47Z. So the gap is the list, not the board.

## Decision
The `/api/agents/list` route reads `loginAdvisories` from the status body it already parsed, maps each named agent
(pane name = card sessionName) to its advisory, and `clilists.rosterRow` copies three fields: `signinEndsAt` (ISO),
`signinEnded` (true when expired), `signinAccount` (the advisory's email, which `kosmos accounts` already shows any
agent). `stateLines` prints one indented line: "its sign-in (<account>) ends at <local time>: the person can renew it by
signing in again in Settings, AI Models", or "ended at ...: it stops when its current access runs out, until the person
signs in again ...". Only our own cards (isNamedOurs) get it, as the advisory names panes and a stranger can share a
name. No second keychain read: the same cached reading the page shows.

Rejected: reading the keychain again in the route (a second reader of a secret, and it could disagree with the page);
a phone notice in this PR (a new push kind needs the relay coordinator's wording, push.rs: its own slice).

## Weakest premise
That an advisory's `agents` holds the same string as the card's `sessionName`. Both come from the pane name
(status.js computeLoginAdvisories maps `p.name`; cards set `sessionName: pane.name`). The route also tries `a.name`.

## Out of scope (later slices of #9977)
- a phone notice ahead of the end (relay coordinator push kind)
- a client update waiting for a restart

## Proof
- server.agentlist-signin-9977.test.js through the real route: a named agent gets date and account, a control agent
  on another sign-in gets nothing, a stranger sharing a name gets nothing, an ended sign-in says ended, no notice gives
  no line. Four mutants red: the route passing null, the isNamedOurs check removed, the line removed, `signinEnded`
  removed.
- 20 related test files (clilists, agent CLI verbs, list-route and Windows CLI readers): 392/392 pass.
