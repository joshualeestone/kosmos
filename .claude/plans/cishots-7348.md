# cishots-7348: design shots from CI's hosted Mac, and the shots #7348, #8058 and #9863 wait on

Cards: kosmos#7348 (the room under the newest sent direct message, Josh's eye) and kosmos#8058 (the simple dots on a
file loading). Both are built and merged; each is open only for a look at the screen. No simulator runs on the fleet
Mac while Josh is on the board (Splinter, 12-05), so the picture is taken on CI's hosted Mac instead.

## Finished looks like

A green "uikit list (sample board) 1/2" job leaves an artifact named design-shots-<run>-<attempt>-<index> holding
six pictures: design-shot-7348-sent-dm-light.png, -dark.png, design-shot-8058-file-loading-light.png, -dark.png,
design-shot-9863-room-cannot-be-read-light.png, -dark.png. The first two cards then get the pictures for Josh; they close on his look, not on this merge.

## What changes

- From #10694 (agreed with Baron 12-10, to save a turn in the UI line): the room drag test for kosmos#9964. Its own plan is
  roomdraft-9964.md. Tests only. Built on #10693, which puts RoomListUITests in the 1/2 half.

- From #10126 (closed into this one, 12-10, to save a turn in the UI line): the third check, a project room whose later
  reads fail (kosmos#9863 gap 3), and its Debug-only sample switch KOSMOS_SAMPLE_ROOM_READFAIL in ProjectsView.swift. I
  read both pictures and write on #9863 whether the line reads right. The sample marks the room failed as the real path
  does but skips that path's other work, so it shows the wording, not that a real failed read reaches it. It asks for the UIKit room list
  (KOSMOS_SAMPLE_ROOMLIST=1) and asserts it is drawn: a sample room is otherwise the old list, not a phone's (review 6). Two panes at
  the limit (the card's other half) needs an iPad simulator and stays written there as not seen.

- ios/KosmosUITests/DesignShotsUITests.swift: three checks, UIKit arm only. Each asserts only that the screen it
  photographs is the one named (the send settled and the box emptied; the file's card is on screen and its spoken
  value is "Opening"), and that a picture named light or dark is on that side by the mean brightness of its top half.
  Light and dark come from KOSMOS_SAMPLE_THEME at launch; the simulator's own appearance switch changed nothing on CI
  (review 1).
- ios/Kosmos/ContentView.swift (Debug only): a sample launch that sets KOSMOS_SAMPLE_THEME has that theme applied when
  the app's view appears. Without it the theme is applied only when a web board is made, and a sample launch makes
  none (review 2), so both dark pictures would have been light and the job red. It reads only that variable, never
  the stored theme, so other sample checks keep the simulator's appearance (12-10 review 3).
- ios/tools/export-design-shots.sh: copies the screenshots kept under a name starting "design-shot-" out of a result
  bundle. Exits 0 with none; 2 for a wrong call, 1 for anything else that stopped it.
- ios/tools/ui-sample.sh: UI_SAMPLE_SHOTS=<folder> runs that after the run, whatever the verdict, and never changes
  it; DesignShotsUITests:3 joins the UIKit arm's classes, named for the 1/2 half.
- .github/workflows/ios.yml: the UIKit job sets UI_SAMPLE_SHOTS and uploads the folder always, ignoring an empty one; ui-sample.sh
  prints a warning on the run page when nothing was copied (review 7). A failed upload does not turn the job red.

## Decided

- A lasting way to get a shot, not a one-off probe branch: the no-simulator rule will meet the next design card too.
- The UIKit arm only: it is the list a phone draws for a chat since build 84.
- Rejected: uploading the whole result bundle on green (hundreds of megabytes a run); failing a test on purpose to
  get the failure upload.
- Weakest premise: that KOSMOS_SAMPLE_FILESTATE=loading draws the same card a real tap leaves. It sets the same
  state the tap sets (ChatView), but no real download is running behind it.

## Checked without a simulator

- The export script on an existing result bundle: 6 copied with a matching prefix, 0 with the default prefix
  (control), exit 1 on a missing bundle.
- The new Swift file type-checks against the simulator SDK with UIKitListArm.swift.
- ios.export-design-shots-7348.test.js runs the export script against a stand-in xcrun: names, -2 and -3, skipped files,
  exit codes, and that the export folder is removed.
- The guard tests that read ui-sample.sh, ios.yml and the iPhone tree pass (nine files).
- The workflow file parses, and the new step reads if: always(), if-no-files-found: ignore.

## Not checked, and only CI can

- That the first file card of Cleo's chat is on screen when the chat opens (a row off screen does not exist on this
  list); the check fails with that reason if not.
- That the theme applied at appear reaches the chat and the room (it sets every window's appearance, as the board's
  own message does), and what the keyboard's own appearance is.
- The brightness cut (under 0.5 is dark, over 0.5 is light; one cut since 12-10, so no value falls in a gap): review 2
  worked the values out from the app's colours as about 0.03 to 0.08 dark and 0.93 to 0.97 light with no keyboard in the
  part read. A real light room from CI (12-10, job 149528000732) measures 0.964; dark is not measured. Each run prints the measured value as a UI-NOTE line.
- The 1/2 job's time with six more launches. Moved there from 2/2 at review 7: over the 23 runs before 12-10 evening 1/2
  took 17 to 36 minutes of its 75 and passing 2/2 jobs 45 to 66 (one cancelled at 75). Read on the first run.
- The sent-message shot uses Dana's short chat with an instant send: the card asks for a sent direct message at phone
  size, and the sent text is asserted on screen before the picture. Not the long chat with a paced send.
- A failed check is tried once more by the runner, so a failed run's pictures also come out with -2 names.
- A job cancelled at its time limit exports nothing: the export runs after xcodebuild returns, so a cancelled
  run's pictures are lost. Known limit, accepted: the job has run well inside its limit on main.
- That any of the three checks passes on a simulator, and that the pictures show what the names say. The first CI run is that
  check; I read the six pictures before giving them to anyone.
- That xcresulttool on the hosted Mac's Xcode writes the same manifest shape as this Mac's.
