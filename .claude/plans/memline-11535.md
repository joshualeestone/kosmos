# memline-11535: tell the person when an agent's memory is nearly full, in its direct conversation

Card: kosmos#11535 (follow-up to #11532). Design: Mona Lisa, issuecomment-7870031394.

## What
- `engine/chat.js`:
  - `memoryNearFull(card, threshold, { asking, accountProblem, firstLine })` decides whether the line shows;
  - `withMemoryRow(messages, agentName, show, name)` appends one `kind: 'kosmos'` line, never stored;
  - `memoryNearFullText(name)` holds the words.
- `server.js`, the direct-conversation route: the memory row goes last in the derived-row chain. The threshold is `autohandoff.settingFrom(store.readSettings()).threshold`, read whether auto-save is on or off.
- `docs/browser-checks/mobile-shots.js`: screen `agent-chat-memline-11535` for the design review. The throwaway board has no fill to read, so the screen adds the engine's own row to the served conversation.

## Rules (from the design)
- Every agent whose fill the board reads (engine/status.js reads one for Claude, Codex and Gemini agents today), at auto-save's threshold, with auto-save on or off. An agent with no fill gets no line, as it gets no ring.
- Never when:
  - the fill is unknown;
  - the agent is not working or idle;
  - a question is open (asking, or a question row);
  - there is an account problem;
  - a first message was not picked up.
- The words send the person to Kosmos on their computer, because the phone apps draw this line too and the iPhone's Restart has no handoff choice (Mona Lisa, 12-19, issuecomment-7870171283).
- No percentage in the words. Not a push, not Needs attention, not a board notice.
- Not stored, so it cannot be a preview, mark the conversation unread, or add to a count.

## Decided here
- Only working or idle. Rejected: every state that is not stopped. "Start it fresh" is not the remedy for a rate-limited, signed-out or restarting agent, and each of those has its own line or none. Weakest premise: a `blocked` agent (waiting on something that is not the person) is left out. That is a one-word change if review wants it.
- The iPhone and Android apps already draw `kind: 'kosmos'` rows as Kosmos lines (BoardLogic.swift `.kosmos`, ChatLogic.kt `Who.KOSMOS`), so there is no app change.

## Tests
- `server.memline-11535.test.js` (route, with a real staged transcript fill) and `engine/chat.memline-11535.test.js` (the gates one at a time).
- Ran here: both new files; the 57 related thread-route files (793 of 793 pass); `server.test.js` (375 pass, 1 skipped); the 14 mobile-shots test files (175 of 175 pass).
