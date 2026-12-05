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
- **The mark is a field (`unsure: true`), not the words.** lines() reads the field strictly; a row that only says
  "cannot tell" without it stays a missing answer.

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
