# Train 3 (Mona Lisa): four waiting iPhone changes in one pull request

One build, one set of logic suites and one simulator batch for four reviewed pieces, so the Macs run the iPhone suites once.

| Card | What | Plan | Commits |
|---|---|---|---|
| kosmos#9644 step 2 | go to one message, centred | gotoid-9644.md | 6 |
| kosmos#9889 B | the earlier-pages checks start 200 rows up | earliertop-9889.md | 3 |
| kosmos#9811 | back on the newest, remembered until the list has settled | a11yback-9811.md | 5 |
| kosmos#8055 | a staged return on which the open chat's agent turns to Issue, and its test | this file | 2 |
| train | where the cards met (review 1), the plan, review 2 | this file | 3 |

## What finished looks like
- The app and the UI tests build in Debug, and the Release arm compiles.
- All 30 logic suites pass (run-room included: it pins source text and the trace allow list).
- On one simulator: A11yFocusUITests 16 of 16 with the control reading "agrees false"; GoToRowUITests 6 of 6;
  the four Earlier classes 10 of 10; A11yScrollUITests 12 of 12; WarmReturnChatUITests 6 of 6 with the issue
  case's mark reading "moved".
- What could not be measured is written on each card.

## Measured on head 0369cb1fb1 (before review 2's commit)
- Built, and the 30 logic suites green.
- Simulator: WarmReturnChatUITests 6 of 6; A11yFocusUITests 16 of 16; GoToRowUITests 6 of 6; the four Earlier
  classes 10 of 10; A11yScrollUITests 12 of 12.
- The WarmReturnChatUITests 6 of 6 was BEFORE review 2's fix. Its issue case proved only that a row changing in
  place (word Issue, 4 unread, same position) keeps the chat. It did not show a row that moved.

## kosmos#8055 on this branch: the staged return and its test only
- The branch carries KOSMOS_SAMPLE_RETURN_FLIP=issue (Debug only, inert unless the sample switches are set) and
  testAReturnWhereTheOpenAgentTurnsToIssueKeepsTheChat. Nothing else.
- No probe that records which step closed a chat rides this branch. The recording that exists (linkClosed,
  chatClosedSeen) is train 1's and is on main already; a build from this train says nothing new about a drop.

## Where the cards met (blind review 1, before any build)
- No compile or link finding; trace lines and class counts match the runners.
- Fixed: a go-to now drops a remembered focus on the newest (awaitingNewest) and voids its timed reads.
- Fixed: a focus on the newest within a second of a go-to or a jump to the newest is left alone.
- Not fixed, on purpose: the tests' start place (KOSMOS_SAMPLE_SCROLLUP) leaves that state alone; no check combines the switches.

## Blind review 2 (on 0369cb1fb1): 0 blockers, 3 warnings, 9 nits
- Warning 1, fixed in code: the staged issue return never moved the open agent's row (no sample agent has a
  last-talked time, so the default order fell to the name). The turned row now gets a last-talked time of that
  moment, which the reviewer's probe measured as putting her first. The Debug code compares the agents' ids in
  order before and after the turn and gives the mark sample-flip-fired the value "moved" only when the same
  agents are in another order, "stayed" otherwise. The test requires "moved" before it reads the chat, and says
  the stage did not happen if it is not.
- Warning 2, no code: the run of the Earlier classes on train 1's app is NOT a before-control and is not cited
  as one. kosmos#9889 B changes no app code, so that run used the same start place and the same assertions on
  the same app code and could not have failed. What is shown is the four in-class controls, which pass only
  when the defect shows (EarlierDropped's two LandsElsewhere, EarlierDoubleAsk's AskedAgainAsItLands,
  EarlierDeleteShift's DrawnTwice) and ran from the new start place in the 10 of 10. The time saving is
  unmeasured: it needs the same checks run with main's test sources (the climb by hand) beside this branch's.
- Warning 3, no code: see the kosmos#8055 section above. The card is corrected.
- Nits taken (comments only): 4 (settleNewest's comment now says only the end-reached arm waits for rest),
  7 (this file).
- Nits left: 5 (the 10 s limit stops while the phone sleeps; harmless), 6 (an early return unreachable in
  Release today; right for step 3), 8 (one go-to control depends on the simulator's estimate), 9 (go-to
  residuals, none reachable by a person), 10 (testAPageLandingUnderTheFingerKeepsThePlace has no control, as on
  main), 11 (gotoid-9644.md records 14 of 14 from before kosmos#9811; history), 12 (no proof file named for
  train3-ml yet; process). Also left in warning 1's block: the waitingCount line changes nothing, and the sample
  does not send cardWord Issue.

## Measured on head 0fb4901e77 (review 2's commit)
- It builds and the 30 iPhone logic suites pass.
- Simulator (iPhone 17e, iOS 27): WarmReturnChatUITests 6 of 6. The issue case now requires the app's own mark to
  read "moved" (the same agents in a different order across the return) before it checks the chat, and it passed:
  the open agent's row moving in the list while the app is away does not close the chat on the simulator.
- The other classes were not run again on this head; it differs from 0369cb1fb1 only in the staged issue return,
  one comment and this plan.

## Not measured
- The Release arm compiling.
- Go-to with VoiceOver on has never been tried.
- The start place asserted by a red: one launch with EarlierStart.set left out, expected to fail at "the start
  place was never taken", has not been recorded.
