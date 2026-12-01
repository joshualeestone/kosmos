# reportsmissed-9539: a card says when its agent's reports to Kosmos did not arrive (kosmos#9539)

Split from #9422 (item 1). Design: #9422 comment 7268848319, corrected on #9539 comment 7298092799.

## Finished looks like

An agent whose hook lost 2 or more turn-end reports in the last day shows, on its card (idle or working), "Some of its
reports to Kosmos did not arrive (at least N in the last day, last at T), so this card may have been behind it." One lost report
shows nothing.

## Pieces

1. Hooks: the next prompt's automatic working report carries the lost mark's time (Mac: KOSMOS_REPORT_MISSED from the
   `.reportlost` file's mtime, so an older CLI ignores it; Windows: `missed` in the POST body).
2. CLIs (install/kosmos, tools/windows/kosmos-cli.js): `--missed` or KOSMOS_REPORT_MISSED, only with `--auto` on `working`.
3. Report route passes `missed`; engine/selfreport.js keeps it only on a sane automatic working report (missedOf),
   history passes it through, lostReportsOf counts them (2 or more in 24 h).
4. engine/status.js: `lostReports` card field; selfreport reads a record again only when its size or time changed.
5. web/index.html stateReason: the sentence, the lowest of the idle-or-working sentences.
6. Golden card fixture gets `lostReports: null`.

## Decisions

- Threshold 2 in a day, not 1 (a board restart loses at most one per agent) and not "until the next turn end" (the
  mark lands a turn late, so that would show only when the card is already right).
- Not on the iPhone agents list in this slice (it shows the card state, not stateReason).
- Known gap: an automatic working report refused over a standing deliberate wait (#900) drops its `missed` too.

## Tests

report-hook-missed-9539.test.js (both hooks, the record), server.lostreports-roster-9539.test.js (roster through the
real snapshot, the page's real stateReason). Perturbed: the roster test goes red with the card field removed.
