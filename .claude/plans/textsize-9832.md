# textsize-9832: the iPhone app's own text size control (kosmos#9832)

Finished looks like: Settings has a "Text size" section above Chat (the minus, size and plus row first, at a fixed
height; a preview drawn by the chat's own bubble; "Reset to default" only when not 100%). The chosen size changes
every screen at once, chat messages included, and survives quitting the app. The preview and a real message are the
same size at every step, by construction.

## Calls (on the card, comments 7394188020 and 7394234347)
- Relative to the phone's own size; five positions as on the board, each a place on iOS's twelve-size ladder
  (two smaller, the phone's own, one, two and three larger); the board's labels.
- Per device (UserDefaults, `kosmos.textSizeStep`); instant, with Reset.
- Capped at accessibility 4 (place 10): #8200's spin was measured at accessibility 5 only. Remove when #8200 is fixed.
- One rule everywhere: `AppTextSize` at the app's root; ChatList carries `dynamicTypeSize` into its hosted cells (a
  UIHostingConfiguration does not inherit SwiftUI's environment); UIKit font lookups ask at the environment's size.
  iOS 17's window traitOverrides would do this in one line, but the floor is iOS 16.

## Built
- TextSizeLogic.swift (pure, in the Settings logic suite, the Settings suite passes 80/80, holdAnchorY's rows included); a copy with the cap at 11 instead of 10 fails 2 of them.
- TextSizeView.swift: AppTextSize, TextSizeSection, TextSizePreview (ChatBubble).
- ios.textsize-9832.test.js: every preferredFont lookup has traits; the root applies the size; ChatList carries it
  (control: removing the carry-in fails); the preview is ChatBubble with no font of its own.
- The app compiles for the simulator with no warning in any changed line.

## What does NOT follow the control (iOS 16 SwiftUI cannot reach UIKit's own views)
The board pages the app shows in a web view (Today where it is on, the board's remaining Settings sections and other
deeper pages) do not follow it either: nothing passes the size into the page. The footer says "most text in Kosmos".
Alerts and confirmation dialogs, navigation bar titles and the tab bar, UIKit screens the app presents (share sheet,
QuickLook, camera), and the notification extension (a separate process): these stay at the phone's own size. The
PR says so. iOS 17's window traitOverrides would reach them; the floor is iOS 16.

## Review 1, fixed
Dead plus/minus taps at the ends and at the cap (logic, 4 rows); one adjustable VoiceOver control; the preview read
as one label; the preview's bubble width from the chat's own function (ChatView.bubbleWidthShare); the guard widened.

## Review 3, fixed
A button is on whenever some step in its direction shows a different size, and a tap jumps to the nearest such step
(logic, 3 rows; the old one-step rule fails them). (Review 3 also said a size change left drawn bubbles at the old size; review 4 showed apply() already reconfigures
every row on screen on each update, after the new environment is stored, so no extra redraw: that is guarded instead.)

## Simulator checks: RUN (TextSizeUITests, 4 tests, run 19 at 12-04 03:52 CST, all pass; CI's sample run has them)
- Sheets follow the size. MEASURED (run 7): they did not (the Retire sheet's sentence 94.3 points at 100% and at 137.5%).
  Built: PresentedTextSize (`.appTextSize()`), which works the size out from the phone's own setting read from UIKit, so it
  does not compound with anything a sheet inherits, on all 20 presentations; ios.textsize-sheets-9832.test.js requires
  it on every .sheet, .fullScreenCover and .popover. Run 13: 94.3 at 100%, 115.7 at 137.5%. On the camera covers and the
  web file sheet it changes nothing visible (UIKit and web content), kept so the rule has no exceptions.
- The row stays under the finger. MEASURED (run 5): after a few taps it left the top of the screen. Runs 14 and 15:
  the list's scrollTo honours only top, centre and bottom, so a row near the top jumped 320 points to the middle; run 16
  tried shifting the scroll view itself and was worse (reverted). Decided 12-04 (Mona Lisa and Splinter, option ii on the
  card): the first step puts the row at the nearest of top, middle and bottom (TextSize.holdPlace; a row partly past an
  edge counts as that end, run 17), then it holds. Run 19: top 62 points once then 0 and 0, middle 0, bottom 78 once then
  0 and 0; the row clear of the status bar at the top and of the tab bar at the bottom (shots in
  ~/work/design-shots/kosmos-9832-sim). The exact hold, with no first move, is #9873.
- A real chat after a change (reviews 3 to 5: drawn, prefetched just off screen, further up). On a phone an open chat
  hides the tab bar, so the size changes with the chat closed; the test opens it again and compares with a fresh launch
  at that size. Run 13: newest 40.3 -> 45.3 (fresh 45.3), just off screen 45.3 (45.3), further up 45.3 (45.3). A change
  with a chat still open happens only in two panes, which the one-column simulator does not show.
- The UI test taps the real minus and plus at the row's ends (the row is one stepper to accessibility, with no child
  buttons a test can reach) and reads the value from the stepper.

## Decided (12-04, Angel): Voice Control and Switch Control are a device check before the card closes, not a PR gate
Review 7 made them a PR gate. They cannot run in XCUITest (increment() and decrement() are macOS only, and Voice
Control is not scriptable on the simulator). To accessibility the row is ONE adjustable element (a SwiftUI Stepper in
an accessibilityRepresentation; the UI test sees no child buttons), and the visible buttons' own labels ("Smaller
text", "Larger text") do not reach assistive tech under it. Switch Control's adjustable menu drives such an element.
Rejected: holding a finished change for a check no tool here can run. Weakest premise, and it is a real risk (review
12): that Voice Control can adjust a single adjustable element by voice; "Tap Larger text" has no target. If the device
try fails, the fix is named targets for Voice Control (accessibilityInputLabels, or the two buttons kept as children
beside the adjustable action), before the card closes.

## Still to do
- Voice Control and Switch Control on a device (above). Tables (#9619, #9639) and the composer at the smallest and
  largest step. Design shots for Mona: smallest, default, largest, light and dark. Seen on a real phone before the card
  closes.
- The PR body says what does not follow the size (the list above under "What does NOT follow").

## Weakest premise
The steps are iOS's sizes, not exact percentages: the label says 112.5% where the body text grows 17 to 19 pt (112%),
and the jumps grow at the accessibility sizes.

## Review 7: the simulator checks come BEFORE the PR opens

They have run (above). Voice Control and Switch Control moved to the device check, as decided above.
