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
  exactly 0, and `end` for a Stop with `fullyIdle` true, no error, `terminationReason` "NO_TOOL_CALL" and no
  continuation running. `reportFor` adds it; `buildBody` takes it as its 9th argument and sends only the two words.
  `sendKeyFor(mapped, nowMs)` is the throttle key, moved out of `main()` so it is tested: a start's key carries the
  time, so a start is never held back as a repeat working.
- `engine/answercheck.js`: `antigravity` joins `MARKS_TURNS`.
- Tests: `engine/turnmarks-9496.test.js` runs the whole chain for Antigravity as for Gemini and Grok (bridge, record,
  history, status reader, check), plus the mark's edges and the throttle; `engine/answercheck-9496.test.js` now
  expects an Antigravity card to report its turns.

## Rejected

- A start on every PreInvocation: it fires before every model call of a turn, so the second call of a turn would read
  as a new turn starting.
- An end that needs the reply's words, as Grok's does: no agy payload carries them. Reading them from
  `transcriptPath` would add a file read inside agy's blocking loop for a format nobody has measured.
- Marking on UserPromptSubmit or PostResponse: measured not to fire.

## Known and left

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

- `node --test` on every test file that loads the agy bridge or the check, the tree guards and engine.reachable,
  with `AGENT_WORKFORCE_CLAUDE_BIN=/nonexistent/claude`: 335 tests, 334 pass, 0 fail, 1 skipped.
- Eight mutations, each red: Antigravity out of the check (3 red), every PreInvocation a start (2), any reason an
  end (1), an error an end (1), a continuation an end (1), not fully idle an end (1), the start throttled (1), the
  body dropping the mark (4).

## Review rounds
