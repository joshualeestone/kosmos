# cannottell-9496: `kosmos agent check` says "Cannot tell" where it cannot tell (kosmos#9496, fix slice 1)

## Why
Staged on a real board on 2026-12-05 (the card has the run): five healthy Codex agents, each of which got the check and
ended its turn within a second, all printed under "No answer within 90 s", "0 of 5 running agents answered", exit 1.
The check reads an answer from the end of a turn. Claude Code's report hook marks one. On Windows the per-turn supervisor marks one for the other runners at a turn's
ordinary end (not at every one). The other runners' bridges on a Mac or Linux mark none. A Codex agent's hook
there reports no turn end (on that board it had reported nothing at all; on a Mac its bridge writes an idle with no turn
mark). The row's own words were honest ("cannot tell: there is no report history for alexa"); the heading, the count
and the exit code were not. After a crash that reads as everyone down when everyone is up.

## Finished looks like
- An agent whose turn ends are not reported (a runner other than Claude Code, on a Mac or Linux), and about which the
  status reader cannot say, or says only "no turn seen to start" or "a turn started and has not ended", is printed under its own heading, "Cannot tell (nothing Kosmos has says whether these answered):", not
  under "No answer".
- The last line names them: "0 of 5 running agents answered. Kosmos cannot tell for 5 of them."
- Exit codes: 0 every agent answered; 1 an agent did not answer (or nothing was asked, or the check could not be
  done); 4 none is known not to have answered, but Kosmos cannot tell for one or more. A missing answer wins.
- Both CLIs (install/kosmos, tools/windows/kosmos-cli.js) do the same: the words and the code are the engine's.
- A Claude agent's rows, and every Windows agent's, are exactly as on main, including its "cannot tell" rows (a cut, missing or unreadable
  history, a wait standing): those stay under "No answer", exit 1, because a hung or stopped agent can be behind them.
- engine/msgstatus.js gains one field on one return (`waitStanding`); what it decides is unchanged.

## The calls
- **Decided by the runner, not by the history** (after five review rounds, see the record). The server passes
  `turnReports` for each agent from its roster card (`answercheck.turnReportsOf`: a Claude runner, or any Windows
  agent); outcome() marks a row `unsure` only when `turnReports === false` AND the reader cannot say, saw no turn
  start, or saw only a start. Not when Kosmos holds a question or a block for the agent (the reader's new
  `waitStanding`, one field on one return of engine/msgstatus.js), and not when its window is no longer a running agent. Four attempts to read it off the history's shape each hid a
  hung or stopped Claude agent, or missed a Codex agent with a long history.
- **A new exit code, not 0.** My note on the card said "out of the exit code". Built as its own code instead: with 0, a
  board of wedged Codex agents would pass a script's check, the same lie the other way round. Not 2 (a usage error in
  both CLIs) and not 3 (a start that may have happened), so 4.
- **The row is still waited for**, so `done` is unchanged: a Codex board waits the whole time. Left for the next slice,
  which gives such agents a real answer.
