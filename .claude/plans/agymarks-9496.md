# kosmos#9496: the Antigravity slice of `kosmos agent check`

Stacked on `turnmarks-9496` (#10224, Gemini and Grok), which is stacked on `codexanswer-9496` (#10179, Codex).

## Finished looks like

`kosmos agent check` and `kosmos msg --status` read an Antigravity agent's turns from marks its bridge sends, the way
they read Claude, Gemini and Grok: a healthy agent that took the check's message in and finished its turn reads
"answered"; one that never started, or started and never finished, reads as a missing answer, not "cannot tell".

## What was measured (card comments 7459563911, 7459893751, 7459923261)

- agy 1.5.25, one signed-in turn, prompt "ok", through `~/.claude/bin/agy-closed.sh` (a closed scratch home, a
  deny-by-default sandbox), on Splinter's ruling. Hooks that fired: SessionStart, PreInvocation, PostInvocation, Stop.
  UserPromptSubmit, PostResponse, SessionEnd and Notification did not fire, though agy's program names them.
- PreInvocation and PostInvocation carry `invocationNum` 0 and `initialNumSteps` 1 for the turn's first model call.
- Stop carries `fullyIdle` true, `error` "", `terminationReason` "NO_TOOL_CALL", `continuationActive` false.
- Every payload carries `lastUserInput` (the prompt). No payload carries the reply's words.

## The change

- `bin/agy-report-bridge.js`: `turnOf(eventName, payload)` gives `start` for a PreInvocation whose `invocationNum` is
  exactly 0, and `end` for a Stop of exactly the measured shape: `fullyIdle` true, `error` "", `continuationActive`
  false, `terminationReason` "NO_TOOL_CALL" (a missing or changed field is no end). `reportFor` adds it; `buildBody`
  takes it as its 9th argument and sends only the two words. `sendKeyFor(mapped)` is the throttle key, moved out of
  `main()` so it is tested; a start has NO key of its own (review 1: one would let a run of starts switch the
  throttle off inside agy's blocking loop). A start after a Stop is a change of state and always sent.
- `engine/answercheck.js`: an Antigravity agent is read from its marks ONCE ONE OF ITS MARKS IS ON RECORD
  (`turnReportsOf(card, isNonClaudeRunner, hasMarked)`; the server reads the agent's history). Until then it stays
  "cannot tell" (exit 4), as before. Why: the marks are measured on agy 1.5.25 only and Kosmos runs agy back to 1.1.9;
  an agy that sends none must not turn a healthy agent into a missing answer (review 1, M3).
- Tests: `engine/turnmarks-9496.test.js` runs the whole chain for Antigravity as for Gemini and Grok, the mark's
  edges, the REAL bridge as a child process against a stand-in board (what main() puts on the wire, and the
  throttle), and a failed turn followed by a good one; `server.agent-check-9496.test.js` runs an Antigravity agent
  through the real server routes, before and after its first mark; `engine/answercheck-9496.test.js`.

## Rejected

- A start on every PreInvocation: it fires before every model call of a turn, so the second call of a turn would read
  as a new turn starting.
- An end that needs the reply's words, as Grok's does: no agy payload carries them. Reading them from
  `transcriptPath` would add a file read inside agy's blocking loop for a format nobody has measured.
- Marking on UserPromptSubmit or PostResponse: measured not to fire.

## Known and left

- **Not measured, the start (review 1, M2):** the one measured turn made one model call. That a turn's later calls
  count up, and that the next turn starts at 0 again, were never seen, and neither was the Stop of a turn that used
  tools. If the count never returns to 0, only an agent's first turn sends a start and later turns read "finished
  the turn it was in" (still answered; `kosmos msg --status` then says it "was already in a turn", which is false).
  If every call carries 0, the throttle still holds and the reader counts only the first start after an end. If a
  tool-using turn's Stop names another reason, that turn has no end and reads "has not finished its turn". Settling
  these needs a two-turn run of the real agy with a tool call, which is not run on this Mac (the hand-run launcher
  is not cleared); it is a request for a throwaway machine.
- An Antigravity agent that hangs before its first marked turn reads "cannot tell", not a missing answer.

- **Weakest premise:** that a Stop with `NO_TOOL_CALL` and an empty `error` is a reply. Measured once, on a good turn.
  A turn Google refuses is expected to set `error` (the bridge already words it); a refused turn that does not is
  not measured, and would read "answered".
- A turn that ends with an error leaves a start with no end, so that agent reads "started its turn and has not
  finished it" though the turn is over, the same as a refused Gemini turn.
- A quota pause (error set) is no end, so the agent reads as a missing answer until its next good turn.
- An agent whose hooks file still carries an older Kosmos entry gets the new marks with no rewrite: the marks come
  from the bridge, and the hooks entry already runs PreInvocation and Stop. The bridge copy is refreshed when the
  board starts (create.installSupervisor), as for the other providers.
- The Muse front sends neither field, so a Muse agent stays "cannot tell" (exit 4), as before.

## Validation

- Review 1 (blind): 0 blocker, 3 major, 5 minor, 5 nit; all majors and minors answered in code or stated above.
- `node --test engine/turnmarks-9496.test.js engine/answercheck-9496.test.js engine/agyhooks.test.js` with
  `AGENT_WORKFORCE_CLAUDE_BIN=/nonexistent/claude`: 70 pass, 0 fail. `server.agent-check-9496.test.js`: 11 pass.
- Mutations, each red: main() not passing the mark; a start key with a time; a missing error an end; a missing
  continuation flag an end; a failed Muse turn an end; the seen-mark read ignored (2 red); the null-payload guard
  removed; a throwing read not caught; the server passing no read (2 red). **One mutation stays GREEN and is OPEN:**
  the server's read answering true for any history (`.length >= 0`) passes all 11 server tests. The server test's
  first phase ("cannot tell" before any mark) reads unsure either way, so it does not tell the two apart; the
  engine-level test does (turnmarks: a record without a mark gives false). Fix next: find why the server row is
  unsure for a reporting agent with no record, and give phase 1 a state that differs.
- Still to run before a PR: the wider set (every file that loads the agy bridge or the check, the tree guards,
  engine.reachable), then full validation through the queue.

After review 1, one more mutation: the server's read of "has marked a turn" replaced by "has a history"
(`.some((r) => Boolean(r.turn))` to `.length >= 0`). It passed all 11 server tests, because in the test's first
phase kai had no history at all, so both reads threw on null and answered false. The test now records one unmarked
turn for kai before the first check, so his history has rows and none is a mark. Mutant: 10 pass, 1 fail ("not
listed as a missing answer"). Clean: 11 pass. Engine files: 70 pass.
