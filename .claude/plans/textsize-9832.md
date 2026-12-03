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
- TextSizeLogic.swift (pure, in the Settings logic suite): 18 rows; a copy with no cap fails 2 of them.
- TextSizeView.swift: AppTextSize, TextSizeSection, TextSizePreview (ChatBubble).
- ios.textsize-9832.test.js: every preferredFont lookup has traits; the root applies the size; ChatList carries it
  (control: removing the carry-in fails); the preview is ChatBubble with no font of its own.
- The app compiles for the simulator with no warning in any changed line.

## Still to do (needs a simulator; not booted while Josh is active)
- A UI test: change the step, then read a REAL message's text height in a chat (not the preview).
- Tables (#9619, #9639) and the composer at the smallest and largest step.
- Design shots for Mona: smallest, default, largest, light and dark.
- Seen on a real phone before the card closes.

## Weakest premise
The steps are iOS's sizes, not exact percentages: the label says 112.5% where the body text grows 17 to 19 pt (112%),
and the jumps grow at the accessibility sizes.
