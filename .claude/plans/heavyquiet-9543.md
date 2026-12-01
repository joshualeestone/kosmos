# heavyquiet-9543: queued-heavy.sh stops putting its runs on the board unless asked

Card: kosmos#9543, step 1 ("first, tonight, on this fleet"). The page half is branch heavysettings-9543.

## Finished looks like
- tools/queued-heavy.sh announces a run to the board (`kosmos heavy start`) only when the caller sets QUEUED_HEAVY_ANNOUNCE=1. Unset, empty, 0 or anything else: nothing is asked and nothing is said, whatever the run markers are.
- The installed copy agents run (~/.cache/claude-handoffs/queued-heavy.sh on Agent1s) is replaced with this file by mv, so the next run stops announcing without waiting for a release.

## Decided
- Off by default rather than deleting the announce: the code, its label cleaning and its tests stay, behind =1, so a caller that wants a run on the board can still ask. Deleting would be a larger diff for no change in behaviour tonight.
- Who gets a turn from this script's own queue (the run markers) is unchanged. The board's turns (`kosmos heavy take`, engine/heavyturns.js) count a `start` record as holding the turn, so stopping announcements would change turns only for an agent that takes turns from the board. Measured 2026-11-30 20:1x CST: no heavy-line.json in Agent1s's Kosmos data (the file take writes), and no tool under tools/ calls `kosmos heavy take`. Mortals' installed queued-heavy.sh has no `kosmos heavy start` at all (0 lines), so Mortals never announced.
- The #9246 "real markers" rule (announce when the markers are the real folder) goes, since its only job was to choose the default.

## Weakest premise
That nobody takes board turns. The measurement is one point in time on one computer; an agent that starts using `kosmos heavy take` later would no longer see queued-heavy runs as holding the turn. It would still wait on queued-heavy's own queue if it runs its job through queued-heavy, which every full suite must.
And the reverse: setting QUEUED_HEAVY_ANNOUNCE=1 fleet-wide to give board turns their holder back would also bring back the box over the page that #9543 removes (until the page half, heavysettings-9543, ships).

## Measured
- At 76b4dca904 (the first commit; its arm set has since changed, see below): tools/test-queued-heavy-4977.sh 224 OK, 0 BAD, expected 224; the mutant `${QUEUED_HEAVY_ANNOUNCE:-1}` (unset means on again) 219 OK, 5 BAD, restored after.
- At the final commit: recorded in the PR body, with the mutant re-run there. The `=yes` arm guards against a looser check later, not against a revert: it passes on origin/main too. A revert is caught by the real-markers, named-real and linked-real arms.
- Agent1s 20:1x CST 11-30: no heavy-line.json in ~/Library/Application Support/Kosmos (only heavy-jobs.json); `git grep 'kosmos heavy'` under tools/ finds only queued-heavy.sh's own start call and the Windows CLI's usage text. Mortals: `grep -c "kosmos heavy start"` on its installed copy is 0.
- Full suite: not run before the PR (Splinter, #9486, 13:26 11-30): focused tests and guards, then CI.
