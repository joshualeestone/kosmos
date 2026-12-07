# kosmos#9496: the Antigravity slice of `kosmos agent check`

Stacked on `turnmarks-9496` (#10224, Gemini and Grok), which is stacked on `codexanswer-9496` (#10179, Codex).

## Finished looks like

`kosmos agent check` and `kosmos msg --status` read an Antigravity agent's turns from marks its bridge sends, the way
they read Claude, Gemini and Grok: a healthy agent that took the check's message in and finished its turn reads
"answered"; one that never started, or started and never finished, reads as a missing answer, not "cannot tell",
once its record shows its tool marking turn ends (its newest finished turn was marked). Until then, and for an agy
that marks none, it stays "cannot tell", as before this slice.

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
- `engine/answercheck.js`: an Antigravity agent is read from its marks ONLY WHILE ITS NEWEST TURN END ON RECORD
  WAS MARKED (`turnReportsOf(card, isNonClaudeRunner, hasMarked)`; the server reads the agent's history through
  `marksEndsNow`; review 1 had "once one mark is on record", which review 2 showed too wide). Otherwise it stays
  "cannot tell" (exit 4), as before. Why: the marks are measured on agy 1.5.25 only and Kosmos runs agy back to 1.1.9;
  an agy that sends none must not turn a healthy agent into a missing answer (review 1, M3).
- Tests: `engine/turnmarks-9496.test.js` runs the whole chain for Antigravity as for Gemini and Grok, the mark's
  edges, the REAL bridge as a child process against a stand-in board (what main() puts on the wire, and the
  throttle), and a failed turn followed by a good one; `server.agent-check-9496.test.js` runs an Antigravity agent
  through the real server routes, while his newest turn end is unmarked and after it is marked; `engine/answercheck-9496.test.js`.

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
- An Antigravity agent reads "cannot tell", not a missing answer, when it hangs in its first turn after a launch, or
  in the turn after one whose end was not marked (a tool-using turn's Stop was not measured). The words printed are
  "its turns are not reported to Kosmos" even when a start mark has just arrived (review 2, minor): the sentence is
  shared with Codex and Muse rows and another test pins it, so it is left, and it errs to "cannot tell".
- The read is made when the check starts and kept for that check (review 2, minor).
- **A relaunch between the ping and the next turn is not seen (review 2, minor):** the Antigravity record holds no
  session mark (Kosmos hooks no session start for agy; the launch report is a plain idle), so a check started while the agent's
  last turn end was marked reads "answered" when a NEW session finishes some other turn. The agent is alive; the
  message may have gone with the old session. Closing it needs either the launch report read as a session mark by
  the status reader, or agy's own SessionStart hooked and reported as `started` (it fired on 1.5.25; older versions
  are not known to fire it). Either changes `kosmos msg --status` for every Antigravity agent and is its own slice
  (review 4 corrected my reason here: the hook exists, it is not hooked).
- A switch of provider with no launch report on record keeps the old runner's last end as the newest automatic
  idle. That is not only a lost report (review 3, minor): the supervisor sends it only with the hooks in place, the
  folder trusted and the sign-in known, and a standing question or block refuses it. For ONE check a healthy agent
  on an agy that marks no ends then reads "it has not started a turn" (exit 1); the ping's own turn writes an
  unmarked idle, so the next check reads "cannot tell".
- **`kosmos msg --status` has no such gate (review 3, minor).** It reads the same marks, so for an agy that marks
  starts and no ends it says "was already in a turn when your message arrived" for every message, where before
  this slice it said it cannot tell. The gate is the check's because the check knows the runner; the status reader
  is handed a history only. Gating it is a change to msgstatus's interface and belongs to its own slice; until
  then the wrong sentence needs an agy whose Stop is not the measured shape.
- A subagent's or background loop's Stop, if it fires the hook with the measured shape while the parent is still in
  its turn, would mark the parent's turn ended (review 3, nit; the bridge's header already lists it as unmeasured).
- Two parts of the server's one line are held by no test (review 2, nit): reading the long tail, not the short
  one, and reading by session name, not shown name. The test's agent has one name for both and a short record.

