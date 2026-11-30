# reportsmiss-9422: an agent whose reports are not arriving says so on its card (kosmos#9422 item 1, slice 3)

## The card
Feedback 2026-11-29: an agent's reporting to the board was off and only came back after a restart, and nothing showed
it beforehand. Ask: tell the agent (slices 1 and 2: #9439, #9446, merged) and show it on its card (this slice).

## What the card did
engine/status.js reconciles a stale report away and lets the screen's word stand, so the card's state looked right
while nothing the agent did reached the board. Worse, `neverTurned` (#7786) is true for an idle Claude/Grok agent whose
record holds a launch and no turn, and the card then says "Not started yet": an agent that has worked with its turns'
reports lost read as never started. Its own comment names this case and accepts it.

## The signal (board-only, no new CLI or route)
`reportsMissingOf(pane)`: an agent of ours on Claude Code whose record holds a launch and no turn
(selfreport.turnTakenOf === false) while this board has itself seen it working (observed.lastOk for ANTHROPIC, which
this sweep sets when the pane shows a turn in progress; in memory; forgotten when an agent is created or removed under
the name). The hook writes a row on every prompt, so a turn seen with no row means its reports are not arriving.
Rejected: "the screen shows work but the last report is old" (a long single turn reports once, so age flags healthy
agents); the hook carrying its lost-report mark on the next report (a CLI flag, a route field and both CLIs: more than one
slice, and it only works once one report gets through).

## Finished looks like
- On an IDLE card, the pill says "Not reporting" where "Not started yet" would be, calm like that word, on the page
  (stateCopyOf) and in the engine copy (engine/cardlabel.js labelOf, which the phone and the CLI read); neverTurnedOf
  defers to it.
- Not said: on a card in any other state (review 1: a permission prompt, a sign-in problem, a rate limit or a restart
  says more; and a working card may be a first turn whose prompt report is still landing); before the board has seen
  it working; once any turn row exists; for runners other than Claude Code; for an agent not ours; for a record with no
  launch row; after the name is forgotten.

## Decisions and premises
- Calm, not attn (review 1): the page's pill colour, the Issue count and the phone's tone read other fields
  (cardStOf, needsPerson, agentNeedsAttention, toneOf), so an attn flag on the label alone would have been attn on paper
  only. Making it an alert is its own slice; the agent itself is told (#9439, #9446).
- Claude Code only: the only runner whose turns that hook reports and this board also observes. Grok's hook reports turns,
  but no Grok observation is recorded here.
- Weakest premise: that the Claude observation arm (a scrape of WORKING now) never fires for an agent that has not had a
  turn, for instance at launch. If it did, a freshly launched agent would read "Not reporting" until its first turn's row
  lands, a few seconds later.
- Not covered: an agent whose reports never reached the board even at launch (no launch row: turnTakenOf null), and an
  agent whose reports stop after its first turn (a turn row exists). The latter needs a different signal (the
  carried-mark design on the card).
- Not verified live: whether Claude Code draws a timer spinner while its SessionStart hook runs. If it does, a new
  agent's sweep could see WORKING before the started row, and the card would read "Not reporting" until its first turn.

## Tests
engine/reportsmissing-9422.test.js: the rule with controls (not yet seen, a turn on record, a plain fresh agent), runners,
not ours, no record, a forgotten name; the label on the page (lifted from source) and in engine/cardlabel.js, with
controls. Perturbing the rule, the page label and the engine label each fail it. Neighbours: neverturned-7786,
cardlabel-5959, server.neverturned-roster-7786. server.reportsmissing-roster-9422.test.js drives the real snapshot and
safeRoster (review 1: the card's field was wired by nothing a test ran); with the field forced false it fails.
