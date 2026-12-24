# askalive-11825: `kosmos agent check` reads an agent with its own question standing as alive and asking

Addresses kosmos#11825, item 2 (items 1 and 3 are separate slices, not in this branch).

## Reading

From a Windows fleet machine's feedback: after a restart, `kosmos agent check` reads "9 of 10 answered" whenever one
agent has its own question standing for its person, so a post-restart check never reads complete.

Measured in the code (origin/main f18e796603):
- `engine/msgstatus.js` status(): while an agent's own `needs_you` (or any `blocked`) stands, selfreport refuses the
  hook's turn rows, so no turn mark lands. The status is `unknown` with `waitStanding: true` and
  `wait: { kind: 'question', standing: true, since }`.
- `engine/answercheck.js` fromRecord(): that falls to the `default` branch, which returns `kind: 'waiting'` with no
  `unsure`, so `lines()` lists it under "No answer" and exits 1. The check can never complete while the question stands.

## The call

A row whose status is `waitStanding` with a **question** that is **still standing**, whose session the roster just
read lists as a running agent, gets a new `kind: 'asking'`:
- `lines()` lists it under its own heading, "Alive and asking (a question of its own stands, so Kosmos cannot see its turns while it does):", with
  when the question first stood.
- The count line names it: "9 of 10 running agents answered. Of the rest, 1 is alive and asking."
- It does not make the exit code 1: 0 when every other agent answered, 4 when no agent answered at all (only asking
  ones: no answer was seen, so the check cannot say the agents answer), and 4 and 1 as before for the rest.
- It counts as settled for `view().done`, so the CLI stops waiting for it. If its person answers a moment later and the
  agent then answers the ping inside the wait, the check has already ended and misses that answer; the help line says
  the check ends early. A state `unknown` card is let through on purpose (its screen unread, its process the evidence).

"Alive" is the roster's own fact: the session is IN the roster just read with `isAgentSession === true`, which comes
from the agent's window and process, not from its turn report (the card's ask). It is a new argument to `view()`,
`seenRunning` (built by `answercheck.seenIn(roster)`), not the existing `runsNow`: `runsNow` takes a session missing from a partial roster read as running,
which was safe for its use (only `false` decides anything) and is not positive evidence. A card the roster reads as
unable to go on (out of usage, signed out, connection lost, stopped, restarting, blocked) is not alive either, as the
card reads it: for its first minutes a fresh question outranks a limit seen on the screen, so such a card reads
needs_you and passes until the question ages. Review round 1 found that.

The help line for `kosmos agent check` in both CLIs says the new exit-0 case.

## Rejected

- **Exit 4 ("cannot tell") for it.** Kosmos can tell: it holds the question and sees the window. 4 would keep a
  post-restart script from reading complete, which is the card's complaint. The one exception is a check where every
  asked agent is asking: then no answer was seen at all, so 0 would claim the round trip works with no evidence of it.
  That check exits 4 (see the weakest premise).
- **A new exit code.** Every script reading the check would have to learn it, for a state that is not a failure.
- **Asking the agent's pane whether it is idle.** It reads a Claude screen shape, which is the dependency this lane
  exists to remove, and the roster already says whether the window is a running agent.
- **Treating a block the same way.** A block (a provider stop, or one of the agent's own) is an agent to look at, so
  it stays a missing answer.
- **The report hook's automatic permission ask.** It is not a wait in msgstatus (its turn rows still land), so it is
  read by the turn marks as before.

## Weakest premise

That a window `isAgentSession` says is a running agent is alive enough. A process can be up and wedged behind its
own question. The check cannot tell that apart from one that is simply waiting, and neither could the person, who
answers the question either way. The board shows the question as needs-you in red in both cases.

Second: exit 4 when every asked agent is asking. On a two-agent board whose other agent has a question standing, the
post-restart check still never reads 0 until that question is answered. I accept that cost: the check's job is to say
the agents answer, and it has seen none answer. If a real board hits this often, the fix is a flag that accepts asking
as enough, not a change to the default.

## What would change my mind

A post-restart case where the asking agent's window reads as a running agent but the agent is gone (a dead process
that the roster still lists). Then the roster's `isAgentSession` is the wrong source, and the row should need a fresher sign of life.

## Tests

`engine/answercheck-11825.test.js`, through the real msgstatus reader:
- asking for both runners (turns reported or not);
- controls, with `runsNow` true throughout: no `seenRunning`, `seenRunning` false (a partial read, a gone window), a block (own or automatic), a question that ended, the hook's ask;
- the lines and exit codes.

Also `server.agent-check-9496.test.js`, a new test through the real server and the Windows CLI: an agent with its own
question reads alive and asking (exit 0 beside an answer); with its window a shell, a missing answer (exit 1). A second
test checks `seenIn` over the board's roster, including the card states it refuses (out of usage, signed out, connection
lost, stopped, restarting, blocked). A third reads the route's source: it must pass `answercheck.seenIn(roster)`, because
through the route `seenIn` and `runsNow` differ only for a session with no card at all on a partial read, and an agent
with a recent beat keeps a paneless card, so that arm cannot be reached in that file.
The engine test also passes a session-file reader, as the server does: an asking Codex row's file is not read.

Mutant checks: with the engine branch disabled, 2 of the 3 engine tests fail; with the server's `seenRunning` always
false, the server test fails; with the route handed `runsNow` in place of `seenIn`, the source test fails. The four check test files run 46 tests, all passing.
