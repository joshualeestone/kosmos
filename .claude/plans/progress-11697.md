# progress-11697: "How is it going?" sentence (Talk mode slice 2, step 1)

Card: #11697, under #11642. Decision: https://github.com/joshualeestone/kosmos/issues/11642#issuecomment-7938210250

## What
- `GET /api/agent/:name/progress` in server.js answers `{ ok, name, state, word, sentence }`. Its row is one of
  GET /api/status's agents, built by the same `buildStatusBody` (running cards and offline rows, each stamped with the
  board's card word). Agent token 403, cross-site 403, unreadable name 400, unknown or two matches 404, the status
  body not readable 500, and a name not found while the board could not read every pane line (counts.notRunning null,
  agents/list's `partial`) 500. The rows are those GET /api/agents/list reads: removed agents already left out, and
  the setup guide left out. A body from the last 3 s is reused and asks that arrive together share one build,
  given up on after 15 s so one hang cannot hold every later ask (engine/progress.js `sharedReader`, unit-tested with
  slow, failing and hanging builds), so asking often adds at most one build every 3 s. Not taken (iteration 7 NIT):
  reusing the status route's own last body, which would tie this route to that one's internals. Sends nothing to the agent. GET and HEAD.
- `engine/progress.js`: `sentenceFor(row, { now })`. The sentence starts from the board's word (`cardWord`, from
  engine/cardlabel.js `labelOf`). Every word but Working and Idle is said as "<name>'s card says <word>.", so a crash
  loop, stuck messages, a restart not back yet, a reconnect, a screen-read limit and every other special case are said
  in the page's own word, with no second copy of its rules.
  - Working: a wait on background work it started (`stateBackgroundWait`), else one long step (`oneStep`), else the reported tool as last seen, else the scraped spinner timer; then
    background jobs.
  - Idle: when it last worked; then background jobs.
  - No detail on a Windows row or from a held (remembered) reading.
- `cardsFor` / `cardFor`: our own agent by board name exactly through projects.ourCard (one-derivation #4183: the
  exact-name permit has one home), then board name with case ignored, then display name; never a stranger's
  session, never a removed agent; two matches is refused.

## Decisions
- Iterations 1 to 4 kept finding states this file worded differently from the page (hedged screen readings, a failed or
  overdue restart, a billing stop, an offline agent). Wording each one here was a race the copy kept losing, so the
  sentence now takes the board's own word for every state and adds detail only where the board's word is Working or
  Idle. Rejected: more special cases in this file.
- The status body is what the page polls, so asking adds at most one status build every 3 s. Known gap: the offline
  list is also empty when the survey itself fails, which does not set notRunning to null; there a stopped agent reads
  404, as it is missing from agents/list too.
- The spinner verb is never spoken (Claude Code picks it at random); only its timer is used. A reported working card
  has no spinner line, so it gets no timer; its tool is said as last seen (the hook's heartbeat is at most once a
  minute and kept five minutes), and only a tool Kosmos knows or a full MCP id is named.
- onestep stores an MCP tool's last part only, so a long step on an unknown name is said as "a tool". DEFERRED
  (iteration 5 NIT): an MCP tool whose last part is a built-in name (mcp__x__Read) is said as the built-in; onestep
  keeps no more than the last part, so it cannot be told apart here.
- DEFERRED (iteration 8 NIT): a working agent with a standing question is said in its card's word (Question), without
  "still working"; the sentence follows the board's word by design, and the board's second line is the page's to word.
- Agent tokens: refused (as the receipts route does). It is the person's read.

## Not in this card
- The "How is it going?" button in the Talk bar (Mac after #11679, iPhone, Android): step 2.

## Tests
- `engine.progress-11697.test.js` (real fleet cards, the word stamped by labelOf), `server.progress-route-11697.test.js`
  (real server: a working agent, nothing sent with a control that can see a send, stranger and unknown 404, cross-site
  and agent token 403, 400, HEAD, a removed agent, an offline agent's row, tmux not answering 500).
- Focused validation per Splinter 11-30: the meta sweep (every test that reads the tree) plus the new files.
