# movesettle-9984: an account move says where the new session got to

Card: kosmos#9984 (follow-up to #9948).

## What is wrong
An account move restarts a Claude Code agent and says "It is starting again, and it will look idle until you say
something to it" the moment the restart is sent. The new session can stop at a Claude Code startup question (the
auto-compact notice #9948 measured, or the per-folder imports question). The sentence then calls an agent ready while
a message sent to it would answer that question.

## Finished looks like
- A move onto an account whose Claude Code shows a startup question says that it stopped there.
- A control move with no question still says the old words, byte for byte.
- A caller of the one-agent route that does not ask for the watch is answered as fast as before.

## The change
1. `engine/accountmove.js`
   - `sentence(name, wrote, back, RESTARTED, handoff, settled)`: when the watch says `dialog` or `unsure`, the idle
     words (and "picks up from its handoff once its new session is up") give way to `switchsettle.startWords`, the
     words the model and provider switches already say. A pickup that landed drops the watch's older answer.
   - The several-agents move takes an optional `deps.settle { before(name), after(watch, back) }`: the pane is read
     before the restart (after the handoff wait), the new session is watched after it, and the agent stays `pending`
     until the watch answers. The record gains `reached`. An agent with nothing to watch says the old words; a watch that was
     tried and failed (a throw, a cap) says "did not see it reach its prompt" (review 4). A 45 s backstop bounds it.
2. `server.js`
   - `accountMoveDeps()` wires `settle` to `moveWatchBefore` and `moveSettled`: #9948's watch with reads that do not
     hold the board's thread (Claude Code agents with a pane only; null on Windows at once).
   - The one-agent route watches for a caller that sends `watch: true`, and answers `reached`.
3. `web/index.html`
   - The agent page's Move sends `watch: true` (it shows the board's sentence verbatim already).
   - Settings' move summary names agents whose record says `dialog` or `unsure`.
4. `engine/automove.js`: the notice kept in a moved agent's thread says the same, from the record's `reached`.

## Decisions
- The several-agents move always watches; the one-agent route only when asked. Reason: the first is read by polling
  (Settings, both CLIs, the automatic mover), so nothing times out; the second holds a request for up to 25 s, so it
  keeps the model and provider switches' rule (only a caller that asks). No phone app calls either move route today.
- The agent stays pending during the watch, so a move of N agents takes up to 25 s longer per agent (about 4 to 13 s
  on a healthy start). Rejected: writing the outcome at once and rewriting it when the watch answers, because a read
  in between would say "it will look idle" about a session nobody had looked at, which is the card's fault.
- Weakest premise: that a longer bulk move is an acceptable price. Each agent is still bounded (the watch's own 25 s
  budget, the 45 s backstop), and the move's 60 minute cap is unchanged.
- Not done here: Kosmos answers nothing on the agent's behalf (as #9948 decided), and the page sends no hello after a
  move today, so there is no hello to hold back.

## Known, and left
- A handoff pickup that landed turns `unsure` into `prompt` too, not only `dialog`, but only for a watch that ran:
  when nobody could watch (review 8), the stop is kept whatever the pickup reports. The pickup is typed only once a
  NEW session (by its start time) reads idle, and the delivery reads the screen before its keystrokes, so a landed
  pickup is a later and stronger look than the watch that ran out of time.
- The model and provider switches still watch with an unread pid (`switchWatchBefore`, as #9948 wrote it). Both
  account move routes refuse to: an unread pid is said as "could not watch". The one-agent route has its own read
  (`moveOneWatchBefore`, review 8) with the several-agents rules: nothing to watch on Windows, and a failed read is
  never "nothing to watch".
- The agent page's Move holds its request for the watch (about 25 s at most). A board restart in that window makes
  the request fail in the browser, though the account was saved; the model switch has the same exposure.
- `switchsettle.settle`'s own catch answers `unsure` with no seconds, which `startWords` words with the budget. Left
  as #9948 wrote it; the async reads this move hands it do not reject.
- Found in review, not this card's: the page's `stopAccountMove` drops `waitingForHandoff` from the stop's answer, so
  its offer can say "once X has finished restarting" during a handoff wait. This change avoids the same fault for its
  own new wait by not naming the agent at all.
- A very large move. Each agent's watch runs before the next restart, so a healthy move adds a few seconds per agent
  and an unhealthy one up to 25 s. The move's 60 minute cap is unchanged: a move of well over a hundred agents whose
  sessions all start slowly can now reach it sooner, and the agents it did not reach are said as not reached (as
  before, they stay on their old account). The fix if it is ever measured: watch beside the next restart.
- The read before each restart builds the board's roster without holding the board (safeRosterUnheld), once per
  agent. On a large fleet that is heavier than a pane list alone; if it passes its 10 s cap the agent is said as not
  seen at its prompt, never as ready. A lighter read is a follow-up, not needed for the card.
- The 505 s sum counts the caps this move owns. A handoff ask slower than its own budget can still land late (as
  saveFirst documents); the CLIs then say "still moving", which is true.
- The handoff pickup now starts after the watch answers. It measures its own wait from when it is called (server.js
  moveHandoffDeps.pickup: `until = Date.now() + waitMs`), and tells a new session by its start against the ASK's
  time, so the later start costs it nothing.
- The automatic mover's notice is typed once, from the record as the move ended. A question answered afterwards
  leaves the notice in the thread; the safe direction.
- The several-agents move's pane reads (before the restart, and each look of the watch) go through execFile, off the
  board's thread, as the move's other pane reads do (review 2). The one-agent route keeps the switches' synchronous
  reads: one agent per request.
- The notices say "answer it in its terminal" for every startup question, as `switchsettle.startWords` does. For the
  imports question the agent's page can also answer; the terminal is the place that is always true.
- A Stop pressed while an agent's new session is being watched takes effect when the watch answers (up to 25 s, 45 s
  at the backstop), as a Stop pressed during a restart waits for that restart. The watch is not cut short: the agent
  has already restarted, and cutting it would say the idle words about a session nobody looked at.
- The one-agent route holds its answer for the watch without holding the agent, as the model and provider switches
  do. A second restart of the same agent in that window respawns the pane; the watch starts over on the new pid
  (switchsettle's own rule) and reports the newest session.
- `reached` is what the watch saw, not a live reading. It is changed afterwards only by a handoff pickup that landed,
  which the board types only after reading the screen and refusing at a startup dialog (chat.js claudeMenuRefusal).
  A question answered later leaves the record saying `dialog`: the safe direction.

## Tests
- `engine/accountmove-settle-9984.test.js` (the sentence and the move, with controls).
- `server.movesettle-9984.test.js` (both routes end to end, the deps, the unasked caller).
- `web.account-bulkmove-6173.test.js`, `engine/automove-7548.test.js`, `engine/switchsettle-9948.test.js` (pins).
- `docs/browser-checks/render-acct-stopmove-6214.js` (the rendered sentence, Chromium and WebKit).
