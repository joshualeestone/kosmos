# cannottell-9496: `kosmos agent check` says "Cannot tell" where it cannot tell (kosmos#9496, fix slice 1)

## Why
Staged on a real board on 2026-12-05 (the card has the run): five healthy Codex agents, each of which got the check and
ended its turn within a second, all printed under "No answer within 90 s", "0 of 5 running agents answered", exit 1.
A Codex agent writes no end-of-turn report, so it has no report history, and the check reads an answer from that
history. The row's own words were honest ("cannot tell: there is no report history for alexa"); the heading, the count
and the exit code were not. After a crash that reads as everyone down when everyone is up.

## Finished looks like
- A row Kosmos cannot tell about is printed under its own heading, "Cannot tell (nothing Kosmos has says whether these
  answered):", never under "No answer".
- The last line names them: "0 of 5 running agents answered. Kosmos cannot tell for 5 of them."
- Exit codes: 0 every agent answered; 1 an agent did not answer (or nothing was asked); 4 none is known not to have
  answered, but Kosmos cannot tell for one or more. A missing answer wins over an unknown one.
- Both CLIs (install/kosmos, tools/windows/kosmos-cli.js) do the same: the words and the code are the engine's.

## The calls
- **A new exit code, not 0.** My note on the card said "out of the exit code". Built as its own code instead: with 0, a
  board of wedged Codex agents would pass a script's check, the same lie the other way round. Not 2 (a usage error in
  both CLIs) and not 3 (a start that may have happened), so 4.
- **The row is still waited for.** A Claude agent's history that cannot say yet often can once its next turn ends, so
  the wait is not cut short for these rows; `done` is unchanged.
- **The mark is a field (`unsure: true`), not the words, and it is set for one thing only** (after four review rounds,
  see the record): an agent never seen to report a turn (no report history, or a whole one with no turn mark). The
  status reader says so with `noTurnReports`. Every other "cannot tell" (a cut history, a wait standing, an unreadable
  message record) is about an agent that does report turns, and a hung or stopped agent can be behind it: it stays
  under "No answer", exit 1, exactly as on main, words unchanged.

## Rejected
- Reading "answered" for a report-less provider from the pane leaving its working state: that is the next slice, and
  it needs a measurement first (whether the board sees a Codex pane's working state reliably). Not in this one.
- Giving Codex an end-of-turn hook first: the check would still mislead on every provider without one.

## Weakest premise
That a script reading the exit treats "not 0" as "look at it". One that tests `-eq 1` only would read 4 as a pass.
Nothing shipped reads this exit today (searched: no caller of `agent check` in the repo outside its tests).

## Tests
- engine/answercheck-9496.test.js: the mark is on exactly the rows whose words begin "cannot tell: "; the heading, the
  count line and the three exits, a missing answer winning, the mark read strictly.
- server.agent-check-9496.test.js: both CLIs against a board whose agents have no report history: "Cannot tell",
  exit 4, no "No answer". Control run by hand: with the old engine it fails (1 !== 4), and with the new engine and the
  old install/kosmos it fails the same way.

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
