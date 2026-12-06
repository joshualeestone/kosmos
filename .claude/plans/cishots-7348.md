# cishots-7348: design shots from CI's hosted Mac, and the two shots #7348 and #8058 wait on

Cards: kosmos#7348 (the room under the newest sent direct message, Josh's eye) and kosmos#8058 (the simple dots on a
file loading). Both are built and merged; each is open only for a look at the screen. No simulator runs on the fleet
Mac while Josh is on the board (Splinter, 12-05), so the picture is taken on CI's hosted Mac instead.

## Finished looks like

A green "uikit list (sample board) 2/2" job leaves an artifact named design-shots-<run>-<attempt>-<index> holding
four pictures: design-shot-7348-sent-dm-light.png, -dark.png, design-shot-8058-file-loading-light.png, -dark.png
(the branch stacked on this one, roomfail-9863, adds a third check and two more).
The two cards then get the pictures for Josh; they close on his look, not on this merge.

## What changes

- ios/KosmosUITests/DesignShotsUITests.swift: two checks, UIKit arm only. Each asserts only that the screen it
  photographs is the one named (the send settled and the box emptied; the file's card is on screen and its spoken
  value is "Opening"), and that a picture named light or dark is on that side by the mean brightness of its top half.
  Light and dark come from the board's own theme at launch (-kosmos.boardTheme); the simulator's own appearance
  switch changed nothing on CI (review 1).
- ios/Kosmos/ContentView.swift (Debug only): a sample launch applies the stored theme when the app's view appears.
  Without it the theme is applied only when a web board is made, and a sample launch makes none (review 2), so
  both dark pictures would have been light and the job red.
- ios/tools/export-design-shots.sh: copies the screenshots kept under a name starting "design-shot-" out of a result
  bundle. Exits 0 with none; 1 only when the bundle or the tool cannot be read.
- ios/tools/ui-sample.sh: UI_SAMPLE_SHOTS=<folder> runs that after the run, whatever the verdict, and never changes
  it; DesignShotsUITests:2 joins the UIKit arm's classes (it falls in 2/2).
- .github/workflows/ios.yml: the UIKit job sets UI_SAMPLE_SHOTS and uploads the folder always, ignoring an empty one.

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
- The guard tests that read ui-sample.sh, ios.yml and the iPhone tree pass (nine files).
- The workflow file parses, and the new step reads if: always(), if-no-files-found: ignore.

## Not checked, and only CI can

- That the first file card of Cleo's chat is on screen when the chat opens (a row off screen does not exist on this
  list); the check fails with that reason if not.
- That the theme applied at appear reaches the chat and the room (it sets every window's appearance, as the board's
  own message does), and what the keyboard's own appearance is.
- The brightness limits (under 0.4 for dark, over 0.6 for light): review 2 worked them out from the app's colours
  as about 0.03 to 0.08 dark and 0.93 to 0.97 light with no keyboard in the part read. Not measured.
- A failed check is tried once more by the runner, so a failed run's pictures also come out with -2 names.

- That either check passes on a simulator, and that the pictures show what the names say. The first CI run is that
  check; I read the four pictures before giving them to anyone.
- That xcresulttool on the hosted Mac's Xcode writes the same manifest shape as this Mac's.