- **A card with no runner recorded reads as Claude** (the roster's own default), so it stays a missing answer, exit 1:
  the safe side.

## Rejected
- Reading "answered" for these agents from the pane leaving its working state: the next slice; it needs a measurement
  first (whether the board sees a Codex pane's working state reliably).
- Giving Codex a turn-end mark first: the check would still mislead on every other runner without one.
- Marking by the history (none, or no turn mark in it): see the record, iterations 2 to 5.

## Weakest premise
Two. (1) That a script reading the exit treats "not 0" as "look at it"; one that tests `-eq 1` only would read 4 as a
pass. Nothing shipped reads this exit (searched: no caller of `agent check` in the repo outside its tests). (2) That
"not Claude Code, not on Windows" means "reports no turn ends". True of every bridge today (only kosmos-report-hook
writes the turn words, and the Windows supervisor calls it). If a bridge is taught to mark turns, its agents are read like any other wherever the reader can say, and only
their leftover "cannot tell" rows would still go under Cannot tell, exit 4, where a Claude agent's go under No answer.

## Tests
- engine/answercheck-9496.test.js: the heading, the count line and the three exits, a missing answer winning, the mark
  read strictly; and the real status reader's every "cannot say" through outcome() for a Claude row, a Codex row and a
  row whose caller named no runner.
- server.agent-check-9496.test.js: both CLIs against a board whose two other agents run on Codex and have no history:
  "Cannot tell", exit 4, no "No answer"; then one of them a Claude agent: a missing answer, exit 1. Control run by
  hand: with main's server.js the test fails (1 !== 4).

## Review record
#### Iteration 1
Nothing above minor. [MINOR] the bash reader's private exits 4 and 5 are also exits node uses for its own failures:
now 40 and 41. [NIT] the help in both CLIs names the third group and exit 4; view()'s comment lists the fields.
Left: an explicit `answered` case (the status reader is given only the check's own row, so it cannot occur).
#### Iteration 2
[MAJOR] a provider stop still standing read as "Cannot tell", exit 4, where before it was "No answer", exit 1. It is
evidence of no answer: the hook's turn-end idle is what clears one, so no turn has ended since. engine/msgstatus.js now
marks that case (`providerBlocked`, only while the stop still stands and no turn was seen to end after the message) and
outcome() reads it as a missing answer. The agent's own question or block stays unknown: it refuses every turn report.
[MINOR] the mark's test now goes through the real status reader for each reason it cannot say.
[MINOR, left, on purpose] a board with a report-less agent waits the whole time. "No report history" CAN change by
waiting: an agent that has never reported gets its history at the end of its first turn, and the reader cannot tell
that agent from a provider with no report hook. Cutting the wait would call a slow first turn unknown.
[NIT] the help says 1 is also "the check could not be done".
#### Iteration 3
[MAJOR] iteration 2's premise was false, shown by running the real recorder: a provider stop that is not a passing one
(a usage limit, a sign-in), or one that landed on the agent's own question, refuses turn reports for good, so a healthy
agent that finished its turn read "a provider failure stopped it, and it has not finished a turn since". `providerBlocked`
is removed. Instead the status reader names the reason (`waitStanding`: a question or a block stood since the message),
and the check keeps such a row a missing answer, exit 1, as on main, with words that do not claim more than is known:
"no answer seen: it had a question or a block standing, and while one stands its turns are not recorded". Rejected: the
three-condition version (a passing kind, nothing under it, not at the front of a cut history): it makes the check depend
on the recorder's refusal rules staying as they are, to say something a person reading "stopped or waiting" already acts on.
Weakest premise of this call: an agent whose own question stands and which did answer the check is listed as a missing
answer, exit 1. That is main's behaviour, and such an agent is waiting on someone.
#### Iteration 4
[MAJOR] a Claude agent hung in a long turn whose start is beyond the kept tail of its history read "Cannot tell",
exit 4 (main: exit 1). Three rounds running found another "cannot tell" reason with a hung or stopped agent behind it,
so the rule is turned round: unknown is no longer the default for every reason the reader cannot say. It is set only
where the agent has never been seen to report a turn (`noTurnReports`), which is the staged Codex case. `waitStanding`
and the "no answer seen" words are removed; those rows read as on main. A row nothing could be typed to is never
unknown, whatever its fields say. Left: the reader's words for a cut history with heartbeats only ("no turn reports
... are recorded") are loose, and are main's. Left: an explicit `answered` case (cannot occur; it would be exit 1 now).
Weakest premise now: a hook-less agent of a provider that DOES report turns, hung before its first turn ever ended,
has a start mark, so it is not marked; one whose install lost its hook entirely is marked and reads "Cannot tell".
#### Iteration 5
[MAJOR] a Mac Codex agent's bridge writes an idle at every turn end with no turn mark, so it has a history; past 64 KB
the tail is cut and the mark was withheld: the bug this card fixes, back again. [MINOR] an unreadable history read as
none, so a hung Claude agent could be marked. Both are the same mistake as iterations 2 to 4: reading the agent's kind
off the shape of its history. Now decided by the runner on the roster card. engine/msgstatus.js is back to main's,
`noTurnReports` is gone. This also marks a Codex agent whose own question stands (iteration 5's third finding).
#### Iteration 6
[MAJOR] a healthy Gemini or Grok agent on a Mac read "No answer: it has not started a turn", exit 1: its bridge sends
a session mark, so the reader says "no turn seen to start" instead of "cannot say". For a row whose turns are not
reported that status is now unknown too, with words that are true ("its turns are not reported to Kosmos"). A session
that ended, an unsent message and a send that failed stay missing answers for every runner. [MINOR] on Windows the
per-turn supervisor reports a turn's end for every runner, so those agents are read like a Claude agent
(`reachedByChannel`). Left: an unknown row with no words from a board of another version prints an empty reason.
#### Iteration 7
[MAJOR] a Grok, Antigravity or Muse agent whose turn failed (its bridge reports a block) read "Cannot tell", exit 4,
though Kosmos held the block. An unknown that is about a standing question or block is now a missing answer for every
runner (`waitStanding`). [MINOR] an agent with no session-end report whose window died during the wait: the status
route now asks the roster whether it still runs, and one that does not is a missing answer. [MINOR] a start mark left
from before a runner change read "in a turn": unknown now for a runner that reports none. [MINOR] the Windows arm had
no test: the rule is a function with its own cases. [MINOR, words] on Windows the supervisor marks a turn's end only at
its ordinary end, so a healthy non-Claude agent there can still read "No answer", exit 1: main's behaviour, the safe
side, and stated as such; making the supervisor always mark it is its own change. [NIT] an unknown row with no words
says why.
#### Iteration 8
The cap. [MAJOR] the "window no longer running" test used the start route's `runs`, which is false for a window that
is only scrolled back, so a healthy Codex agent scrolled back at the last read was told "it is no longer a running
agent". It now reads `isAgentSession`. [MINOR] an agent missing from a roster read that could not account for every
pane was taken as gone; now only on a complete read. [MINOR] nothing exercised the server's own reading: the server
test now changes one agent's window during the wait, to scrolled back (exit 4) and to a shell (exit 1). [NIT] two
sentences now name all the statuses and the Windows agents.
NOT REVIEWED: these round 8 fixes had no blind round after them (the cap is eight). They are covered by the tests
named above, each run with its control, and by the full validation.
