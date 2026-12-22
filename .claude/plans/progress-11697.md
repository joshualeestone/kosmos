# progress-11697: "How is it going?" sentence (Talk mode slice 2, step 1)

Card: #11697, under #11642. Decision: https://github.com/joshualeestone/kosmos/issues/11642#issuecomment-7938210250

## What
- `engine/progress.js`: `sentenceFor(card, { now })`, one plain sentence from the board's own card (state, `because`,
  `stateEvidence` timer, `oneStep`, `backgroundShells`, `stateBackgroundWait`, `lastWorked`, `neverTurned`). Rule-based,
  no model call. A Windows card (`reachedByChannel`) says its state only. `cardFor(agents, name, gone)` picks our own
  agent's card by board name (exact, then case ignored), never a stranger's session and never a removed agent.
- `GET /api/agent/:name/progress` in server.js: cross-site refused (403), unreadable name 400, unknown 404, else
  `{ ok, name, state, sentence }`. Reads `snapshotUnheld()` (does not hold the board's thread). Sends nothing to the agent.
- One of our agents with no card (stopped, or running where this board cannot see; register.survey knows it and it is
  not removed): 200 with state null and "Kosmos cannot see <name> running right now", never a 404 about an agent that
  exists. Two cards for one name: 404. tmux not answering: 500.

## Not in this card
- Polling. Each request takes a whole `snapshotUnheld()` (every pane captured) to describe one agent. A button press is
  fine; a client that polls it would cost what `/api/status` polling costs, so step 2 must ask only on a press.
- The "How is it going?" button in the Talk bar (Mac after #11679, iPhone, Android): step 2.
- Agent tokens: refused with 403 (as the receipts route does), on any board, enforcing or not. It is the person's read.

## Decisions
- The spinner verb is never spoken (Claude Code picks it at random); only its timer is used. A reported working card
  (the usual Claude case) has no spinner line, so it gets no timer; its tool is said as last seen (the hook's heartbeat
  is at most once a minute and kept five minutes), never as now.
- A blocked card says it waits on something other than the person (what BLOCKED means), or out of usage when it is
  Claude Code's own limit report (`limitReported`).
- Two cards answering one name: 404, never a guess.
- A limit report whose screen is back at its prompt (screenState idle) says the limit has reset.
- Deferred: the Claude sign-in block is matched on its `because` alone; the card carries no `by` for a blocked state,
  so an agent that reported exactly "provider api (authentication_failed)" itself would also hear the sign-in sentence.
  Improbable, and the sentence is a prompt to check the sign-in, not an action.
- A reported tool is said only when it is a tool name Kosmos knows or an MCP tool; an agent's own report words
  ("running tests") name no tool.
- A limit or sign-in read off the screen (stateConfidence scraped) is said as "it looks like", as the page says it.
- Background jobs are said on an idle card too; messages stuck for half an hour (deliveryStall) are said after the state.
- Not said: crashLoop ("Keeps stopping"), which GET /api/status adds and the snapshot card does not carry. Step 2 can
  read it from the status body if the button needs it.
- Only a REPORTED working state's `because` names a tool; a scraped one says nothing about tools.
- The board's own `snapshotUnheld` card is the single source, so the sentence never says more than the board shows.

## Tests
- `engine.progress-11697.test.js` (real fleet cards), `server.progress-route-11697.test.js` (real server, asserts no send).
- Focused validation per Splinter 11-30: the meta sweep (every test that reads the tree) plus the new files.