- **Weakest premise:** that a Stop with `NO_TOOL_CALL` and an empty `error` is a reply. Measured once, on a good turn.
  A turn Google refuses is expected to set `error` (the bridge already words it); a refused turn that does not is
  not measured, and would read "answered".
- A turn that ends with an error, or a quota pause (error set), is no end. For the check that was running, the
  agent reads "started its turn and has not finished it" though the turn is over, as a refused Gemini turn does.
  A check started AFTER it reads "cannot tell" (exit 4) until the agent's next marked end, because the failed Stop
  is itself an unmarked idle (review 4, measured). So during a shared quota pause a check of Antigravity agents
  exits 4 for each, as before this slice.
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
  removed; a throwing read not caught; the server passing no read (2 red).

After review 1, one more mutation: the server's read of "has marked a turn" replaced by "has a history"
(`.some((r) => Boolean(r.turn))` to `.length >= 0`). It passed all 11 server tests, because in the test's first
phase kai had no history at all, so both reads threw on null and answered false. The test now records one unmarked
turn for kai before the first check, so his history has rows and none is a mark. Mutant: 10 pass, 1 fail ("not
listed as a missing answer"). Clean: 11 pass. Engine files: 70 pass.

Review 2 (blind): 0 blocker, 2 major, 4 minor, 7 nit. Both majors were one fault in the "once seen" read: it took
ANY mark on record as proof that this agent's tool marks its turn ends. So another runner's marks from before a
switch of provider counted (a healthy agent on an agy that sends none was then listed as a missing answer), and so
did a start alone (an agy that marks starts and no ends read "has not finished its turn" for ever). The read is now
`answercheck.marksEndsNow`: the newest automatic idle row on record is an end mark. A launch writes an unmarked
idle, so a switch or a relaunch falls back to "cannot tell" until the first marked end after it. Tests carry the
reviewer's two states, each with its control. Mutant (any mark counts, the old rule): turnmarks 15 pass, 1 fail.
Clean: engine files 70 pass, server file 11 pass. Minors: two answered in comments (the bridge's "sends no mark at
all", the cost sentence), the rest stated under "Known and left".

Review 3 (blind): 0 blocker, 1 major, 3 minor, 4 nit. The major: the new rule was held at the function and not at
the server's one call, so the old rule put back in server.js passed all 11 server tests. The server test's first
phase now starts from that state (a whole marked turn, then a whole unmarked one, then the check: "cannot tell"). The
minors: stale names and comments from the review 1 rule are corrected (`MARKS_TURNS_WHILE_ENDS_MARKED`, test
titles, this plan's "The change"); the comment on what writes an automatic idle now says when a launch report is
not sent; the two that are behaviour (`msg --status`, the unreported launch) are stated under "Known and left".
The read's cost (23 ms on a 5 MB record, per Antigravity agent, per check) is left: a check starts at most once a
minute.

Review 4 (blind): 0 blocker, 0 major, 3 minor, 4 nit; all answered. Texts corrected (the two bullets above, the
session hook reason, three comments outside the diff that named only Gemini and Grok). Tests added for the four
mutants that survived: `fullyIdle` missing or of another type, three more termination reasons, a Stop carrying
`invocationNum: 0`, and a person's clear after a marked turn.

Review 5 (blind, the whole branch): 0 blocker, 0 major, 1 minor, 5 nit. Converged. Answered: the Windows rule is
now held for an Antigravity card (the gated runner), an end is tied to the Stop event by a test, and three stale
texts are corrected. Two left as they are, on purpose: `bin/agent-supervisor.sh:1889` still says agy has no
session-start hook (outside this diff, and a script deploy guards compare; the bridge's comment carries the
correction), and an agy that marks ends and not starts (a candidate for 1.2.x, unmeasured) is not listed among the
shapes: it passes the gate and reads as the plan already states for a count that never returns to 0.

After the PR opened (#10282): its Windows run failed this slice's server test. On Windows every agent is read as
reporting its turns (the rule is not gated there), so the test's "cannot tell" phase does not hold; the test is now
skipped on Windows with that reason, and the engine test holds the Windows rule for an Antigravity card. Not seen:
what a Windows Antigravity agent reads end to end; no Windows machine ran it.
