# kosmos#10724: iPhone Accept the build (the #10704 control)

## Finished looks like
On the iPhone task page, an open, built, repeating task offers "Accept the build" beside "Mark as done"; pressing it sends
`POST .../task/<n>/built {accept: true}` (from the screen), the task leaves Built and keeps repeating. The close note on a
repeating task says marking it done also ends its runs. A check reported by the time of the accept says "(reported before
the build was accepted, so not counted until it is reported again)", as the board's task page does since #10704 (PR #10896).

## What changes
- `ios/Kosmos/TaskPageLogic.swift`: `TaskPage.repeats` (a stored rule), `canAcceptBuild` (open, repeats, builtAt), the close
  note's ends-runs sentence (also with nobody on it), `TaskCheck.beforeAccept` (compared as times; no readable time is the
  accepted build's), its words in `checkSays` (winning over a replaced file's, as tkReplacedWords), `taskAcceptRequest`
  through `taskPost`, and `acceptResult` with the board's words.
- `ios/Kosmos/TaskPageModel.swift`: `acceptBuild` (same press flag as Mark as done, so no write goes beside it), `accepting`,
  `acceptSay`; a press clears the accept's words.
- `ios/Kosmos/TaskPageView.swift`: the button (`taskpage.accept`) above Mark as done, its words under it, said aloud; the
  sample Mac records an accept on task 4 (mark off, buildAcceptedAt set, an activity row).
- `server.ios-routes-6838.test.js`: the new route declared in the taskPost SITES entry.
- Tests: TaskPageLogic checks (board wording pins, when it shows with its two controls, the note, beforeAccept, the request,
  the result) and model checks; UI test `testAcceptTheBuildKeepsItRepeating`.

## Not changed
The iPhone has no check count line, so the web's `tkCheckCount` `accepted` count has no phone counterpart to change; the
per-check words carry it.
