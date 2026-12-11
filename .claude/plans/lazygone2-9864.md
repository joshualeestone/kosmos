# lazygone2-9864: the Debug UI checks run on the new chat list (kosmos#9864 steps 2 and 3)

## Finished looks like (this pull request)
A Debug sample run opens an agent's chat on the new (UIKit) list, as every phone has since #9857 (build 84). Both
ui-sample.sh arms run on that list. The no-thread view (Loading, a refusal, the computer not answering, the sends on
their way) is its own view, not part of the old list. The PR's first hosted iPhone UI run lists every check that fails
on the new list. Each failing check is then moved or retired, on this branch, until both arms pass.

Deleting the old list (#9864's last step) is a later pull request, after this one merges.

## Change
- ios/Kosmos/ChatView.swift: `uikitListChosen()` returns the new list in Debug unless `KOSMOS_SAMPLE_UIKITLIST=0`.
  `conversation` draws `noThreadView` whenever there is no thread, whichever list is chosen. `noThreadView` is the old
  no-thread branch, moved out unchanged.
- ios/KosmosUITests/UIKitListArm.swift: `on` is true unless `KOSMOS_UIKITLIST=0`.
- ios/tools/ui-sample.sh: both arms pass `TEST_RUNNER_KOSMOS_UIKITLIST="$uikitlist"`, which is 1. There is no switch
  back: most classes never pass a list to the app, so a switch could not make them draw the old one. `--uikit` still picks
  only its class list. The header says so, and the class notes say "plain arm" where they said "lazy arm".
- ios/tools/ui-sample.sh, wherever the list drawn matters, now reads `$uikitlist`, not `$uikit`: the run's first line names
  the arm's classes and the list drawn; the 7-minute per-test limit (#8221 slice 14) covers both arms; and the plain arm
  leaves out KeyboardSlideUITests's three rebuild checks (the old list's, which skip themselves on the new one) and counts
  the class as 6, as --uikit does.
- Stale comments in ChatView.swift and UIKitListArm.swift now say what each list does; `conversationLazy`'s own no-thread
  branch is marked unreachable (it goes with the old list).
- ios.uibuild-8993.test.js: its pin on the test-runner variables follows (`$uikitlist`).
- ios/LogicTests/room/main.swift: the source pins follow the two ChatView lines.
- The plain arm is labelled "plain" (it was "lazy"). .github/workflows/ios.yml's comment on the uikit job says the same.
- ios/LogicTests/room/main.swift: the pin that the sample default is gone reads uikitListChosen's own body for any
  mention of KOSMOS_SAMPLE_AGENTS, not one spelling.

Follow-up, not here: seven classes (KeyboardSlide, StopAdding, SendMovesOnce, EndPull, UnsentDraft, TableBubble,
ChatDiagSend) now run the same checks on both arms. Once both pass, one copy of each goes, to save hosted Mac minutes.
The lazy list's rebuild checks then run nowhere, which is correct: no phone draws that list.


## Rebased
The WIP (3443ac83fa, 12-04) sat on chatlist-9857's commits, which reached main through #9930. Cherry-picked onto main
c2c6d1b3df with no conflict.

## Checked here (no simulator on the fleet Mac)
- Every ios.*.test.js passes (26 files), after the uibuild pin follows.
- ios/LogicTests/run.sh (3146 of 3146) and ios/LogicTests/run-room.sh (1325 of 1325), the suite that holds the ChatView
  source pins (run.sh does not run it). Control: with the KOSMOS_SAMPLE_AGENTS default put back in uikitListChosen,
  run-room.sh fails exactly that pin (1 of 1325).
- The UI checks themselves run only on hosted Macs (Baron's ui-ready line).

## Merge
After the 0.8.57 freeze, and only once both UI arms pass on the new list. Until then this PR is a measurement.

## Weakest premise
That the old list's no-thread branch moved out unchanged is read from the diff, not from a drawn screen. The hosted run's
Loading and refused checks (FailureScreensUITests and its neighbours) are what shows it.
