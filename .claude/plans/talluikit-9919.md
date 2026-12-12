# talluikit-9919: ChatTallOpenUITests moves from the lazy arm to the UIKit arm (kosmos#9919)

## What the failed jobs say (pull request runs created 11-30 to 12-06, every finished "ui tests" job's log read)
- 112 jobs ran the class. `testAChatOfTallRepliesOpensOnItsNewest` failed its first try in 13 and both tries in 6.
  14 of those failures say the same thing with the same numbers: "tall20, first open: the newest message is not wholly
  on screen", the 23 pt miss of kosmos#9089 on a slow simulator. The rest are "Timed out while evaluating UI query".
- So it is the APP, on the lazy list, and only there: the class is in the lazy arm's list alone.
- Since pull request #9930 (iPhone builds 85, 86) no person reaches the lazy list in an agent's chat.

## Decision
Do not fix the lazy list (kosmos#9864 removes it). Move the class to the UIKit arm, the list every phone draws. The
class already switches lists (UIKitListArm.set and assertDrawn).
Rejected: leaving it (a red about a list nobody sees, about 78 rerun Mac-minutes in the week); deleting it (the UIKit
list would then have no check that a chat of tall replies opens on its newest).

## Finished looks like
- `ios/tools/ui-sample.sh`: the class is off the lazy arm and on the UIKit arm, in half 1/2.
  After kosmos#10692 moved RoomListUITests there, 1/2 is expected at about 40 minutes and 2/2 at about 44 (sums, not a
  run); this class adds about 4 to 1/2, limit 75.
- The pull request's own "uikit list (sample board) 1/2" job shows the three checks run and pass on a hosted Mac.

## The 20 re-opens become 8 (review on the rebased branch, 12-10)
One run of this branch on the UIKit list exists (head d063c56d00, 12-07): all three checks passed first time, in 39.5,
338.5 and 41.5 s. The 338.5 s is the re-open check, and the UIKit arm stops any test at 420 s, a limit the lazy arm does
not have; the same check took 225 to 309 s across 19 lazy jobs, so a slow Mac could pass 420 s with nothing wrong. 20 was
chosen to catch the lazy list's freeze (kosmos#9212) at its old rate. The UIKit list never had that freeze and the check's
control does not reach it, so 8 is enough to say re-opening keeps working, at about 17 s each.
Rejected: raising the arm's limit (it is what stops a hung test); splitting the check in two (two launches, same minutes).

## Weakest premise
That the UIKit list passes these on a slow hosted simulator. The runner's old comment says "the UIKit list already
passed"; that was measured before the hosted runs existed. It passed on the 12-07 run, before later
changes to the chat list (pull requests #9983 and #10470), so THIS HEAD'S OWN RUN IS THE MEASUREMENT: if it is red there, that is a miss on the list people use, and worth more than the green.

## Not measured locally
No simulator run here: the arm takes over an hour and the hosted Mac is the machine that matters.

> Overtaken on 12-12: in the batch branch iostools-batch, rebased after kosmos#9864 deleted the lazy list, only REOPENS 20 to 8 remains of this change. See iostools-batch.md.
