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
- TextSizeLogic.swift (pure, in the Settings logic suite): 25 rows (73 in the Settings suite); a copy with the cap at 11 instead of 10 fails 2 of them.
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

## Still to do (needs a simulator; not booted while Josh is active)
- Review 4: rows off screen keep their measured heights until scrolled in; after a size change mid-chat, check the
  scroll position and indicator do not jump (invalidate the layout if they do).
- Review 5: cells UIKit prefetched just off screen were built at the old size and are not rebuilt; scroll after a size
  change and look (reconfigure every built cell, or no prefetch, if they show the old size).
- Review 5: the sheets check below is a ship gate, not a close gate: if sheets stay at the phone's size, it is fixed
  before this merges.
- Review 3: measure on iOS 16 that sheets follow the root size. MEASURED (run 7): they do not (the Retire sheet's
  sentence was 94.3 points at 100% and at 137.5%). Built: PresentedTextSize (`.appTextSize()`), which works the size out
  from the phone's own setting read from UIKit, so it does not compound with anything a sheet inherits, on all 20
  presentations; ios.textsize-sheets-9832.test.js requires it on every .sheet, .fullScreenCover and .popover. Run 8:
  94.3 at 100%, 115.7 at 137.5%. On the camera covers and the web file sheet it changes nothing visible (UIKit and web
  content) and is kept so the rule has no exceptions. DotsRefresh's UIKit host holds no text, so it does not matter.
- Ship gate (review 6), with the sheets check: Voice Control and Switch Control reach the size row only as one adjustable element ("Text size"); check
  with Voice Control that it can be changed, else give the row an accessibilityRepresentation (a Stepper).
- Review 3, accepted: when the phone's own size sits at or past the cap, the percentage label can overstate what is
  shown; and the preview's bubble measures against the screen width, not the narrower Settings row, so its line breaks
  can differ at accessibility sizes. Both noted for the design shots.
- The UI test taps the real minus and plus at the row's ends (the row is one stepper to accessibility, with no child
  buttons a test can reach) and reads the value from the stepper.
- Review 1: sections above Text size grow with each tap. MEASURED (run 5): after a few taps the row left the top of the
  screen. Built (Mona Lisa 12-03): every change goes through set(), which takes the row's place in the action itself,
  and the list scrolls the row back to the same height (TextSize.holdAnchorY, logic-tested), the middle when the place
  cannot be held, nothing when the change did not come from this row; no animation. The UI test asserts the row's top
  stays within 2 points after a step up and two steps down. "text-size" is in the KOSMOS_SAMPLE_SCROLL allowlist.
- A UI test: change the step, then read a REAL message's text height in a chat (not the preview).
- Tables (#9619, #9639) and the composer at the smallest and largest step.
- Design shots for Mona: smallest, default, largest, light and dark.
- Seen on a real phone before the card closes.

## Weakest premise
The steps are iOS's sizes, not exact percentages: the label says 112.5% where the body text grows 17 to 19 pt (112%),
and the jumps grow at the accessibility sizes.

## Review 7: the simulator checks come BEFORE the PR opens

Finished PRs merge without waiting (the beta rule), so a ship gate written only here would not hold. The PR is not opened until the simulator checks above are run: sheets follow the size, Voice Control and Switch Control drive the row (now a Stepper representation), prefetched and off-screen rows after a change, a real chat message's height.
