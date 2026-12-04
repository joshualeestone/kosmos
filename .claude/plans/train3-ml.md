# Train 3 (Mona Lisa): three waiting iPhone changes in one pull request

One build, one set of logic suites and one simulator batch for three reviewed pieces, so the Macs run the iPhone suites once.

| Card | What | Plan | Commits |
|---|---|---|---|
| kosmos#9644 step 2 | go to one message, centred | gotoid-9644.md | 6 |
| kosmos#9889 B | the earlier-pages checks start 200 rows up | earliertop-9889.md | 3 |
| kosmos#9811 | back on the newest, remembered until the list has settled | a11yback-9811.md | 5 |
| train | where the cards met (review 1) | this file | 1 |

## What finished looks like
- The app and the UI tests build in Debug, and the Release arm compiles.
- All 30 logic suites pass (run-room included: it pins source text and the trace allow list).
- On one simulator: A11yFocusUITests 16 of 16 with the control reading "agrees false"; GoToRowUITests 6 of 6;
  the four Earlier classes 10 of 10 on this build and their result on train 1's build beside it; A11yScrollUITests.
- What could not be measured is written on each card.

## Where the cards met (blind review 1, before any build)
- No compile or link finding; trace lines and class counts match the runners.
- Fixed: a go-to now drops a remembered focus on the newest (awaitingNewest) and voids its timed reads.
- Fixed: a focus on the newest within a second of a go-to or a jump to the newest is left alone.
- Not fixed, on purpose: the tests' start place (KOSMOS_SAMPLE_SCROLLUP) leaves that state alone; no check combines the switches.

## Not measured before the build
- Nothing here has been compiled. Whether 200 rows up lands where the Earlier checks expect needs the run.
- Go-to with VoiceOver on has never been tried.
